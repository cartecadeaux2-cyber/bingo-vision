import type { Point } from "../types";
import { toGray, warpGray, type GrayImage, type Raster } from "../vision/image";
import { digitTemplates } from "./templates";

export interface DigitRead {
  number: number | null;
  confidence: number;
}

function cropBinary(source: GrayImage): { bits: Uint8Array; width: number; height: number } | null {
  const marginX = Math.round(source.width * 0.08);
  const marginY = Math.round(source.height * 0.1);
  const left = marginX;
  const right = source.width - marginX;
  const top = marginY;
  const bottom = source.height - marginY;
  const width = right - left;
  const height = bottom - top;
  if (width < 8 || height < 8) return null;
  const samples: number[] = [];
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) samples.push(source.data[y * source.width + x]);
  }
  samples.sort((a, b) => a - b);
  const dark = samples[Math.floor(samples.length * 0.08)];
  const paper = samples[Math.floor(samples.length * 0.9)];
  if (paper - dark < 12) return null;
  const threshold = dark + (paper - dark) * 0.42;
  const bits = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      bits[y * width + x] = source.data[(y + top) * source.width + x + left] < threshold ? 1 : 0;
    }
  }
  const rowInk = new Array<number>(height).fill(0);
  const colInk = new Array<number>(width).fill(0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const on = bits[y * width + x];
      rowInk[y] += on;
      colInk[x] += on;
    }
  }
  const dropRows = new Set<number>();
  for (let y = 0; y < height; y += 1) {
    if (rowInk[y] < width * 0.82) continue;
    let end = y;
    while (end + 1 < height && rowInk[end + 1] >= width * 0.82) end += 1;
    const before = y === 0 ? 0 : rowInk[y - 1];
    const after = end === height - 1 ? 0 : rowInk[end + 1];
    if (end - y <= 1 && before < width * 0.45 && after < width * 0.45) {
      for (let row = y; row <= end; row += 1) dropRows.add(row);
    }
    y = end;
  }
  const dropCols = new Set<number>();
  for (let x = 0; x < width; x += 1) {
    if (x > width * 0.12 && x < width * 0.88) continue;
    if (colInk[x] < height * 0.82) continue;
    let end = x;
    while (end + 1 < width && colInk[end + 1] >= height * 0.82) end += 1;
    const before = x === 0 ? 0 : colInk[x - 1];
    const after = end === width - 1 ? 0 : colInk[end + 1];
    if (end - x <= 1 && before < height * 0.45 && after < height * 0.45) {
      for (let col = x; col <= end; col += 1) dropCols.add(col);
    }
    x = end;
  }
  if (dropRows.size || dropCols.size) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (dropRows.has(y) || dropCols.has(x)) bits[y * width + x] = 0;
      }
    }
  }
  return { bits, width, height };
}

function columnInk(bits: Uint8Array, width: number, height: number): number[] {
  const ink = new Array<number>(width).fill(0);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) ink[x] += bits[y * width + x];
  }
  return ink;
}

function runsOf(ink: number[], floor: number): number[][] {
  const groups: number[][] = [];
  let current: number[] = [];
  for (let x = 0; x < ink.length; x += 1) {
    if (ink[x] > floor) current.push(x);
    else if (current.length) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) groups.push(current);
  return groups;
}

function columnsOf(bits: Uint8Array, width: number, height: number, expected: number): number[][] {
  const ink = columnInk(bits, width, height);
  const peak = Math.max(...ink);
  if (peak < height * 0.2) return [];
  let groups = runsOf(ink, peak * 0.16).filter((group) => {
    const mass = group.reduce((sum, x) => sum + ink[x], 0);
    return mass > height * 0.7;
  });
  const massOf = (group: number[]) => group.reduce((sum, x) => sum + ink[x], 0);
  if (expected === 1) {
    groups = groups.sort((a, b) => massOf(b) - massOf(a)).slice(0, 1);
  }
  while (groups.length > expected) {
    let join = 0;
    let gap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < groups.length - 1; i += 1) {
      const space = groups[i + 1][0] - groups[i][groups[i].length - 1];
      if (space < gap) {
        gap = space;
        join = i;
      }
    }
    const span: number[] = [];
    for (let x = groups[join][0]; x <= groups[join + 1][groups[join + 1].length - 1]; x += 1) span.push(x);
    groups.splice(join, 2, span);
  }
  if (expected === 2 && groups.length === 1) {
    const group = groups[0];
    const from = group[Math.floor(group.length * 0.28)];
    const to = group[Math.floor(group.length * 0.72)];
    let valley = from;
    let lowest = Number.POSITIVE_INFINITY;
    for (let x = from; x <= to; x += 1) {
      if (ink[x] < lowest) {
        lowest = ink[x];
        valley = x;
      }
    }
    const left = group.filter((x) => x < valley);
    const right = group.filter((x) => x > valley);
    if (left.length > 1 && right.length > 1) groups = [left, right];
  }
  return groups.slice(0, expected);
}

