import type { Point } from "../types";
import { applyH, distance, orderQuad, quadCenter } from "./geometry";
import { clamp, otsu1d, percentile, resizeRaster, toGray, warpGray, type GrayImage, type Raster } from "./image";

export interface DetectedCell {
  row: number;
  col: number;
  hasNumber: boolean;
  occupancyScore: number;
  confidence: number;
  corners: [Point, Point, Point, Point];
}

export interface DetectedCard {
  corners: [Point, Point, Point, Point];
  cells: DetectedCell[];
  method: "lines" | "bands";
}

export interface Detection {
  cards: DetectedCard[];
  warnings: string[];
  stats: {
    width: number;
    height: number;
    papers: number;
    occupied: number[];
    methods: string[];
    signatures: string[];
  };
}

interface RawGrid {
  xCuts: number[];
  yCuts: number[];
  method: "lines" | "bands";
}

function coverageHorizontal(gray: GrayImage, y: number, ridgeMin: number): number {
  const { width, data } = gray;
  let hits = 0;
  let total = 0;
  const row = y * width;
  const up = (y - 2) * width;
  const down = (y + 2) * width;
  for (let x = 0; x < width; x += 2) {
    total += 1;
    const ridge = (data[up + x] + data[down + x]) * 0.5 - data[row + x];
    if (ridge > ridgeMin) hits += 1;
  }
  return total ? hits / total : 0;
}

function coverageVertical(gray: GrayImage, x: number, y0: number, y1: number, ridgeMin: number): number {
  const { width, data } = gray;
  let hits = 0;
  let total = 0;
  const start = Math.max(2, y0);
  const end = Math.min(gray.height - 2, y1);
  for (let y = start; y < end; y += 2) {
    total += 1;
    const left = data[y * width + (x - 2)];
    const right = data[y * width + (x + 2)];
    const ridge = (left + right) * 0.5 - data[y * width + x];
    if (ridge > ridgeMin) hits += 1;
  }
  return total ? hits / total : 0;
}

function peaksFromScores(scores: Float32Array, minGap: number, threshold: number): number[] {
  const found: number[] = [];
  for (let i = 2; i < scores.length - 2; i += 1) {
    const value = scores[i];
    if (value < threshold) continue;
    if (value < scores[i - 1] || value < scores[i + 1]) continue;
    if (found.length && i - found[found.length - 1] < minGap) {
      if (value > scores[found[found.length - 1]]) found[found.length - 1] = i;
      continue;
    }
    found.push(i);
  }
  return found;
}

function horizontalLines(gray: GrayImage, ridgeMin: number): number[] {
  const scores = new Float32Array(gray.height);
  for (let y = 2; y < gray.height - 2; y += 1) scores[y] = coverageHorizontal(gray, y, ridgeMin);
  const minGap = Math.max(4, Math.round(gray.height / 32));
  return peaksFromScores(scores, minGap, 0.28);
}

function verticalLines(gray: GrayImage, y0: number, y1: number, ridgeMin: number): number[] {
  const scores = new Float32Array(gray.width);
  for (let x = 2; x < gray.width - 2; x += 1) scores[x] = coverageVertical(gray, x, y0, y1, ridgeMin);
  const minGap = Math.max(3, Math.round(gray.width / 36));
  return peaksFromScores(scores, minGap, 0.3);
}

function regular(lines: number[], tolerance: number, minMean: number): boolean {
  if (lines.length < 2) return false;
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i += 1) gaps.push(lines[i] - lines[i - 1]);
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  if (mean < minMean) return false;
  const deviation = Math.max(...gaps.map((gap) => Math.abs(gap - mean))) / mean;
  return deviation < tolerance;
}

function equalCuts(start: number, end: number, parts: number): number[] {
  const cuts: number[] = [];
  for (let i = 0; i <= parts; i += 1) cuts.push(start + ((end - start) * i) / parts);
  return cuts;
}

function slidingQuartets(lines: number[], tolerance: number): number[][] {
  const cards: number[][] = [];
  let index = 0;
  while (index <= lines.length - 4) {
    const slice = lines.slice(index, index + 4);
    if (regular(slice, tolerance, 8)) {
      cards.push(slice);
      index += 4;
    } else {
      index += 1;
    }
  }
  return cards;
}

