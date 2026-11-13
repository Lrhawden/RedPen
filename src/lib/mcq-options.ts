/**
 * The printed options of a tick-box or multiple-choice question, and which of them a student chose.
 * Pure; no I/O.
 *
 * A reader sees only the student's page. Without the options it can say no more than "the middle
 * box is ticked", and a marker who is not told what the middle box says has to guess. So the options
 * are read once, when the paper is set up, and kept as the last line of the question text:
 *
 *   Options: A Iris | B Cornea | C Pupil | D Retina
 *   Options: 1 Bone marrow | 2 Ends of bone | 3 Cartilage      (boxes with no printed letter)
 *
 * and the mark scheme says which is right on a line of its own: "Correct option: C Pupil".
 * The teacher can read and edit both on the paper page. The reader is told the options (never the
 * answer) and writes each choice as [chosen: C Pupil], which chosenPositions reads back.
 */
export interface McqOption { label: string; text: string }

const OPTIONS_LINE = /^[ \t]*Options:[ \t]*(.+)$/im;
const CORRECT_LINE = /^[ \t]*Correct options?:[ \t]*(.+)$/im;
const SEPARATOR = /\s+\|\s+/;
/** A printed label: one letter, a number, or a small roman numeral, with any bracket or full stop. */
const LABEL = /^\(?([A-Za-z]|\d{1,2}|i{1,3}|iv|v|vi{0,3})[).:]?$/;

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/\|/g, "/").trim();
/** Wording compared loosely: case, punctuation and spacing do not matter. */
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Options as extracted, cleaned: empty ones dropped, and numbered 1, 2, 3 unless every option has its own printed label. */
export function cleanOptions(raw: { label?: string | null; text?: string | null }[]): McqOption[] {
  const list = raw.map((o) => ({ label: tidy(o.label ?? "").replace(/^\(|[).:]$/g, ""), text: tidy(o.text ?? "") })).filter((o) => o.text || o.label);
  const labels = list.map((o) => o.label.toLowerCase());
  const labelled = list.length > 0 && labels.every((l) => LABEL.test(l)) && new Set(labels).size === list.length;
  return list.map((o, i) => ({ label: labelled ? o.label : String(i + 1), text: o.text || o.label }));
}

export const optionName = (o: McqOption) => (o.text && plain(o.text) !== plain(o.label) ? `${o.label} ${o.text}` : o.label);
/** What a student is told: the wording, with its letter if the paper prints letters. */
export const optionForStudent = (o: McqOption) => (/^\d+$/.test(o.label) && o.text ? o.text : optionName(o));

/** The question text with its options as the last line, replacing any options line already there. */
export function withOptions(questionText: string, options: McqOption[]): string {
  const base = questionText.replace(new RegExp(OPTIONS_LINE.source, "gim"), "").trimEnd();
  if (options.length < 2) return base;
  return `${base}${base ? "\n" : ""}Options: ${options.map(optionName).join(" | ")}`;
}

/** The options kept in a question's text, in printed order; none if it has no options line. */
export function parseOptions(questionText: string | null | undefined): McqOption[] {
  const m = (questionText ?? "").match(OPTIONS_LINE);
  if (!m) return [];
  const options = m[1]!.split(SEPARATOR).map((part) => {
    const [first = "", ...rest] = part.trim().split(/\s+/);
    return LABEL.test(first) ? { label: first.replace(/^\(|[).:]$/g, ""), text: rest.join(" ") } : { label: "", text: part.trim() };
  }).filter((o) => o.label || o.text);
  // A line someone typed without labels still has an order.
  const out = options.every((o) => o.label) ? options : options.map((o, i) => ({ label: String(i + 1), text: o.label ? `${o.label} ${o.text}`.trim() : o.text }));
  return out.length >= 2 ? out : [];
}

/** Which option (1 for the first) a piece of text names, by label, by wording, or by both; 0 if none or more than one. */
function positionOf(text: string, options: McqOption[]): number {
  const t = plain(text);
  if (!t) return 0;
  const hits = new Set<number>();
  options.forEach((o, i) => {
    const label = plain(o.label), wording = plain(o.text);
    if (t === label || (wording && (t === wording || t === `${label} ${wording}`))) hits.add(i + 1);
  });
  if (hits.size === 1) return [...hits][0]!;
  if (hits.size > 1) return 0;
  // "C: Pupil" or "C pupil (circled)": a label followed by words that do not contradict it.
  const [first = "", ...rest] = t.split(" ");
  const byLabel = options.findIndex((o) => plain(o.label) === first);
  if (byLabel < 0) return 0;
  const said = rest.join(" "), wording = plain(options[byLabel]!.text);
  return !said || !wording || wording.startsWith(said) || said.startsWith(wording) ? byLabel + 1 : 0;
}

