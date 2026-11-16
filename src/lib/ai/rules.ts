/** Marking rules shared by markers, referee and feedback. Exact wording from the Test-Marking brief. */
export const COMMON_RULES = [
  "Mark positively: credit what the student has shown they know. Do not deduct for things beyond the marking points.",
  "Apply exactly the same standard to every script.",
  "Words in round brackets are not required for the mark. A slash (/) separates acceptable alternatives; with a space each side ('rainbow / colour spectrum') it separates whole answers, each complete as written. Words wrapped in _underscores_ were underlined in the mark scheme and are essential.",
  '"Allow" or "accept" = give credit. "Ignore" = neither credit nor penalise. "Do not accept" or "insufficient" = no credit for that point.',
  "List rule: if the student gives more answers than asked for, each wrong answer cancels a correct one; neutral extra answers are ignored.",
  "Contradiction: a correct point that is contradicted elsewhere in the same answer does not score.",
  "Crossed-out work is marked only if it has not been replaced by another answer.",
  "Answer in the form asked for. If the question asks for a word equation or for the name of a substance, a chemical formula or symbol (such as H2O, CO2, NaCl, O2) does not score for that part, even when the formula is correct, unless the mark scheme allows formulae. If it asks for a symbol or balanced equation, words do not score.",
  "Chemical formulae: a digit written full size or as a subscript means the same (H2O = H₂O, CO2 = CO₂), and a charge written on the line or raised means the same (Fe3+ = Fe³⁺, SO42- = SO₄²⁻); the transcription and the mark scheme may use either. Capital letters matter (Co is cobalt, CO is carbon monoxide). A wrong number, a wrong charge, or a missing charge on an ion does not score unless the mark scheme allows it.",
  "Spelling: accept phonetic spelling unless it could be confused with a different scientific term (e.g. reflection / refraction).",
  "Calculations: a correct final answer with no working gets full marks unless the question asks for working. Accept answers that round correctly from the correct value. A unit mark is independent of the numerical answer.",
  "Mark scheme abbreviations: OWTTE means or words to that effect; DNA means do not accept; ECF means error carried forward; 'Any two of' means one mark each for up to two different points from the list.",
  "Error carried forward (ECF): only where the mark scheme allows it, usually later steps of a calculation that correctly use an earlier wrong value.",
  "Levels of response (extended answers): start at the lowest level and work up, choose the level that best fits, then the mark within it by quality. Nothing relevant scores 0.",
];

export const BOARD_RULES: Record<string, string[]> = {
  AQA: [
    'An answer using "it" only scores if it is clear what "it" refers to.',
    // Conventions AQA examiners apply every year (examiner-notes.ts has the source).
    "Calculations worth 3 marks: the substitution, the rearrangement and the answer each earn one mark. A substitution into a wrongly rearranged equation scores 0; substituting first and then rearranging wrongly keeps the substitution mark. A unit mark is independent of the numerical answer.",
    "A wrong or missing unit conversion (a power of ten, minutes or hours not changed to seconds) loses only the marks that depend on it; the rest of a correct method still scores.",
    "An equation may be recalled in any correct arrangement, in words, standard symbols or a mix, in either case. An equation triangle does not score.",
    "List principle: where a student gives two conflicting answers, equations or sets of working and has not crossed one out, the part scores 0.",
    "Comparisons need comparative words (lower, steeper, more frequent); an absolute statement (low, steep) or 'better' does not score.",
    "Restating the question or the information given earns nothing; the answer must add something.",
    "A physics error (a wrong particle, charge or quantity) stops any marking point that depends on it from scoring.",
    "Where the question says how many boxes to tick, ticking more than that number follows the list principle.",
  ],
  Edexcel: [
    "Mark the first script exactly as you mark the last.",
    "The mark scheme rewards concepts rather than exact model answers: credit any response that clearly shows the concept unless a note excludes it.",
    'If you are in doubt about how the mark scheme applies, use verdict "unsure" so the teacher checks it.',
  ],
  OCR: [
    "Accept alternative wording and reverse arguments where the mark scheme indicates them.",
    "Give benefit of the doubt only where an answer is genuinely ambiguous and leans correct.",
  ],
};

