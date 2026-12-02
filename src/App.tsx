import { useEffect, useState } from "react";
import { audio } from "./audio/AudioManager";
import { openCamera } from "./camera/openCamera";
import type { GameModel } from "./game/model";
import {
  deleteSheet,
  exportBackup,
  importBackup,
  loadGame,
  loadPlayers,
  loadSettings,
  loadSheets,
  saveGame,
  savePlayers,
  saveSettings,
  saveSheet,
} from "./persistence/db";
import { defaultSettings, uid, type PlayerDraft, type Settings, type SheetRecord } from "./types";
import { CaptureScreen } from "./ui/CaptureScreen";
import { GameScreen } from "./ui/GameScreen";
import { HomeScreen } from "./ui/HomeScreen";
import { PlayersScreen } from "./ui/PlayersScreen";
import { SheetsScreen } from "./ui/SheetsScreen";
import { ValidateScreen } from "./ui/ValidateScreen";

type Route =
  | { name: "home" }
  | { name: "sheets" }
  | { name: "capture" }
  | { name: "validate"; sheetId: string }
  | { name: "players" }
  | { name: "game"; resume: boolean };

function slots(list: PlayerDraft[]): PlayerDraft[] {
  const next = list.slice(0, 4);
  while (next.length < 4) {
    next.push({ id: uid("player"), name: "", sheetId: "", cardId: "" });
  }
  return next;
}

export function App() {
  const [route, setRoute] = useState<Route>({ name: "home" });
  const [sheets, setSheets] = useState<SheetRecord[]>([]);
  const [players, setPlayers] = useState<PlayerDraft[]>(slots([]));
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [saved, setSaved] = useState<GameModel | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [introReady, setIntroReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [playerError, setPlayerError] = useState("");
  const [session, setSession] = useState(0);
  const [bootError, setBootError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const [storedSheets, storedPlayers, storedSettings, storedGame] = await Promise.all([
          loadSheets(),
          Promise.resolve(loadPlayers()),
          Promise.resolve(loadSettings()),
          Promise.resolve(loadGame()),
        ]);
        setSheets(storedSheets);
        if (storedPlayers.length) setPlayers(slots(storedPlayers));
        setSettings(storedSettings);
        setSaved(storedGame);
      } catch {
        setBootError("La sauvegarde locale n'a pas pu être lue.");
      }
    })();
  }, []);

  function updatePlayers(next: PlayerDraft[]) {
    setPlayers(next);
    savePlayers(next);
  }

  function updateSettings(next: Settings) {
    setSettings(next);
    saveSettings(next);
    audio.volume = next.volume;
  }

  function stopMedia() {
    audio.stop();
    stream?.getTracks().forEach((track) => track.stop());
    setStream(null);
  }

  async function begin(resume: boolean) {
    setPlayerError("");
    setCameraError("");
    audio.unlock();
    audio.volume = settings.volume;
    setIntroReady(resume);
    setSession((value) => value + 1);
    setRoute({ name: "game", resume });
    if (!resume) {
      const names = players.map((player) => player.name.trim()).filter((name, index) => name && players[index].cardId);
      void audio.intro(names).then(() => setIntroReady(true));
    }
    try {
      const next = await openCamera({
        deviceId: settings.deviceId || undefined,
        facingMode: settings.facingMode,
        width: settings.resolution,
      });
      setStream(next);
    } catch {
      setCameraError("Autorisez la caméra dans le navigateur. En ligne, le site doit être en HTTPS. Vous pouvez aussi charger une image ou une vidéo de test.");
    }
  }

  const activeSheet = route.name === "validate" ? sheets.find((sheet) => sheet.id === route.sheetId) : undefined;

  return (
    <div className="app">
      {bootError ? <p className="error banner">{bootError}</p> : null}
      {route.name === "home" ? (
        <HomeScreen
          sheetCount={sheets.length}
          canResume={Boolean(saved && !saved.finished)}
          onSheets={() => setRoute({ name: "sheets" })}
          onPlay={() => setRoute({ name: "players" })}
          onResume={() => void begin(true)}
        />
      ) : null}
      {route.name === "sheets" ? (
        <SheetsScreen
          sheets={sheets}
          onBack={() => setRoute({ name: "home" })}
          onCapture={() => setRoute({ name: "capture" })}
          onOpen={(sheetId) => setRoute({ name: "validate", sheetId })}
          onDelete={(id) => {
            void deleteSheet(id);
            setSheets((current) => current.filter((sheet) => sheet.id !== id));
          }}
          onExport={() => {
            void exportBackup().then((text) => {
              const blob = new Blob([text], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = "bingo-vision-sauvegarde.json";
              link.click();
              URL.revokeObjectURL(url);
            });
          }}
          onImport={(file) => {
            void file.text().then(async (text) => {
              await importBackup(text);
              setSheets(await loadSheets());
              setPlayers(slots(loadPlayers()));
              setSettings(loadSettings());
            });
          }}
        />
      ) : null}
      {route.name === "capture" ? (
        <CaptureScreen
          settings={settings}
          sheetCount={sheets.length}
          onBack={() => setRoute({ name: "sheets" })}
          onCreated={(sheet) => {
            void saveSheet(sheet);
            setSheets((current) => [...current, sheet]);
            setRoute({ name: "validate", sheetId: sheet.id });
          }}
        />
      ) : null}
      {route.name === "validate" && activeSheet ? (
        <ValidateScreen
          key={activeSheet.id}
          sheet={activeSheet}
          onBack={() => setRoute({ name: "sheets" })}
          onSave={(sheet) => {
            void saveSheet(sheet);
            setSheets((current) => current.map((item) => (item.id === sheet.id ? sheet : item)));
            setRoute({ name: "sheets" });
          }}
        />
      ) : null}
      {route.name === "players" ? (
        <PlayersScreen
          sheets={sheets}
          players={players}
          onChange={updatePlayers}
          onBack={() => setRoute({ name: "home" })}
          onStart={() => void begin(false)}
          error={playerError}
        />
      ) : null}
      {route.name === "game" ? (
        <GameScreen
          key={session}
          players={players}
          sheets={sheets}
          settings={settings}
          stream={stream}
          resume={route.resume ? saved : null}
          introReady={introReady}
          cameraError={cameraError}
          onSettings={updateSettings}
          onStream={setStream}
          onExit={() => {
            stopMedia();
            setRoute({ name: "home" });
          }}
          onNewGame={() => {
            stopMedia();
            saveGame(null);
            setSaved(null);
            setRoute({ name: "players" });
          }}
        />
      ) : null}
    </div>
  );
}
