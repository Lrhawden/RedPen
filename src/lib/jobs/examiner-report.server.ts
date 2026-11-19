import { callModel } from "../ai/call-model.server";
import { REPORT_MODELS } from "../ai/profiles";
import { rigourOf } from "../ai/rules";
import { assembleReport, examinerReportSchema, lossByScript, reportInput, type ReportAnswer } from "../examiner-report";
import { questionKey } from "../question-number";
import { tidyFeedback } from "../feedback-style";
import type { JobContext } from "./types";

const PROMPT = (board: string, classSize: number, questions: string) => `You are a senior ${board} GCSE science examiner and an experienced head of science. Write a short, practical report for one teacher on one class's results on this paper. Its purpose: show the teacher where the most progress can be made in the least lesson time, and what the class misunderstands.
${classSize} students' marked scripts are summarised below, question by question: the question, its topic, the mark scheme, the class's figures (worked out for you: do not recalculate, restate or contradict them), the marks the class lost on it and how many students lost any, the markers' reasons for marks lost, and a few anonymous sample answers across the range of marks.
Return:
- headline: two sentences. The first says how the class did overall; the second names the one change that would gain most marks. No figures beyond those given.
- priorities: up to three, the biggest gains first. Each groups the questions that share one cause of lost marks (a misconception, a missing piece of knowledge or a skill), however far apart they are on the paper. Choose them by the marks lost and how quickly the cause can be fixed: a gap that loses many marks across several questions and can be fixed in one short activity comes first. For each:
  - title: the area in four to eight words, e.g. "Coloured objects under coloured light".
  - questions: the question numbers it covers, exactly as given.
  - misconception: one or two sentences on what students think or do wrong, quoting typical wording from the sample answers in quotation marks.
  - action: one short activity for the next lesson that fixes it, specific enough to use as written: what the teacher shows or asks, and what students do. Not "revise X".
  - minutes: how long that activity takes, a whole number, usually 5 to 15.
  - check_question: one quick question to ask afterwards that shows whether the misconception has gone (a hinge question: a wrong answer reveals the misconception).
  - check_answer: its answer, briefly.
- misconceptions: up to six, most widespread first. Each: belief, what students wrongly think, starting "Students think" or "Students believe"; correct, the right idea in one sentence; questions, the numbers where it showed; example, one short typical student answer quoted exactly from the sample answers, or "".
- exam_technique: up to three points on how marks were thrown away rather than not known (units missed, reading the wrong axis, ticking two boxes, not answering the question asked). Where questions have feedback_levels (how many students' feedback was about a knowledge error, "task"; a method error such as a missing unit or step, "process"; or not meeting the command word, "exam_technique"), base these points on the questions with the most process and exam_technique counts and give the number of students, such as "9 students described instead of explaining in 3 and 6". Elsewhere use the reasons and answers, only where they show it. [] if none.
- questions: for every question, errors: the main reason marks were lost, in at most 15 words, or "" if few were lost; teaching: what to do about it, in at most 15 words, or "".
Where a question has national_notes (what exam board examiners have reported about students nationally on this topic), mention it only if this class shows the same pattern.
Write in plain British English for a teacher: short, specific and practical, no padding, no praise words such as "excellent", no markdown. Never invent figures or student answers. Never mention or guess any student's identity.
Return only JSON: {"headline":"","priorities":[{"title":"","questions":[""],"misconception":"","action":"","minutes":10,"check_question":"","check_answer":""}],"misconceptions":[{"belief":"","correct":"","questions":[""],"example":""}],"exam_technique":[""],"questions":[{"number":"","errors":"","teaching":""}]}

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
  // Only marks, readings and markers' reasons are loaded, with the script id to count students: never a name.
  const answers: ReportAnswer[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await admin.from("answers").select("script_id, question_id, marks, exam_marks, teacher_marks, teacher_marks_status, reading_status, transcription, reason, feedback_level").in("script_id", ids.slice(i, i + 50));
    if (error) throw new Error("Couldn't load the class's answers");
    answers.push(...(data ?? []));
  }
  const input = reportInput(questions, answers, rigour, meta.papers);
  // The topic helps the model group questions; the script ids stay here, for counting.
  const topics = new Map(questions.map((q) => [questionKey(q.number), q.topic ?? null]));
  const forModel = input.map((q) => ({ ...q, topic: topics.get(questionKey(q.number)) ?? null }));
  const out = await callModel({
    teacherId: job.teacher_id, jobId: job.id, kind: "examiner_report", role: "Examiner report", model: REPORT_MODELS.examinerReport,
    system: "You are a senior GCSE science examiner. Reply with JSON only.",
    parts: [{ type: "text", text: PROMPT(meta.papers?.board ?? "GCSE", ids.length, JSON.stringify(forModel)) }],
    schema: examinerReportSchema,
    maxTokens: Math.min(16000, 3000 + questions.length * 120),
  });
  const tidy = (t: string) => tidyFeedback(t);
  const report = assembleReport(input, {
    ...out,
    headline: tidy(out.headline || out.overview),
    priorities: out.priorities.map((p) => ({ ...p, title: tidy(p.title), misconception: tidy(p.misconception), action: tidy(p.action), check_question: tidy(p.check_question), check_answer: tidy(p.check_answer) })),
    misconceptions: out.misconceptions.map((m) => ({ ...m, belief: tidy(m.belief), correct: tidy(m.correct) })),
    exam_technique: out.exam_technique.map(tidy),
    questions: out.questions.map((q) => ({ ...q, errors: tidy(q.errors), teaching: tidy(q.teaching) })),
  }, ids.length, new Date().toISOString(), lossByScript(questions, answers, rigour), topics);
  const { error } = await admin.from("examiner_reports").upsert({ assessment_id: a.id, teacher_id: a.teacher_id, job_id: job.id, content: report as never, scripts_count: ids.length, updated_at: new Date().toISOString() });
  if (error) throw new Error("Couldn't save the examiner report");
  return { questions: questions.length, scripts: ids.length };
}
