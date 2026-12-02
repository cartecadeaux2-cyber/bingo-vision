export type Phase = 1 | 2 | 3;

export interface EngineCell {
  row: number;
  col: number;
  number: number | null;
  hasNumber: boolean;
  marked: boolean;
}

export interface LineStatus {
  row: number;
  total: number;
  marked: number;
  remaining: number;
  complete: boolean;
}

export interface ObjectiveStatus {
  phase: Phase;
  linesCompleted: number;
  remainingForObjective: number;
  isOneAway: boolean;
  hasWon: boolean;
  lines: LineStatus[];
  markedCount: number;
  numberedCount: number;
}

export function lineStatus(cells: readonly EngineCell[], row: number): LineStatus {
  let total = 0;
  let marked = 0;
  for (const cell of cells) {
    if (cell.row !== row || !cell.hasNumber) continue;
    total += 1;
    if (cell.marked) marked += 1;
  }
  const remaining = total - marked;
  return {
    row,
    total,
    marked,
    remaining,
    complete: total > 0 && remaining === 0,
  };
}

export function evaluateCard(cells: readonly EngineCell[], phase: Phase): ObjectiveStatus {
  const lines = [0, 1, 2].map((row) => lineStatus(cells, row));
  const linesCompleted = lines.filter((line) => line.complete).length;
  let numberedCount = 0;
  let markedCount = 0;
  for (const cell of cells) {
    if (!cell.hasNumber) continue;
    numberedCount += 1;
    if (cell.marked) markedCount += 1;
  }

  const empty: ObjectiveStatus = {
    phase,
    linesCompleted,
    remainingForObjective: -1,
    isOneAway: false,
    hasWon: false,
    lines,
    markedCount,
    numberedCount,
  };
  if (numberedCount === 0) return empty;

  let remainingForObjective = -1;
  if (phase === 3) {
    remainingForObjective = numberedCount - markedCount;
  } else {
    const target = phase;
    if (linesCompleted >= target) {
      remainingForObjective = 0;
    } else {
      const linesNeeded = target - linesCompleted;
      const incomplete = lines
        .filter((line) => line.total > 0 && !line.complete)
        .sort((a, b) => a.remaining - b.remaining || a.row - b.row);
      if (incomplete.length >= linesNeeded) {
        remainingForObjective = 0;
        for (let i = 0; i < linesNeeded; i += 1) remainingForObjective += incomplete[i].remaining;
      }
    }
  }

  return {
    phase,
    linesCompleted,
    remainingForObjective,
    isOneAway: remainingForObjective === 1,
    hasWon: remainingForObjective === 0,
    lines,
    markedCount,
    numberedCount,
  };
}

export function phaseLabel(phase: Phase): string {
  if (phase === 1) return "Une ligne";
  if (phase === 2) return "Deux lignes";
  return "Carton plein";
}
