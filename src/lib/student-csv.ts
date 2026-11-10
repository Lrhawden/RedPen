/** Pure CSV/paste parsing for student lists. No I/O. */
export interface ParsedStudent {
  first_name: string;
  last_name: string;
  candidate_number: string | null;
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

const HEADER_WORDS = /^(first|forename|given|last|surname|family|name|candidate|cand|number|no\.?|uci|id)/i;

export function isHeaderRow(cells: string[]): boolean {
  const filled = cells.filter(Boolean);
  if (filled.length === 0) return false;
  return filled.every((c) => HEADER_WORDS.test(c.replace(/[_\s]+/g, " ").trim()));
}

export function nameKey(first: string, last: string): string {
  return `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}`;
}

/**
 * Parse pasted or uploaded text. Columns: first name, last name, optional candidate number.
 * A single "Last, First"-free column with a space is split on the last space.
 * `existing` is a list of name keys already in the class, used for duplicate warnings.
 */
export function parseStudents(text: string, existing: string[] = []): ParseResult {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const seen = new Set(existing);
  const rows: ParsedStudent[] = [];
  let headerDetected = false;
  let firstContent = true;

  lines.forEach((raw, idx) => {
    if (!raw.trim()) return;
    let cells = splitLine(raw);
    if (firstContent) {
      firstContent = false;
      if (isHeaderRow(cells)) {
        headerDetected = true;
        return;
      }
    }
    if (cells.filter(Boolean).length === 1) {
      const full = cells.find(Boolean)!;
      const sp = full.lastIndexOf(" ");
      cells = sp > 0 ? [full.slice(0, sp), full.slice(sp + 1)] : [full, ""];
    }
    const first = cells[0] ?? "";
    const last = cells[1] ?? "";
    const cand = (cells[2] ?? "").trim();
    let error: string | null = null;
    if (!first) error = "First name missing";
    else if (!last) error = "Last name missing";
    const key = nameKey(first, last);
    const duplicate = !error && seen.has(key);
    if (!error) seen.add(key);
    rows.push({
      first_name: first,
      last_name: last,
      candidate_number: cand || null,
      line: idx + 1,
      duplicate,
      error,
    });
  });
  return { rows, headerDetected };
}
