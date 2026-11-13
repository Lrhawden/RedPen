import { callModel } from "../ai/call-model.server";
import { PAPER_MODELS } from "../ai/profiles";
import { proposeRegionsSchema } from "../ai/schemas";
import { boxToRect, mergeQuestionRegions } from "../regions";
import type { JobContext } from "./types";
import { questionKey } from "../question-number";

const PROMPT = `This is a page from a blank exam question paper. For each listed question part that has an answer space on this page, give the bounding box of the area where the student writes their answer: answer lines, answer boxes, tables to complete, graph grids, diagrams to label, tick boxes, and any blank working space for calculations. Include the space beside 'Answer = ____' lines. Do not include the printed question text unless the answer is written within it. A question can have more than one box. Coordinates are [ymin, xmin, ymax, xmax] on a 0–1000 scale relative to the full page. Return only JSON: {"regions":[{"number":"","box":[0,0,0,0]}]}`;

const norm = questionKey;

export async function proposeRegions({ admin, job }: JobContext) {
  if (!job.paper_id) throw new Error("Job has no paper");
  const [{ data: pages }, { data: questions }] = await Promise.all([
    admin.from("paper_pages").select("page_number, image_path").eq("paper_id", job.paper_id).order("page_number"),
    admin.from("questions").select("id, number, page_number").eq("paper_id", job.paper_id).order("order_index"),
  ]);
  if (!pages?.length) throw new Error("No question paper pages to read");
  if (!questions?.length) throw new Error("No questions yet");
  const byNumber = new Map(questions.map((q) => [norm(q.number), q.id]));
  const all = questions.map((q) => q.number).join(", ");

  let saved = 0;
  const queue = [...pages];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let page = queue.shift(); page; page = queue.shift()) {
        if (!page.image_path) continue;
        const { data: blob, error } = await admin.storage.from("papers").download(page.image_path);
        if (error || !blob) throw new Error("Couldn't read a page image");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const expected = questions.filter((q) => q.page_number === page.page_number).map((q) => q.number);
        const out = await callModel({
          teacherId: job.teacher_id,
          jobId: job.id,
          kind: "propose_regions",
          role: "regions",
          model: PAPER_MODELS.regions,
          system: "You locate answer spaces on exam pages. Reply with JSON only.",
          parts: [
            { type: "text", text: PROMPT },
            { type: "text", text: `Question parts expected on this page (page ${page.page_number}): ${expected.join(", ") || "unknown"}\nAll question parts in the paper (fallback): ${all}` },
            { type: "image", base64: btoa(bin), mime: "image/jpeg" },
          ],
          schema: proposeRegionsSchema,
          maxTokens: 4000,
        });
        // Two boxes for one question that overlap or nearly touch are one answer area: suggest it as one region.
        const rows = mergeQuestionRegions(out.regions.flatMap((r) => {
          const qid = byNumber.get(norm(r.number));
          const rect = qid ? boxToRect(r.box) : null;
          return qid && rect ? [{ teacher_id: job.teacher_id, question_id: qid, page_number: page.page_number, source: "ai", ...rect }] : [];
        }));
        // Replace only this page's AI regions; teacher regions are never touched.
        const ids = questions.map((q) => q.id);
        await admin.from("question_regions").delete().in("question_id", ids).eq("page_number", page.page_number).eq("source", "ai");
        if (rows.length) {
          const { error: e } = await admin.from("question_regions").insert(rows);
          if (e) throw new Error("Couldn't save regions");
        }
        saved += rows.length;
      }
    }),
  );
  return { pages: pages.length, regions: saved };
}