function gridFromCuts(xCuts: number[], yCuts: number[], method: RawGrid["method"]): RawGrid | null {
  if (xCuts.length !== 10 || yCuts.length !== 4) return null;
  if (xCuts[9] - xCuts[0] < 40 || yCuts[3] - yCuts[0] < 24) return null;
  return { xCuts, yCuts, method };
}

function verticalCuts(gray: GrayImage, y0: number, y1: number): number[] | null {
  let lines = verticalLines(gray, y0, y1, 8);
  if (lines.length < 2) lines = verticalLines(gray, y0, y1, 4);
  if (lines.length >= 10) {
    for (let i = 0; i <= lines.length - 10; i += 1) {
      const slice = lines.slice(i, i + 10);
      if (regular(slice, 0.32, 6)) return slice;
    }
  }
  if (lines.length >= 2 && lines[lines.length - 1] - lines[0] > gray.width * 0.45) {
    return equalCuts(lines[0], lines[lines.length - 1], 9);
  }
  const inset = gray.width * 0.05;
  return equalCuts(inset, gray.width - 1 - inset, 9);
}

function gridsFromLines(gray: GrayImage): RawGrid[] {
  let lines = horizontalLines(gray, 8);
  if (lines.length < 10) {
    const softer = horizontalLines(gray, 4);
    if (softer.length > lines.length) lines = softer;
  }
  const quartets = slidingQuartets(lines, 0.3);
  const grids: RawGrid[] = [];
  for (const yCuts of quartets) {
    const xCuts = verticalCuts(gray, yCuts[0], yCuts[3]);
    if (!xCuts) continue;
    const grid = gridFromCuts(xCuts, yCuts, "lines");
    if (grid) grids.push(grid);
  }
  return grids;
}

function singleGrid(gray: GrayImage): RawGrid | null {
  let lines = horizontalLines(gray, 6);
  if (lines.length < 3) lines = horizontalLines(gray, 3);
  if (lines.length === 0 || lines[0] > gray.height * 0.12) lines = [2, ...lines];
  if (lines[lines.length - 1] < gray.height * 0.88) lines = [...lines, gray.height - 3];
  let yCuts: number[] | null = null;
  for (let i = 0; i <= lines.length - 4; i += 1) {
    const slice = lines.slice(i, i + 4);
    if (regular(slice, 0.34, 6)) {
      yCuts = slice;
      break;
    }
  }
  if (!yCuts) yCuts = equalCuts(2, gray.height - 3, 3);
  const xCuts = verticalCuts(gray, yCuts[0], yCuts[3]);
  if (!xCuts) return null;
  return gridFromCuts(xCuts, yCuts, "lines");
}

function smoothProfile(values: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    let sum = 0;
    let count = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const index = i + k;
      if (index < 0 || index >= values.length) continue;
      sum += values[index];
      count += 1;
    }
    out[i] = sum / count;
  }
  return out;
}

function rowsFromPeaks(peaks: number[]): number[] | null {
  let rows = peaks;
  if (rows.length > 3) {
    let best: number[] | null = null;
    let bestDev = 1;
    for (let i = 0; i <= rows.length - 3; i += 1) {
      const slice = rows.slice(i, i + 3);
      const gapA = slice[1] - slice[0];
      const gapB = slice[2] - slice[1];
      const mean = (gapA + gapB) / 2;
      if (mean < 8) continue;
      const dev = Math.abs(gapA - gapB) / mean;
      if (dev < bestDev) {
        bestDev = dev;
        best = slice;
      }
    }
    if (!best || bestDev > 0.3) return null;
    rows = best;
  }
  if (rows.length !== 3) return null;
  const gapA = rows[1] - rows[0];
  const gapB = rows[2] - rows[1];
  const mean = (gapA + gapB) / 2;
  if (mean < 8 || Math.abs(gapA - gapB) / mean > 0.3) return null;
  const mid1 = (rows[0] + rows[1]) / 2;
  const mid2 = (rows[1] + rows[2]) / 2;
  return [rows[0] - (mid1 - rows[0]), mid1, mid2, rows[2] + (rows[2] - mid2)];
}

