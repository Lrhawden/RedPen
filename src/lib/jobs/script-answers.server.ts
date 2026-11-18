import { allCropsBlank, newAnswerRow, noInkPass } from "../answer-rows";
import type { Admin } from "./types";

/**
 * Put back the answer rows a script should have: one for every question of its paper.
 *
 * A script can lose them when its upload is confirmed twice at once: the second run deletes the rows
 * the first one wrote, and if that tab is then closed it never writes them again, while the first
 * run's reading jobs are already queued. Reading stops such a script before any AI request, and Retry
 * calls this before it queues the jobs again. An answer whose images all showed no new ink is filed
 * as blank, as at split confirmation. Returns how many rows were added.
 */
export async function restoreMissingAnswers(admin: Admin, scriptId: string): Promise<number> {
  const { data: script } = await admin.from("scripts").select("id, teacher_id, assessments(paper_id)").eq("id", scriptId).single();
  const paperId = (script?.assessments as unknown as { paper_id: string } | null)?.paper_id;
  if (!script || !paperId) return 0;
  const [{ data: questions }, { data: answers }, { data: crops }] = await Promise.all([
    admin.from("questions").select("id").eq("paper_id", paperId),
    admin.from("answers").select("question_id").eq("script_id", scriptId),
    admin.from("answer_crops").select("question_id, flags").eq("script_id", scriptId),
  ]);
  const have = new Set((answers ?? []).map((a) => a.question_id));
  const missing = (questions ?? []).filter((q) => !have.has(q.id));
  if (!missing.length) return 0;
  const blank = new Set(missing.filter((q) => allCropsBlank((crops ?? []).filter((c) => c.question_id === q.id))).map((q) => q.id));
  const { data: added, error } = await admin.from("answers").insert(missing.map((q) => newAnswerRow(script.teacher_id, scriptId, q.id, blank.has(q.id)))).select("id, question_id");
  if (error) throw new Error("Couldn't put back this paper's answer records");
  const rules = (added ?? []).filter((a) => blank.has(a.question_id)).map((a) => noInkPass(script.teacher_id, a.id));
  if (rules.length) await admin.from("passes").insert(rules);
  return missing.length;
}
