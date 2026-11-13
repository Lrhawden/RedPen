import { callModel } from "../ai/call-model.server";
import { REPORT_MODELS } from "../ai/profiles";
import { rigourOf } from "../ai/rules";
import { assembleReport, examinerReportSchema, reportInput, type ReportAnswer } from "../examiner-report";
import { tidyFeedback } from "../feedback-style";
import type { JobContext } from "./types";

const PROMPT = (board: string, classSize: number, questions: string) => `You are a senior ${board} GCSE science examiner writing a short examiner report for one teacher about one class's results on this paper, in the style of an exam board's examiner report. It helps the teacher see what the class understood, where marks were lost, and what to teach next.
${classSize} students' marked scripts are summarised below, question by question: the question, the mark scheme, the class's figures (worked out for you, do not recalculate or contradict them), the markers' reasons for marks lost, and a few anonymous sample answers across the range of marks.
For each question return:
- summary: one sentence on how the class did, e.g. "Most students scored both marks." Use the figures.
- did_well: one sentence on what good answers did, or "" if nobody scored.
- errors: one or two sentences on the commonest mistakes or misconceptions, quoting typical wording in quotation marks where it helps. "" if there were none worth noting.
- teaching: one short, practical teaching point for this class, e.g. a misconception to address or exam technique to practise. "" if none is needed.
Also return:
- overview: two or three sentences on the class's overall performance and the main pattern across the paper.
- next_steps: three to five short points, most important first, on what to teach or practise next with this class.
Where a question has national_notes (what exam board examiners have reported about students nationally on this topic), say briefly in errors whether this class shares that pattern, but only when the markers' reasons or sample answers show it.
Write in plain British English for a teacher. Be brief and specific: no padding, no praise words such as "excellent", no markdown. Never invent figures or answers that are not given. Never mention or guess any student's identity.
Return only JSON: {"overview":"","questions":[{"number":"","summary":"","did_well":"","errors":"","teaching":""}],"next_steps":[""]}

CLASS RESULTS BY QUESTION
${questions}`;

/** Writes the class examiner report for one assessment from its marked and reviewed scripts. */
export async function examinerReport({ admin, job }: JobContext) {
  const assessmentId = (job.payload as { assessment_id?: string } | null)?.assessment_id;
  if (!assessmentId) throw new Error("Job has no assessment");
  const { data: a } = await admin.from("assessments").select("id, teacher_id, paper_id, papers(board, title), classes(rigour)").eq("id", assessmentId).single();
  if (!a) throw new Error("Assessment not found");
  const meta = a as unknown as { papers: { board: string | null; title: string | null } | null; classes: { rigour: string } | null };
  const rigour = rigourOf(meta.classes?.rigour);
  const [{ data: questions }, { data: scripts }] = await Promise.all([
    admin.from("questions").select("id, number, max_marks, type, question_text, mark_scheme, topic").eq("paper_id", a.paper_id).order("order_index"),
    admin.from("scripts").select("id").eq("assessment_id", a.id).in("status", ["marked", "reviewed"]),
  ]);
  if (!questions?.length) throw new Error("The paper has no questions");
  const ids = (scripts ?? []).map((s) => s.id);
  if (!ids.length) throw new Error("No marked scripts to report on yet");
  // Only marks, readings and markers' reasons are loaded: never a student's name.
  const answers: ReportAnswer[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await admin.from("answers").select("question_id, marks, exam_marks, teacher_marks, teacher_marks_status, reading_status, transcription, reason").in("script_id", ids.slice(i, i + 50));
    if (error) throw new Error("Couldn't load the class's answers");
    answers.push(...(data ?? []));
  }
  const input = reportInput(questions, answers, rigour, meta.papers);
  const out = await callModel({
    teacherId: job.teacher_id, jobId: job.id, kind: "examiner_report", role: "Examiner report", model: REPORT_MODELS.examinerReport,
    system: "You are a senior GCSE science examiner. Reply with JSON only.",
    parts: [{ type: "text", text: PROMPT(meta.papers?.board ?? "GCSE", ids.length, JSON.stringify(input)) }],
    schema: examinerReportSchema,
    maxTokens: Math.min(16000, 1200 + questions.length * 260),
  });
  const tidy = (t: string) => tidyFeedback(t);
  const report = assembleReport(input, {
    overview: tidy(out.overview),
    questions: out.questions.map((q) => ({ ...q, summary: tidy(q.summary), did_well: tidy(q.did_well), errors: tidy(q.errors), teaching: tidy(q.teaching) })),
    next_steps: out.next_steps.map(tidy),
  }, ids.length, new Date().toISOString());
  const { error } = await admin.from("examiner_reports").upsert({ assessment_id: a.id, teacher_id: a.teacher_id, job_id: job.id, content: report as never, scripts_count: ids.length, updated_at: new Date().toISOString() });
  if (error) throw new Error("Couldn't save the examiner report");
  return { questions: questions.length, scripts: ids.length };
}