function sharedColumns(gray: GrayImage): number[] {
  const lines = verticalLines(gray, Math.round(gray.height * 0.08), Math.round(gray.height * 0.92), 4);
  if (lines.length >= 2 && lines[lines.length - 1] - lines[0] > gray.width * 0.5) {
    return equalCuts(lines[0], lines[lines.length - 1], 9);
  }
  return equalCuts(gray.width * 0.04, gray.width * 0.96, 9);
}

function gridsFromInk(gray: GrayImage): RawGrid[] {
  const profile = new Float32Array(gray.height);
  for (let y = 0; y < gray.height; y += 1) {
    let dark = 0;
    for (let x = 0; x < gray.width; x += 2) {
      if (gray.data[y * gray.width + x] < 155) dark += 1;
    }
    profile[y] = dark;
  }
  const smoothed = smoothProfile(profile, 2);
  let max = 0;
  for (const value of smoothed) if (value > max) max = value;
  if (max < 3) return [];
  const minGap = Math.max(8, Math.round(gray.height / 16));
  const peaks = peaksFromScores(smoothed, minGap, max * 0.55);
  if (peaks.length < 3) return [];
  const gaps: number[] = [];
  for (let i = 1; i < peaks.length; i += 1) gaps.push(peaks[i] - peaks[i - 1]);
  const ordered = [...gaps].sort((a, b) => a - b);
  const typical = ordered[Math.floor(ordered.length * 0.4)] || minGap;
  const groups: number[][] = [[peaks[0]]];
  for (let i = 1; i < peaks.length; i += 1) {
    if (peaks[i] - peaks[i - 1] > typical * 1.7) groups.push([peaks[i]]);
    else groups[groups.length - 1].push(peaks[i]);
  }
  const columns = sharedColumns(gray);
  const grids: RawGrid[] = [];
  for (const group of groups) {
    const yCuts = rowsFromPeaks(group);
    if (!yCuts) continue;
    const grid = gridFromCuts(columns, yCuts, "lines");
    if (grid) grids.push(grid);
  }
  return grids;
}

function gridsFromBands(gray: GrayImage): RawGrid[] {
  const insetX = gray.width * 0.06;
  const top = gray.height * 0.04;
  const gap = gray.height * 0.035;
  const bandH = (gray.height - top * 2 - gap * 2) / 3;
  const grids: RawGrid[] = [];
  for (let i = 0; i < 3; i += 1) {
    const y0 = top + i * (bandH + gap);
    const y1 = y0 + bandH * 0.86;
    const grid = gridFromCuts(equalCuts(insetX, gray.width - insetX, 9), equalCuts(y0, y1, 3), "bands");
    if (grid) grids.push(grid);
  }
  return grids;
}

function cellScore(gray: GrayImage, x0: number, y0: number, x1: number, y1: number): number {
  const width = x1 - x0;
  const height = y1 - y0;
  const left = Math.round(x0 + width * 0.2);
  const right = Math.round(x1 - width * 0.2);
  const top = Math.round(y0 + height * 0.18);
  const bottom = Math.round(y1 - height * 0.18);
  if (right <= left || bottom <= top) return 0;
  let sum = 0;
  let sumSq = 0;
  let dark = 0;
  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const value = gray.data[y * gray.width + x] ?? 255;
      sum += value;
      sumSq += value * value;
      if (value < 150) dark += 1;
      count += 1;
    }
  }
  if (!count) return 0;
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  const std = Math.sqrt(variance);
  return clamp(dark / count * 0.75 + clamp(std / 48, 0, 1) * 0.25, 0, 1);
}

