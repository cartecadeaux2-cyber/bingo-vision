import { useEffect, useRef, useState } from "react";
import { cardPreview, compressDataUrl } from "../calibration/browser";
import { openCamera } from "../camera/openCamera";
import type { CardRecord, Settings, SheetRecord } from "../types";
import { uid } from "../types";
import { analyseCard, detectSheet, fallbackQuads, type DetectedCard } from "../vision/detect";
import type { Raster } from "../vision/image";

function toRecord(raster: Raster, card: DetectedCard, index: number): CardRecord {
  return {
    id: uid("card"),
    index,
    corners: card.corners,
    previewDataUrl: cardPreview(raster, card.corners),
    cells: card.cells.map((cell) => ({
      row: cell.row,
      col: cell.col,
      number: null,
      hasNumber: cell.hasNumber,
      confidence: cell.confidence,
      status: cell.hasNumber ? "check" : "empty",
    })),
  };
}

export function CaptureScreen({
  settings,
  sheetCount,
  onBack,
  onCreated,
}: {
  settings: Settings;
  sheetCount: number;
  onBack: () => void;
  onCreated: (sheet: SheetRecord) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancel = false;
    void openCamera({ facingMode: settings.facingMode, width: settings.resolution })
      .then((next) => {
        if (cancel) {
          next.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = next;
        if (videoRef.current) {
          videoRef.current.srcObject = next;
          void videoRef.current.play();
        }
      })
      .catch(() => setError("Caméra refusée. Vous pouvez aussi charger une photo."));
    return () => {
      cancel = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [settings.facingMode, settings.resolution]);

  async function analyse(dataUrl: string) {
    setBusy("Analyse de la feuille…");
    setError("");
    try {
      const image = await compressDataUrl(dataUrl, 1400, 0.72);
      const detection = detectSheet(image.raster, { maxWidth: 1100 });
      let found = detection.cards;
      if (found.length === 0) {
        found = fallbackQuads(image.raster.width, image.raster.height)
          .map((corners) => analyseCard(image.raster, corners))
          .filter((card): card is DetectedCard => Boolean(card));
      }
      const sheet: SheetRecord = {
        id: uid("sheet"),
        name: `Feuille ${sheetCount + 1}`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        imageDataUrl: image.url,
        cards: found.map((card, index) => toRecord(image.raster, card, index)),
      };
      onCreated(sheet);
    } catch {
      setError("Impossible d'analyser cette image.");
    } finally {
      setBusy("");
    }
  }

  function shoot() {
    const video = videoRef.current;
    if (!video?.videoWidth) {
      setError("La caméra n'est pas encore prête.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    void analyse(canvas.toDataURL("image/jpeg", 0.85));
  }

  return (
    <section className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">Prise de vue</p>
          <h1>Photographier la feuille</h1>
        </div>
        <button type="button" className="btn ghost" onClick={onBack}>
          Retour
        </button>
      </header>
      <p className="lead">Cadrez la feuille entière, de préférence sur un fond sombre. Les trois cartons seront cherchés automatiquement.</p>
      <div className="stage tall">
        <video ref={videoRef} autoPlay playsInline muted />
      </div>
      {error ? <p className="error">{error}</p> : null}
      {busy ? <p className="status">{busy}</p> : null}
      <div className="actions">
        <button type="button" className="btn primary" onClick={shoot} disabled={Boolean(busy)}>
          Prendre la photo
        </button>
        <label className="btn">
          Charger une image
          <input
            className="file-input"
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === "string") void analyse(reader.result);
              };
              reader.readAsDataURL(file);
            }}
          />
        </label>
      </div>
    </section>
  );
}
