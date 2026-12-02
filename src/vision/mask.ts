import { clamp } from "./image";

export interface MaskOptions {
  markAt: number;
  clearAt: number;
  markFrames: number;
  clearFrames: number;
}

export const defaultMaskOptions: MaskOptions = {
  markAt: 0.7,
  clearAt: 0.4,
  markFrames: 3,
  clearFrames: 6,
};

export function strokeEnergy(data: Uint8Array, width: number, height: number): number {
  let energy = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const blur =
        (data[i - width - 1] +
          data[i - width] +
          data[i - width + 1] +
          data[i - 1] +
          data[i] +
          data[i + 1] +
          data[i + width - 1] +
          data[i + width] +
          data[i + width + 1]) /
        9;
      const delta = blur - data[i];
      if (delta > 10) energy += delta;
      count += 1;
    }
  }
  return count ? energy / count : 0;
}

export function centeredMad(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  if (!length) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < length; i += 1) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= length;
  meanB /= length;
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum += Math.abs(a[i] - meanA - (b[i] - meanB));
  return sum / (length * 255);
}

/**
 * 0 = la case ressemble encore à la référence (numéro visible).
 * 1 = le numéro a disparu sous un masque, souvent une pièce cuivrée.
 */
export function maskConfidence(ref: Uint8Array, live: Uint8Array, width: number, height: number, copper = 0): number {
  const refEnergy = strokeEnergy(ref, width, height);
  const liveEnergy = strokeEnergy(live, width, height);
  const inkLoss = clamp((refEnergy - liveEnergy) / (refEnergy + 0.35), 0, 1);
  const madScore = clamp((centeredMad(ref, live) - 0.015) / 0.14, 0, 1);
  let score = inkLoss * 0.72 + madScore * 0.28;
  if (inkLoss < 0.25) score *= 0.4;
  else if (copper >= 0.12) score = clamp(score + copper * 0.22, 0, 1);
  return clamp(score, 0, 1);
}

export class MaskConfirm {
  marked = false;
  private up = 0;
  private down = 0;

  constructor(private options: MaskOptions = defaultMaskOptions) {}

  configure(options: MaskOptions) {
    this.options = options;
  }

  resetStreaks() {
    this.up = 0;
    this.down = 0;
  }

  push(score: number): { marked: boolean; changed: boolean } {
    const previous = this.marked;
    if (score >= this.options.markAt) {
      this.up += 1;
      this.down = 0;
    } else if (score <= this.options.clearAt) {
      this.down += 1;
      this.up = 0;
    } else {
      this.up = 0;
      this.down = 0;
    }
    if (!this.marked && this.up >= this.options.markFrames) this.marked = true;
    if (this.marked && this.down >= this.options.clearFrames) this.marked = false;
    return { marked: this.marked, changed: this.marked !== previous };
  }
}
