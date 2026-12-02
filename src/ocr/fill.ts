import type { Point, StoredCell } from "../types";
import type { Raster } from "../vision/image";
import { assessOcr } from "./assess";
import { readCellNumber } from "./digits";

export function readStoredCell(
  raster: Raster,
  corners: readonly Point[],
  row: number,
  col: number,
  hasNumber: boolean,
  occupancy: number,
): StoredCell {
  if (!hasNumber) {
    return { row, col, number: null, hasNumber: false, confidence: occupancy, status: "empty" };
  }
  const reading = readCellNumber(raster, corners, col);
  const assessment = assessOcr(col, reading.number == null ? "" : String(reading.number), Math.round(reading.confidence * 100));
  return {
    row,
    col,
    number: assessment.number,
    hasNumber: true,
    confidence: Math.max(occupancy, reading.confidence),
    status: assessment.status === "ok" ? "ok" : "check",
  };
}
