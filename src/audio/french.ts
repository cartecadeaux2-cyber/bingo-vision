export function frenchList(names: string[]): string {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  if (clean.length <= 1) return clean[0] ?? "";
  if (clean.length === 2) return `${clean[0]} et ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")} et ${clean[clean.length - 1]}`;
}

const SMALL = [
  "zéro",
  "un",
  "deux",
  "trois",
  "quatre",
  "cinq",
  "six",
  "sept",
  "huit",
  "neuf",
  "dix",
  "onze",
  "douze",
  "treize",
  "quatorze",
  "quinze",
  "seize",
];

export function frenchNumber(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 99) return String(value);
  if (value < 17) return SMALL[value];
  if (value < 20) return `dix-${SMALL[value - 10]}`;
  if (value < 70) {
    const tens = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"][Math.floor(value / 10)];
    const unit = value % 10;
    if (unit === 0) return tens;
    if (unit === 1) return `${tens} et un`;
    return `${tens}-${SMALL[unit]}`;
  }
  if (value < 80) {
    if (value === 71) return "soixante et onze";
    return `soixante-${frenchNumber(value - 60)}`;
  }
  if (value === 80) return "quatre-vingts";
  return `quatre-vingt-${frenchNumber(value - 80)}`;
}

export interface DrawSpeech {
  oneAway: string[];
  wins: string[];
}

export function spokenDraw(events: { type: string; name?: string; phase: number }[]): DrawSpeech {
  const oneAway: string[] = [];
  const grouped = new Map<number, string[]>();
  for (const event of events) {
    const name = event.name?.trim();
    if (!name) continue;
    if (event.type === "ONE_AWAY") {
      if (!oneAway.includes(name)) oneAway.push(name);
      continue;
    }
    if (event.type !== "BINGO" && event.type !== "FULL_CARD") continue;
    const names = grouped.get(event.phase) ?? [];
    if (!names.includes(name)) names.push(name);
    grouped.set(event.phase, names);
  }
  const wins = [...grouped.entries()].map(([phase, names]) => {
    const who = frenchList(names);
    if (phase >= 3) return `Carton plein pour ${who}.`;
    if (phase === 2) return `Deux lignes pour ${who}.`;
    return `Une ligne pour ${who}.`;
  });
  return { oneAway, wins };
}

export type DrawStep =
  | { kind: "one-away"; names: string[] }
  | { kind: "number"; number: number }
  | { kind: "win"; lines: string[] };

/** Plus qu'un passe avant le numéro. Une victoire passe après le numéro, puis le plus qu'un de la manche suivante. */
export function drawSteps(number: number, speech: DrawSpeech): DrawStep[] {
  const close = speech.oneAway.length ? [{ kind: "one-away" as const, names: speech.oneAway }] : [];
  const say = { kind: "number" as const, number };
  const win = speech.wins.length ? [{ kind: "win" as const, lines: speech.wins }] : [];
  if (speech.wins.length) return [say, ...win, ...close];
  return [...close, say];
}
