import { useEffect, useRef, useState } from "react";
import { audio } from "../audio/AudioManager";
import { spokenDraw } from "../audio/french";
import { evaluateCard, phaseLabel, type Phase } from "../bingo/engine";
import {
  callNumber,
  commitGame,
  createGame,
  historyFrom,
  undoGame,
  type GameEvent,
  type GameModel,
  type HistoryState,
  type PlayerSeed,
} from "../game/model";
import { saveGame } from "../persistence/db";
import type { PlayerDraft, Settings, SheetRecord } from "../types";
import { CardGrid } from "./CardGrid";

const NUMBERS = Array.from({ length: 90 }, (_, index) => index + 1);

function seeds(players: PlayerDraft[], sheets: SheetRecord[]): PlayerSeed[] {
  const ready: PlayerSeed[] = [];
  for (const player of players) {
    const name = player.name.trim();
    if (!name || !player.sheetId) continue;
    const sheet = sheets.find((item) => item.id === player.sheetId);
    if (!sheet) continue;
    for (const card of sheet.cards) {
      ready.push({
        id: `${player.id}:${card.id}`,
        ownerId: player.id,
        name,
        sheetId: player.sheetId,
        cardId: card.id,
        cells: card.cells.map((cell) => ({
          row: cell.row,
          col: cell.col,
          number: cell.number,
          hasNumber: Boolean(cell.hasNumber && cell.number != null),
        })),
      });
    }
  }
  return ready;
}

function eventLabel(event: GameEvent): string {
  if (event.type === "CASE_MARKED") return `${event.name} · ${event.number ?? "case"} masqué`;
  if (event.type === "CASE_UNMARKED") return `${event.name} · ${event.number ?? "case"} retiré`;
  if (event.type === "ONE_AWAY") return `${event.name} · plus qu'un`;
  if (event.type === "BINGO") return `Bingo pour ${event.name}`;
  if (event.type === "FULL_CARD") return `Carton plein pour ${event.name}`;
  if (event.type === "PHASE_CHANGED") return `Phase ${event.phase} · ${phaseLabel(event.phase)}`;
  if (event.type === "LINE_COMPLETED") return `${event.name} · ligne ${(event.row ?? 0) + 1}`;
  return "Partie terminée";
}

function placesOf(game: GameModel, sheets: SheetRecord[], number: number): string[] {
  const places: string[] = [];
  for (const card of game.players) {
    if (!card.cells.some((cell) => cell.hasNumber && cell.number === number)) continue;
    const sheet = sheets.find((item) => item.id === card.sheetId);
    const index = Math.max(0, sheet?.cards.findIndex((item) => item.id === card.cardId) ?? 0);
    places.push(`${card.name} · carton ${index + 1}`);
  }
  return places;
}

