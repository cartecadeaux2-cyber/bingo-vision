import type { Point } from "../types";
import { applyH, homographyDestToSrc } from "./geometry";

export interface Raster {
  width: number;
  height: number;
  rgba: Uint8Array | Uint8ClampedArray;
}

export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function toGray(raster: Raster): GrayImage {
  const { width, height, rgba } = raster;
  const data = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 1, p += 4) {
    data[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return { width, height, data };
}

export function resizeRaster(src: Raster, dstW: number, dstH: number): Raster {
  const rgba = new Uint8ClampedArray(dstW * dstH * 4);
  const xScale = src.width / dstW;
  const yScale = src.height / dstH;
  for (let y = 0; y < dstH; y += 1) {
    const sy = (y + 0.5) * yScale - 0.5;
    const y0 = clamp(Math.floor(sy), 0, src.height - 1);
    const y1 = clamp(y0 + 1, 0, src.height - 1);
    const fy = sy - Math.floor(sy);
    for (let x = 0; x < dstW; x += 1) {
      const sx = (x + 0.5) * xScale - 0.5;
      const x0 = clamp(Math.floor(sx), 0, src.width - 1);
      const x1 = clamp(x0 + 1, 0, src.width - 1);
      const fx = sx - Math.floor(sx);
      const o = (y * dstW + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        const p00 = src.rgba[(y0 * src.width + x0) * 4 + c];
        const p10 = src.rgba[(y0 * src.width + x1) * 4 + c];
        const p01 = src.rgba[(y1 * src.width + x0) * 4 + c];
        const p11 = src.rgba[(y1 * src.width + x1) * 4 + c];
        const top = p00 + (p10 - p00) * fx;
        const bottom = p01 + (p11 - p01) * fx;
        rgba[o + c] = top + (bottom - top) * fy;
      }
    }
  }
  return { width: dstW, height: dstH, rgba };
}

export function percentile(data: ArrayLike<number>, ratio: number): number {
  const copy = Array.from(data);
  copy.sort((a, b) => a - b);
  if (copy.length === 0) return 0;
  const index = clamp(Math.floor((copy.length - 1) * ratio), 0, copy.length - 1);
  return copy[index];
}

export function otsu(data: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 1) hist[data[i]] += 1;
  const total = data.length;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * hist[i];
  let sumB = 0;
  let weightB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t += 1) {
    weightB += hist[t];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;
    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const between = weightB * weightF * (meanB - meanF) * (meanB - meanF);
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

export function otsu1d(values: number[]): number {
  if (values.length === 0) return 0.5;
  let min = values[0];
  let max = values[0];
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (max - min < 1e-6) return min;
  const bins = 32;
  const hist = new Array<number>(bins).fill(0);
  for (const value of values) {
    const bin = clamp(Math.floor(((value - min) / (max - min)) * (bins - 1)), 0, bins - 1);
    hist[bin] += 1;
  }
  const total = values.length;
  let sum = 0;
  for (let i = 0; i < bins; i += 1) sum += i * hist[i];
  let sumB = 0;
  let weightB = 0;
  let best = 0;
  let threshold = 0;
  for (let t = 0; t < bins; t += 1) {
    weightB += hist[t];
    if (!weightB) continue;
    const weightF = total - weightB;
    if (!weightF) break;
    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const between = weightB * weightF * (meanB - meanF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return min + ((threshold + 0.5) / bins) * (max - min);
}

function sampleGray(gray: GrayImage, x: number, y: number): number {
  const x0 = clamp(Math.floor(x), 0, gray.width - 1);
  const y0 = clamp(Math.floor(y), 0, gray.height - 1);
  const x1 = clamp(x0 + 1, 0, gray.width - 1);
  const y1 = clamp(y0 + 1, 0, gray.height - 1);
  const fx = clamp(x - x0, 0, 1);
  const fy = clamp(y - y0, 0, 1);
  const i00 = gray.data[y0 * gray.width + x0];
  const i10 = gray.data[y0 * gray.width + x1];
  const i01 = gray.data[y1 * gray.width + x0];
  const i11 = gray.data[y1 * gray.width + x1];
  const top = i00 + (i10 - i00) * fx;
  const bottom = i01 + (i11 - i01) * fx;
  return top + (bottom - top) * fy;
}

export function warpGray(
  gray: GrayImage,
  quad: readonly Point[],
  dstW: number,
  dstH: number,
): { image: GrayImage; destToSrc: number[] } | null {
  const dest = [
    { x: 0, y: 0 },
    { x: dstW - 1, y: 0 },
    { x: dstW - 1, y: dstH - 1 },
    { x: 0, y: dstH - 1 },
  ];
  const homography = homographyDestToSrc(dest, [...quad]);
  if (!homography) return null;
  const data = new Uint8Array(dstW * dstH);
  for (let y = 0; y < dstH; y += 1) {
    for (let x = 0; x < dstW; x += 1) {
      const source = applyH(homography, x, y);
      data[y * dstW + x] = sampleGray(gray, source.x, source.y);
    }
  }
  return { image: { width: dstW, height: dstH, data }, destToSrc: homography };
}

export function warpRaster(src: Raster, quad: readonly Point[], dstW: number, dstH: number): Raster | null {
  const gray = toGray(src);
  const warped = warpGray(gray, quad, dstW, dstH);
  if (!warped) return null;
  const dest = [
    { x: 0, y: 0 },
    { x: dstW - 1, y: 0 },
    { x: dstW - 1, y: dstH - 1 },
    { x: 0, y: dstH - 1 },
  ];
  const homography = homographyDestToSrc(dest, [...quad]);
  if (!homography) return null;
  const rgba = new Uint8ClampedArray(dstW * dstH * 4);
  for (let y = 0; y < dstH; y += 1) {
    for (let x = 0; x < dstW; x += 1) {
      const p = applyH(homography, x, y);
      const x0 = clamp(Math.floor(p.x), 0, src.width - 1);
      const y0 = clamp(Math.floor(p.y), 0, src.height - 1);
      const x1 = clamp(x0 + 1, 0, src.width - 1);
      const y1 = clamp(y0 + 1, 0, src.height - 1);
      const fx = clamp(p.x - x0, 0, 1);
      const fy = clamp(p.y - y0, 0, 1);
      const o = (y * dstW + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const p00 = src.rgba[(y0 * src.width + x0) * 4 + c];
        const p10 = src.rgba[(y0 * src.width + x1) * 4 + c];
        const p01 = src.rgba[(y1 * src.width + x0) * 4 + c];
        const p11 = src.rgba[(y1 * src.width + x1) * 4 + c];
        rgba[o + c] = p00 + (p10 - p00) * fx + (p01 + (p11 - p01) * fx - (p00 + (p10 - p00) * fx)) * fy;
      }
      rgba[o + 3] = 255;
    }
  }
  return { width: dstW, height: dstH, rgba };
}

export function isCopper(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta < 18 || max < 45) return false;
  let hue = 0;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  return hue >= 8 && hue <= 52;
}
