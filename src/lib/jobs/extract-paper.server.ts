import { callModel, type Part } from "../ai/call-model.server";
import { PAPER_MODELS } from "../ai/profiles";
import { extractPaperSchema } from "../ai/schemas";
import { cleanOptions, withCorrectOption, withOptions } from "../mcq-options";
import type { JobContext } from "./types";
import { questionKey } from "../question-number";
import { carriedGuidance } from "../scheme-merge";
import { withMarkNote } from "../mark-note";

const PROMPT = (board: string) => `You are setting up AI marking for a UK GCSE science exam paper (${board}). From the mark scheme and question paper provided, list every markable question part in paper order.
For each part return:
- number: exactly as printed (e.g. "01.2", "3(b)(ii)")
- max_marks: integer. When there is a question paper, this is the number of marks the question paper prints for the part
- scheme_marks: the number of marks the mark scheme gives the part, or null if it does not say. Schools adapt bought-in tests, so this may differ from max_marks; report both as printed and do not make them agree
- type: multiple_choice | short | calculation | extended | graph_diagram. Use extended for level-of-response questions; graph_diagram where the answer is drawn, plotted or labelled on a diagram.
- question_text: the question wording from the question paper. If there is no question paper, one plain sentence saying what the question asks, with no tag or label in square brackets
- mark_scheme: the COMPLETE marking guidance for that part, copied from the mark scheme. Keep the examiner's wording and layout, one marking point to a line: every marking point with its mark, every allow / accept / ignore / do not accept note, level descriptors and indicative content. Do not rewrite it, tidy it into your own headings, or shorten it. A mark scheme set out as a table often has a notes column ("Additional guidance", "Comments", "Notes"): copy what it says for the part after the marking points, on a line starting "Additional guidance:" (for example "Additional guidance: OWTTE. Must be a precaution." or "Additional guidance: Award full marks for correct answer with no working."). Never add a marking point, a reason or a requirement the mark scheme does not give, and never drop or split one, even when the question paper gives the part more or fewer marks than the mark scheme does, or words the question differently: the teacher is told about the difference and decides. Wrap words that are underlined in the mark scheme in _underscores_. Keep subscripts and superscripts that copied text loses: check the images and write chemical formulae and ions with subscript and superscript characters (H₂O, CO₂, SO₄²⁻, Fe³⁺) and powers with ^ (10^-3, cm^3), so "CO2", "Fe3+" or "10-3" in the text become CO₂, Fe³⁺ and 10^-3.
- options: for multiple_choice questions only (tick boxes, crosses in boxes, ring the answer), every option the student chooses between, in printed order, top to bottom then left to right: {"label": the letter or number printed beside that option's box, or "" when the boxes have none, "text": that option's printed wording}. Take them from the question paper when there is one. [] for every other type.
- correct_options: for multiple_choice questions only, the position in that list (1 for the first option) of each option the mark scheme gives as correct. [] for every other type, or if the mark scheme does not show it.
- topic: the specification topic in a few words (e.g. "Kinetic energy"). Keep topics broad: give every part of a numbered question the same topic unless its parts are plainly on different topics, so a paper has a handful of topics, not one per part (results are grouped by topic for students)
- page_number: the question paper page where the student writes this answer, or null
SCHOOL MARK SCHEMES THAT ARE A FILLED-IN QUESTION PAPER
Many school mark schemes are a copy of the question paper with the answers typed in, not a separate table. Then:
- The answer is whatever the mark scheme copy has that the question paper does not. It is usually in red or another colour, sometimes highlighted, and sometimes in black. Use the page images, not the copied text, to tell the answer from the printed question: copied text loses colour. The mark_scheme holds only the answer and its notes, never the question wording or the dotted answer lines.
- Tick-box and multiple-choice questions: the correct option is shown by its colour, a tick, a cross or a highlight, not by a letter. Record the correct option's text (and its letter if it has one) in mark_scheme, give its position in correct_options, and type the question multiple_choice. Students are marked on which box they ticked, so count the options carefully: the first option is 1.
- An answer drawn on a diagram or graph (a ray, a line, a box round a reading) is described in words in mark_scheme, with any note beside it, and the question is typed graph_diagram.
- Marks are usually printed at the right of each part, as "1 mark", "2 marks" or "(2 marks)". One "5 marks" printed after a run of one-mark questions with no marks of their own is shared: one mark each. "Maximum 9 marks" or "Total" lines are section totals, not a question's marks.
- "/" separates answers that are each accepted ("A/C/E" means any one of them). "(1)" after a step is one mark for that step. A list of answers for "Give two" means any two of them, one mark each. Keep notes such as "(or words to that effect)" or "doesn't have to be perfectly parallel".
- If the paper prints the same part label twice (two (b) parts), keep each part and number them as printed with their sub-parts, so every number stays unique.
Also return title (the paper's printed title, or null) and stated_total: the paper's total marks if printed, else null.
Do not merge, skip or invent parts. Return only JSON, in exactly this shape:
{"title":null,"stated_total":null,"questions":[{"number":"","max_marks":0,"scheme_marks":null,"type":"","question_text":"","mark_scheme":"","options":[],"correct_options":[],"topic":"","page_number":null}]}`;

export interface ExtractPayload {
  ms_text_path: string | null;
  ms_image_paths: string[];
  qp_text_path: string | null;
  qp_image_paths: string[];
}