export function GameScreen({
  players,
  sheets,
  settings,
  resume,
  introReady,
  onSettings,
  onExit,
  onNewGame,
}: {
  players: PlayerDraft[];
  sheets: SheetRecord[];
  settings: Settings;
  resume: GameModel | null;
  introReady: boolean;
  onSettings: (settings: Settings) => void;
  onExit: () => void;
  onNewGame: () => void;
}) {
  const historyRef = useRef<HistoryState>(historyFrom(resume ?? createGame(seeds(players, sheets)).game));
  const [history, setHistory] = useState(historyRef.current);
  const [paused, setPaused] = useState(false);
  const [beat, setBeat] = useState<"spin" | "drop" | "call">("call");
  const pauseRef = useRef(false);
  const runId = useRef(0);
  const epoch = useRef(0);
  const game = history.present;
  const drawn = game.drawn ?? [];
  const last = drawn[drawn.length - 1] ?? null;
  const groups = new Map<string, typeof game.players>();
  for (const card of game.players) {
    const owner = card.ownerId || card.id;
    const list = groups.get(owner) ?? [];
    list.push(card);
    groups.set(owner, list);
  }

  function commit(nextGame: GameModel) {
    const next = commitGame(historyRef.current, nextGame);
    historyRef.current = next;
    setHistory(next);
    saveGame(nextGame);
  }

  function hold() {
    epoch.current += 1;
    pauseRef.current = true;
    setPaused(true);
    setBeat("call");
    audio.stop();
  }

  function release() {
    pauseRef.current = false;
    setPaused(false);
  }

  useEffect(() => {
    if (!introReady || paused) return;
    const id = ++runId.current;
    let cancelled = false;

    const loop = async () => {
      audio.unlock();
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      while (!cancelled && runId.current === id && !pauseRef.current) {
        const current = historyRef.current.present;
        if (current.finished) return;
        const pool = NUMBERS.filter((number) => !(current.drawn ?? []).includes(number));
        if (!pool.length) return;
        const number = pool[Math.floor(Math.random() * pool.length)];
        const ticket = epoch.current;
        const step = callNumber(current, number);
        setBeat("spin");
        const keepGoing = await audio.performDraw({
          number,
          speech: spokenDraw(step.events),
          onDrop: () => {
            if (!cancelled && runId.current === id && epoch.current === ticket && !pauseRef.current) setBeat("drop");
          },
          onReveal: () => {
            if (cancelled || runId.current !== id || epoch.current !== ticket || pauseRef.current) return false;
            const present = historyRef.current.present;
            if (present !== current || (present.drawn ?? []).includes(number)) return false;
            commit(step.game);
            setBeat("call");
            return true;
          },
        });
        if (!keepGoing || cancelled || runId.current !== id || pauseRef.current) return;
      }
    };

    void loop();
    return () => {
      cancelled = true;
      runId.current += 1;
      audio.stop();
    };
  }, [introReady, paused]);

  const places = last == null ? [] : placesOf(game, sheets, last);
  const spinning = !paused && (beat === "spin" || beat === "drop");
  let callerStatus = "L'animateur va sortir le premier numéro";
  if (!introReady) callerStatus = "Prêts à commencer…";
  else if (game.finished) callerStatus = "Partie terminée";
  else if (paused) callerStatus = "En pause";
  else if (beat === "spin") callerStatus = "La bille tourne…";
  else if (beat === "drop") callerStatus = "La bille tombe…";
  else if (last != null) callerStatus = places.length ? places.join(" · ") : "Sur aucun carton enregistré";

  return (
    <section className="screen game">
      <header className="screen-head">
        <div>
          <p className="eyebrow">En jeu</p>
          <h1>Bingo Vision</h1>
        </div>
        <span className={`phase phase-${game.phase}`}>{phaseLabel(game.phase as Phase)}</span>
      </header>
      {game.finished ? (
        <div className="finish-banner">
          <h2>Partie terminée</h2>
          <ul>
            {game.winners
              .filter((winner) => winner.phase === 3)
              .map((winner) => (
                <li key={winner.playerId}>Carton plein : {winner.name}</li>
              ))}
          </ul>
          <button type="button" className="btn primary" onClick={onNewGame}>
            Nouvelle partie
          </button>
        </div>
      ) : null}
      <p className="lead">L'animateur fait tourner la roulette. Quand la bille tombe, le numéro se coche sur les cartons.</p>
      <div className={`caller${spinning ? " spinning" : ""}`}>
        <p className="caller-status" aria-live="polite">{callerStatus}</p>
        <p key={last ?? "none"} className="caller-last" aria-live="assertive">
          {last == null ? "—" : last}
        </p>
        {drawn.length ? (
          <>
            <p className="caller-caption">Numéros sortis</p>
            <div className="called-strip">
              {drawn.map((number) => (
                <span key={number} className={number === last ? "latest" : ""}>
                  {number}
                </span>
              ))}
            </div>
          </>
        ) : null}
      </div>
      <div className="player-bar">
        {[...groups.entries()].map(([owner, cards]) => (
          <article key={owner}>
            <header>
              <h2>{cards[0]?.name}</h2>
            </header>
            <div className="sheet-cards">
              {cards.map((player) => {
                const objective = evaluateCard(player.cells, game.phase);
                const won = game.winners.some((winner) => winner.playerId === player.id && winner.phase === game.phase);
                const sheet = sheets.find((item) => item.id === player.sheetId);
                const cardIndex = Math.max(0, sheet?.cards.findIndex((item) => item.id === player.cardId) ?? 0);
                return (
                  <section key={player.id} className={objective.isOneAway ? "one-away" : ""}>
                    <h3>
                      Carton {cardIndex + 1}
                      <span>
                        {objective.linesCompleted} ligne{objective.linesCompleted > 1 ? "s" : ""}
                        {objective.isOneAway ? " · plus qu'un" : ""}
                        {won ? " · bingo" : ""}
                      </span>
                    </h3>
                    <CardGrid cells={player.cells} compact />
                  </section>
                );
              })}
            </div>
          </article>
        ))}
      </div>
      <div className="event-log" aria-live="polite">
        {game.log.slice(-6).reverse().map((event) => (
          <span key={`${event.key}-${event.at}`}>{eventLabel(event)}</span>
        ))}
      </div>
      <div className="actions">
        <button type="button" className="btn primary" disabled={!introReady || game.finished} onClick={() => (paused ? release() : hold())}>
          {paused ? "Reprendre" : "Pause"}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            hold();
            const next = undoGame(historyRef.current);
            historyRef.current = next;
            setHistory(next);
            saveGame(next.present);
          }}
        >
          Annuler le dernier numéro
        </button>
        <label className="field inline">
          Volume
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.volume}
            onChange={(event) => {
              const volume = Number(event.target.value);
              audio.volume = volume;
              onSettings({ ...settings, volume });
            }}
          />
        </label>
        <button type="button" className="btn ghost" onClick={onExit}>
          Menu
        </button>
        <button type="button" className="btn ghost" onClick={onNewGame}>
          Nouvelle partie
        </button>
      </div>
    </section>
  );
}
