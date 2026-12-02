import type { PlayerDraft, SheetRecord } from "../types";
import { CardGrid } from "./CardGrid";

export function PlayersScreen({
  sheets,
  players,
  onChange,
  onBack,
  onStart,
  error,
}: {
  sheets: SheetRecord[];
  players: PlayerDraft[];
  onChange: (players: PlayerDraft[]) => void;
  onBack: () => void;
  onStart: () => void;
  error: string;
}) {
  const chosen = players.filter((player) => player.name.trim() && player.cardId);
  const duplicate = new Set(chosen.map((player) => player.cardId)).size !== chosen.length;

  function patch(id: string, partial: Partial<PlayerDraft>) {
    onChange(players.map((player) => (player.id === id ? { ...player, ...partial } : player)));
  }

  return (
    <section className="screen">
      <header className="screen-head">
        <div>
          <p className="eyebrow">Table</p>
          <h1>Joueurs</h1>
        </div>
        <button type="button" className="btn ghost" onClick={onBack}>
          Menu
        </button>
      </header>
      <p className="lead">Chaque joueur garde le même carton pour la ligne, les deux lignes, puis le carton plein.</p>
      <div className="player-setup">
        {players.map((player, index) => {
          const sheet = sheets.find((item) => item.id === player.sheetId);
          const card = sheet?.cards.find((item) => item.id === player.cardId);
          return (
            <article key={player.id} className="player-card">
              <h2>Joueur {index + 1}</h2>
              <label className="field">
                Prénom
                <input
                  value={player.name}
                  placeholder="Prénom"
                  onChange={(event) => patch(player.id, { name: event.target.value })}
                />
              </label>
              <label className="field">
                Feuille
                <select
                  value={player.sheetId}
                  onChange={(event) => patch(player.id, { sheetId: event.target.value, cardId: "" })}
                >
                  <option value="">Choisir</option>
                  {sheets.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Carton
                <select
                  value={player.cardId}
                  onChange={(event) => patch(player.id, { cardId: event.target.value })}
                  disabled={!sheet}
                >
                  <option value="">Choisir</option>
                  {sheet?.cards.map((item, cardIndex) => (
                    <option key={item.id} value={item.id}>
                      Carton {cardIndex + 1}
                    </option>
                  ))}
                </select>
              </label>
              {card ? <CardGrid cells={card.cells} compact /> : null}
            </article>
          );
        })}
      </div>
      {duplicate ? <p className="error">Deux joueurs ne peuvent pas partager le même carton.</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="actions">
        <button type="button" className="btn primary" disabled={chosen.length === 0 || duplicate} onClick={onStart}>
          Commencer
        </button>
      </div>
    </section>
  );
}