function classify(scores: number[]): { hasNumber: boolean; confidence: number }[] {
  const max = Math.max(...scores, 0);
  if (max < 0.1) return scores.map(() => ({ hasNumber: false, confidence: 0.2 }));
  const ranked = scores.map((score, index) => ({ score, index })).sort((a, b) => b.score - a.score);
  let bestGap = 0;
  let splitAt = -1;
  for (let keep = 8; keep <= 18 && keep < ranked.length; keep += 1) {
    const gap = ranked[keep - 1].score - ranked[keep].score;
    if (gap > bestGap) {
      bestGap = gap;
      splitAt = keep;
    }
  }
  const threshold =
    bestGap >= 0.04 && splitAt > 0
      ? (ranked[splitAt - 1].score + ranked[splitAt].score) / 2
      : otsu1d(scores);
  return scores.map((score) => ({
    hasNumber: score >= threshold,
    confidence: clamp(Math.abs(score - threshold) / 0.12, 0, 1),
  }));
}

function softenCrowded(cells: DetectedCell[]) {
  for (let row = 0; row < 3; row += 1) {
    const occupied = cells
      .filter((cell) => cell.row === row && cell.hasNumber)
      .sort((a, b) => a.occupancyScore - b.occupancyScore);
    if (occupied.length <= 5) continue;
    for (let i = 0; i < occupied.length - 5; i += 1) {
      occupied[i].confidence = Math.min(occupied[i].confidence, 0.3);
    }
  }
}

function buildCard(
  gray: GrayImage,
  grid: RawGrid,
  mapPoint: (point: Point) => Point,
): DetectedCard {
  const scores: number[] = [];
  const rects: { row: number; col: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const x0 = grid.xCuts[col];
      const x1 = grid.xCuts[col + 1];
      const y0 = grid.yCuts[row];
      const y1 = grid.yCuts[row + 1];
      rects.push({ row, col, x0, y0, x1, y1 });
      scores.push(cellScore(gray, x0, y0, x1, y1));
    }
  }
  const labels = classify(scores);
  const cells: DetectedCell[] = rects.map((rect, index) => ({
    row: rect.row,
    col: rect.col,
    hasNumber: labels[index].hasNumber,
    occupancyScore: scores[index],
    confidence: labels[index].confidence,
    corners: [
      mapPoint({ x: rect.x0, y: rect.y0 }),
      mapPoint({ x: rect.x1, y: rect.y0 }),
      mapPoint({ x: rect.x1, y: rect.y1 }),
      mapPoint({ x: rect.x0, y: rect.y1 }),
    ],
  }));
  softenCrowded(cells);
  const corners: [Point, Point, Point, Point] = [
    mapPoint({ x: grid.xCuts[0], y: grid.yCuts[0] }),
    mapPoint({ x: grid.xCuts[9], y: grid.yCuts[0] }),
    mapPoint({ x: grid.xCuts[9], y: grid.yCuts[3] }),
    mapPoint({ x: grid.xCuts[0], y: grid.yCuts[3] }),
  ];
  return { corners, cells, method: grid.method };
}

function signature(card: DetectedCard): string {
  return [0, 1, 2]
    .map((row) =>
      card.cells
        .filter((cell) => cell.row === row)
        .sort((a, b) => a.col - b.col)
        .map((cell) => (cell.hasNumber ? "X" : "."))
        .join(""),
    )
    .join("/");
}

