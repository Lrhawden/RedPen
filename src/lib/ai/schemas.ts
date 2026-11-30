import { z } from "zod";

export const QUESTION_TYPES = ["multiple_choice", "short", "calculation", "extended", "graph_diagram"] as const;

const intish = z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), z.number());

export const extractPaperSchema = z.object({
  title: z.string().nullable().optional().transform((v) => v ?? null),
  stated_total: intish.nullable().optional().transform((v) => (v == null ? null : Math.round(v))),
  questions: z
    .array(
      z.object({
        number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1)),
        max_marks: intish.transform((v) => Math.max(0, Math.round(v))),
        /** The marks the mark scheme itself gives this part, when it says. A school may have changed the marks on its question paper (mark-note.ts). */
        scheme_marks: intish.nullable().optional().catch(undefined).transform((v) => (v == null || !Number.isFinite(v) ? null : Math.max(0, Math.round(v)))),
        type: z.enum(QUESTION_TYPES).catch("short"),
        question_text: z.string().nullable().optional().transform((v) => v ?? ""),
        mark_scheme: z.string().nullable().optional().transform((v) => v ?? ""),
        topic: z.string().nullable().optional().transform((v) => v ?? null),
        page_number: intish.nullable().optional().transform((v) => (v == null || !Number.isFinite(v) ? null : Math.round(v))),
        /** Tick-box and multiple-choice questions only: the printed options in order, and which are correct (mcq-options.ts). A malformed value is dropped, never an error. */
        options: z.array(z.object({
          label: z.union([z.string(), z.number()]).nullable().optional().transform((v) => (v == null ? "" : String(v))),
          text: z.union([z.string(), z.number()]).nullable().optional().transform((v) => (v == null ? "" : String(v))),
        })).nullable().optional().catch(undefined).transform((v) => v ?? []),
        correct_options: z.array(z.coerce.number()).nullable().optional().catch(undefined).transform((v) => (v ?? []).filter((n) => Number.isInteger(n))),
      }),
    )
    .min(1),
});
export type ExtractPaper = z.infer<typeof extractPaperSchema>;

const strList = z.array(z.string()).nullable().optional().transform((v) => v ?? []);
export const expandSchemeSchema = z.object({
  questions: z.array(
    z.object({
      number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
      concept: z.string().nullable().optional().transform((v) => v ?? ""),
      accept: strList,
      reject: strList,
      keywords: strList,
    }),
  ),
});
export type ExpandScheme = z.infer<typeof expandSchemeSchema>;

export const proposeRegionsSchema = z.object({
  regions: z
    .array(
      z.object({
        number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
        box: z.array(intish).length(4),
      }),
    )
    .default([]),
});

export const readPageSchema = z.object({
  answers: z
    .array(
      z.object({
        number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
        text: z.string().nullable().optional().transform((v) => v ?? ""),
        legibility: z.enum(["clear", "some_uncertain", "illegible"]).catch("some_uncertain"),
        answer_area_visible: z.boolean(),
        /** Whole-page reading only: where the question sits (see answer-band.ts). A malformed value is dropped, never an error. */
        where: z.object({ image: z.coerce.number(), top: z.coerce.number(), bottom: z.coerce.number() }).nullable().optional().catch(undefined),
      }),
    )
    .default([]),
});

const verdictEnum = z.enum(["correct", "partial", "incorrect", "unattempted", "unsure"]).catch("unsure");
const numStr = z.union([z.string(), z.number()]).nullable().optional().transform((v) => (v == null ? "" : String(v)));
const markNum = intish.catch(0);
export const markScriptSchema = z.object({
  answers: z.array(z.object({
    number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    marks: markNum, exam_marks: markNum, verdict: verdictEnum,
    reason: z.string().nullable().optional().transform((v) => v ?? ""),
    calc: z.object({ equation: numStr, substitution: numStr, stated_answer: numStr, stated_unit: numStr }).nullable().optional().transform((v) => v ?? null),
  })).default([]),
});
export const refereeSchema = z.object({
  answers: z.array(z.object({
    number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    marks: markNum, exam_marks: markNum, verdict: verdictEnum,
    reason: z.string().nullable().optional().transform((v) => v ?? ""),
  })).default([]),
});
/** Matches answers_feedback_level_check in migration 0025. */
export const FEEDBACK_LEVELS = ["task", "process", "exam_technique"] as const;
export type FeedbackLevel = (typeof FEEDBACK_LEVELS)[number];
export const feedbackSchema = z.object({
  questions: z.array(z.object({
    number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    /** task: one knowledge error; process: a method error; exam_technique: the command word was not met. */
    level: z.enum(FEEDBACK_LEVELS).nullable().optional().catch(null).transform((v) => v ?? null),
    feedback: z.string().nullable().optional().transform((v) => v ?? ""),
    keyword: z.string().nullable().optional().transform((v) => v ?? ""),
    retry: z.string().nullable().optional().transform((v) => v ?? ""),
    retry_answer: z.string().nullable().optional().transform((v) => v ?? ""),
  })).default([]),
  www: strList, ebi: strList,
});

/** Marks a teacher wrote on one page of an already-marked script (read-page.server.ts). */
export const teacherMarksSchema = z.object({
  marks: z.array(z.object({
    number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    marks: z.coerce.number().nullable().optional().catch(null).transform((v) => (v == null || Number.isNaN(v) ? null : v)),
    status: z.enum(["read", "unsure", "not_marked"]).catch("unsure"),
    seen: z.string().nullable().optional().transform((v) => v ?? ""),
  })).default([]),
});

/** Question breakdown, written once per paper (write-breakdown.server.ts). */
export const writeBreakdownSchema = z.object({
  questions: z.array(z.object({
    number: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
    steps: strList,
    model_answer: z.string().nullable().optional().transform((v) => v ?? ""),
    mistake: z.string().nullable().optional().transform((v) => v ?? ""),
    practice_question: z.string().nullable().optional().transform((v) => v ?? ""),
    practice_answer: z.string().nullable().optional().transform((v) => v ?? ""),
    explainer: z.string().nullable().optional().transform((v) => v ?? ""),
    explainer_deep: z.string().nullable().optional().transform((v) => v ?? ""),
    practice_starter: z.string().nullable().optional().transform((v) => v ?? ""),
    question_starter: z.string().nullable().optional().transform((v) => v ?? ""),
    key_words: strList,
    mark_points: strList,
  })).default([]),
});

