import { useEffect, useMemo, useRef, useState } from "react";
import { cardPreview, loadRaster } from "../calibration/browser";
import { assessOcr } from "../ocr/assess";
import { readStoredCell } from "../ocr/fill";
import { cellCanvas } from "../ocr/preprocess";
import { recognizeDigits } from "../ocr/recognize";
import type { CardRecord, Point, SheetRecord, StoredCell } from "../types";
import { uid } from "../types";
import { analyseCard } from "../vision/detect";
import type { Raster } from "../vision/image";

function cellQuad(corners: Point[], row: number, col: number): Point[] {
  const at = (u: number, v: number): Point => {
    const [tl, tr, br, bl] = corners;
    return {
      x: (1 - u) * (1 - v) * tl.x + u * (1 - v) * tr.x + u * v * br.x + (1 - u) * v * bl.x,
      y: (1 - u) * (1 - v) * tl.y + u * (1 - v) * tr.y + u * v * br.y + (1 - u) * v * bl.y,
    };
  };
  return [at(col / 9, row / 3), at((col + 1) / 9, row / 3), at((col + 1) / 9, (row + 1) / 3), at(col / 9, (row + 1) / 3)];
}

export function ValidateScreen({
  sheet,
  onBack,
  onSave,
}: {
  sheet: SheetRecord;
  onBack: () => void;
  onSave: (sheet: SheetRecord) => void;
}) {
  const [draft, setDraft] = useState(sheet);
  const [active, setActive] = useState(0);
  const [name, setName] = useState(sheet.name);
  const [raster, setRaster] = useState<Raster | null>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancel = false;
    void loadRaster(sheet.imageDataUrl)
      .then((image) => {
        if (!cancel) setRaster(image);
      })
      .catch(() => setError("Image de la feuille illisible."));
    return () => {
      cancel = true;
    };
  }, [sheet.imageDataUrl]);

  const card = draft.cards[active];
  const missing = useMemo(
    () => draft.cards.some((item) => item.cells.some((cell) => cell.hasNumber && cell.number == null)),
    [draft.cards],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const image = new Image();
    image.onload = () => {
      if (!canvas) return;
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(image, 0, 0);
      draft.cards.forEach((item, index) => {
        context.beginPath();
        item.corners.forEach((point, pointIndex) => {
          if (pointIndex === 0) context.moveTo(point.x, point.y);
          else context.lineTo(point.x, point.y);
        });
        context.closePath();
        context.lineWidth = index === active ? 8 : 3;
        context.strokeStyle = index === active ? "#e07a3d" : "rgba(255,255,255,0.7)";
        context.stroke();
      });
    };
    image.src = sheet.imageDataUrl;
  }, [sheet.imageDataUrl, draft.cards, active]);

  function updateCell(row: number, col: number, patch: Partial<StoredCell>) {
    setDraft((current) => ({
      ...current,
      cards: current.cards.map((item, index) =>
        index === active
          ? { ...item, cells: item.cells.map((cell) => (cell.row === row && cell.col === col ? { ...cell, ...patch } : cell)) }
          : item,
      ),
    }));
  }

  function retarget(corners: Point[]) {
    if (!raster || !card) return;
    const analysed = analyseCard(raster, corners);
    if (!analysed) return;
    const next: CardRecord = {
      ...card,
      corners: analysed.corners,
      previewDataUrl: cardPreview(raster, analysed.corners),
      cells: analysed.cells.map((cell) => {
        const previous = card.cells.find((item) => item.row === cell.row && item.col === cell.col);
        if (previous?.status === "manual" && previous.number != null && previous.hasNumber === cell.hasNumber) {
          return { ...previous, confidence: 1 };
        }
        return readStoredCell(raster, cell.corners, cell.row, cell.col, cell.hasNumber, cell.confidence);
      }),
    };
    setDraft((current) => ({
      ...current,
      cards: current.cards.map((item, index) => (index === active ? next : item)),
    }));
  }

  async function readNumbers() {
    if (!raster || !card) return;
    setError("");
    const analysed = analyseCard(raster, card.corners);
    const targets = card.cells.filter((cell) => cell.hasNumber);
    let done = 0;
    const updates = new Map<string, StoredCell>();
    try {
      for (const cell of targets) {
        done += 1;
        setProgress(`Lecture ${done} / ${targets.length}`);
        const source = analysed?.cells.find((item) => item.row === cell.row && item.col === cell.col);
        const corners = source?.corners ?? cellQuad(card.corners, cell.row, cell.col);
        const local = readStoredCell(raster, corners, cell.row, cell.col, true, cell.confidence);
        if (local.number != null) {
          updates.set(`${cell.row}:${cell.col}`, local);
          continue;
        }
        const canvas = cellCanvas(raster, corners);
        if (!canvas) continue;
        const reading = await recognizeDigits(canvas);
        const assessment = assessOcr(cell.col, reading.text, reading.confidence);
        updates.set(`${cell.row}:${cell.col}`, {
          ...cell,
          number: assessment.number,
          hasNumber: assessment.number != null || cell.hasNumber,
          confidence: Math.max(cell.confidence, reading.confidence / 100),
          status: assessment.status === "ok" ? "ok" : "check",
        });
      }
    } catch {
      setError("La lecture automatique est indisponible. Saisissez les numéros.");
    }
    setDraft((current) => ({
      ...current,
      cards: current.cards.map((item, index) =>
        index === active
          ? { ...item, cells: item.cells.map((cell) => updates.get(`${cell.row}:${cell.col}`) ?? cell) }
          : item,
      ),
    }));
    setProgress("");
  }

  function addCard() {
    if (!raster) return;
    const width = raster.width;
    const height = raster.height;
    const corners: Point[] = [
      { x: width * 0.12, y: height * 0.35 },
      { x: width * 0.88, y: height * 0.35 },
      { x: width * 0.88, y: height * 0.62 },
      { x: width * 0.12, y: height * 0.62 },
    ];
    const analysed = analyseCard(raster, corners);
    if (!analysed) return;
    const created = {
      id: uid("card"),
      index: draft.cards.length,
      corners: analysed.corners,
      previewDataUrl: cardPreview(raster, analysed.corners),
      cells: analysed.cells.map((cell) =>
        readStoredCell(raster, cell.corners, cell.row, cell.col, cell.hasNumber, cell.confidence),
      ),
    };
    setDraft((current) => ({ ...current, cards: [...current.cards, created] }));
    setActive(draft.cards.length);
  }

  return (
    <section className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">Vérification</p>
          <h1>Contrôler les cartons</h1>
        </div>
        <button type="button" className="btn ghost" onClick={onBack}>
          Retour
        </button>
      </header>
      <label className="field">
        Nom de la feuille
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <canvas ref={canvasRef} className="sheet-canvas" />
      <div className="tab-row">
        {draft.cards.map((item, index) => (
          <button key={item.id} type="button" className={`btn${index === active ? " primary" : ""}`} onClick={() => setActive(index)}>
            Carton {index + 1}
          </button>
        ))}
        <button type="button" className="btn" onClick={addCard}>
          Ajouter
        </button>
        {draft.cards.length > 1 ? (
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              setDraft((current) => ({ ...current, cards: current.cards.filter((_, index) => index !== active) }));
              setActive(0);
            }}
          >
            Retirer ce carton
          </button>
        ) : null}
      </div>
      {card ? (
        <>
          {card.previewDataUrl ? <img className="card-preview" src={card.previewDataUrl} alt="" /> : null}
          <p className="hint">
            Ajustez les coins en X et Y, puis appliquez le cadrage. Une case ambre doit être relue. Une case verte est confirmée.
          </p>
          <CornerNudge corners={card.corners} onCommit={retarget} />
          <div className="editor-grid">
            {card.cells
              .slice()
              .sort((a, b) => a.row - b.row || a.col - b.col)
              .map((cell) => (
                <label key={`${cell.row}-${cell.col}`} className={`edit-cell ${cell.status}`}>
                  <input
                    inputMode="numeric"
                    value={cell.hasNumber ? (cell.number ?? "") : ""}
                    aria-label={`Ligne ${cell.row + 1} colonne ${cell.col + 1}`}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, "").slice(0, 2);
                      if (!digits) {
                        updateCell(cell.row, cell.col, { number: null, hasNumber: false, status: "empty", confidence: 1 });
                        return;
                      }
                      updateCell(cell.row, cell.col, {
                        number: Number(digits),
                        hasNumber: true,
                        status: "manual",
                        confidence: 1,
                      });
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateCell(cell.row, cell.col, {
                        hasNumber: !cell.hasNumber,
                        number: cell.hasNumber ? null : cell.number,
                        status: cell.hasNumber ? "empty" : "manual",
                        confidence: 1,
                      })
                    }
                  >
                    {cell.hasNumber ? "vide" : "numéro"}
                  </button>
                </label>
              ))}
          </div>
        </>
      ) : (
        <p className="empty-note">Aucun carton. Ajoutez-en un et cadrez-le sur la photo.</p>
      )}
      {progress ? <p className="status">{progress}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="actions">
        <button type="button" className="btn" onClick={() => void readNumbers()} disabled={!card || Boolean(progress)}>
          Lire les numéros
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={missing || draft.cards.length === 0}
          onClick={() => onSave({ ...draft, name: name.trim() || draft.name, updatedAt: Date.now() })}
        >
          Enregistrer la feuille
        </button>
      </div>
      {missing ? <p className="hint">Chaque case occupée doit avoir un numéro, ou être marquée vide.</p> : null}
    </section>
  );
}

function CornerNudge({ corners, onCommit }: { corners: Point[]; onCommit: (corners: Point[]) => void }) {
  const [local, setLocal] = useState(corners);
  useEffect(() => setLocal(corners), [corners]);
  return (
    <div className="nudge">
      {["Haut gauche", "Haut droit", "Bas droit", "Bas gauche"].map((label, index) => (
        <fieldset key={label}>
          <legend>{label}</legend>
          <label>
            X
            <input
              type="number"
              value={Math.round(local[index].x)}
              onChange={(event) => {
                const next = local.map((point, pointIndex) =>
                  pointIndex === index ? { ...point, x: Number(event.target.value) } : point,
                );
                setLocal(next);
              }}
            />
          </label>
          <label>
            Y
            <input
              type="number"
              value={Math.round(local[index].y)}
              onChange={(event) => {
                const next = local.map((point, pointIndex) =>
                  pointIndex === index ? { ...point, y: Number(event.target.value) } : point,
                );
                setLocal(next);
              }}
            />
          </label>
        </fieldset>
      ))}
      <button type="button" className="btn" onClick={() => onCommit(local)}>
        Appliquer le cadrage
      </button>
    </div>
  );
}
