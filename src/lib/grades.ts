/**
 * Pure: grade boundaries and the grade a total earns.
 *
 * A paper carries one grade scale (papers.grade_boundaries, migration 0025), set by the teacher or head of
 * department and changed whenever they like, before or after marking: grades are never stored, they are
 * worked out from the scale as it is now wherever a total is shown, so a change shows everywhere at once.
 * Grades come in many shapes (9 to 1, A* to U, 5+ 5= 5-, 4a 4b 4c, "Secure", "Working towards"), so a
 * grade's label is free text and the scale is just a list of labels with the lowest score that earns each.
 */

export type GradeBasis = "marks" | "percent";
export interface GradeBoundary { label: string; min: number }
export interface GradeScale {
  /** Whether each boundary is a raw mark or a percentage of the paper's total. */
  basis: GradeBasis;
  /** Any order; the highest boundary a total reaches is its grade. */
  grades: GradeBoundary[];
  /** The grade below the lowest boundary ("U"); empty for no grade. */
  below: string;
}

/** Most labels in one scale: 9 to 1 split three ways is 27. */
export const MAX_GRADES = 40;
export const MAX_LABEL = 24;

/** Reads the stored column, which a teacher's old row or a hand edit may have left in any shape. */
export function readScale(raw: unknown): GradeScale | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const basis: GradeBasis = r["basis"] === "marks" ? "marks" : "percent";
  const grades = (Array.isArray(r["grades"]) ? r["grades"] : [])
    .map((g) => (g && typeof g === "object" ? g as Record<string, unknown> : {}))
    .map((g) => ({ label: String(g["label"] ?? "").trim(), min: Number(g["min"]) }))
    .filter((g) => g.label && Number.isFinite(g.min));
  if (!grades.length) return null;
  return { basis, grades: sortGrades(grades), below: typeof r["below"] === "string" ? r["below"].trim() : "" };
}

/**
 * A grade as printed beside a total: "Grade 5+", "Grade A*", but a grade that is a word stands alone
 * ("Working towards", "Merit"), since "Grade Working towards" reads badly.
 */
export const gradeText = (label: string) => (/\d/.test(label) || label.replace(/[*+=\-−]/g, "").length <= 1 ? `Grade ${label}` : label);

/** Highest boundary first. */
export const sortGrades = (grades: GradeBoundary[]) => [...grades].sort((a, b) => b.min - a.min);

/** The score a total is compared with: the mark itself, or its percentage of the paper. */
const scoreOf = (basis: GradeBasis, got: number, max: number) => (basis === "marks" ? got : max > 0 ? (got / max) * 100 : 0);

/**
 * The grade a total earns: the highest boundary it reaches (a total on the boundary earns the grade), else the
 * grade below. Null when there is no scale, so callers show nothing rather than an empty grade.
 */
export function gradeFor(scale: GradeScale | null, got: number, max: number): string | null {
  if (!scale?.grades.length) return null;
  const score = scoreOf(scale.basis, got, max);
  // A whisker of slack so 40% of 60 (24 marks) is not lost to floating point.
  const hit = sortGrades(scale.grades).find((g) => score >= g.min - 1e-9);
  return hit ? hit.label : scale.below || null;
}

/** The grades in order, best first, then the grade below when it can be earned: for counting a class. */
export function gradeOrder(scale: GradeScale): string[] {
  const labels = sortGrades(scale.grades).map((g) => g.label);
  if (scale.below && !labels.includes(scale.below) && Math.min(...scale.grades.map((g) => g.min)) > 0) labels.push(scale.below);
  return labels;
}

/** How many students earned each grade, best first, with their names in the order given. */
export function gradeCounts(scale: GradeScale, totals: { name: string; got: number }[], max: number) {
  const by = new Map(gradeOrder(scale).map((l) => [l, [] as string[]]));
  for (const t of totals) {
    const g = gradeFor(scale, t.got, max);
    if (g != null) by.set(g, [...(by.get(g) ?? []), t.name]);
  }
  return [...by].map(([label, names]) => ({ label, count: names.length, names }));
}

/** What stops a scale being saved, in the teacher's words; empty when it can be. */
export function scaleProblems(scale: GradeScale, max: number): string[] {
  const out: string[] = [];
  const top = scale.basis === "marks" ? max : 100;
  if (!scale.grades.length) out.push("Add at least one grade.");
  if (scale.grades.length > MAX_GRADES) out.push(`At most ${MAX_GRADES} grades.`);
  if (scale.grades.some((g) => !g.label.trim())) out.push("Every grade needs a name.");
  if (scale.grades.some((g) => g.label.length > MAX_LABEL) || scale.below.length > MAX_LABEL) out.push(`Keep each grade's name to ${MAX_LABEL} characters.`);
  if (scale.grades.some((g) => !Number.isFinite(g.min))) out.push("Every grade needs the lowest score that earns it.");
  else {
    if (scale.grades.some((g) => g.min < 0)) out.push("A boundary cannot be below 0.");
    if (scale.basis === "percent" && scale.grades.some((g) => g.min > 100)) out.push("A percentage boundary cannot be above 100.");
    const mins = scale.grades.map((g) => g.min);
    if (new Set(mins).size < mins.length) out.push("Two grades have the same boundary.");
  }
  const labels = scale.grades.map((g) => g.label.trim().toLowerCase()).filter(Boolean);
  if (new Set(labels).size < labels.length) out.push("Two grades have the same name.");
  if (scale.basis === "marks" && max > 0 && scale.grades.some((g) => g.min > top)) out.push(`A boundary is above the paper's total of ${max} marks, so no one can reach it.`);
  return out;
}

