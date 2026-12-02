import type { Point } from "../types";
import { applyH, distance, orderQuad, quadCenter } from "./geometry";
import { fitBingoGrids } from "./gridfit";
import { clamp, percentile, resizeRaster, toGray, warpGray, type GrayImage, type Raster } from "./image";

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

function equalCuts(start: number, end: number, parts: number): number[] {
  const cuts: number[] = [];
  for (let i = 0; i <= parts; i += 1) cuts.push(start + ((end - start) * i) / parts);
  return cuts;
}

function gridFromCuts(xCuts: number[], yCuts: number[], method: RawGrid["method"]): RawGrid | null {
  if (xCuts.length !== 10 || yCuts.length !== 4) return null;
  if (xCuts[9] - xCuts[0] < 40 || yCuts[3] - yCuts[0] < 24) return null;
  return { xCuts, yCuts, method };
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
  const left = Math.round(x0 + width * 0.24);
  const right = Math.round(x1 - width * 0.24);
  const top = Math.round(y0 + height * 0.22);
  const bottom = Math.round(y1 - height * 0.22);
  if (right <= left + 2 || bottom <= top + 2) return 0;
  const values: number[] = [];
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) values.push(gray.data[y * gray.width + x] ?? 255);
  }
  if (values.length < 8) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  const paper = ordered[Math.floor(ordered.length * 0.72)];
  const inkLevel = paper - 14;
  let ink = 0;
  for (const value of values) if (value < inkLevel) ink += 1;
  return ink / values.length;
}

function labelGrid(scores: number[]): { hasNumber: boolean; confidence: number }[] {
  const labels = scores.map(() => ({ hasNumber: false, confidence: 0.25 }));
  for (let row = 0; row < 3; row += 1) {
    const ranked = scores
      .slice(row * 9, row * 9 + 9)
      .map((score, index) => ({ score, index }))
      .sort((a, b) => b.score - a.score);
    let split = ranked.findIndex((item) => item.score < 0.045);
    if (split < 0) split = 5;
    split = Math.min(5, split);
    if (split < 4) continue;
    const next = ranked[split]?.score ?? 0;
    const gap = ranked[split - 1].score - next;
    if (gap < 0.012) continue;
    const confidence = clamp(0.55 + gap * 4, 0, 1);
    for (let keep = 0; keep < split; keep += 1) {
      labels[row * 9 + ranked[keep].index] = { hasNumber: true, confidence };
    }
  }
  return labels;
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
  const labels = labelGrid(scores);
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
  const minArea = width * height * 0.012;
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
  const fitted = fitBingoGrids(warped.image);
  let grids = fitted
    .map((grid) => gridFromCuts(grid.xCuts, grid.yCuts, "lines"))
    .filter((grid): grid is RawGrid => grid != null);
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
    return total >= 12 && total <= 15 && counts.every((count) => count >= 4 && count <= 5);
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
  const fitted = fitBingoGrids(warped.image, 1)[0];
  if (!fitted) return null;
  const grid = gridFromCuts(fitted.xCuts, fitted.yCuts, "lines");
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
