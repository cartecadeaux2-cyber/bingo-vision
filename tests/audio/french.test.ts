import { describe, expect, it } from "vitest";
import { drawSteps, frenchList, frenchNumber, spokenDraw } from "../../src/audio/french";

describe("nombres en français", () => {
  it("dit les numéros du loto comme un animateur", () => {
    expect(frenchNumber(1)).toBe("un");
    expect(frenchNumber(16)).toBe("seize");
    expect(frenchNumber(21)).toBe("vingt et un");
    expect(frenchNumber(42)).toBe("quarante-deux");
    expect(frenchNumber(70)).toBe("soixante-dix");
    expect(frenchNumber(71)).toBe("soixante et onze");
    expect(frenchNumber(80)).toBe("quatre-vingts");
    expect(frenchNumber(81)).toBe("quatre-vingt-un");
    expect(frenchNumber(90)).toBe("quatre-vingt-dix");
  });
});

describe("ordre des annonces", () => {
  it("fait passer plus qu'un avant la voix du numéro", () => {
    const speech = spokenDraw([{ type: "ONE_AWAY", name: "Masca", phase: 1 }]);
    expect(speech.oneAway).toEqual(["Masca"]);
    expect(drawSteps(27, speech).map((step) => step.kind)).toEqual(["one-away", "number"]);
  });

  it("dit le numéro, puis la victoire, puis le plus qu'un de la manche suivante", () => {
    const speech = spokenDraw([
      { type: "BINGO", name: "Masca", phase: 1 },
      { type: "ONE_AWAY", name: "Léo", phase: 2 },
    ]);
    expect(speech.wins).toEqual(["Une ligne pour Masca."]);
    expect(drawSteps(12, speech).map((step) => step.kind)).toEqual(["number", "win", "one-away"]);
  });

  it("annonce le carton plein et regroupe les prénoms", () => {
    const speech = spokenDraw([
      { type: "FULL_CARD", name: "Masca", phase: 3 },
      { type: "FULL_CARD", name: "Léo", phase: 3 },
    ]);
    expect(speech.wins).toEqual([`Carton plein pour ${frenchList(["Masca", "Léo"])}.`]);
    expect(drawSteps(90, speech).map((step) => step.kind)).toEqual(["number", "win"]);
  });
});
