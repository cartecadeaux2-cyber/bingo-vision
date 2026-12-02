import type { Point } from "../types";
import { applyH } from "./geometry";
import { isCopper, toGray, warpGray, type Raster } from "./image";

export function sampleCell(
  raster: Raster,
  corners: readonly Point[],
  size = 32,
): { gray: Uint8Array; copper: number } | null {
  const warped = warpGray(toGray(raster), corners, size, size);
  if (!warped) return null;
  let hits = 0;
  let count = 0;
  for (let y = 3; y < size; y += 5) {
    for (let x = 3; x < size; x += 5) {
      const point = applyH(warped.destToSrc, x, y);
      const ix = Math.round(point.x);
      const iy = Math.round(point.y);
      if (ix < 0 || iy < 0 || ix >= raster.width || iy >= raster.height) continue;
      const offset = (iy * raster.width + ix) * 4;
      count += 1;
      if (isCopper(raster.rgba[offset], raster.rgba[offset + 1], raster.rgba[offset + 2])) hits += 1;
    }
  }
  return { gray: warped.image.data, copper: count ? hits / count : 0 };
}
