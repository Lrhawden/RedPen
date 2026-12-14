import { describe, expect, it } from "vitest";
import { PDFDocument } from "@cantoo/pdf-lib";
import { TOKEN_PATTERN, TYPED_BLANK_REASON, answersFromFields, chosenFromText, chosenText, cleanAnswers, cleanTyped, fieldName, linkEmail, linkState, newToken, typedAnswerRows, typedOptions } from "./typed-answers";
import { autoMcq } from "./auto-answers";
import { lookAgain } from "./misread";
import { markingDepth } from "./question-depth";
import { makeTypedPdf, readTypedPdf, NO_FIELDS } from "./typed-pdf.browser";

const Q1 = "11111111-1111-4111-8111-111111111111";
const Q2 = "22222222-2222-4222-8222-222222222222";
const Q3 = "33333333-3333-4333-8333-333333333333";

describe("typed answers", () => {
  it("makes long URL-safe tokens that differ", () => {
    const a = newToken(), b = newToken();
    expect(a).toMatch(TOKEN_PATTERN);
    expect(a.length).toBe(32);
    expect(a).not.toBe(b);
  });

  it("cleans typed text and keeps only the paper's questions", () => {
    expect(cleanTyped("  Line one  \r\nline two \r\n")).toBe("Line one\nline two");
    expect(cleanTyped(42)).toBe("");
    expect(cleanAnswers({ [Q1]: " yes ", [Q2]: "   ", other: "x" }, [Q1, Q2])).toEqual({ [Q1]: "yes" });
  });

  it("files a typed answer as typed and an empty one as blank, every row with the same fields", () => {
    const rows = typedAnswerRows("t", "s", [Q1, Q2], { [Q1]: "Friction" });
    expect(rows[0]).toMatchObject({ reading_status: "typed", transcription: "Friction", transcription_edited: true, marks: null });
    expect(rows[1]).toMatchObject({ reading_status: "blank_auto", marks: 0, verdict: "unattempted", reason: TYPED_BLANK_REASON });
    expect(Object.keys(rows[0]!).sort()).toEqual(Object.keys(rows[1]!).sort());
  });

  it("writes tick-box choices the way marking reads them, and reads them back", () => {
    const q = { type: "multiple_choice", question_text: "Which part focuses light?\nOptions: A Iris | B Cornea | C Lens | D Retina", mark_scheme: "Correct option: C Lens", max_marks: 1 };
    const options = typedOptions(q);
    expect(options).toHaveLength(4);
    const text = chosenText(options, [3]);
    expect(text).toBe("[chosen: C Lens]");
    expect(chosenFromText(options, text)).toEqual([3]);
    expect(autoMcq(q, { transcription: text, reading_status: "typed" })).toMatchObject({ kind: "mark", marks: 1 });
    expect(autoMcq(q, { transcription: chosenText(options, [1]), reading_status: "typed" })).toMatchObject({ kind: "mark", marks: 0 });
    // A typed letter in a fillable PDF is marked by rule too.
    expect(autoMcq(q, { transcription: "C", reading_status: "typed" })).toMatchObject({ kind: "mark", marks: 1 });
    expect(typedOptions({ type: "short", question_text: q.question_text })).toEqual([]);
  });

  it("treats a typed answer as a clean reading that never needs its image", () => {
    expect(lookAgain({ transcription: "4", reading_status: "typed" }, ["40"])).toBeNull();
    expect(lookAgain({ transcription: "tendan", reading_status: "typed" }, ["tendon"])).toBeNull();
    expect(markingDepth({ type: "multiple_choice", max_marks: 1, mark_scheme: "C" }, "typed")).toBe("simple");
  });

  it("joins a question's PDF boxes in order and ignores other fields", () => {
    expect(answersFromFields([
      { name: fieldName(Q1, 1), value: "second" },
      { name: fieldName(Q1, 0), value: "first" },
      { name: fieldName(Q2, 0), value: "  " },
      { name: "redpen_link", value: "abc" },
    ])).toEqual({ [Q1]: "first\nsecond" });
  });

  it("says where a link has got to", () => {
    expect(linkState(null)).toBe("none");
    expect(linkState({ opened_at: null, submitted_at: null })).toBe("ready");
    expect(linkState({ opened_at: "x", submitted_at: null })).toBe("opened");
    expect(linkState({ opened_at: "x", submitted_at: "y" })).toBe("handed_in");
    expect(linkEmail("Forces test", "https://x/t/abc", "Sam").body).toContain("https://x/t/abc");
  });
});

