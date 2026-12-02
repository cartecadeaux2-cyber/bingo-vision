import { evaluateCard, type EngineCell, type Phase } from "../bingo/engine";

export type EventType =
  | "CASE_MARKED"
  | "CASE_UNMARKED"
  | "LINE_COMPLETED"
  | "ONE_AWAY"
  | "BINGO"
  | "PHASE_CHANGED"
  | "FULL_CARD"
  | "GAME_FINISHED";

export interface GameEvent {
  type: EventType;
  key: string;
  phase: Phase;
  playerId?: string;
  name?: string;
  row?: number;
  col?: number;
  number?: number | null;
  at: number;
}

export interface RuntimePlayer {
  id: string;
  ownerId: string;
  name: string;
  sheetId: string;
  cardId: string;
  cells: EngineCell[];
}

export interface GameModel {
  phase: Phase;
  finished: boolean;
  players: RuntimePlayer[];
  winners: { phase: Phase; playerId: string; name: string }[];
  log: GameEvent[];
  oneAway: Record<string, boolean>;
  emitted: string[];
  drawn: number[];
}

export interface MarkChange {
  playerId: string;
  row: number;
  col: number;
  marked: boolean;
}

export interface PlayerSeed {
  id: string;
  ownerId?: string;
  name: string;
  sheetId: string;
  cardId: string;
  cells: { row: number; col: number; number: number | null; hasNumber: boolean }[];
}

export interface StepResult {
  game: GameModel;
  events: GameEvent[];
}

function pushEvent(game: GameModel, events: GameEvent[], event: GameEvent, once: boolean) {
  if (once) {
    if (game.emitted.includes(event.key)) return;
    game.emitted.push(event.key);
  }
  events.push(event);
  game.log.push(event);
  if (game.log.length > 80) game.log.splice(0, game.log.length - 80);
}

function resolve(game: GameModel, events: GameEvent[], at: number) {
  for (let guard = 0; guard < 3 && !game.finished; guard += 1) {
    const statuses = game.players.map((player) => ({
      player,
      status: evaluateCard(player.cells, game.phase),
    }));

    for (const { player, status } of statuses) {
      for (const line of status.lines) {
        if (!line.complete) continue;
        pushEvent(
          game,
          events,
          {
            type: "LINE_COMPLETED",
            key: `line:${player.id}:${line.row}`,
            phase: game.phase,
            playerId: player.id,
            name: player.name,
            row: line.row,
            at,
          },
          true,
        );
      }
    }

    const winners = statuses.filter((entry) => entry.status.hasWon);
    if (winners.length > 0) {
      const phase = game.phase;
      for (const { player } of winners) {
        const full = phase === 3;
        pushEvent(
          game,
          events,
          {
            type: full ? "FULL_CARD" : "BINGO",
            key: full ? `full:${player.id}` : `bingo:${player.id}:${phase}`,
            phase,
            playerId: player.id,
            name: player.name,
            at,
          },
          true,
        );
        if (!game.winners.some((winner) => winner.phase === phase && winner.playerId === player.id)) {
          game.winners.push({ phase, playerId: player.id, name: player.name });
        }
      }
      if (phase === 3) {
        game.finished = true;
        pushEvent(
          game,
          events,
          { type: "GAME_FINISHED", key: "game-finished", phase, at },
          true,
        );
        break;
      }
      game.phase = (phase + 1) as Phase;
      for (const player of game.players) game.oneAway[player.id] = false;
      pushEvent(
        game,
        events,
        { type: "PHASE_CHANGED", key: `phase:${game.phase}`, phase: game.phase, at },
        true,
      );
      continue;
    }

    for (const { player, status } of statuses) {
      const was = Boolean(game.oneAway[player.id]);
      game.oneAway[player.id] = status.isOneAway;
      if (status.isOneAway && !was) {
        pushEvent(
          game,
          events,
          {
            type: "ONE_AWAY",
            key: `oneaway:${player.id}:${game.phase}:${at}`,
            phase: game.phase,
            playerId: player.id,
            name: player.name,
            at,
          },
          false,
        );
      }
    }
    break;
  }
}

export function createGame(players: PlayerSeed[], at = Date.now()): StepResult {
  const game: GameModel = {
    phase: 1,
    finished: false,
    players: players.map((player) => ({
      id: player.id,
      ownerId: player.ownerId || player.id,
      name: player.name,
      sheetId: player.sheetId,
      cardId: player.cardId,
      cells: player.cells.map((cell) => ({
        row: cell.row,
        col: cell.col,
        number: cell.number,
        hasNumber: cell.hasNumber,
        marked: false,
      })),
    })),
    winners: [],
    log: [],
    oneAway: {},
    emitted: [],
    drawn: [],
  };
  const events: GameEvent[] = [];
  resolve(game, events, at);
  return { game, events };
}

export function callNumber(game: GameModel, number: number, at = Date.now()): StepResult {
  if (number < 1 || number > 90) return { game, events: [] };
  const drawn = game.drawn ?? [];
  const marking = !drawn.includes(number);
  const changes: MarkChange[] = [];
  for (const player of game.players) {
    for (const cell of player.cells) {
      if (!cell.hasNumber || cell.number !== number || cell.marked === marking) continue;
      changes.push({ playerId: player.id, row: cell.row, col: cell.col, marked: marking });
    }
  }
  const stepped = changes.length ? applyMarkChanges(game, changes, at) : { game, events: [] as GameEvent[] };
  const next = stepped.events.length ? stepped.game : structuredClone(game);
  next.drawn = marking ? [...(next.drawn ?? drawn), number] : (next.drawn ?? drawn).filter((value) => value !== number);
  return { game: next, events: stepped.events };
}

export function applyMarkChanges(game: GameModel, changes: MarkChange[], at = Date.now()): StepResult {
  const next = structuredClone(game);
  const events: GameEvent[] = [];
  let flipped = false;

  for (const change of changes) {
    const player = next.players.find((entry) => entry.id === change.playerId);
    if (!player) continue;
    const cell = player.cells.find((entry) => entry.row === change.row && entry.col === change.col);
    if (!cell?.hasNumber || cell.marked === change.marked) continue;
    cell.marked = change.marked;
    flipped = true;
    const base = {
      phase: next.phase,
      playerId: player.id,
      name: player.name,
      row: cell.row,
      col: cell.col,
      number: cell.number,
      at,
    };
    if (change.marked) {
      pushEvent(
        next,
        events,
        { ...base, type: "CASE_MARKED", key: `mark:${player.id}:${cell.row}:${cell.col}` },
        true,
      );
    } else {
      pushEvent(
        next,
        events,
        { ...base, type: "CASE_UNMARKED", key: `unmark:${player.id}:${cell.row}:${cell.col}:${at}` },
        false,
      );
    }
  }

  if (!flipped) return { game, events: [] };
  resolve(next, events, at);
  return { game: next, events };
}

export interface HistoryState {
  past: GameModel[];
  present: GameModel;
}

export function historyFrom(game: GameModel): HistoryState {
  return { past: [], present: game };
}

export function commitGame(state: HistoryState, present: GameModel): HistoryState {
  return { past: [...state.past, state.present].slice(-25), present };
}

export function undoGame(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  return {
    past: state.past.slice(0, -1),
    present: state.past[state.past.length - 1],
  };
}
