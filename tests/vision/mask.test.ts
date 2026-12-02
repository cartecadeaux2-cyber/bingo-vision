import { describe, expect, it } from "vitest";
import { MaskConfirm, maskConfidence } from "../../src/vision/mask";

function patch(width: number, height: number, paint: (x: number, y: number) => number): Uint8Array {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data[y * width + x] = paint(x, y);
  }
  return data;
}

describe("masquage", () => {
  const width = 32;
  const height = 32;
  const reference = patch(width, height, (x, y) => {
    const digit = (x > 8 && x < 12 && y > 6 && y < 26) || (y > 14 && y < 18 && x > 8 && x < 24);
    return digit ? 25 : 235;
  });

  it("reste bas si la case ne change pas, même avec un autre éclairage", () => {
    const same = reference;
    const brighter = patch(width, height, (x, y) => Math.min(255, reference[y * width + x] + 30));
    expect(maskConfidence(reference, same, width, height, 0)).toBeLessThan(0.35);
    expect(maskConfidence(reference, brighter, width, height, 0)).toBeLessThan(0.4);
  });

  it("monte quand les chiffres disparaissent sous un disque", () => {
    const covered = patch(width, height, (x, y) => {
      const dx = x - 16;
      const dy = y - 16;
      return dx * dx + dy * dy < 110 ? 150 : 230;
    });
    expect(maskConfidence(reference, covered, width, height, 0.4)).toBeGreaterThan(0.7);
  });

  it("confirme sur 3 images et retire sur 6", () => {
    const tracker = new MaskConfirm();
    expect(tracker.push(0.95).marked).toBe(false);
    expect(tracker.push(0.95).marked).toBe(false);
    expect(tracker.push(0.92).marked).toBe(true);
    expect(tracker.push(0.96).changed).toBe(false);
    for (let i = 0; i < 5; i += 1) expect(tracker.push(0.1).marked).toBe(true);
    expect(tracker.push(0.1).marked).toBe(false);
  });

  it("ignore une image isolée dans la zone incertaine", () => {
    const tracker = new MaskConfirm();
    tracker.push(0.9);
    tracker.push(0.55);
    const third = tracker.push(0.9);
    expect(third.marked).toBe(false);
  });
});
