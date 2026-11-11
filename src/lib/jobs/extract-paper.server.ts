import { callModel, type Part } from "../ai/call-model.server";
import { PAPER_MODELS } from "../ai/profiles";
import { extractPaperSchema } from "../ai/schemas";
import type { JobContext } from "./types";

const PROMPT = (board: string) => `You are setting up AI marking for a UK GCSE science exam paper (${board}). From the mark scheme and question paper provided, list every markable question part in paper order.
For each part return:
- number: exactly as printed (e.g. "01.2", "3(b)(ii)")
- max_marks: integer
- type: multiple_choice | short | calculation | extended | graph_diagram. Use extended for level-of-response questions; graph_diagram where the answer is drawn, plotted or labelled on a diagram.
- question_text: the question wording from the question paper. If there is no question paper, one plain sentence saying what the question asks, with no tag or label in square brackets
- mark_scheme: the COMPLETE marking guidance for that part. Keep the examiner's wording: every marking point with its mark, every allow / accept / ignore / do not accept note, level descriptors and indicative content. Wrap words that are underlined in the mark scheme in _underscores_. Keep subscripts and superscripts that copied text loses: check the images and write chemical formulae and ions with subscript and superscript characters (H₂O, CO₂, SO₄²⁻, Fe³⁺) and powers with ^ (10^-3, cm^3), so "CO2", "Fe3+" or "10-3" in the text become CO₂, Fe³⁺ and 10^-3.
- topic: the specification topic in a few words (e.g. "Kinetic energy")
- page_number: the question paper page where the student writes this answer, or null
Also return stated_total: the paper's total marks if printed, else null.
Do not merge, skip or invent parts. Return only JSON.`;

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
    parts.push({ type: "text", text: "MARK SCHEME (scanned pages follow, in order):" });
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

  await admin.from("questions").delete().eq("paper_id", paper.id);
  const { error: insErr } = await admin.from("questions").insert(
    qs.map((q, i) => ({
      teacher_id: job.teacher_id,
      paper_id: paper.id,
      number: q.number,
      order_index: i,
      max_marks: q.max_marks,
      type: q.type,
      question_text: q.question_text,
      mark_scheme: q.mark_scheme,
      topic: q.topic,
      page_number: q.page_number,
    })),
  );
  if (insErr) throw new Error("Couldn't save the questions");
  const total = qs.reduce((n, q) => n + q.max_marks, 0);
  await admin.from("papers").update({ total_marks: total, stated_total: out.stated_total }).eq("id", paper.id);
  if (paper.layout_mode === "template") {
    await admin.from("ai_jobs").insert({ teacher_id: job.teacher_id, paper_id: paper.id, kind: "propose_regions", payload: {} });
  }
  return { questions: qs.length, total_marks: total, stated_total: out.stated_total };
}
