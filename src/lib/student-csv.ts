/** Pure CSV/paste parsing for student lists. No I/O. */
import { parseReadingAge } from "./reading-age";
export interface ParsedStudent {
  first_name: string;
  last_name: string;
  candidate_number: string | null;
  /** Years, from an optional reading age column. */
  reading_age: number | null;
  /** 1-based line in the source text */
  line: number;
  duplicate: boolean;
  error: string | null;
}

export interface ParseResult {
  rows: ParsedStudent[];
  headerDetected: boolean;
}

function splitLine(line: string): string[] {
  const delim = line.includes("\t") ? "\t" : line.includes(";") && !line.includes(",") ? ";" : ",";
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const HEADER_WORDS = /^(first|forename|given|last|surname|family|name|candidate|cand|number|no\.?|uci|id|reading|ra\b)/i;

interface Columns { first: number; last: number; cand: number; reading: number }
const POSITIONAL: Columns = { first: 0, last: 1, cand: 2, reading: 3 };

/** Which column holds what, from a header row; anything not named keeps its usual place. */
function columnsFromHeader(cells: string[]): Columns {
  const find = (re: RegExp) => cells.findIndex((c) => re.test(c.replace(/[_\s]+/g, " ").trim()));
  const reading = find(/^(reading|ra\b)/i);
  const first = find(/^(first|forename|given)/i);
  const last = find(/^(last|surname|family)/i);
  const cand = find(/^(candidate|cand|uci|number|no\.?|id)/i);
  return { first: first >= 0 ? first : 0, last: last >= 0 ? last : 1, cand: cand >= 0 ? cand : reading === 2 ? -1 : 2, reading: reading >= 0 ? reading : 3 };
}

/** A third column with no header is a reading age only when written like one (9.5, 9y 6m, 9:06), never a bare number. */
const looksLikeReadingAge = (v: string) => /[.:ym]/i.test(v) && parseReadingAge(v) != null;

export function isHeaderRow(cells: string[]): boolean {
  const filled = cells.filter(Boolean);
  if (filled.length === 0) return false;
  return filled.every((c) => HEADER_WORDS.test(c.replace(/[_\s]+/g, " ").trim()));
}

export function nameKey(first: string, last: string): string {
  return `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}`;
}

/**
 * Parse pasted or uploaded text. Columns: first name, last name, optional candidate number, optional
 * reading age; a header row can put them in any order.
 * A single "Last, First"-free column with a space is split on the last space.
 * `existing` is a list of name keys already in the class, used for duplicate warnings.
 */
export function parseStudents(text: string, existing: string[] = []): ParseResult {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const seen = new Set(existing);
  const rows: ParsedStudent[] = [];
  let headerDetected = false;
  let firstContent = true;
  let cols = POSITIONAL;

  lines.forEach((raw, idx) => {
    if (!raw.trim()) return;
    let cells = splitLine(raw);
    if (firstContent) {
      firstContent = false;
      if (isHeaderRow(cells)) {
        headerDetected = true;
        cols = columnsFromHeader(cells);
        return;
      }
    }
    if (cells.filter(Boolean).length === 1) {
      const full = cells.find(Boolean)!;
      const sp = full.lastIndexOf(" ");
      cells = sp > 0 ? [full.slice(0, sp), full.slice(sp + 1)] : [full, ""];
    }
    const at = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    const first = at(cols.first);
    const last = at(cols.last);
    let cand = at(cols.cand);
    let readingText = at(cols.reading);
    if (!headerDetected && !readingText && looksLikeReadingAge(cand)) { readingText = cand; cand = ""; }
    const reading_age = parseReadingAge(readingText);
    let error: string | null = null;
    if (!first) error = "First name missing";
    else if (!last) error = "Last name missing";
    else if (readingText && reading_age == null) error = "Reading age not understood (use e.g. 9y 6m or 9.5)";
    const key = nameKey(first, last);
    const duplicate = !error && seen.has(key);
    if (!error) seen.add(key);
    rows.push({
      first_name: first,
      last_name: last,
      candidate_number: cand || null,
      reading_age,
      line: idx + 1,
      duplicate,
      error,
    });
  });
  return { rows, headerDetected };
}
