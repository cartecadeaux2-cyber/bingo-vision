import type { GameModel } from "../game/model";
import { defaultSettings, type PlayerDraft, type Settings, type SheetRecord } from "../types";

const PLAYERS = "bingo-vision-players";
const SETTINGS = "bingo-vision-settings";
const GAME = "bingo-vision-game";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("bingo-vision", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("sheets")) db.createObjectStore("sheets", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB"));
  });
}

export async function loadSheets(): Promise<SheetRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("sheets", "readonly").objectStore("sheets").getAll();
    request.onsuccess = () => {
      const sheets = (request.result as SheetRecord[]).sort((a, b) => a.createdAt - b.createdAt);
      resolve(sheets);
    };
    request.onerror = () => reject(request.error ?? new Error("lecture"));
  });
}

export async function saveSheet(sheet: SheetRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sheets", "readwrite");
    tx.objectStore("sheets").put(sheet);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("écriture"));
  });
}

export async function deleteSheet(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sheets", "readwrite");
    tx.objectStore("sheets").delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("suppression"));
  });
}

export function loadPlayers(): PlayerDraft[] {
  try {
    const raw = localStorage.getItem(PLAYERS);
    return raw ? (JSON.parse(raw) as PlayerDraft[]) : [];
  } catch {
    return [];
  }
}

export function savePlayers(players: PlayerDraft[]) {
  localStorage.setItem(PLAYERS, JSON.stringify(players));
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS);
    return raw ? { ...defaultSettings, ...(JSON.parse(raw) as Settings) } : { ...defaultSettings };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(settings: Settings) {
  localStorage.setItem(SETTINGS, JSON.stringify(settings));
}

export function loadGame(): GameModel | null {
  try {
    const raw = localStorage.getItem(GAME);
    return raw ? (JSON.parse(raw) as GameModel) : null;
  } catch {
    return null;
  }
}

export function saveGame(game: GameModel | null) {
  if (!game) localStorage.removeItem(GAME);
  else localStorage.setItem(GAME, JSON.stringify(game));
}

export async function exportBackup(): Promise<string> {
  return JSON.stringify({
    version: 1,
    sheets: await loadSheets(),
    players: loadPlayers(),
    settings: loadSettings(),
  });
}

export async function importBackup(json: string): Promise<void> {
  const payload = JSON.parse(json) as {
    sheets?: SheetRecord[];
    players?: PlayerDraft[];
    settings?: Settings;
  };
  if (payload.sheets) {
    for (const sheet of payload.sheets) await saveSheet(sheet);
  }
  if (payload.players) savePlayers(payload.players);
  if (payload.settings) saveSettings({ ...defaultSettings, ...payload.settings });
}