/** Warnings that do not stop a save: a scale written for a paper whose total has since changed. */
export function scaleWarnings(scale: GradeScale | null, max: number): string[] {
  if (!scale || scale.basis !== "marks" || max <= 0) return [];
  return scale.grades.some((g) => g.min > max) ? [`A grade boundary is above the paper's total of ${max} marks, so no one can reach that grade. Check the grade boundaries.`] : [];
}

/**
 * The lowest whole mark that reaches a percentage. Percentages are shown to one decimal place, so a boundary
 * of 66.7% (two thirds, rounded) is 40 marks out of 60, not 41: what is lost to that rounding is forgiven.
 */
export const percentToMarks = (pct: number, max: number) => Math.max(0, Math.ceil((pct / 100) * max - max * 0.0005 - 1e-9));

/** Converts every boundary when the teacher switches between marks and percentages. */
export function convertBasis(scale: GradeScale, to: GradeBasis, max: number): GradeScale {
  if (scale.basis === to || max <= 0) return { ...scale, basis: to };
  const conv = (n: number) => (!Number.isFinite(n) ? n : to === "percent" ? Math.round((n / max) * 1000) / 10 : percentToMarks(n, max));
  return { ...scale, basis: to, grades: scale.grades.map((g) => ({ ...g, min: conv(g.min) })) };
}

export type SplitStyle = "plus_equal_minus" | "plus_minus" | "abc";
export const SPLIT_STYLES: { value: SplitStyle; label: string; parts: [string, string, string] }[] = [
  { value: "plus_equal_minus", label: "5+  5=  5−", parts: ["+", "=", "-"] },
  { value: "plus_minus", label: "5+  5  5−", parts: ["+", "", "-"] },
  { value: "abc", label: "5a  5b  5c", parts: ["a", "b", "c"] },
];

/**
 * Splits each grade into three equal steps (secure, middle, just in), from its boundary up to the next grade's,
 * the top grade up to full marks. A step too narrow to hold a whole mark is left out rather than duplicated.
 */
export function splitGrades(scale: GradeScale, style: SplitStyle, max: number): GradeScale {
  const parts = SPLIT_STYLES.find((s) => s.value === style)!.parts;
  const top = scale.basis === "marks" ? max : 100;
  const sorted = sortGrades(scale.grades);
  // A step's boundary is rounded down to one decimal place on a percentage scale (so 40 out of 60, exactly two
  // thirds, reaches a step at 66.6%) and up to a whole mark on a mark scale.
  const round = (n: number) => (scale.basis === "marks" ? Math.ceil(n - 1e-9) : Math.floor(n * 10 + 1e-9) / 10);
  const out: GradeBoundary[] = [];
  for (const [i, g] of sorted.entries()) {
    const upper = i === 0 ? Math.max(top, g.min) : sorted[i - 1]!.min;
    const step = (upper - g.min) / 3;
    // Highest step first: "+" from two thirds of the way up, "=" from one third, "-" from the boundary itself.
    const steps = [round(g.min + 2 * step), round(g.min + step), g.min];
    for (const [k, min] of steps.entries()) {
      if (out.some((o) => o.min === min) || (k < 2 && min >= upper && i > 0)) continue;
      out.push({ label: `${g.label}${parts[k]}`, min });
    }
  }
  return { ...scale, grades: out };
}

export interface GradePreset { id: string; name: string; labels: string[]; below: string }
/** Names only: boundaries are each school's own, so the teacher types them in. */
export const GRADE_PRESETS: GradePreset[] = [
  { id: "gcse", name: "GCSE 9 to 1", labels: ["9", "8", "7", "6", "5", "4", "3", "2", "1"], below: "U" },
  { id: "alevel", name: "A level A* to E", labels: ["A*", "A", "B", "C", "D", "E"], below: "U" },
  { id: "letters", name: "Letters A to E", labels: ["A", "B", "C", "D", "E"], below: "U" },
  { id: "ks3", name: "Mastering to Emerging", labels: ["Mastering", "Secure", "Developing", "Emerging"], below: "" },
  { id: "pass", name: "Distinction, Merit, Pass", labels: ["Distinction", "Merit", "Pass"], below: "Not yet" },
];

/** A scale whose boundaries are still to be filled in (NaN shows as an empty box). */
export const presetScale = (p: GradePreset, basis: GradeBasis): GradeScale => ({ basis, below: p.below, grades: p.labels.map((label) => ({ label, min: Number.NaN })) });

/** The column as stored: boundaries best first, names trimmed. */
export const storedScale = (s: GradeScale) => ({ basis: s.basis, below: s.below.trim(), grades: sortGrades(s.grades).map((g) => ({ label: g.label.trim(), min: g.min })) });

/** A one-line summary for a tab or a list: "9 ≥ 80% · 8 ≥ 72% … · below U". */
export function describeScale(scale: GradeScale): string {
  const unit = scale.basis === "percent" ? "%" : "";
  const g = sortGrades(scale.grades);
  const shown = g.length > 6 ? [...g.slice(0, 3), null, ...g.slice(-2)] : g;
  const parts = shown.map((x) => (x ? `${x.label} from ${x.min}${unit}` : "…"));
  return [...parts, ...(scale.below ? [`below that ${scale.below}`] : [])].join(" · ");
}
