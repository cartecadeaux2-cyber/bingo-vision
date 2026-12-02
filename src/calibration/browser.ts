import type { Point } from "../types";
import { warpRaster, type Raster } from "../vision/image";

export function loadRaster(url: string): Promise<Raster> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("canvas"));
        return;
      }
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      resolve({ width: canvas.width, height: canvas.height, rgba: data.data });
    };
    image.onerror = () => reject(new Error("image"));
    image.src = url;
  });
}

export function rasterToJpeg(raster: Raster, quality = 0.8): string {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  const image = context.createImageData(raster.width, raster.height);
  image.data.set(raster.rgba);
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/jpeg", quality);
}

export function compressDataUrl(
  dataUrl: string,
  maxSide = 1400,
  quality = 0.72,
): Promise<{ url: string; raster: Raster }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("canvas"));
        return;
      }
      context.drawImage(image, 0, 0, width, height);
      const data = context.getImageData(0, 0, width, height);
      resolve({
        url: canvas.toDataURL("image/jpeg", quality),
        raster: { width, height, rgba: data.data },
      });
    };
    image.onerror = () => reject(new Error("image"));
    image.src = dataUrl;
  });
}

export function cardPreview(raster: Raster, corners: readonly Point[]): string {
  const warped = warpRaster(raster, corners, 480, 170);
  return warped ? rasterToJpeg(warped, 0.74) : "";
}
