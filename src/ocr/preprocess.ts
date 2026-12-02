import type { Point } from "../types";
import { otsu, toGray, warpGray, type GrayImage, type Raster } from "../vision/image";

function pad(gray: GrayImage, padding: number): GrayImage {
  const width = gray.width + padding * 2;
  const height = gray.height + padding * 2;
  const data = new Uint8Array(width * height);
  data.fill(255);
  for (let y = 0; y < gray.height; y += 1) {
    for (let x = 0; x < gray.width; x += 1) data[(y + padding) * width + x + padding] = gray.data[y * gray.width + x];
  }
  return { width, height, data };
}

function binarize(gray: GrayImage): GrayImage {
  const threshold = otsu(gray.data);
  const data = new Uint8Array(gray.data.length);
  for (let i = 0; i < data.length; i += 1) data[i] = gray.data[i] < threshold ? 0 : 255;
  return { width: gray.width, height: gray.height, data };
}

export function cellCanvas(raster: Raster, corners: readonly Point[]): HTMLCanvasElement | null {
  const warped = warpGray(toGray(raster), corners, 160, 96);
  if (!warped) return null;
  const prepared = pad(binarize(warped.image), 18);
  const canvas = document.createElement("canvas");
  canvas.width = prepared.width * 2;
  canvas.height = prepared.height * 2;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const small = document.createElement("canvas");
  small.width = prepared.width;
  small.height = prepared.height;
  const smallContext = small.getContext("2d");
  if (!smallContext) return null;
  const image = smallContext.createImageData(prepared.width, prepared.height);
  for (let i = 0; i < prepared.data.length; i += 1) {
    const value = prepared.data[i];
    image.data[i * 4] = value;
    image.data[i * 4 + 1] = value;
    image.data[i * 4 + 2] = value;
    image.data[i * 4 + 3] = 255;
  }
  smallContext.putImageData(image, 0, 0);
  context.imageSmoothingEnabled = true;
  context.drawImage(small, 0, 0, canvas.width, canvas.height);
  return canvas;
}