export async function extractPaper({ admin, job }: JobContext) {
  if (!job.paper_id) throw new Error("Job has no paper");
  const p = job.payload as unknown as ExtractPayload;
  const { data: paper, error } = await admin.from("papers").select("*").eq("id", job.paper_id).single();
  if (error || !paper) throw new Error("Paper not found");
  // Deleting the questions would delete every student answer to them, so a paper with scans is never set up again.
  const { data: uses } = await admin.from("assessments").select("id, scripts(count)").eq("paper_id", paper.id);
  const scanned = (uses ?? []).reduce((n, u) => n + ((u.scripts as unknown as { count: number }[])?.[0]?.count ?? 0), 0);
  if (scanned) throw new Error("Scans have been uploaded for this paper, so it can't be set up again. Correct it on the Answer key tab instead.");

  const readText = async (path: string | null) => {
    if (!path) return null;
    const { data } = await admin.storage.from("papers").download(path);
    return data ? await data.text() : null;
  };
  const readImage = async (path: string): Promise<Part> => {
    const { data, error: e } = await admin.storage.from("papers").download(path);
    if (e || !data) throw new Error("Couldn't read a page image");
    const bytes = new Uint8Array(await data.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { type: "image", base64: btoa(bin), mime: "image/jpeg" };
  };

  const parts: Part[] = [{ type: "text", text: PROMPT(paper.board ?? "GCSE") }];
  const msText = await readText(p.ms_text_path);
  if (msText) parts.push({ type: "text", text: `MARK SCHEME (text):\n${msText}` });
  if (p.ms_image_paths.length) {
    parts.push({ type: "text", text: msText
      ? "MARK SCHEME (page images follow, in order: use them for colour, highlighting, ticked boxes and drawn answers, which the text above has lost):"
      : "MARK SCHEME (scanned pages follow, in order):" });
    for (const path of p.ms_image_paths.slice(0, 40)) parts.push(await readImage(path));
  }
  const qpText = await readText(p.qp_text_path);
  if (qpText) parts.push({ type: "text", text: `QUESTION PAPER (text, with page markers):\n${qpText}` });
  const room = Math.max(0, 48 - p.ms_image_paths.length);
  if (p.qp_image_paths.length && room > 0) {
    parts.push({ type: "text", text: "QUESTION PAPER (scanned pages follow, in order, page 1 first):" });
    for (const path of p.qp_image_paths.slice(0, room)) parts.push(await readImage(path));
  }
  if (parts.length === 1) throw new Error("No mark scheme content found");

  const out = await callModel({
    teacherId: job.teacher_id,
    jobId: job.id,
    kind: "extract_paper",
    role: "extract",
    model: PAPER_MODELS.extract,
    system: "You extract structured data from exam documents. Reply with JSON only.",
    parts,
    schema: extractPaperSchema,
    maxTokens: 32000,
  });

  // De-duplicate numbers (unique per paper) while keeping order.
  const seen = new Set<string>();
  const qs = out.questions.filter((q) => (seen.has(q.number) ? false : (seen.add(q.number), true)));

  // Setting a paper up again replaces its questions, and deleting them deletes their guidance. The
  // wordings the teacher accepted or refused are carried to the question with the same number.
  const { data: before } = await admin.from("questions").select("number, scheme_guidance(concept, accept, reject, keywords)").eq("paper_id", paper.id);
  await admin.from("questions").delete().eq("paper_id", paper.id);
  const { error: insErr } = await admin.from("questions").insert(
    qs.map((q, i) => {
      // A tick-box question keeps its options with the question and the correct one with the mark scheme,
      // so the reader can name the option chosen and no marker has to guess what "the middle box" says.
      const options = q.type === "multiple_choice" ? cleanOptions(q.options) : [];
      return {
        teacher_id: job.teacher_id,
        paper_id: paper.id,
        number: q.number,
        order_index: i,
        max_marks: q.max_marks,
        type: q.type,
        question_text: options.length >= 2 ? withOptions(q.question_text, options) : q.question_text,
        // Where the school's paper gives the part different marks from the mark scheme, the mark scheme says so
        // on its last line: the markers share the marks in proportion and the teacher is asked on the Answer key tab.
        mark_scheme: withMarkNote(options.length >= 2 ? withCorrectOption(q.mark_scheme, options, q.correct_options) : q.mark_scheme, q.scheme_marks, q.max_marks),
        topic: q.topic,
        page_number: q.page_number,
      };
    }),
  );
  if (insErr) throw new Error("Couldn't save the questions");
  const { data: after } = await admin.from("questions").select("id, number").eq("paper_id", paper.id);
  const kept = carriedGuidance(
    (before ?? []).map((q) => ({ key: questionKey(q.number), guidance: Array.isArray(q.scheme_guidance) ? q.scheme_guidance[0] ?? null : q.scheme_guidance })),
    (after ?? []).map((q) => ({ id: q.id, key: questionKey(q.number) })),
  );
  if (kept.length) await admin.from("scheme_guidance").insert(kept.map((g) => ({ ...g, teacher_id: job.teacher_id, approved: false })));
  const total = qs.reduce((n, q) => n + q.max_marks, 0);
  await admin.from("papers").update({ total_marks: total, stated_total: out.stated_total }).eq("id", paper.id);
  if (paper.layout_mode === "template") {
    await admin.from("ai_jobs").insert({ teacher_id: job.teacher_id, paper_id: paper.id, kind: "propose_regions", payload: {} });
  }
  return { questions: qs.length, total_marks: total, stated_total: out.stated_total };
}
