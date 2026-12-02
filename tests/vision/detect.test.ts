import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "jpeg-js";
import { describe, expect, it } from "vitest";
import { detectSheet } from "../../src/vision/detect";
import type { Raster } from "../../src/vision/image";

const here = path.dirname(fileURLToPath(import.meta.url));

function blank(width: number, height: number, value = 18): Raster {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = value;
    rgba[i * 4 + 1] = value;
    rgba[i * 4 + 2] = value;
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
}

function fill(raster: Raster, x0: number, y0: number, x1: number, y1: number, value: number) {
  const left = Math.max(0, x0);
  const top = Math.max(0, y0);
  const right = Math.min(raster.width, x1);
  const bottom = Math.min(raster.height, y1);
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const o = (y * raster.width + x) * 4;
      raster.rgba[o] = value;
      raster.rgba[o + 1] = value;
      raster.rgba[o + 2] = value;
    }
  }
}

function syntheticSheet(): { raster: Raster; masks: string[] } {
  const raster = blank(300, 820);
  fill(raster, 18, 18, 282, 800, 244);
  const masks: string[] = [];
  const origins = [48, 300, 552];
  const patterns = [
    ["011010011", "100110101", "001011110"],
    ["110101001", "001010110", "010110011"],
    ["001100111", "100001111", "011010101"],
  ];
  origins.forEach((origin, cardIndex) => {
    const rows = patterns[cardIndex];
    const x0 = 42;
    const cellW = 24;
    const cellH = 34;
    for (let col = 0; col <= 9; col += 1) fill(raster, x0 + col * cellW - 1, origin, x0 + col * cellW + 1, origin + 3 * cellH, 110);
    for (let row = 0; row <= 3; row += 1) fill(raster, x0, origin + row * cellH - 1, x0 + 9 * cellW, origin + row * cellH + 1, 110);
    let mask = "";
    rows.forEach((pattern, row) => {
      mask = row === 0 ? pattern : `${mask}/${pattern}`;
      for (let col = 0; col < 9; col += 1) {
        if (pattern[col] !== "1") continue;
        fill(
          raster,
          x0 + col * cellW + 9,
          origin + row * cellH + 13,
          x0 + col * cellW + cellW - 9,
          origin + row * cellH + cellH - 13,
          30,
        );
      }
    });
    masks.push(mask.replace(/0/g, ".").replace(/1/g, "X"));
  });
  return { raster, masks };
}

function loadJpeg(name: string): Raster {
  const file = path.join(here, "fixtures", name);
  const raw = decode(fs.readFileSync(file), { useTArray: true, formatAsRGBA: true });
  return { width: raw.width, height: raw.height, rgba: raw.data };
}

describe("détection de feuille", () => {
  it("retrouve trois grilles et les cases occupées sur une feuille synthétique", () => {
    const { raster, masks } = syntheticSheet();
    const detection = detectSheet(raster, { maxWidth: 800 });
    expect(detection.cards, JSON.stringify(detection.stats)).toHaveLength(3);
    detection.stats.signatures.forEach((signature, index) => {
      expect(signature, JSON.stringify(detection.stats)).toBe(masks[index]);
    });
  });

  it("retrouve les trois cartons réels et leurs cases", () => {
    const papel = detectSheet(loadJpeg("papel-1.jpg"), { maxWidth: 900 });
    expect(papel.stats.signatures, JSON.stringify(papel.stats)).toEqual([
      ".XX..XX.X/..X.XX.XX/X..XX.XX.",
      "X.X.X..XX/..XX.XX.X/XX.XX.X..",
      ".X.XX.X.X/..XX.X.XX/XX..XX.X.",
    ]);
    const faint = detectSheet(loadJpeg("bingo-1.jpg"), { maxWidth: 900 });
    expect(faint.stats.signatures, JSON.stringify(faint.stats)).toEqual([
      "..XX.XX.X/.X.XX..XX/XX..X.XX.",
      "XX..X.XX./.X.X.X.XX/..XX.XX.X",
      "..X.XX.XX/X.XX.X..X/XX.XX.X..",
    ]);
    for (const name of ["papel-2.jpg", "bingo-2.jpg"]) {
      const detection = detectSheet(loadJpeg(name), { maxWidth: 900 });
      expect(detection.cards, `${name} ${JSON.stringify(detection.stats.signatures)}`).toHaveLength(3);
    }
  });
});
