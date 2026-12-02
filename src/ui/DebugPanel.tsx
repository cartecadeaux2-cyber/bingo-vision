import type { DebugSnapshot } from "./visionLoop";

export function DebugPanel({
  snapshot,
  phase,
  open,
}: {
  snapshot: DebugSnapshot | null;
  phase: string;
  open: boolean;
}) {
  if (!open) return null;
  return (
    <aside className="debug-panel">
      <h3>Diagnostic</h3>
      <p>
        Caméra {snapshot ? snapshot.cameraFps.toFixed(0) : "0"} img/s · Vision{" "}
        {snapshot ? snapshot.visionFps.toFixed(1) : "0"} img/s
      </p>
      <p>
        Cartons vus {snapshot?.detected ?? 0} · associés {snapshot?.matched ?? 0} · {phase}
      </p>
      {snapshot?.note ? <p>{snapshot.note}</p> : null}
      <ul>
        {(snapshot?.cells ?? []).map((cell) => (
          <li key={`${cell.cardId}-${cell.row}-${cell.col}`}>
            case [{cell.row},{cell.col}] {cell.number ?? "—"} · confiance {cell.score.toFixed(2)} ·{" "}
            {cell.marked ? "masquée" : "visible"}
          </li>
        ))}
      </ul>
    </aside>
  );
}
