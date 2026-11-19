import { describe, expect, it } from "vitest";
import { actOnFeedbackRows, dottedLine, EBI_TARGET, BODY_PT, BOTTOM, CONTENT_W, CROP_MAX_H, EXTENDED_MAX_H, FOOTER_Y, LINE_H, MARGIN, PAGE_H, TOP, fitHandwriting, fitImage, flowGroups, handwritingLineHeight, HANDWRITING_LINE_MM, rowInk, isExtendedAnswer, keywordLine, needsNewPage, printedQuestionText, questionGroups } from "./marked-papers-layout";

describe("which answers are extended", () => {
  it("counts a question typed as extended, whatever its marks", () => expect(isExtendedAnswer({ type: "extended", max_marks: 4 })).toBe(true));
  it("counts a question worth six marks or more, whatever its type", () => {
    expect(isExtendedAnswer({ type: "short", max_marks: 6 })).toBe(true);
    expect(isExtendedAnswer({ type: null, max_marks: 9 })).toBe(true);
  });
  it("leaves ordinary questions alone", () => {
    expect(isExtendedAnswer({ type: "short", max_marks: 5 })).toBe(false);
    expect(isExtendedAnswer({ type: "calculation", max_marks: 3 })).toBe(false);
    expect(isExtendedAnswer({ max_marks: 1 })).toBe(false);
  });
});

describe("page set-up", () => {
  it("has 25 mm margins on A4, with the footer inside the bottom margin", () => {
    expect(MARGIN).toBe(25);
    expect(CONTENT_W).toBe(210 - 2 * MARGIN);
    expect(BOTTOM).toBe(PAGE_H - MARGIN);
    expect(FOOTER_Y).toBeGreaterThan(BOTTOM);
    expect(FOOTER_Y).toBeLessThan(PAGE_H - 5);
  });
  it("sets body text at 11 point with line spacing between 1.0 and 1.2", () => {
    const pointMm = 25.4 / 72;
    expect(BODY_PT).toBe(11);
    expect(LINE_H / (BODY_PT * pointMm)).toBeGreaterThanOrEqual(1);
    expect(LINE_H / (BODY_PT * pointMm)).toBeLessThanOrEqual(1.2);
  });
});

describe("image size", () => {
  it("gives every answer the full content width", () => {
    expect(fitImage(1600, 800, CONTENT_W, EXTENDED_MAX_H)).toEqual({ w: 160, h: 80 });
    expect(fitImage(1600, 400, CONTENT_W, CROP_MAX_H)).toEqual({ w: 160, h: 40 });
  });
  it("caps an extended answer at 150 mm high and keeps its shape", () => {
    const z = fitImage(1000, 2000, CONTENT_W, EXTENDED_MAX_H);
    expect(z.h).toBe(150);
    expect(z.w).toBeCloseTo(75, 9);
  });
  it("is more than twice as tall as a short answer's limit for the same tall image", () => {
    expect(fitImage(1000, 2000, CONTENT_W, EXTENDED_MAX_H).h).toBeGreaterThan(2 * fitImage(1000, 2000, CONTENT_W, CROP_MAX_H).h);
  });
  it("keeps a short answer compact", () => expect(fitImage(1000, 1000, CONTENT_W, CROP_MAX_H)).toEqual({ w: 70, h: 70 }));
  it("gives no size to an image with no pixels", () => expect(fitImage(0, 0, CONTENT_W, EXTENDED_MAX_H)).toEqual({ w: 0, h: 0 }));
});

describe("which pieces of a question share a page", () => {
  it("keeps a short question in one piece, feedback included", () => {
    expect(questionGroups(12, [40, 30], 9, false)).toEqual([[12, 40, 30, 9]]);
    expect(questionGroups(12, [40], 0, false)).toEqual([[12, 40]]);
  });
  it("lets an extended answer continue, with its heading on the first piece and its feedback whole", () => {
    expect(questionGroups(12, [150, 150, 4.6], 9, true)).toEqual([[12, 150], [150], [4.6], [9]]);
  });
  it("copes with an extended question that has no answer or no feedback", () => {
    expect(questionGroups(12, [], 9, true)).toEqual([[12], [9]]);
    expect(questionGroups(12, [50], 0, true)).toEqual([[12, 50]]);
  });
  it("gives one height per piece drawn", () => {
    for (const extended of [false, true]) expect(questionGroups(12, [1, 2, 3], 9, extended).flat()).toEqual([12, 1, 2, 3, 9]);
  });
});

describe("flowing groups down the page", () => {
  it("stacks pieces that fit without a page break", () => {
    expect(flowGroups([[50], [60]], 100)).toEqual({ placed: [{ y: 100, newPage: false }, { y: 150, newPage: false }], end: 210 });
  });
  it("moves a whole group to the next page when its last piece would pass the bottom", () => {
    const { placed, end } = flowGroups([[10, 40, 10]], 230);
    expect(placed).toEqual([{ y: TOP, newPage: true }, { y: TOP + 10, newPage: false }, { y: TOP + 50, newPage: false }]);
    expect(end).toBe(TOP + 60);
  });
  it("continues an extended answer on the next page", () => {
    const { placed, end } = flowGroups([[150], [150]], 60);
    expect(placed).toEqual([{ y: 60, newPage: false }, { y: TOP, newPage: true }]);
    expect(end).toBe(TOP + 150);
  });
  it("runs a long transcript over as many pages as it needs", () => {
    const { placed } = flowGroups(Array.from({ length: 150 }, () => [LINE_H]), 200);
    expect(placed.filter((p) => p.newPage)).toHaveLength(3);
    for (const p of placed) expect(p.y + LINE_H).toBeLessThanOrEqual(BOTTOM);
  });
  it("never moves a group that is already at the top of a page", () => {
    expect(flowGroups([[400]], TOP).placed).toEqual([{ y: TOP, newPage: false }]);
  });
  it("ends where it started when there is nothing to place", () => expect(flowGroups([], 42)).toEqual({ placed: [], end: 42 }));
});

