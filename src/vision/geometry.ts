import type { Point } from "../types";

export function distance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function orderQuad(points: Point[]): [Point, Point, Point, Point] {
  const cy = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const top = points.filter((point) => point.y <= cy);
  const bottom = points.filter((point) => point.y > cy);
  const poolTop = top.length >= 2 ? top : points;
  const poolBottom = bottom.length >= 2 ? bottom : points;
  const tl = poolTop.reduce((best, point) => (point.x < best.x ? point : best));
  const tr = poolTop.reduce((best, point) => (point.x > best.x ? point : best));
  const bl = poolBottom.reduce((best, point) => (point.x < best.x ? point : best));
  const br = poolBottom.reduce((best, point) => (point.x > best.x ? point : best));
  return [tl, tr, br, bl];
}

function solveLinear(matrix: number[][], vector: number[]): number[] | null {
  const size = vector.length;
  const rows = matrix.map((row, index) => [...row, vector[index]]);
  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) {
      if (Math.abs(rows[row][col]) > Math.abs(rows[pivot][col])) pivot = row;
    }
    if (Math.abs(rows[pivot][col]) < 1e-10) return null;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    const div = rows[col][col];
    for (let c = col; c <= size; c += 1) rows[col][c] /= div;
    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = rows[row][col];
      for (let c = col; c <= size; c += 1) rows[row][c] -= factor * rows[col][c];
    }
  }
  return rows.map((row) => row[size]);
}

/** Homographie qui envoie les pixels de destination vers l'image source. */
export function homographyDestToSrc(dst: Point[], src: Point[]): number[] | null {
  const ds = Math.max(1, ...dst.flatMap((point) => [Math.abs(point.x), Math.abs(point.y)]));
  const ss = Math.max(1, ...src.flatMap((point) => [Math.abs(point.x), Math.abs(point.y)]));
  const matrix: number[][] = [];
  const vector: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    const x = dst[i].x / ds;
    const y = dst[i].y / ds;
    const u = src[i].x / ss;
    const v = src[i].y / ss;
    matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    vector.push(u);
    matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    vector.push(v);
  }
  const solved = solveLinear(matrix, vector);
  if (!solved) return null;
  const h = [...solved, 1];
  return [
    (ss / ds) * h[0],
    (ss / ds) * h[1],
    ss * h[2],
    (ss / ds) * h[3],
    (ss / ds) * h[4],
    ss * h[5],
    h[6] / ds,
    h[7] / ds,
    1,
  ];
}

export function applyH(homography: number[], x: number, y: number): Point {
  const w = homography[6] * x + homography[7] * y + homography[8];
  if (Math.abs(w) < 1e-8) return { x: 0, y: 0 };
  return {
    x: (homography[0] * x + homography[1] * y + homography[2]) / w,
    y: (homography[3] * x + homography[4] * y + homography[5]) / w,
  };
}

export function quadCenter(corners: readonly Point[]): Point {
  return {
    x: (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4,
    y: (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4,
  };
}

export function bboxOf(corners: readonly Point[]): { x: number; y: number; w: number; h: number } {
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
}

export function bboxIou(a: readonly Point[], b: readonly Point[]): number {
  const ba = bboxOf(a);
  const bb = bboxOf(b);
  const x1 = Math.max(ba.x, bb.x);
  const y1 = Math.max(ba.y, bb.y);
  const x2 = Math.min(ba.x + ba.w, bb.x + bb.w);
  const y2 = Math.min(ba.y + ba.h, bb.y + bb.h);
  const iw = Math.max(0, x2 - x1);
  const ih = Math.max(0, y2 - y1);
  const inter = iw * ih;
  const union = ba.w * ba.h + bb.w * bb.h - inter;
  return union <= 0 ? 0 : inter / union;
}
