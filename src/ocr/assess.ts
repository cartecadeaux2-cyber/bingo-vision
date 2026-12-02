import { inColumnRange } from "../bingo/ranges";

export interface OcrAssessment {
  number: number | null;
  status: "ok" | "check" | "reject";
  note: string;
}

export function assessOcr(col: number, raw: string, confidence: number): OcrAssessment {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return { number: null, status: "reject", note: "Aucun chiffre lu" };
  const value = Number.parseInt(digits, 10);
  if (!Number.isFinite(value) || value < 1 || value > 90) {
    return { number: null, status: "reject", note: "Lecture hors de 1 à 90" };
  }
  if (!inColumnRange(col, value)) {
    return { number: value, status: "check", note: "Hors de la colonne habituelle" };
  }
  if (confidence < 65) return { number: value, status: "check", note: "Confiance faible" };
  return { number: value, status: "ok", note: "" };
}
