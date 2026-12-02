import { describe, expect, it } from "vitest";
import { applyMarkChanges, callNumber, createGame, undoGame, commitGame, type PlayerSeed } from "../../src/game/model";

const LAYOUT: (number | null)[][] = [
  [null, 12, 23, null, 45, 56, null, 78, null],
  [3, null, 25, 34, null, null, 67, 70, null],
  [8, 16, null, 39, 41, null, 62, null, null],
];

function seed(id: string, name: string): PlayerSeed {
  const cells = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const number = LAYOUT[row][col];
      cells.push({ row, col, number, hasNumber: number != null });
    }
  }
  return { id, name, sheetId: `sheet-${id}`, cardId: `card-${id}`, cells };
}

function cellAt(number: number): { row: number; col: number } {
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      if (LAYOUT[row][col] === number) return { row, col };
    }
  }
  throw new Error(String(number));
}

describe("partie", () => {
  it("annonce le bingo une seule fois puis change de phase sur le même carton", () => {
    const created = createGame([seed("a", "Lucas")], 1);
    expect(created.events).toHaveLength(0);
    const cardId = created.game.players[0].cardId;
    let game = created.game;
    const row = [12, 23, 45, 56, 78];
    let last = applyMarkChanges(game, [], 2);
    for (let i = 0; i < row.length; i += 1) {
      const spot = cellAt(row[i]);
      last = applyMarkChanges(game, [{ playerId: "a", ...spot, marked: true }], 10 + i);
      game = last.game;
    }
    expect(last.events.map((event) => event.type)).toContain("BINGO");
    expect(last.events.map((event) => event.type)).toContain("PHASE_CHANGED");
    expect(game.phase).toBe(2);
    expect(game.players[0].cardId).toBe(cardId);
    expect(game.players[0].cells.filter((cell) => cell.marked)).toHaveLength(5);
    const again = applyMarkChanges(game, [{ playerId: "a", ...cellAt(12), marked: true }], 30);
    expect(again.events).toHaveLength(0);
    expect(again.game.phase).toBe(2);
  });

  it("passe de deux lignes au carton plein sans changer de carton", () => {
    let game = createGame([seed("a", "Emma")], 1).game;
    const marks = [12, 23, 45, 56, 78, 3, 25, 34, 67, 70];
    for (const number of marks) {
      game = applyMarkChanges(game, [{ playerId: "a", ...cellAt(number), marked: true }], number).game;
    }
    expect(game.phase).toBe(3);
    expect(game.players[0].cardId).toBe("card-a");
    const almost = [8, 16, 39, 41];
    for (const number of almost) {
      game = applyMarkChanges(game, [{ playerId: "a", ...cellAt(number), marked: true }], 100 + number).game;
    }
    expect(game.phase).toBe(3);
    expect(game.oneAway.a).toBe(true);
    const full = applyMarkChanges(game, [{ playerId: "a", ...cellAt(62), marked: true }], 200);
    expect(full.events.some((event) => event.type === "FULL_CARD")).toBe(true);
    expect(full.game.finished).toBe(true);
    expect(full.game.players[0].cardId).toBe("card-a");
  });

  it("annonce plus qu'un pour deux joueurs, puis un seul bingo", () => {
    let game = createGame([seed("a", "Lucas"), seed("b", "Thomas")], 1).game;
    const base = [12, 23, 45, 56];
    for (const number of base) {
      game = applyMarkChanges(
        game,
        [
          { playerId: "a", ...cellAt(number), marked: true },
          { playerId: "b", ...cellAt(number), marked: true },
        ],
        number,
      ).game;
    }
    expect(game.oneAway.a).toBe(true);
    expect(game.oneAway.b).toBe(true);
    const win = applyMarkChanges(game, [{ playerId: "a", ...cellAt(78), marked: true }], 50);
    expect(win.events.filter((event) => event.type === "BINGO").map((event) => event.name)).toEqual(["Lucas"]);
    expect(win.game.phase).toBe(2);
    expect(win.game.winners).toEqual([{ phase: 1, playerId: "a", name: "Lucas" }]);
  });

  it("enregistre deux bingos simultanés sans doubler la phase", () => {
    let game = createGame([seed("a", "Lucas"), seed("b", "Thomas")], 1).game;
    const numbers = [12, 23, 45, 56, 78];
    const step = applyMarkChanges(
      game,
      numbers.flatMap((number) => [
        { playerId: "a", ...cellAt(number), marked: true },
        { playerId: "b", ...cellAt(number), marked: true },
      ]),
      9,
    );
    expect(step.events.filter((event) => event.type === "BINGO")).toHaveLength(2);
    expect(step.events.filter((event) => event.type === "PHASE_CHANGED")).toHaveLength(1);
    expect(step.game.phase).toBe(2);
    const repeat = applyMarkChanges(step.game, [], 10);
    expect(repeat.events).toHaveLength(0);
  });

  it("annule la dernière marque et le bingo qui en dépend", () => {
    let game = createGame([seed("a", "Lucas")], 1).game;
    const history = [game];
    for (const number of [12, 23, 45, 56, 78]) {
      game = applyMarkChanges(game, [{ playerId: "a", ...cellAt(number), marked: true }], number).game;
      history.push(game);
    }
    expect(game.phase).toBe(2);
    let state = { past: history.slice(0, -1), present: game };
    state = undoGame(state);
    expect(state.present.phase).toBe(1);
    expect(state.present.players[0].cells.filter((cell) => cell.marked)).toHaveLength(4);
    state = commitGame(state, state.present);
    expect(state.past.length).toBeGreaterThan(0);
  });

  it("coche le numéro sur chaque carton qui l'a", () => {
    const game = createGame([seed("a", "Lucas"), seed("b", "Emma")], 1).game;
    const called = callNumber(game, 12, 2);
    expect(called.game.drawn).toEqual([12]);
    expect(called.game.players.every((player) => player.cells.find((cell) => cell.number === 12)?.marked)).toBe(true);
    const removed = callNumber(called.game, 12, 3);
    expect(removed.game.drawn).toEqual([]);
    expect(removed.game.players.every((player) => !player.cells.find((cell) => cell.number === 12)?.marked)).toBe(true);
    const absent = callNumber(game, 2, 4);
    expect(absent.game.drawn).toEqual([2]);
    expect(absent.events).toHaveLength(0);
  });

  it("retire une pièce sans relancer le même bingo", () => {
    let game = createGame([seed("a", "Lucas")], 1).game;
    for (const number of [12, 23, 45, 56, 78]) {
      game = applyMarkChanges(game, [{ playerId: "a", ...cellAt(number), marked: true }], number).game;
    }
    const removed = applyMarkChanges(game, [{ playerId: "a", ...cellAt(78), marked: false }], 80);
    expect(removed.events.some((event) => event.type === "CASE_UNMARKED")).toBe(true);
    expect(removed.game.phase).toBe(2);
    const remarked = applyMarkChanges(removed.game, [{ playerId: "a", ...cellAt(78), marked: true }], 90);
    expect(remarked.events.some((event) => event.type === "BINGO" && event.phase === 1)).toBe(false);
  });
});
