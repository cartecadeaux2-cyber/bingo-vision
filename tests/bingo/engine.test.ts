import { describe, expect, it } from "vitest";
import { evaluateCard, type EngineCell } from "../../src/bingo/engine";

const LAYOUT: (number | null)[][] = [
  [null, 12, 23, null, 45, 56, null, 78, null],
  [3, null, 25, 34, null, null, 67, 70, null],
  [8, 16, null, 39, 41, null, 62, null, null],
];

function cells(marked: number[] = []): EngineCell[] {
  const set = new Set(marked);
  const out: EngineCell[] = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const number = LAYOUT[row][col];
      out.push({
        row,
        col,
        number,
        hasNumber: number != null,
        marked: number != null && set.has(number),
      });
    }
  }
  return out;
}

const row0 = [12, 23, 45, 56, 78];
const row1 = [3, 25, 34, 67, 70];
const row2 = [8, 16, 39, 41, 62];

describe("moteur bingo", () => {
  it("ne gagne pas et n'est pas à une case sans marque", () => {
    const status = evaluateCard(cells(), 1);
    expect(status.linesCompleted).toBe(0);
    expect(status.remainingForObjective).toBe(5);
    expect(status.isOneAway).toBe(false);
    expect(status.hasWon).toBe(false);
  });

  it("phase 1 : remaining 2, 1 puis 0", () => {
    expect(evaluateCard(cells(row0.slice(0, 3)), 1).remainingForObjective).toBe(2);
    const one = evaluateCard(cells(row0.slice(0, 4)), 1);
    expect(one.remainingForObjective).toBe(1);
    expect(one.isOneAway).toBe(true);
    expect(one.hasWon).toBe(false);
    const won = evaluateCard(cells(row0), 1);
    expect(won.remainingForObjective).toBe(0);
    expect(won.hasWon).toBe(true);
    expect(won.linesCompleted).toBe(1);
  });

  it("phase 1 reste gagnée si une deuxième ligne est déjà pleine", () => {
    const status = evaluateCard(cells([...row0, ...row1]), 1);
    expect(status.linesCompleted).toBe(2);
    expect(status.hasWon).toBe(true);
  });

  it("phase 2 ignore une seule ligne et détecte la dernière case utile", () => {
    const oneLine = evaluateCard(cells(row0), 2);
    expect(oneLine.hasWon).toBe(false);
    expect(oneLine.isOneAway).toBe(false);
    const almost = evaluateCard(cells([...row0, ...row1.slice(0, 4), row2[0]]), 2);
    expect(almost.lines.map((line) => line.remaining)).toEqual([0, 1, 4]);
    expect(almost.remainingForObjective).toBe(1);
    expect(almost.isOneAway).toBe(true);
    const won = evaluateCard(cells([...row0, ...row1]), 2);
    expect(won.hasWon).toBe(true);
    expect(won.linesCompleted).toBe(2);
  });

  it("une ligne presque pleine ne suffit pas pour « plus qu'un » en phase 2", () => {
    const status = evaluateCard(cells(row0.slice(0, 4)), 2);
    expect(status.remainingForObjective).toBeGreaterThan(1);
    expect(status.isOneAway).toBe(false);
  });

  it("phase 3 : presque plein, une case, plein", () => {
    const all = [...row0, ...row1, ...row2];
    const twoLeft = evaluateCard(cells(all.filter((n) => n !== 62 && n !== 41)), 3);
    expect(twoLeft.remainingForObjective).toBe(2);
    expect(twoLeft.isOneAway).toBe(false);
    const oneLeft = evaluateCard(cells(all.filter((n) => n !== 62)), 3);
    expect(oneLeft.remainingForObjective).toBe(1);
    expect(oneLeft.isOneAway).toBe(true);
    const full = evaluateCard(cells(all), 3);
    expect(full.hasWon).toBe(true);
    expect(full.remainingForObjective).toBe(0);
  });

  it("ignore les cases vides", () => {
    const board = cells();
    const empty = board.find((cell) => !cell.hasNumber);
    if (!empty) throw new Error("fixture");
    empty.marked = true;
    const status = evaluateCard(board, 1);
    expect(status.markedCount).toBe(0);
    expect(status.hasWon).toBe(false);
  });

  it("un carton sans numéro ne gagne pas", () => {
    const blank = cells().map((cell) => ({ ...cell, hasNumber: false, number: null, marked: true }));
    expect(evaluateCard(blank, 3).hasWon).toBe(false);
  });
});
