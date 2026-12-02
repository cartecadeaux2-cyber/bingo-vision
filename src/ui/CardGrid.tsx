export interface GridCell {
  row: number;
  col: number;
  number: number | null;
  hasNumber: boolean;
  marked?: boolean;
  status?: "ok" | "check" | "empty" | "manual";
}

export function CardGrid({
  cells,
  onToggle,
  compact = false,
}: {
  cells: GridCell[];
  onToggle?: (row: number, col: number) => void;
  compact?: boolean;
}) {
  const ordered = [...cells].sort((a, b) => a.row - b.row || a.col - b.col);
  return (
    <div className={`bingo-grid${compact ? " compact" : ""}`} role="grid">
      {ordered.map((cell) => {
        const className = [
          "bingo-cell",
          cell.hasNumber ? "" : "empty",
          cell.marked ? "marked" : "",
          cell.status === "check" ? "check" : "",
          cell.status === "ok" || cell.status === "manual" ? "ok" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <button
            key={`${cell.row}-${cell.col}`}
            type="button"
            className={className}
            disabled={!onToggle}
            onClick={() => onToggle?.(cell.row, cell.col)}
          >
            {cell.hasNumber ? (cell.number ?? "·") : ""}
          </button>
        );
      })}
    </div>
  );
}
