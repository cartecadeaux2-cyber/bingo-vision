import type { Point } from "../types";
import { bboxIou } from "./geometry";

export function occupancyMask(cells: { row: number; col: number; hasNumber: boolean }[]): boolean[] {
  const mask = Array<boolean>(27).fill(false);
  for (const cell of cells) {
    if (cell.row < 0 || cell.row > 2 || cell.col < 0 || cell.col > 8) continue;
    if (cell.hasNumber) mask[cell.row * 9 + cell.col] = true;
  }
  return mask;
}

export function maskAgreement(template: boolean[], live: boolean[]): number {
  let score = 0;
  for (let i = 0; i < 27; i += 1) {
    if (template[i] === live[i]) score += 1;
    else if (!template[i] && live[i]) score -= 1.4;
    else score -= 0.35;
  }
  return score / 27;
}

export interface MatchCandidate {
  id: string;
  mask: boolean[];
  corners?: Point[];
}

export interface LiveCard {
  mask: boolean[];
  corners: Point[];
}

export interface CardMatch {
  cardId: string;
  liveIndex: number;
  score: number;
}

export function matchCards(
  templates: MatchCandidate[],
  live: LiveCard[],
  previous: Map<string, Point[]> = new Map(),
): CardMatch[] {
  const pairs: { cardId: string; liveIndex: number; score: number }[] = [];
  for (const template of templates) {
    for (let liveIndex = 0; liveIndex < live.length; liveIndex += 1) {
      let score = maskAgreement(template.mask, live[liveIndex].mask);
      const prev = previous.get(template.id);
      if (prev && bboxIou(prev, live[liveIndex].corners) > 0.25) score += 0.06;
      pairs.push({ cardId: template.id, liveIndex, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const usedCards = new Set<string>();
  const usedLive = new Set<number>();
  const matches: CardMatch[] = [];
  for (const pair of pairs) {
    if (pair.score < 0.62) continue;
    if (usedCards.has(pair.cardId) || usedLive.has(pair.liveIndex)) continue;
    const rival = pairs.find(
      (other) =>
        other.score > pair.score - 0.05 &&
        other !== pair &&
        !usedCards.has(other.cardId) &&
        !usedLive.has(other.liveIndex) &&
        (other.cardId === pair.cardId || other.liveIndex === pair.liveIndex),
    );
    if (rival && pair.score - rival.score < 0.04 && pair.score < 0.8) continue;
    usedCards.add(pair.cardId);
    usedLive.add(pair.liveIndex);
    matches.push(pair);
  }
  return matches;
}