function findPaperQuads(gray: GrayImage): Point[][] {
  const { width, height, data } = gray;
  const borderSamples: number[] = [];
  const step = Math.max(1, Math.floor(width / 40));
  for (let x = 0; x < width; x += step) {
    borderSamples.push(data[x], data[(height - 1) * width + x]);
  }
  for (let y = 0; y < height; y += step) {
    borderSamples.push(data[y * width], data[y * width + width - 1]);
  }
  const border = percentile(new Uint8Array(borderSamples), 0.5);
  const bright = percentile(data, 0.9);
  if (bright - border < 35) {
    return [[
      { x: 1, y: 1 },
      { x: width - 2, y: 1 },
      { x: width - 2, y: height - 2 },
      { x: 1, y: height - 2 },
    ]];
  }
  const threshold = border + (bright - border) * 0.42;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i += 1) mask[i] = data[i] >= threshold ? 1 : 0;
  const seen = new Uint8Array(width * height);
  const qx = new Int32Array(width * height);
  const qy = new Int32Array(width * height);
  const papers: { area: number; corners: Point[] }[] = [];
  const minArea = width * height * 0.035;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const start = y * width + x;
      if (!mask[start] || seen[start]) continue;
      let head = 0;
      let tail = 0;
      qx[tail] = x;
      qy[tail] = y;
      tail += 1;
      seen[start] = 1;
      let area = 0;
      let tl = { x, y };
      let tr = { x, y };
      let br = { x, y };
      let bl = { x, y };
      let tlSum = x + y;
      let brSum = x + y;
      let trDiff = x - y;
      let blDiff = x - y;
      const visit = (nx: number, ny: number, cursor: number) => {
        const ni = ny * width + nx;
        if (!mask[ni] || seen[ni]) return cursor;
        seen[ni] = 1;
        qx[cursor] = nx;
        qy[cursor] = ny;
        return cursor + 1;
      };
      while (head < tail) {
        const cx = qx[head];
        const cy = qy[head];
        head += 1;
        area += 1;
        const sum = cx + cy;
        const diff = cx - cy;
        if (sum < tlSum) {
          tlSum = sum;
          tl = { x: cx, y: cy };
        }
        if (sum > brSum) {
          brSum = sum;
          br = { x: cx, y: cy };
        }
        if (diff > trDiff) {
          trDiff = diff;
          tr = { x: cx, y: cy };
        }
        if (diff < blDiff) {
          blDiff = diff;
          bl = { x: cx, y: cy };
        }
        if (cx > 0) tail = visit(cx - 1, cy, tail);
        if (cx + 1 < width) tail = visit(cx + 1, cy, tail);
        if (cy > 0) tail = visit(cx, cy - 1, tail);
        if (cy + 1 < height) tail = visit(cx, cy + 1, tail);
      }
      if (area >= minArea) papers.push({ area, corners: orderQuad([tl, tr, br, bl]) });
    }
  }
  papers.sort((a, b) => b.area - a.area);
  if (papers.length === 0) {
    return [[
      { x: 1, y: 1 },
      { x: width - 2, y: 1 },
      { x: width - 2, y: height - 2 },
      { x: 1, y: height - 2 },
    ]];
  }
  return papers.slice(0, 4).map((paper) => paper.corners);
}

function dropOddSizes(cards: DetectedCard[]): DetectedCard[] {
  if (cards.length < 2) return cards;
  const heights = cards.map((card) => distance(card.corners[0], card.corners[3]));
  const sorted = [...heights].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return cards.filter((_, index) => heights[index] > median * 0.62);
}

function readPaper(gray: GrayImage, quad: Point[], scaleBack: number): DetectedCard[] {
  const ordered = orderQuad(quad);
  const localW = clamp(Math.round(Math.max(distance(ordered[0], ordered[1]), distance(ordered[3], ordered[2]))), 160, 920);
  const localH = clamp(Math.round(Math.max(distance(ordered[0], ordered[3]), distance(ordered[1], ordered[2]))), 160, 1400);
  const warped = warpGray(gray, ordered, localW, localH);
  if (!warped) return [];
  const mapPoint = (point: Point) => {
    const source = applyH(warped.destToSrc, point.x, point.y);
    return { x: source.x * scaleBack, y: source.y * scaleBack };
  };
  if (localH < localW * 1.15) {
    const grid = singleGrid(warped.image);
    return grid ? [buildCard(warped.image, grid, mapPoint)] : [];
  }
  const ink = gridsFromInk(warped.image);
  const lined = gridsFromLines(warped.image);
  let grids = lined.length >= 3 || ink.length <= lined.length ? lined : ink;
  let cards = dropOddSizes(grids.map((grid) => buildCard(warped.image, grid, mapPoint)));
  if (cards.length === 0) {
    grids = gridsFromBands(warped.image);
    cards = grids.map((grid) => buildCard(warped.image, grid, mapPoint));
  }
  cards.sort((a, b) => quadCenter(a.corners).y - quadCenter(b.corners).y);
  return cards;
}

