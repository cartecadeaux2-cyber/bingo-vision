import { describe, expect, it } from "vitest";
import { applyH, homographyDestToSrc, orderQuad } from "../../src/vision/geometry";
import { frenchList } from "../../src/audio/french";
import { assessOcr } from "../../src/ocr/assess";
import { identifyByNumbers, matchCards, occupancyMask } from "../../src/vision/match";

describe("géométrie", () => {
  it("renvoie les coins de destination vers le quadrilatère source", () => {
    const src = [
      { x: 12, y: 20 },
      { x: 210, y: 8 },
      { x: 230, y: 140 },
      { x: 4, y: 150 },
    ];
    const dst = [
      { x: 0, y: 0 },
      { x: 299, y: 0 },
      { x: 299, y: 149 },
      { x: 0, y: 149 },
    ];
    const homography = homographyDestToSrc(dst, src);
    expect(homography).not.toBeNull();
    if (!homography) return;
    dst.forEach((point, index) => {
      const mapped = applyH(homography, point.x, point.y);
      expect(mapped.x).toBeCloseTo(src[index].x, 1);
      expect(mapped.y).toBeCloseTo(src[index].y, 1);
    });
  });

  it("ordonne un quadrilatère", () => {
    const ordered = orderQuad([
      { x: 100, y: 80 },
      { x: 0, y: 90 },
      { x: 10, y: 0 },
      { x: 90, y: 5 },
    ]);
    expect(ordered[0]).toEqual({ x: 10, y: 0 });
    expect(ordered[1].x).toBeGreaterThan(ordered[0].x);
    expect(ordered[3].y).toBeGreaterThan(ordered[0].y);
  });
});

describe("association des cartons", () => {
  it("associe deux masques différents sans les échanger", () => {
    const first = occupancyMask([
      { row: 0, col: 1, hasNumber: true },
      { row: 0, col: 4, hasNumber: true },
      { row: 1, col: 0, hasNumber: true },
      { row: 2, col: 8, hasNumber: true },
    ]);
    const second = occupancyMask([
      { row: 0, col: 0, hasNumber: true },
      { row: 1, col: 3, hasNumber: true },
      { row: 1, col: 6, hasNumber: true },
      { row: 2, col: 2, hasNumber: true },
    ]);
    const matches = matchCards(
      [
        { id: "a", mask: first },
        { id: "b", mask: second },
      ],
      [
        { mask: second, corners: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] },
        { mask: first, corners: [{ x: 40, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 10 }, { x: 40, y: 10 }] },
      ],
    );
    expect(matches).toHaveLength(2);
    expect(matches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ cardId: "b", liveIndex: 0 }),
        expect.objectContaining({ cardId: "a", liveIndex: 1 }),
      ]),
    );
  });
});

describe("identité par quelques numéros", () => {
  const numbers = (values: (number | null)[]) => {
    const grid: (number | null)[] = Array(27).fill(null);
    values.forEach((value, index) => {
      grid[index] = value;
    });
    return grid;
  };

  it("reconnaît le carton dès que trois numéros collent", () => {
    const lucas = numbers([null, 19, 26, null, null, 53]);
    const emma = numbers([1, null, 20, null, 42]);
    const seen = numbers([null, 19, 26, null, null, 53]);
    expect(identifyByNumbers(
      [
        { id: "lucas", numbers: lucas },
        { id: "emma", numbers: emma },
      ],
      seen,
    )?.id).toBe("lucas");
  });

  it("refuse une lecture qui contredit le carton", () => {
    const lucas = numbers([null, 19, 26, null, null, 53]);
    const seen = numbers([null, 19, 26, null, null, 61]);
    expect(identifyByNumbers([{ id: "lucas", numbers: lucas }], seen)).toBeNull();
  });
});

describe("lecture et annonces", () => {
  it("forme une liste française", () => {
    expect(frenchList(["Lucas"])).toBe("Lucas");
    expect(frenchList(["Lucas", "Thomas"])).toBe("Lucas et Thomas");
    expect(frenchList(["Lucas", "Thomas", "Emma"])).toBe("Lucas, Thomas et Emma");
  });

  it("signale une lecture OCR douteuse sans l'imposer", () => {
    expect(assessOcr(1, "17", 90).status).toBe("ok");
    expect(assessOcr(1, "42", 90).status).toBe("check");
    expect(assessOcr(4, "4l", 40).status).toBe("check");
    expect(assessOcr(0, "xx", 10).status).toBe("reject");
  });
});
