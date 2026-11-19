/**
 * How feedback to students is worded. The marked papers are printed and handed out, so a comment
 * has to read as a teacher's own note on that answer. FEEDBACK_WRITING goes into the feedback
 * prompt; tidyFeedback then removes the punctuation habits a model falls back on anyway. Pure.
 */

export const FEEDBACK_WRITING = [
  'Write to the student as "you", in full sentences and plain British English. Every sentence has a verb: "You named the gas state correctly", never "Gas state correctly identified".',
  "Start from what this student wrote, and quote their word or number where it helps. A comment that would fit under another student's answer is too vague.",
  'Say what to write next time, then stop. No closing remark and no general advice such as "revise this topic" or "read the question carefully".',
  "Punctuate with full stops and commas. No dashes, semicolons or exclamation marks. Use a colon only in front of a calculation.",
  'Do not build a sentence on a contrast ("X, not Y", "not X but Y", "rather than"). Give the right idea on its own.',
  'End each sentence at the fact. Do not add a closing clause that begins with a word ending in "ing", such as ", making the water safe".',
  'Use the plain word: use, show, need, about, is, has. Do not write ensure, crucial, vital, key (except "key word"), demonstrate, utilise, enhance, highlight, comprehensive, robust, "it is important" or "make sure". A scientific term is always allowed.',
  'Praise only what earned a mark, and name it. No "great", "excellent", "well done" or "good effort".',
  'Do not open two comments in a row with the same words, and do not open most of them with "Your answer".',
  "No markdown, no lists, and no question number at the start of a comment on a question.",
  "Write chemical formulae and ions with subscript and superscript characters: H₂O, CO₂, SO₄²⁻, Fe³⁺. Write powers in numbers and units as superscripts too: 3.0 × 10⁻³, cm³.",
] as const;

/** The writing rules as a block of prompt text. */
export const feedbackWritingText = () => FEEDBACK_WRITING.map((r) => `- ${r}`).join("\n");

/**
 * Tidies one piece of model-written feedback: markdown marks go, a dash or a spaced hyphen between
 * words becomes a comma, a semicolon becomes a full stop, an exclamation mark becomes a full stop.
 * A dash between two numbers is left alone when spaced (it may be a subtraction) and reads "to"
 * when it is not (a range). Only applied to what the model wrote, never to a teacher's own edit.
 */
