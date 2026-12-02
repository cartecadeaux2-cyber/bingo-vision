export interface Point {
  x: number;
  y: number;
}

export type CellStatus = "ok" | "check" | "empty" | "manual";

export interface StoredCell {
  row: number;
  col: number;
  number: number | null;
  hasNumber: boolean;
  confidence: number;
  status: CellStatus;
}

export interface CardRecord {
  id: string;
  index: number;
  corners: Point[];
  cells: StoredCell[];
  previewDataUrl: string;
}

export interface SheetRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  imageDataUrl: string;
  cards: CardRecord[];
}

export interface PlayerDraft {
  id: string;
  name: string;
  sheetId: string;
  cardId: string;
}

export interface Settings {
  visionFps: number;
  markAt: number;
  clearAt: number;
  markFrames: number;
  clearFrames: number;
  resolution: number;
  facingMode: "environment" | "user";
  deviceId: string;
  volume: number;
  debug: boolean;
}

export const defaultSettings: Settings = {
  visionFps: 8,
  markAt: 0.7,
  clearAt: 0.4,
  markFrames: 3,
  clearFrames: 6,
  resolution: 1280,
  facingMode: "environment",
  deviceId: "",
  volume: 1,
  debug: false,
};

export function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}
