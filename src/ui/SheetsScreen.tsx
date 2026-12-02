import type { SheetRecord } from "../types";
import { CardGrid } from "./CardGrid";

export function SheetsScreen({
  sheets,
  onBack,
  onCapture,
  onOpen,
  onDelete,
  onExport,
  onImport,
}: {
  sheets: SheetRecord[];
  onBack: () => void;
  onCapture: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onExport: () => void;
  onImport: (file: File) => void;
}) {
  return (
    <section className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">Configuration</p>
          <h1>Feuilles</h1>
        </div>
        <button type="button" className="btn ghost" onClick={onBack}>
          Menu
        </button>
      </header>
      <p className="lead">
        Une feuille physique contient trois cartons. La photo sert à les enregistrer. On ne la refait pas à chaque partie.
      </p>
      <div className="actions">
        <button type="button" className="btn primary" onClick={onCapture}>
          Photographier une feuille
        </button>
        <button type="button" className="btn" onClick={onExport}>
          Exporter
        </button>
        <label className="btn">
          Importer
          <input
            className="file-input"
            type="file"
            accept="application/json"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onImport(file);
              event.target.value = "";
            }}
          />
        </label>
      </div>
      <div className="sheet-list">
        {sheets.map((sheet) => (
          <article key={sheet.id} className="sheet-card">
            <header>
              <h2>{sheet.name}</h2>
              <span>{sheet.cards.length} carton(s)</span>
            </header>
            <div className="mini-row">
              {sheet.cards.map((card) => (
                <CardGrid key={card.id} cells={card.cells} compact />
              ))}
            </div>
            <div className="actions">
              <button type="button" className="btn" onClick={() => onOpen(sheet.id)}>
                Vérifier
              </button>
              <button type="button" className="btn danger" onClick={() => onDelete(sheet.id)}>
                Supprimer
              </button>
            </div>
          </article>
        ))}
        {sheets.length === 0 ? <p className="empty-note">Aucune feuille enregistrée dans ce navigateur.</p> : null}
      </div>
    </section>
  );
}
