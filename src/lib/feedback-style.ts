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