export type Rigour = "supportive" | "standard" | "exam";
export const RIGOUR: Record<Rigour, { mark: string; feedback: string }> = {
  supportive: {
    mark: "SUPPORTIVE: give the mark when the correct science idea is clearly present, even in everyday words or with an imprecise term. Still withhold marks for wrong science and for the mark scheme's explicit 'do not accept' notes about wrong ideas. Ignore spelling unless the word could be a different scientific term.",
    feedback: "Short sentences, plain words, reading age about 11, one clear action per question. Where a mark was given despite an imprecise word, still teach the proper key word, e.g. \"Mark given. Next time use the key word 'perpendicular'.\"",
  },
  standard: {
    mark: "STANDARD: credit scientific wording that means the same as a marking point. Ignore minor spelling errors. Imprecise or everyday terms that could mean something else do not score.",
    feedback: "Clear, specific and encouraging. Name the missing idea and exactly how to fix it.",
  },
  exam: {
    mark: "EXAM-STRICT: apply the board rules exactly as an examiner would. Essential key words are required; vague or everyday language does not score.",
    feedback: "Examiner-style. Name the missing marking point and the exact key words required. Mention exam technique (units, showing working, command words) where relevant.",
  },
};

export const ROLES = {
  Strict: "YOUR ROLE: STRICT MARKER. Check each answer against the marking points, the also-accept list and the do-not-accept list. Credit only what is actually written.",
  Meaning: "YOUR ROLE: MEANING MARKER. For each answer, first work out what the student means as a precise scientific statement, then decide whether that meaning satisfies each marking point, even if the wording is unusual or informal. The do-not-accept notes and board rules still override you.",
  Sceptic: "YOUR ROLE: SCEPTIC. Look actively for reasons marks should not be given: contradictions, list-rule breaches, wrong science alongside right science, an unclear 'it', missing essential words, wrong or missing units, arithmetic slips. Then award the marks that survive. Do not withhold a mark without a specific reason.",
} as const;
export type MarkerRole = keyof typeof ROLES;

export const PRECEDENCE = "When guidance conflicts: (1) the mark scheme's 'do not accept' and 'ignore' notes, (2) the board rules, (3) the marking points, 'allow' notes and also-accept list, (4) examiner_notes, which record what exam board examiners have credited and refused on this topic in past series, (5) your own judgement that a wording is equivalent.";

export const TRANSCRIPT_NOTE = "These transcriptions were made by separate readers who did NOT see the mark scheme. Mark exactly what is written: do not assume the student meant something different. [a/b] means the readers could not tell which; [?] means unreadable; [chosen: ...] is the tick-box option the student chose; other [square brackets] describe drawings. If a mark depends on an unclear part, use verdict 'unsure'. reading 'teacher' means the teacher has checked that transcription.";

/**
 * How answers that are not words are marked. A reader describes a drawing without knowing the question,
 * and such a description was once marked as if it were the drawing ("bends away from the normal" for a
 * line drawn straight on); a tick box read as "the middle box" was marked by guessing what the middle box said.
 */
export const IMAGE_ANSWER_NOTE = "Drawn answers (graph and diagram questions): the attached image of the answer is what you mark. The reader's description in square brackets is only a caption, written without knowing the question, and it may be wrong: where the caption and the image differ, the image is right. Judge what the student drew against the mark scheme yourself. Tick-box and multiple-choice answers: compare the option the student chose with the mark scheme's correct option, by its wording or its letter. A position such as 'second box' means something only when the question lists its options in order; otherwise look at the attached image. If you still cannot tell which option was chosen, use verdict 'unsure' with 0 marks. Never guess which option a box belongs to.";

/** The teacher's own rulings on particular answers, saved from the review page (answer-similarity.ts). */
export const TEACHER_RULING_NOTE = "An also_accept or do_not_accept entry ending \"teacher's decision\" or \"teacher gave 0\" is this teacher's own ruling on an answer they read. Give an answer that makes the same point in the same way the same marks. It settles that wording only: it does not change what the rest of the mark scheme asks for.";

/**
 * What the markers are told about the class when it is below GCSE. School tests for Years 7 to 9 come
 * with a short mark scheme the department wrote, and were being marked as GCSE papers.
 */
export function classNote(yearGroup: string | null | undefined): string {
  const year = Number((yearGroup ?? "").match(/\b(\d{1,2})\b/)?.[1]);
  if (!Number.isInteger(year) || year < 7 || year > 9) return "";
  return `THIS CLASS: Year ${year} (key stage 3). This is a school test, not a GCSE paper, and its mark scheme is the school's own short list: each line gives the idea wanted, not the words required. Credit an answer that gives that idea in a Year ${year} student's own words. Do not ask for GCSE vocabulary or detail the mark scheme does not ask for. An answer that gives a different idea in similar words still does not score. None of this loosens formulae, symbols, equations, numbers or units: they must be exactly right, as the board rules say (MgO is not O₂).`;
}

export const boardRulesText = (board: string) => [...COMMON_RULES, ...(BOARD_RULES[board] ?? [])].map((r) => `- ${r}`).join("\n");
export const rigourOf = (r: string | null | undefined): Rigour => (r === "supportive" || r === "exam" ? r : "standard");
