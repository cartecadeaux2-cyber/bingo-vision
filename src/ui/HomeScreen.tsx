export function HomeScreen({
  sheetCount,
  canResume,
  onSheets,
  onPlay,
  onResume,
}: {
  sheetCount: number;
  canResume: boolean;
  onSheets: () => void;
  onPlay: () => void;
  onResume: () => void;
}) {
  return (
    <section className="screen home">
      <p className="eyebrow">Partie en direct</p>
      <h1>Bingo Vision</h1>
      <p className="lead">
        La photo enregistre les feuilles une fois. En partie, tu tapes le numéro qui sort : il se coche sur les bons cartons.
      </p>
      <ol className="steps">
        <li>
          <strong>Feuilles</strong>
          <span>{sheetCount ? `${sheetCount} enregistrée(s)` : "Aucune pour l'instant"}</span>
        </li>
        <li>
          <strong>Joueurs</strong>
          <span>Un prénom, une feuille</span>
        </li>
        <li>
          <strong>Table</strong>
          <span>Tu tapes le numéro sorti</span>
        </li>
      </ol>
      <div className="actions">
        <button type="button" className="btn primary" onClick={onSheets}>
          Configurer les feuilles
        </button>
        <button type="button" className="btn" onClick={onPlay} disabled={sheetCount === 0}>
          Joueurs et partie
        </button>
        {canResume ? (
          <button type="button" className="btn ghost" onClick={onResume}>
            Reprendre la partie
          </button>
        ) : null}
      </div>
    </section>
  );
}