export function tidyFeedback(text: string): string {
  return text
    .replace(/\*\*|`/g, "")
    .replace(/(\d)[–—](\d)/g, "$1 to $2")
    .replace(/(\S?)\s*[–—]\s*(\S?)/g, (all: string, a: string, b: string) => (/\d/.test(a) && /\d/.test(b) ? all : !a ? b : !b ? a : `${a}, ${b}`))
    .replace(/([A-Za-z)'’"”]) - (?=[A-Za-z('‘"“])/g, "$1, ")
    .replace(/;\s+(\S)/g, (_all: string, c: string) => `. ${c.toUpperCase()}`)
    .replace(/!+/g, ".")
    .replace(/,\s*([,.])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Deterministic quality guard for model-written feedback (no AI). A failed check never costs another
 * model call: the offending sentence or field is dropped, and the sheet falls back to what the paper
 * already has (the breakdown's practice question in place of a retry).
 */

/** Advice that would fit under any answer. Matched on whole words, ignoring case. */
export const GENERIC_PHRASES = [
  "add more detail", "more detail", "revise", "revision", "read the question", "be more specific", "check your work",
] as const;
const GENERIC_RES = GENERIC_PHRASES.map((p) => new RegExp(`\\b${p.replace(/ /g, "\\s+")}\\b`, "i"));

export const MAX_COMMENT_SENTENCES = 2;

export type FeedbackIssue = "generic" | "too_long" | "gives_answer" | "retry_same";
/** comment: per-question feedback; point: one www or ebi point; retry: a retry question. */
export type FeedbackField = "comment" | "point" | "retry";
export interface FeedbackCheck {
  field?: FeedbackField;
  /** A hint must not state the answer. */
  style?: "hint" | "fix";
  /** The answer strings a hint must not contain (answerStrings). */
  answers?: readonly string[];
  /** The original question, which a retry must not repeat. */
  original?: string;
}

export const sentencesOf = (text: string) => text.trim().split(/(?<=[.!?])\s+/).filter(Boolean);

/** Lower case, punctuation to spaces (decimal points kept), single spaces, padded for whole-word search. */
const flat = (text: string) => ` ${text.toLowerCase().split(/(?<=\d)\.(?=\d)/).map((part) => part.replace(/[^\p{L}\p{N}]+/gu, " ").trim()).join(".").replace(/\s+/g, " ").trim()} `;

export const isGeneric = (text: string) => GENERIC_RES.some((re) => re.test(text));

/** Whether text contains one of the answer strings as whole words. */
export function givesAnswer(text: string, answers: readonly string[]): boolean {
  const t = flat(text);
  return answers.some((a) => { const f = flat(a); return f.trim().length > 0 && t.includes(f); });
}

const WORD_STOP = new Set(["allow", "accept", "ignore", "reject", "marks", "mark", "award", "owtte", "either", "answer", "answers", "correct", "credit", "also", "with", "from", "that", "this", "which", "their", "there", "they", "have", "were", "will", "into", "than", "then", "when", "where", "what"]);

/**
 * The strings that would give a mark-scheme answer away in a hint: each mark-scheme alternative
 * (split at line ends, "/", ";" and "or"), each accepted wording, the correct option's text, and every
 * number the mark scheme has that the student did not write. Anything already in the question or in
 * the student's own answer is left out, because naming it gives nothing away. Single words shorter
 * than four letters and marking vocabulary ("allow", "accept") are left out too.
 */
export function answerStrings(markScheme: string, opts: { accept?: readonly string[]; question?: string; studentAnswer?: string } = {}): string[] {
  const known = flat(`${opts.question ?? ""} ${opts.studentAnswer ?? ""}`);
  const out = new Set<string>();
  const lines = markScheme.split(/\n/).map((l) => l.trim()).filter((l) => l && !/^(additional guidance|mark scheme note)\b/i.test(l));
  const pieces = [
    ...lines.flatMap((l) => l.replace(/^correct option:\s*[A-Z0-9]?\s*/i, "").split(/\s\/\s|\/|;|\bor\b/i)),
    ...(opts.accept ?? []).map((a) => a.replace(/\s*\((?:teacher's decision|teacher gave 0)[^)]*\)\s*$/i, "")),
  ];
  for (const raw of pieces) {
    const p = raw.replace(/\(\s*\d+\s*(marks?)?\s*\)|\[\s*\d+\s*\]|\b\d+\s*marks?\b/gi, " ").replace(/^\s*(allow|accept|award)\b/i, "").trim();
    const f = flat(p).trim();
    if (!f) continue;
    const words = f.split(" ");
    const keep = words.length >= 2 ? !WORD_STOP.has(words[0]!) || words.length > 2 : words[0]!.length >= 4 && !WORD_STOP.has(words[0]!) && !/^\d/.test(words[0]!);
    if (keep && !known.includes(` ${f} `)) out.add(p);
  }
  for (const n of markScheme.match(/\d+(?:\.\d+)?/g) ?? []) {
    if (n.length < 2 && !n.includes(".")) continue;
    if (!known.includes(` ${n} `)) out.add(n);
  }
  return [...out];
}

/** Numbers in a text, as written. */
const numbersIn = (text: string) => (text.match(/\d+(?:\.\d+)?/g) ?? []).sort();
const wordsIn = (text: string) => new Set(flat(text).trim().split(" ").filter((w) => w && !/^\d/.test(w)));

/** Whether a retry repeats the original question: the same words, or the same numbers and nearly the same wording. */
export function sameQuestion(retry: string, original: string): boolean {
  const a = flat(retry).trim(), b = flat(original).trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const na = numbersIn(retry), nb = numbersIn(original);
  if (na.join(" ") !== nb.join(" ")) return false;
  const wa = wordsIn(retry), wb = wordsIn(original);
  const both = [...wa].filter((w) => wb.has(w)).length;
  const union = new Set([...wa, ...wb]).size;
  return union > 0 && both / union >= 0.8;
}

/** The checks a piece of feedback fails. */
export function checkFeedback(text: string, ctx: FeedbackCheck = {}): FeedbackIssue[] {
  const t = text.trim();
  if (!t) return [];
  const field = ctx.field ?? "comment";
  if (field === "retry") return ctx.original && sameQuestion(t, ctx.original) ? ["retry_same"] : [];
  const issues: FeedbackIssue[] = [];
  if (isGeneric(t)) issues.push("generic");
  if (sentencesOf(t).length > MAX_COMMENT_SENTENCES) issues.push("too_long");
  if (field === "comment" && ctx.style === "hint" && ctx.answers && givesAnswer(t, ctx.answers)) issues.push("gives_answer");
  return issues;
}

/**
 * Applies the guard: a comment loses each generic sentence and, in a hint, each sentence that gives the
 * answer, then is cut to two sentences; a www or ebi point that is generic is dropped whole; a retry that
 * repeats the question is dropped. Returns the text kept (possibly "") and the issues found.
 */
export function guardFeedback(text: string, ctx: FeedbackCheck = {}): { text: string; issues: FeedbackIssue[] } {
  const issues = checkFeedback(text, ctx);
  if (!issues.length) return { text: text.trim(), issues };
  const field = ctx.field ?? "comment";
  if (field === "retry") return { text: "", issues };
  if (field === "point" && issues.includes("generic")) return { text: "", issues };
  const kept = sentencesOf(text).filter((s) => !isGeneric(s) && !(field === "comment" && ctx.style === "hint" && ctx.answers && givesAnswer(s, ctx.answers)));
  return { text: kept.slice(0, MAX_COMMENT_SENTENCES).join(" "), issues };
}
