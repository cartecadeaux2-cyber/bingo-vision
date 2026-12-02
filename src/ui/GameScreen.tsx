import { useEffect, useRef, useState } from "react";
import { audio } from "../audio/AudioManager";
import { evaluateCard, phaseLabel, type Phase } from "../bingo/engine";
import { listCameras, openCamera } from "../camera/openCamera";
import {
  applyMarkChanges,
  commitGame,
  createGame,
  historyFrom,
  undoGame,
  type GameEvent,
  type GameModel,
  type HistoryState,
  type MarkChange,
  type PlayerSeed,
} from "../game/model";
import { saveGame } from "../persistence/db";
import type { PlayerDraft, Settings, SheetRecord } from "../types";
import { CardGrid } from "./CardGrid";
import { DebugPanel } from "./DebugPanel";
import { startVision, type DebugSnapshot, type VisionControl, type WatchCard } from "./visionLoop";
import { occupancyMask } from "../vision/match";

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

function watchOf(game: GameModel, sheets: SheetRecord[]): WatchCard[] {
  return game.players.map((player) => {
    const numbers = Array<number | null>(27).fill(null);
    for (const cell of player.cells) numbers[cell.row * 9 + cell.col] = cell.number;
    const sheet = sheets.find((item) => item.id === player.sheetId);
    const cardIndex = Math.max(0, sheet?.cards.findIndex((item) => item.id === player.cardId) ?? 0);
    return {
      id: player.id,
      mask: occupancyMask(player.cells),
      numbers,
      label: `${player.name} · carton ${cardIndex + 1}`,
    };
  });
}