const ORDINALS: Record<string, number> = { first: 1, top: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
/** "2nd box of 3", "second of three", "box 2 of 3": a position, usable only when the count matches the options. */
function positionFromOrder(text: string, count: number): number {
  const t = text.toLowerCase();
  const of = t.match(/\bof\s+(\d+|two|three|four|five|six)\b/);
  const total = of ? (Number(of[1]) || { two: 2, three: 3, four: 4, five: 5, six: 6 }[of[1]!] || 0) : 0;
  if (total !== count) return 0;
  const n = t.match(/\b(\d+)(?:st|nd|rd|th)\b/) ?? t.match(/\b(?:box|option)\s+(\d+)\b/);
  const word = Object.keys(ORDINALS).find((w) => new RegExp(`\\b${w}\\b`).test(t));
  const pos = n ? Number(n[1]) : word ? ORDINALS[word]! : /\b(?:last|bottom)\b/.test(t) ? count : 0;
  return pos >= 1 && pos <= count ? pos : 0;
}

/**
 * The positions of the correct option(s), from the mark scheme. A "Correct option:" line decides;
 * without one, the mark scheme must be nothing but one option's wording or label ("Pupil (1)").
 * Empty when it cannot be told for certain.
 */
export function correctPositions(markScheme: string | null | undefined, options: McqOption[]): number[] {
  if (options.length < 2) return [];
  const text = markScheme ?? "";
  const line = text.match(CORRECT_LINE);
  if (line) {
    const found = line[1]!.split(SEPARATOR).map((part) => positionOf(part, options));
    return found.every((p) => p > 0) ? [...new Set(found)] : [];
  }
  const bare = text.replace(/[([]\s*\d+\s*(?:marks?)?\s*[)\]]/gi, " ").trim();
  if (/\n/.test(bare)) return [];
  const p = positionOf(bare, options);
  return p ? [p] : [];
}

/** The mark scheme with its "Correct option:" line set from the positions given (1 for the first option). */
export function withCorrectOption(markScheme: string, options: McqOption[], positions: number[]): string {
  const base = markScheme.replace(new RegExp(CORRECT_LINE.source, "gim"), "").trimEnd();
  const chosen = [...new Set(positions)].filter((p) => Number.isInteger(p) && p >= 1 && p <= options.length).map((p) => optionName(options[p - 1]!));
  if (options.length < 2 || !chosen.length) return base;
  return `${base}${base ? "\n" : ""}Correct option${chosen.length > 1 ? "s" : ""}: ${chosen.join(" | ")}`;
}

/** The label a reader gives a tick-box question's image, so it can name the chosen option. Never says which is right. */
export function optionsForReader(questionText: string | null | undefined): string {
  const options = parseOptions(questionText);
  return options.length ? `tick boxes; the options in printed order are: ${options.map(optionName).join(" | ")}` : "";
}

const CHOSEN_NOTE = /\[\s*(?:chosen|ticked box|ticked|circled option|circled|selected)\s*:\s*([^\]]*)\]/gi;

/**
 * Which options (1 for the first) the reading says the student chose. Null when the reading is not a
 * clean statement of choices: an unsure reading, extra words, or a choice that matches no option.
 * An empty list is a clean reading with nothing chosen.
 */
export function chosenPositions(transcription: string, options: McqOption[]): number[] | null {
  if (options.length < 2) return null;
  const notes = [...transcription.matchAll(CHOSEN_NOTE)].map((m) => m[1]!.trim());
  const rest = transcription.replace(CHOSEN_NOTE, " ").replace(/[\s.,;]+/g, " ").trim();
  if (!notes.length) {
    // A teacher who corrects the reading usually just types the option.
    const p = positionOf(transcription, options);
    return p ? [p] : null;
  }
  if (rest) return null;
  const out: number[] = [];
  for (const note of notes) {
    if (/[?/]/.test(note)) return null;
    const p = positionOf(note, options) || positionFromOrder(note, options.length);
    if (!p) return null;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}