describe("keeping a block whole", () => {
  it("starts a new page when the block would pass the bottom", () => expect(needsNewPage(250, 40)).toBe(true));
  it("stays put when it fits, or when it is already at the top", () => {
    expect(needsNewPage(200, 40)).toBe(false);
    expect(needsNewPage(TOP, 400)).toBe(false);
  });
});

describe("the question wording printed on the sheet", () => {
  it("leaves off a tag in square brackets at the start", () => {
    expect(printedQuestionText("[Standard tier] Name the state of matter shown.")).toBe("Name the state of matter shown.");
    expect(printedQuestionText(" [Higher] [AO2]  Calculate the Rf value.")).toBe("Calculate the Rf value.");
  });
  it("keeps square brackets that are part of the question", () => {
    expect(printedQuestionText("Calculate the energy. [3 marks]")).toBe("Calculate the energy. [3 marks]");
    expect(printedQuestionText("Name the state.")).toBe("Name the state.");
    expect(printedQuestionText("Which part lets light in?\nOptions: A Iris | B Cornea | C Pupil | D Retina")).toBe("Which part lets light in?");
  });
});

describe("the key word line", () => {
  it("labels one term, even one of two words", () => {
    expect(keywordLine("insoluble")).toBe("Key word: insoluble");
    expect(keywordLine(" boiling point. ")).toBe("Key word: boiling point");
  });
  it("labels several terms in the plural", () => {
    expect(keywordLine("condenses, evaporates")).toBe("Key words: condenses, evaporates");
    expect(keywordLine("solute and solvent")).toBe("Key words: solute and solvent");
  });
  it("prints nothing when there is no key word", () => expect(keywordLine("  ")).toBe(""));
});

describe("handwriting printed at the size of the typed feedback", () => {
  const lines = (...spec: [number, number][]) => spec.flatMap(([n, v]) => Array<number>(n).fill(v));

  it("measures the typical line of writing and ignores ruled answer lines and specks", () => {
    const ink = lines([10, 0], [30, 0.08], [2, 0.9], [12, 0], [28, 0.1], [12, 0], [32, 0.06], [1, 0.02], [10, 0]);
    expect(handwritingLineHeight(ink)).toBe(30);
  });

  it("bridges a single pale row inside a line of writing", () => {
    expect(handwritingLineHeight(lines([12, 0.1], [1, 0], [12, 0.1]))).toBe(25);
  });

  it("never joins two lines of writing across a printed answer line", () => {
    expect(handwritingLineHeight(lines([34, 0.2], [1, 0.45], [19, 0.06], [4, 0], [14, 0.01]))).toBe(19);
  });

  it("finds nothing to measure on a blank image", () => {
    expect(handwritingLineHeight(lines([50, 0]))).toBeNull();
  });

  it("scales the image so a line of writing is as tall as a line of type", () => {
    const size = fitHandwriting(1200, 300, 60, CONTENT_W, CROP_MAX_H);
    expect(size.h).toBeCloseTo(300 * (HANDWRITING_LINE_MM / 60));
    expect(size.w).toBeCloseTo(1200 * (HANDWRITING_LINE_MM / 60));
    expect(size.w).toBeLessThan(CONTENT_W);
  });

  it("never runs past the space allowed, and falls back to fitting it without a measurement", () => {
    const big = fitHandwriting(3000, 400, 20, CONTENT_W, CROP_MAX_H);
    expect(big.w).toBeCloseTo(CONTENT_W);
    expect(fitHandwriting(1600, 800, null, CONTENT_W, EXTENDED_MAX_H)).toEqual({ w: 160, h: 80 });
  });

  it("measures rows of an image", () => {
    const rgba = new Uint8Array(4 * 4 * 2).fill(255);
    rgba.set([0, 0, 0, 255], 0);
    expect(rowInk(rgba, 4, 2)).toEqual([0.25, 0]);
  });
});

describe("the Act on your feedback block", () => {
  it("is left out when there is no retry and no Even better if", () => {
    expect(actOnFeedbackRows([], false)).toEqual([]);
  });
  it("lists each retry with its answer lines, then the target line", () => {
    const rows = actOnFeedbackRows([{ number: "3(b)", text: "A 12 N force acts 2 m from a pivot. Calculate the moment.", type: "calculation" }, { number: "5", text: "Explain why ice floats.", type: "short" }], true);
    expect(rows.map((r) => r.kind)).toEqual(["heading", "text", "line", "line", "line", "line", "text", "line", "line", "line", "text", "line"]);
    expect(rows[1]!.text).toBe("Question 3(b), try this: A 12 N force acts 2 m from a pivot. Calculate the moment.");
    expect(rows.at(-2)!.text).toBe(EBI_TARGET);
  });
  it("still asks for a target when there is no retry", () => {
    expect(actOnFeedbackRows([{ number: "1", text: "  " }], true).map((r) => r.kind)).toEqual(["heading", "text", "line"]);
  });
  it("fills a line with dots", () => {
    expect(dottedLine(10, 2)).toBe(". . . . .");
    expect(dottedLine(0, 2)).toBe("");
  });
});
