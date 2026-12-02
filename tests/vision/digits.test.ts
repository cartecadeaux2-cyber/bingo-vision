import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "jpeg-js";
import { describe, expect, it } from "vitest";
import { readCellNumber } from "../../src/ocr/digits";
import { detectSheet } from "../../src/vision/detect";
import type { Raster } from "../../src/vision/image";

const here = path.dirname(fileURLToPath(import.meta.url));

function loadJpeg(name: string): Raster {
  const raw = decode(fs.readFileSync(path.join(here, "fixtures", name)), { useTArray: true, formatAsRGBA: true });
  return { width: raw.width, height: raw.height, rgba: raw.data };
}

const papel = [
  [
    [null, 19, 26, null, null, 53, 61, null, 80],
    [null, null, 27, null, 44, 56, null, 73, 84],
    [6, null, null, 35, 48, null, 67, 77, null],
  ],
  [
    [1, null, 20, null, 42, null, null, 79, 81],
    [null, null, 25, 32, null, 55, 65, null, 86],
    [4, 18, null, 33, 43, null, 66, null, null],
  ],
  [
    [null, 12, null, 34, 41, null, 63, null, 88],
    [null, null, 29, 39, null, 50, null, 71, 89],
    [2, 14, null, null, 49, 58, null, 75, null],
  ],
];

const bingo = [
  [
    [null, null, 25, 36, null, 57, 60, null, 83],
    [null, 11, null, 39, 40, null, null, 72, 84],
    [1, 12, null, null, 47, null, 65, 74, null],
  ],
  [
    [9, 16, null, null, 42, null, 63, 70, null],
    [null, 18, null, 31, null, 52, null, 75, 86],
    [null, null, 22, 35, null, 53, 68, null, 89],
  ],
  [
    [null, null, 20, null, 48, 51, null, 76, 85],
    [2, null, 24, 32, null, 58, null, null, 87],
    [8, 14, null, 34, 49, null, 66, null, null],
  ],
];

function score(file: string, expected: Array<Array<Array<number | null>>>) {
  const raster = loadJpeg(file);
  const detection = detectSheet(raster, { maxWidth: 900 });
  const misses: string[] = [];
  let lowest = 1;
  expected.forEach((card, cardIndex) => {
    const found = detection.cards[cardIndex];
    card.forEach((row, rowIndex) => {
      row.forEach((number, col) => {
        if (!found) return;
        const cell = found.cells.find((item) => item.row === rowIndex && item.col === col && item.hasNumber);
        const reading = cell ? readCellNumber(raster, cell.corners, col) : { number: null, confidence: 0 };
        if (cell && reading.confidence < lowest) lowest = reading.confidence;
        if (number == null) {
          if (reading.number != null) misses.push(`${cardIndex + 1}:${rowIndex},${col} vide->${reading.number}`);
          return;
        }
        if (reading.number !== number) misses.push(`${cardIndex + 1}:${rowIndex},${col} ${number}->${reading.number}`);
      });
    });
  });
  return { misses, lowest };
}

const bingo2 = [
  [
    [null, 17, null, 38, 45, null, 64, 77, null],
    [null, 19, 21, null, null, 50, null, 79, 80],
    [7, null, 26, null, 46, 56, null, null, 88],
  ],
  [
    [3, null, 27, null, 41, null, 62, null, 81],
    [null, 10, null, 30, 44, null, 67, 71, null],
    [5, null, 28, null, null, 54, null, 78, 90],
  ],
  [
    [4, 13, null, 33, null, 55, 61, null, null],
    [6, null, 23, 37, null, null, 69, 73, null],
    [null, 15, 29, null, 43, 59, null, null, 82],
  ],
];

describe("lecture des numéros", () => {
  it("lit les numéros des feuilles réelles", () => {
    const first = score("papel-1.jpg", papel);
    const second = score("bingo-1.jpg", bingo);
    const third = score("bingo-2.jpg", bingo2);
    const misses = [...first.misses, ...second.misses, ...third.misses];
    expect(misses, `${misses.length} erreurs, confiance ${Math.min(first.lowest, second.lowest, third.lowest)}`).toEqual([]);
    expect(Math.min(first.lowest, second.lowest)).toBeGreaterThanOrEqual(0.65);
  });
});