function marksOf(game: GameModel): Map<string, boolean> {
  const marks = new Map<string, boolean>();
  for (const player of game.players) {
    for (const cell of player.cells) marks.set(`${player.id}:${cell.row}:${cell.col}`, cell.marked);
  }
  return marks;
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

export function GameScreen({
  players,
  sheets,
  settings,
  stream,
  resume,
  introReady,
  cameraError,
  onSettings,
  onStream,
  onExit,
  onNewGame,
}: {
  players: PlayerDraft[];
  sheets: SheetRecord[];
  settings: Settings;
  stream: MediaStream | null;
  resume: GameModel | null;
  introReady: boolean;
  cameraError: string;
  onSettings: (settings: Settings) => void;
  onStream: (stream: MediaStream | null) => void;
  onExit: () => void;
  onNewGame: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const controlRef = useRef<VisionControl | null>(null);
  const settingsRef = useRef(settings);
  const historyRef = useRef<HistoryState>(
    historyFrom(resume ?? createGame(seeds(players, sheets)).game),
  );
  const [history, setHistory] = useState(historyRef.current);
  const [status, setStatus] = useState("En attente de la caméra");
  const [debug, setDebug] = useState<DebugSnapshot | null>(null);
  const [count, setCount] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const liveRef = useRef(false);
  const pausedRef = useRef(false);
  settingsRef.current = settings;
  historyRef.current = history;
  liveRef.current = live && !paused;
  pausedRef.current = paused;

  function speak(events: GameEvent[]) {
    for (const event of events) {
      if (event.type === "ONE_AWAY" && event.name) audio.oneAway(event.name, event.key);
      if (event.type === "BINGO" && event.name) audio.bingo(event.name, event.key);
      if (event.type === "FULL_CARD" && event.name) audio.full(event.name, event.key);
    }
  }

  function commit(nextGame: GameModel, events: GameEvent[]) {
    const next = commitGame(historyRef.current, nextGame);
    historyRef.current = next;
    setHistory(next);
    saveGame(nextGame);
    speak(events);
  }

  function apply(changes: MarkChange[]) {
    const step = applyMarkChanges(historyRef.current.present, changes);
    if (!step.events.length) return;
    commit(step.game, step.events);
  }

  useEffect(() => {
    const video = videoRef.current;
    const overlay = overlayRef.current;
    if (!video || !overlay) return;
    if (stream) {
      video.srcObject = stream;
      video.src = "";
      void video.play().catch(() => undefined);
    }
    const control = startVision({
      video,
      overlay,
      getRunning: () => liveRef.current,
      getSettings: () => settingsRef.current,
      getCards: () => watchOf(historyRef.current.present, sheets),
      getMarks: () => marksOf(historyRef.current.present),
      onMarks: (changes) => apply(changes),
      onDebug: setDebug,
      onStatus: setStatus,
    });
    controlRef.current = control;
    void listCameras().then(setDevices).catch(() => undefined);
    return () => control.stop();
    // Le flux est la seule raison de relancer la boucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream]);

  useEffect(() => {
    if (!introReady || live) return;
    const steps = ["3", "2", "1", "GO"];
    let index = 0;
    setCount(steps[0]);
    const timer = window.setInterval(() => {
      index += 1;
      if (index >= steps.length) {
        window.clearInterval(timer);
        setCount(null);
        setLive(true);
        return;
      }
      setCount(steps[index]);
    }, 700);
    return () => window.clearInterval(timer);
  }, [introReady, live]);

  const game = history.present;
  const groups = new Map<string, typeof game.players>();
  for (const card of game.players) {
    const owner = card.ownerId || card.id;
    const list = groups.get(owner) ?? [];
    list.push(card);
    groups.set(owner, list);
  }

  async function useFile(file: File) {
    stream?.getTracks().forEach((track) => track.stop());
    onStream(null);
    const url = URL.createObjectURL(file);
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = null;
    video.src = url;
    await video.play().catch(() => undefined);
  }

  async function switchCamera(deviceId: string) {
    const next = await openCamera({ deviceId, width: settings.resolution });
    stream?.getTracks().forEach((track) => track.stop());
    onStream(next);
    onSettings({ ...settings, deviceId });
  }

  return (
    <section className="screen game">
      <header className="screen-head">
        <div>
          <p className="eyebrow">En jeu</p>
          <h1>Bingo Vision</h1>
        </div>
        <div className="actions tight">
          <span className={`phase phase-${game.phase}`}>{phaseLabel(game.phase as Phase)}</span>
          <button type="button" className="btn" onClick={() => setPaused((value) => !value)}>
            {paused ? "Reprendre la vision" : "Pause vision"}
          </button>
          <button type="button" className="btn ghost" onClick={() => onSettings({ ...settings, debug: !settings.debug })}>
            Diagnostic
          </button>
        </div>
      </header>
      <div className="stage">
        <video ref={videoRef} autoPlay playsInline muted />
        <canvas ref={overlayRef} className="overlay" />
        {count ? <div className="countdown">{count}</div> : null}
        {game.finished ? (
          <div className="finish">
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
      </div>
      <p className="status">{cameraError || status}</p>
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
                    <CardGrid
                      cells={player.cells}
                      compact
                      onToggle={(row, col) => {
                        const cell = player.cells.find((item) => item.row === row && item.col === col);
                        if (!cell?.hasNumber) return;
                        apply([{ playerId: player.id, row, col, marked: !cell.marked }]);
                        controlRef.current?.hold();
                      }}
                    />
                  </section>
                );
              })}
            </div>
          </article>
        ))}
      </div>
      <div className="event-log" aria-live="polite">
        {game.log.slice(-6).reverse().map((event) => (
          <span key={event.key}>{eventLabel(event)}</span>
        ))}
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn"
          onClick={() => {
            const next = undoGame(historyRef.current);
            historyRef.current = next;
            setHistory(next);
            saveGame(next.present);
            controlRef.current?.hold();
          }}
        >
          Annuler la dernière action
        </button>
        <button type="button" className="btn" onClick={() => controlRef.current?.resetReference()}>
          Nouvelle référence
        </button>
        <label className="btn">
          Image ou vidéo test
          <input
            className="file-input"
            type="file"
            accept="image/*,video/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void useFile(file);
            }}
          />
        </label>
        {devices.length > 1 ? (
          <select value={settings.deviceId} onChange={(event) => void switchCamera(event.target.value)}>
            {devices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || "Caméra"}
              </option>
            ))}
          </select>
        ) : null}
        <label className="field inline">
          Analyse {settings.visionFps}/s
          <input
            type="range"
            min={2}
            max={12}
            value={settings.visionFps}
            onChange={(event) => onSettings({ ...settings, visionFps: Number(event.target.value) })}
          />
        </label>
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
      <DebugPanel snapshot={debug} phase={phaseLabel(game.phase)} open={settings.debug} />
    </section>
  );
}
