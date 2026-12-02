import type { GrayImage } from "./image";

export interface FittedGrid {
  xCuts: number[];
  yCuts: number[];
}

function smooth(values: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    let sum = 0;
    let count = 0;
    const start = Math.max(0, i - radius);
    const end = Math.min(values.length - 1, i + radius);
    for (let k = start; k <= end; k += 1) {
      sum += values[k];
      count += 1;
    }
    out[i] = sum / count;
  }
  return out;
}

function horizontalEnergy(gray: GrayImage, x0 = 1, x1 = gray.width - 2): Float32Array {
  const { width, height, data } = gray;
  const left = Math.max(1, Math.round(x0));
  const right = Math.min(width - 2, Math.round(x1));
  const energy = new Float32Array(height);
  for (let y = 2; y < height - 2; y += 1) {
    let sum = 0;
    let count = 0;
    const row = y * width;
    const up = (y - 2) * width;
    const down = (y + 2) * width;
    for (let x = left; x <= right; x += 2) {
      const ridge = (data[up + x] + data[down + x]) * 0.5 - data[row + x];
      if (ridge > 1.5) sum += ridge;
      count += 1;
    }
    energy[y] = count ? sum / count : 0;
  }
  return smooth(energy, 1);
}

function verticalEnergy(gray: GrayImage): Float32Array {
  const { width, height, data } = gray;
  const energy = new Float32Array(width);
  for (let x = 2; x < width - 2; x += 1) {
    let sum = 0;
    let count = 0;
    for (let y = 1; y < height - 1; y += 2) {
      const row = y * width;
      const ridge = (data[row + x - 2] + data[row + x + 2]) * 0.5 - data[row + x];
      if (ridge > 1.5) sum += ridge;
      count += 1;
    }
    energy[x] = count ? sum / count : 0;
  }
  return smooth(energy, 1);
}

interface Placement {
  start: number;
  pitch: number;
  score: number;
}

function lineScore(energy: Float32Array, start: number, pitch: number, lines: number): { score: number; weak: number } {
  let score = 0;
  let weak = Number.POSITIVE_INFINITY;
  for (let i = 0; i < lines; i += 1) {
    const value = energy[start + i * pitch] ?? 0;
    score += value;
    if (value < weak) weak = value;
  }
  return { score: weak * 5 + score * 0.15, weak };
}

function bestPlacements(energy: Float32Array, lines: number, minPitch: number, maxPitch: number, want: number): Placement[] {
  const span = lines - 1;
  const pitchStart = Math.max(4, minPitch);
  const pitchEnd = Math.max(pitchStart, maxPitch);
  const found: Placement[] = [];
  let strongest = 0;
  for (let pitch = pitchStart; pitch <= pitchEnd; pitch += 1) {
    const last = energy.length - 1 - span * pitch;
    if (last < 1) continue;
    for (let start = 1; start < last; start += 1) {
      const measured = lineScore(energy, start, pitch, lines);
      const previous = lineScore(energy, start - 1, pitch, lines).score;
      const next = lineScore(energy, start + 1, pitch, lines).score;
      if (measured.score < previous || measured.score < next) continue;
      if (measured.score > strongest) strongest = measured.score;
      found.push({ start, pitch, score: measured.score });
    }
  }
  const floor = strongest * 0.28;
  const ranked = found.filter((item) => item.score >= floor).sort((a, b) => b.score - a.score);
  const reference = ranked[0]?.pitch ?? 0;
  const similar = ranked.filter((item) => reference > 0 && Math.abs(item.pitch - reference) / reference <= 0.18);
  const chosen: Placement[] = [];
  for (const item of similar) {
    const above = item.start - item.pitch;
    const lifted =
      above >= 2 && (energy[above] ?? 0) > (energy[item.start + span * item.pitch] ?? 0) * 0.72
        ? { ...item, start: above }
        : item;
    if (chosen.some((other) => Math.abs(other.start - lifted.start) < Math.min(lifted.pitch, other.pitch) * span * 0.7)) continue;
    chosen.push(lifted);
    if (chosen.length === want) break;
  }
  return chosen.sort((a, b) => a.start - b.start);
}

function cellInk(gray: GrayImage, x0: number, y0: number, x1: number, y1: number): number {
  const left = Math.round(x0 + (x1 - x0) * 0.24);
  const right = Math.round(x1 - (x1 - x0) * 0.24);
  const top = Math.round(y0 + (y1 - y0) * 0.22);
  const bottom = Math.round(y1 - (y1 - y0) * 0.22);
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

function rowStrength(gray: GrayImage, xCuts: number[], y0: number, y1: number): number {
  let strong = 0;
  for (let col = 0; col < 9; col += 1) {
    if (cellInk(gray, xCuts[col], y0, xCuts[col + 1], y1) >= 0.045) strong += 1;
  }
  return strong;
}

function gridQuality(gray: GrayImage, xCuts: number[], start: number, pitch: number): number {
  let full = 0;
  let total = 0;
  for (let row = 0; row < 3; row += 1) {
    const strength = rowStrength(gray, xCuts, start + row * pitch, start + (row + 1) * pitch);
    if (strength >= 4 && strength <= 5) full += 1;
    total += strength;
  }
  return full * 10 + total;
}

function liftIfRowAbove(gray: GrayImage, row: Placement, xCuts: number[]): Placement {
  let best = row;
  let bestScore = gridQuality(gray, xCuts, row.start, row.pitch);
  for (const start of [row.start - row.pitch, row.start + row.pitch]) {
    if (start < 1 || start + 3 * row.pitch >= gray.height - 1) continue;
    const score = gridQuality(gray, xCuts, start, row.pitch);
    if (score > bestScore) {
      bestScore = score;
      best = { ...row, start };
    }
  }
  return best;
}

function cuts(start: number, pitch: number, lines: number): number[] {
  const values: number[] = [];
  for (let i = 0; i < lines; i += 1) values.push(Math.round(start + i * pitch));
  return values;
}

function fitAxis(energy: Float32Array, lines: number, minPitch: number, maxPitch: number, want: number): Placement[] {
  return bestPlacements(energy, lines, minPitch, maxPitch, want);
}

export function fitBingoGrids(gray: GrayImage, wantCards = gray.height > gray.width * 1.12 ? 3 : 1): FittedGrid[] {
  const vEnergy = verticalEnergy(gray);
  const xMin = Math.round(gray.width / 18);
  const xMax = Math.round(gray.width / 7);
  const columns = fitAxis(vEnergy, 10, xMin, xMax, 1)[0];
  if (!columns) return [];
  const xCuts = cuts(columns.start, columns.pitch, 10);
  const hEnergy = horizontalEnergy(gray, xCuts[0], xCuts[9]);
  const yMin = Math.max(8, Math.round(columns.pitch * 0.72));
  const yMax = Math.max(yMin + 1, Math.round(columns.pitch * 1.45));
  const rows = fitAxis(hEnergy, 4, yMin, yMax, wantCards);
  const lifted = rows.map((row) => liftIfRowAbove(gray, row, xCuts));
  return lifted
    .map((row) => ({ xCuts, yCuts: cuts(row.start, row.pitch, 4) }))
    .filter((grid) => grid.xCuts[9] - grid.xCuts[0] > 40 && grid.yCuts[3] - grid.yCuts[0] > 24);
}
