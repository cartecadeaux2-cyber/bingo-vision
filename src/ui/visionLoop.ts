import type { MarkChange } from "../game/model";
import type { Point, Settings } from "../types";
import { detectSheet } from "../vision/detect";
import type { Raster } from "../vision/image";
import { maskConfidence, MaskConfirm } from "../vision/mask";
import { matchCards, occupancyMask } from "../vision/match";
import { sampleCell } from "../vision/sample";

export interface WatchCard {
  id: string;
  mask: boolean[];
  numbers: (number | null)[];
}

export interface DebugCell {
  cardId: string;
  row: number;
  col: number;
  number: number | null;
  score: number;
  marked: boolean;
}

export interface DebugSnapshot {
  cameraFps: number;
  visionFps: number;
  detected: number;
  matched: number;
  cells: DebugCell[];
  note: string;
}

export interface VisionControl {
  stop: () => void;
  resetReference: () => void;
  hold: (ms?: number) => void;
}

interface Accumulator {
  sum: Float32Array;
  count: number;
}

export function startVision(options: {
  video: HTMLVideoElement;
  overlay: HTMLCanvasElement;
  getRunning: () => boolean;
  getSettings: () => Settings;
  getCards: () => WatchCard[];
  getMarks: () => Map<string, boolean>;
  onMarks: (changes: MarkChange[]) => void;
  onDebug: (snapshot: DebugSnapshot) => void;
  onStatus: (status: string) => void;
}): VisionControl {
  const offscreen = document.createElement("canvas");
  const trackers = new Map<string, MaskConfirm>();
  const references = new Map<string, Uint8Array>();
  const accumulators = new Map<string, Accumulator>();
  const previous = new Map<string, Point[]>();
  let stopped = false;
  let busy = false;
  let suppressUntil = 0;
  let lastAnalysis = 0;
  let frames = 0;
  let analyses = 0;
  let fpsStamp = performance.now();
  let cameraFps = 0;
  let visionFps = 0;
  let debugStamp = 0;

  const resetReference = () => {
    references.clear();
    accumulators.clear();
    options.onStatus("Présentez les cartons sans pièces.");
  };

  const loop = (now: number) => {
    if (stopped) return;
    frames += 1;
    if (now - fpsStamp > 500) {
      const seconds = (now - fpsStamp) / 1000;
      cameraFps = frames / seconds;
      visionFps = analyses / seconds;
      frames = 0;
      analyses = 0;
      fpsStamp = now;
    }
    const settings = options.getSettings();
    const interval = 1000 / Math.max(2, settings.visionFps);
    if (options.getRunning() && !busy && now - lastAnalysis >= interval) {
      lastAnalysis = now;
      busy = true;
      try {
        analyse(settings);
      } catch {
        options.onStatus("L'analyse de l'image a échoué sur cette frame.");
      }
      busy = false;
    }
    requestAnimationFrame(loop);
  };

  const analyse = (settings: Settings) => {
    const video = options.video;
    if (!video.videoWidth || !video.videoHeight) return;
    const maxWidth = 720;
    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    offscreen.width = width;
    offscreen.height = height;
    const context = offscreen.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    context.drawImage(video, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    const raster: Raster = { width, height, rgba: pixels.data };
    const detection = detectSheet(raster, { maxWidth: width });
    analyses += 1;
    const templates = options.getCards();
    const matches = matchCards(
      templates.map((card) => ({ id: card.id, mask: card.mask })),
      detection.cards.map((card) => ({ mask: occupancyMask(card.cells), corners: card.corners })),
      previous,
    );
    const changes: MarkChange[] = [];
    const debugCells: DebugCell[] = [];
    const marks = options.getMarks();
    const held = performance.now() < suppressUntil;
    for (const match of matches) {
      const template = templates.find((card) => card.id === match.cardId);
      const detected = detection.cards[match.liveIndex];
      if (!template || !detected) continue;
      previous.set(match.cardId, detected.corners);
      for (const cell of detected.cells) {
        const index = cell.row * 9 + cell.col;
        if (!template.mask[index]) continue;
        const sample = sampleCell(raster, cell.corners, 32);
        if (!sample) continue;
        const key = `${template.id}:${cell.row}:${cell.col}`;
        let reference = references.get(key);
        if (!reference) {
          const acc = accumulators.get(key) ?? { sum: new Float32Array(sample.gray.length), count: 0 };
          for (let i = 0; i < sample.gray.length; i += 1) acc.sum[i] += sample.gray[i];
          acc.count += 1;
          accumulators.set(key, acc);
          if (acc.count >= 3) {
            reference = new Uint8Array(sample.gray.length);
            for (let i = 0; i < reference.length; i += 1) reference[i] = acc.sum[i] / acc.count;
            references.set(key, reference);
          }
        }
        let score = 0;
        const tracker = trackers.get(key) ?? new MaskConfirm();
        trackers.set(key, tracker);
        tracker.configure({
          markAt: settings.markAt,
          clearAt: settings.clearAt,
          markFrames: settings.markFrames,
          clearFrames: settings.clearFrames,
        });
        const external = marks.get(key);
        if (external !== undefined && external !== tracker.marked) {
          tracker.marked = external;
          tracker.resetStreaks();
        }
        if (reference) {
          score = maskConfidence(reference, sample.gray, 32, 32, sample.copper);
          if (!held) {
            const result = tracker.push(score);
            if (result.changed) {
              changes.push({ playerId: template.id, row: cell.row, col: cell.col, marked: result.marked });
            } else if (!tracker.marked && score < 0.32) {
              for (let i = 0; i < reference.length; i += 1) {
                reference[i] = reference[i] * 0.95 + sample.gray[i] * 0.05;
              }
            }
          }
        }
        debugCells.push({
          cardId: template.id,
          row: cell.row,
          col: cell.col,
          number: template.numbers[index] ?? null,
          score,
          marked: tracker.marked,
        });
      }
    }
    drawOverlay(options.overlay, width, height, detection.cards, matches, debugCells);
    if (changes.length) options.onMarks(changes);
    const ready = references.size;
    options.onStatus(
      ready
        ? `Surveillance active · ${matches.length} carton(s) · ${ready} cases de référence`
        : "Présentez les cartons sans pièces, le temps de prendre la référence.",
    );
    if (performance.now() - debugStamp > 250) {
      debugStamp = performance.now();
      options.onDebug({
        cameraFps,
        visionFps,
        detected: detection.cards.length,
        matched: matches.length,
        cells: debugCells.slice(0, 24),
        note: detection.warnings.join(" · "),
      });
    }
  };

  requestAnimationFrame(loop);
  return {
    stop: () => {
      stopped = true;
    },
    resetReference,
    hold: (ms = 1600) => {
      suppressUntil = performance.now() + ms;
    },
  };
}

function drawOverlay(
  overlay: HTMLCanvasElement,
  width: number,
  height: number,
  cards: { corners: Point[]; cells: { row: number; col: number; hasNumber: boolean; corners: Point[] }[] }[],
  matches: { cardId: string; liveIndex: number }[],
  debugCells: DebugCell[],
) {
  overlay.width = width;
  overlay.height = height;
  const context = overlay.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, width, height);
  const colors = ["#e07a3d", "#3d8b8b", "#d4a017", "#7d6bb5"];
  matches.forEach((match, index) => {
    const card = cards[match.liveIndex];
    if (!card) return;
    const color = colors[index % colors.length];
    stroke(context, card.corners, color, 4);
    for (const cell of card.cells) {
      if (!cell.hasNumber) continue;
      const info = debugCells.find(
        (item) => item.cardId === match.cardId && item.row === cell.row && item.col === cell.col,
      );
      context.beginPath();
      cell.corners.forEach((point, pointIndex) => {
        if (pointIndex === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      });
      context.closePath();
      context.fillStyle = info?.marked
        ? "rgba(224,122,61,0.5)"
        : (info?.score ?? 0) >= 0.4
          ? "rgba(240,195,106,0.38)"
          : "rgba(255,255,255,0.05)";
      context.fill();
    }
  });
}

function stroke(context: CanvasRenderingContext2D, corners: Point[], color: string, width: number) {
  context.beginPath();
  corners.forEach((point, index) => {
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  });
  context.closePath();
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}