describe("fillable PDF", () => {
  const questions = [
    { id: Q1, number: "1(a)", max_marks: 1, question_text: "Name the force.", type: "short" },
    { id: Q2, number: "1(b)", max_marks: 3, question_text: "Explain why.", type: "extended" },
    { id: Q3, number: "2", max_marks: 2, question_text: "Describe the graph.— Use “two” points.", type: "short" },
  ];
  async function paper(pages = 2) {
    const d = await PDFDocument.create();
    for (let i = 0; i < pages; i++) d.addPage([595.28, 841.89]);
    const b = await d.save();
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  }
  const asBuffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

  it("puts a box over each answer region, puts the rest on answer pages, and reads typing back", async () => {
    const bytes = await makeTypedPdf({
      questionPdf: await paper(), title: "Forces", studentName: "Sam Lee", token: "T".repeat(32), printed: (t) => t,
      questions,
      regions: [
        { question_id: Q1, page_number: 1, x: 0.1, y: 0.2, w: 0.8, h: 0.05 },
        { question_id: Q2, page_number: 2, x: 0.1, y: 0.1, w: 0.8, h: 0.2 },
        { question_id: Q2, page_number: 2, x: 0.1, y: 0.6, w: 0.8, h: 0.2 },
      ],
    });
    const doc = await PDFDocument.load(bytes);
    // Front page, the two paper pages, one answer page for question 2.
    expect(doc.getPageCount()).toBe(4);
    const form = doc.getForm();
    form.getTextField(fieldName(Q1, 0)).setText("Friction");
    form.getTextField(fieldName(Q2, 0)).setText("It slows down");
    form.getTextField(fieldName(Q2, 1)).setText("because of drag");
    form.getTextField(fieldName(Q3, 900)).setText("It goes up");
    const back = await readTypedPdf(asBuffer(await doc.save()));
    expect(back.token).toBe("T".repeat(32));
    expect(back.answers).toEqual({ [Q1]: "Friction", [Q2]: "It slows down\nbecause of drag", [Q3]: "It goes up" });
  });

  it("puts every question on answer pages when there is no question paper", async () => {
    const bytes = await makeTypedPdf({ questionPdf: null, title: "Forces", studentName: "Sam", token: "x".repeat(32), printed: (t) => t, questions, regions: [] });
    const names = (await PDFDocument.load(bytes)).getForm().getFields().map((f) => f.getName());
    expect(names).toEqual(expect.arrayContaining([fieldName(Q1, 900), fieldName(Q2, 900), fieldName(Q3, 900)]));
  });

  it("leaves a graph question's area clear for the pen and gives it a typing box on the answer pages", async () => {
    const graph = { id: Q3, number: "2", max_marks: 2, question_text: "Plot the points.", type: "graph_diagram" };
    const bytes = await makeTypedPdf({
      questionPdf: await paper(1), title: "pH", studentName: "Sam", token: "T".repeat(32), printed: (t) => t,
      questions: [questions[0]!, graph],
      regions: [{ question_id: Q1, page_number: 1, x: 0.1, y: 0.1, w: 0.8, h: 0.05 }, { question_id: Q3, page_number: 1, x: 0.2, y: 0.3, w: 0.5, h: 0.4 }],
    });
    const names = (await PDFDocument.load(bytes)).getForm().getFields().map((f) => f.getName());
    expect(names).toContain(fieldName(Q1, 0));
    expect(names).toContain(fieldName(Q3, 900));
    expect(names).not.toContain(fieldName(Q3, 0));
  });

  it("says plainly when a returned file lost its boxes", async () => {
    const d = await PDFDocument.create();
    d.addPage();
    d.setKeywords(["redpen-typed:" + "y".repeat(32)]);
    await expect(readTypedPdf(asBuffer(await d.save()))).rejects.toThrow(NO_FIELDS);
  });
});