export function detectSheet(raster: Raster, options?: { maxWidth?: number }): Detection {
  const maxWidth = options?.maxWidth ?? 1000;
  let work = raster;
  let scaleBack = 1;
  if (raster.width > maxWidth) {
    const width = maxWidth;
    const height = Math.max(1, Math.round(raster.height * (maxWidth / raster.width)));
    work = resizeRaster(raster, width, height);
    scaleBack = raster.width / width;
  }
  const gray = toGray(work);
  const ranked = findPaperQuads(gray);
  const areas = ranked.map((quad) => {
    const ordered = orderQuad(quad);
    return Math.max(distance(ordered[0], ordered[1]), 1) * Math.max(distance(ordered[0], ordered[3]), 1);
  });
  const biggest = Math.max(...areas, 1);
  const papers = ranked.filter((_, index) => areas[index] >= biggest * 0.28);
  const cards = papers.flatMap((quad) => readPaper(gray, quad, scaleBack)).slice(0, 12);
  for (const card of cards) card.corners = orderQuad(card.corners);
  cards.sort((a, b) => quadCenter(a.corners).y - quadCenter(b.corners).y || quadCenter(a.corners).x - quadCenter(b.corners).x);
  const plausible = cards.filter((card) => {
    const counts = [0, 1, 2].map((row) => card.cells.filter((cell) => cell.row === row && cell.hasNumber).length);
    const total = counts.reduce((sum, count) => sum + count, 0);
    return total >= 10 && total <= 18 && counts.every((count) => count >= 2 && count <= 6);
  });
  if (plausible.length > 0) cards.splice(0, cards.length, ...plausible);
  const warnings: string[] = [];
  if (cards.length === 0) warnings.push("Aucun carton détecté");
  else if (cards.length !== 3) warnings.push(`${cards.length} carton(s) détecté(s)`);
  const occupied = cards.map((card) => card.cells.filter((cell) => cell.hasNumber).length);
  if (occupied.some((count) => count < 8 || count > 20)) warnings.push("Occupation des cases incertaine");
  return {
    cards,
    warnings,
    stats: {
      width: raster.width,
      height: raster.height,
      papers: papers.length,
      occupied,
      methods: cards.map((card) => card.method),
      signatures: cards.map(signature),
    },
  };
}

export function analyseCard(raster: Raster, corners: readonly Point[]): DetectedCard | null {
  const ordered = orderQuad([...corners]);
  const width = clamp(Math.round(Math.max(distance(ordered[0], ordered[1]), distance(ordered[3], ordered[2]))), 180, 900);
  const height = clamp(Math.round(Math.max(distance(ordered[0], ordered[3]), distance(ordered[1], ordered[2]))), 80, 500);
  const gray = toGray(raster);
  const warped = warpGray(gray, ordered, width, height);
  if (!warped) return null;
  const mapPoint = (point: Point) => applyH(warped.destToSrc, point.x, point.y);
  const yLines = horizontalLines(warped.image, 6);
  const withY = [...yLines];
  if (withY.length === 0 || withY[0] > height * 0.08) withY.unshift(2);
  if (withY[withY.length - 1] < height * 0.9) withY.push(height - 3);
  let yCuts: number[] | null = null;
  for (let i = 0; i <= withY.length - 4; i += 1) {
    const slice = withY.slice(i, i + 4);
    if (regular(slice, 0.25, 8)) {
      yCuts = slice;
      break;
    }
  }
  if (!yCuts) yCuts = equalCuts(2, height - 3, 3);
  const xCuts = verticalCuts(warped.image, yCuts[0], yCuts[3]);
  if (!xCuts) return null;
  const grid = gridFromCuts(xCuts, yCuts, "lines");
  if (!grid) return null;
  return buildCard(warped.image, grid, mapPoint);
}

export function fallbackQuads(width: number, height: number): [Point, Point, Point, Point][] {
  const x0 = width * 0.08;
  const x1 = width * 0.92;
  const tops = [0.05, 0.36, 0.67];
  return tops.map((top) => [
    { x: x0, y: height * top },
    { x: x1, y: height * top },
    { x: x1, y: height * (top + 0.26) },
    { x: x0, y: height * (top + 0.26) },
  ]);
}
