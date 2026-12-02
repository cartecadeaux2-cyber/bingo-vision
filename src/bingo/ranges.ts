/** Plages d'un carton 90 boules. Indice de relecture, jamais une obligation. */
export function columnRange(col: number): [number, number] | null {
  if (col < 0 || col > 8) return null;
  if (col === 0) return [1, 9];
  if (col === 8) return [80, 90];
  const start = col * 10;
  return [start, start + 9];
}

export function inColumnRange(col: number, value: number): boolean {
  const range = columnRange(col);
  if (!range) return false;
  return value >= range[0] && value <= range[1];
}