function normalize(bits: Uint8Array, width: number, height: number, xs: number[]): Uint8Array | null {
  let minX = xs[0];
  let maxX = xs[xs.length - 1];
  let minY = height;
  let maxY = 0;
  for (const x of xs) {
    for (let y = 0; y < height; y += 1) {
      if (!bits[y * width + x]) continue;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxY <= minY || maxX <= minX) return null;
  const outW = 12;
  const outH = 18;
  const out = new Uint8Array(outW * outH);
  for (let y = 0; y < outH; y += 1) {
    const sy = minY + ((y + 0.5) * (maxY - minY + 1)) / outH;
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(sy)));
    for (let x = 0; x < outW; x += 1) {
      const sx = minX + ((x + 0.5) * (maxX - minX + 1)) / outW;
      const x0 = Math.max(0, Math.min(width - 1, Math.floor(sx)));
      out[y * outW + x] = bits[y0 * width + x0];
    }
  }
  return out;
}

const bank = digitTemplates.map((item) => {
  const bits = new Uint8Array(12 * 18);
  for (let i = 0; i < item.bits.length; i += 2) {
    const byte = Number.parseInt(item.bits.slice(i, i + 2), 16);
    const offset = (i / 2) * 8;
    for (let bit = 0; bit < 8 && offset + bit < bits.length; bit += 1) {
      bits[offset + bit] = (byte >> bit) & 1;
    }
  }
  return { digit: item.digit, bits };
});

function classify(bits: Uint8Array): { digit: number; confidence: number } {
  let bestDigit = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let secondScore = Number.POSITIVE_INFINITY;
  for (const item of bank) {
    let score = 0;
    for (let i = 0; i < bits.length; i += 1) if (bits[i] !== item.bits[i]) score += 1;
    if (score < bestScore) {
      if (item.digit !== bestDigit) secondScore = bestScore;
      bestScore = score;
      bestDigit = item.digit;
    } else if (item.digit !== bestDigit && score < secondScore) secondScore = score;
  }
  const confidence = Math.max(0, Math.min(1, (secondScore - bestScore) / 24));
  return { digit: bestDigit, confidence };
}

function glyphGroups(binary: { bits: Uint8Array; width: number; height: number }, expected: number): Uint8Array[] {
  const groups = columnsOf(binary.bits, binary.width, binary.height, expected).sort((a, b) => a[0] - b[0]);
  const glyphs: Uint8Array[] = [];
  for (const group of groups) {
    const glyph = normalize(binary.bits, binary.width, binary.height, group);
    if (glyph) glyphs.push(glyph);
  }
  return glyphs;
}

function readGlyphs(
  binary: { bits: Uint8Array; width: number; height: number },
  expected: number,
): { digit: number; confidence: number }[] {
  return glyphGroups(binary, expected).map((glyph) => classify(glyph));
}

export function readCellGray(source: GrayImage, col: number): DigitRead {
  const binary = cropBinary(source);
  if (!binary) return { number: null, confidence: 0 };
  const expected = col === 0 ? 1 : 2;
  const digits = readGlyphs(binary, expected);
  if (digits.length !== expected) return { number: null, confidence: 0.15 };
  const number = expected === 1 ? digits[0].digit : digits[0].digit * 10 + digits[1].digit;
  const confidence = Math.min(...digits.map((item) => item.confidence));
  if (number < 1 || number > 90) return { number: null, confidence: 0.2 };
  return { number, confidence };
}

export function readCellNumber(raster: Raster, corners: readonly Point[], col: number): DigitRead {
  const warped = warpGray(toGray(raster), corners, 72, 96);
  if (!warped) return { number: null, confidence: 0 };
  return readCellGray(warped.image, col);
}
