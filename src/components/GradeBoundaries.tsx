import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  convertBasis, GRADE_PRESETS, percentToMarks, MAX_GRADES, MAX_LABEL, presetScale, readScale, scaleProblems, scaleWarnings, sortGrades, splitGrades, SPLIT_STYLES, storedScale,
  type GradeBasis, type GradeScale, type SplitStyle,
} from "@/lib/grades";

interface Paper { id: string; title: string; total_marks: number; grade_boundaries: Json | null }

/** Rows as typed: a boundary box may be empty while the teacher is filling it in. */
interface Row { label: string; min: string }
const toRows = (s: GradeScale): Row[] => sortGrades(s.grades).map((g) => ({ label: g.label, min: Number.isFinite(g.min) ? String(g.min) : "" }));
const toScale = (basis: GradeBasis, rows: Row[], below: string): GradeScale => ({ basis, below, grades: rows.map((r) => ({ label: r.label.trim(), min: r.min.trim() === "" ? Number.NaN : Number(r.min) })) });

/**
 * The paper's grade boundaries, which every total of every class sitting the paper is shown with. They are
 * the teacher's or head of department's own, set before or after marking and changed at will: nothing is
 * re-marked and the paper stays ready, because grades are worked out from them wherever a total is shown.
 */
export function GradeBoundaries({ paper, compact = false, onSaved }: { paper: Paper; compact?: boolean; onSaved?: () => void }) {
  const qc = useQueryClient();
  const saved = readScale(paper.grade_boundaries);
  const max = paper.total_marks;
  const [basis, setBasis] = useState<GradeBasis>(saved?.basis ?? "percent");
  const [rows, setRows] = useState<Row[]>(saved ? toRows(saved) : []);
  const [below, setBelow] = useState(saved?.below ?? "U");
  const [split, setSplit] = useState<SplitStyle>("plus_equal_minus");
  const [saving, setSaving] = useState(false);
  const { data: others = [] } = useQuery({
    queryKey: ["papers-with-grades"],
    queryFn: async () => (await supabase.from("papers").select("id, title, total_marks, grade_boundaries").not("grade_boundaries", "is", null).order("created_at", { ascending: false })).data ?? [],
  });
  const copyable = others.filter((p) => p.id !== paper.id && readScale(p.grade_boundaries));

  const scale = toScale(basis, rows, below);
  const problems = rows.length ? scaleProblems(scale, max) : [];
  const dirty = JSON.stringify(rows.length ? storedScale(scale) : null) !== JSON.stringify(saved ? storedScale(saved) : null);
  const unit = basis === "percent" ? "%" : "marks";
  // Each boundary as the other unit too, so a percentage can be checked against marks and the other way round.
  const other = (min: string) => {
    const n = Number(min);
    if (min.trim() === "" || !Number.isFinite(n) || max <= 0) return "";
    return basis === "percent" ? `${percentToMarks(n, max)} marks` : `${Math.round((n / max) * 1000) / 10}%`;
  };

  function load(s: GradeScale) { setBasis(s.basis); setRows(toRows(s)); setBelow(s.below); }
  function changeBasis(to: GradeBasis) {
    // Converting keeps what the teacher has typed meaning the same thing; empty boxes stay empty.
    const conv = convertBasis(scale, to, max);
    setBasis(to);
    setRows(conv.grades.map((g, i) => ({ label: rows[i]!.label, min: Number.isFinite(g.min) ? String(g.min) : "" })));
  }
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  async function save(next: GradeScale | null) {
    setSaving(true);
    const { error } = await supabase.from("papers").update({ grade_boundaries: next ? storedScale(next) as unknown as Json : null }).eq("id", paper.id);
    setSaving(false);
    if (error) { toast.error("Couldn't save the grade boundaries."); return; }
    toast.success(next ? "Grade boundaries saved. Every total on this paper now shows its grade." : "Grades removed from this paper.");
    if (next) load(next); else setRows([]);
    // Every screen that shows a total reads the boundaries through the paper or its assessments.
    qc.invalidateQueries({ queryKey: ["paper", paper.id] });
    qc.invalidateQueries({ queryKey: ["papers"] });
    qc.invalidateQueries({ queryKey: ["papers-with-grades"] });
    qc.invalidateQueries({ queryKey: ["assessment"] });
    onSaved?.();
  }

  const warnings = scaleWarnings(saved, max);
  return (
    <section className={compact ? "grid gap-4" : "grid gap-4 rounded-lg border bg-card p-4"}>
      {!compact && (
        <div>
          <h2 className="text-lg font-medium">Grade boundaries</h2>
          <p className="text-sm text-muted-foreground">Set them now or after marking, and change them whenever you like. Every student's total on this paper is shown with its grade: on screen, on the student sheets, the marked papers, the class report and the marks spreadsheet, for every class that sits it. Nothing is marked again.</p>
        </div>
      )}
      {warnings.map((w) => <p key={w} className="rounded-md border border-mark bg-mark-soft p-3 text-sm">{w}</p>)}

      {!rows.length ? (
        <div className="grid gap-3">
          <p className="text-sm">Start from a set of grade names and type in your own boundaries, or start with an empty list.</p>
          <div className="flex flex-wrap gap-2">
            {GRADE_PRESETS.map((p) => <Button key={p.id} size="sm" variant="outline" onClick={() => load(presetScale(p, basis))}>{p.name}</Button>)}
            <Button size="sm" variant="outline" onClick={() => { setRows([{ label: "", min: "" }]); setBelow(""); }}>My own grades</Button>
          </div>
          {copyable.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor={`gb-copy-${paper.id}`}>Or copy them from another paper</Label>
              <Select onValueChange={(id) => { const s = readScale(copyable.find((p) => p.id === id)?.grade_boundaries ?? null); if (s) load(s); }}>
                <SelectTrigger id={`gb-copy-${paper.id}`} className="h-8 w-72"><SelectValue placeholder="Choose a paper" /></SelectTrigger>
                <SelectContent>{copyable.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4">
          <RadioGroup value={basis} onValueChange={(v) => changeBasis(v as GradeBasis)} className="flex flex-wrap gap-4">
            <div className="flex items-center gap-2"><RadioGroupItem value="percent" id={`gb-p-${paper.id}`} /><Label htmlFor={`gb-p-${paper.id}`}>Boundaries as percentages</Label></div>
            <div className="flex items-center gap-2"><RadioGroupItem value="marks" id={`gb-m-${paper.id}`} /><Label htmlFor={`gb-m-${paper.id}`}>Boundaries as marks out of {max}</Label></div>
          </RadioGroup>

          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead><tr className="text-left text-muted-foreground"><th className="p-1 font-medium">Grade</th><th className="p-1 font-medium">From ({unit})</th><th className="p-1 font-medium" /><th /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td className="p-1"><Input value={r.label} maxLength={MAX_LABEL} onChange={(e) => setRow(i, { label: e.target.value })} className="h-8 w-36" aria-label="Grade name" placeholder="e.g. 5+ or Merit" /></td>
                    <td className="p-1"><Input type="number" inputMode="decimal" min={0} max={basis === "percent" ? 100 : max} step="any" value={r.min} onChange={(e) => setRow(i, { min: e.target.value })} className="h-8 w-24" aria-label={`Lowest ${unit === "%" ? "percentage" : "mark"} for this grade`} /></td>
                    <td className="p-1 text-xs text-muted-foreground tabular-nums">{other(r.min)}</td>
                    <td className="p-1"><Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setRows(rows.filter((_, k) => k !== i))} aria-label="Remove this grade"><Trash2 className="h-4 w-4" /></Button></td>
                  </tr>
                ))}
                <tr>
                  <td className="p-1"><Input value={below} maxLength={MAX_LABEL} onChange={(e) => setBelow(e.target.value)} className="h-8 w-36" aria-label="Grade below the lowest boundary" placeholder="none" /></td>
                  <td className="p-1 text-xs text-muted-foreground" colSpan={3}>below the lowest boundary (leave empty for no grade)</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={rows.length >= MAX_GRADES} onClick={() => setRows([...rows, { label: "", min: "" }])}><Plus className="h-4 w-4" />Add a grade</Button>
            <Button size="sm" variant="outline" onClick={() => setRows(toRows({ ...scale, grades: sortGrades(scale.grades) }))} title="Put the grades in order, highest boundary first">Sort</Button>
            <span className="ml-2 text-sm text-muted-foreground">Split each grade into three:</span>
            <Select value={split} onValueChange={(v) => setSplit(v as SplitStyle)}>
              <SelectTrigger className="h-8 w-32" aria-label="How to name the three steps"><SelectValue /></SelectTrigger>
              <SelectContent>{SPLIT_STYLES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
            </Select>
            <Button size="sm" variant="outline" disabled={problems.length > 0} title={problems.length ? "Fill in every boundary first" : "Each grade's band is cut into three equal steps, up to the next grade's boundary (the top grade up to full marks). You can change any of them afterwards."}
              onClick={() => load(splitGrades(scale, split, max))}>Split</Button>
          </div>
          {problems.length > 0 && <ul className="list-disc pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!dirty || problems.length > 0 || saving} onClick={() => save(scale)}>Save grade boundaries</Button>
            {dirty && saved && <Button variant="outline" onClick={() => load(saved)}>Undo changes</Button>}
            {!saved && <Button variant="ghost" onClick={() => setRows([])}>Start again</Button>}
            {saved && <Button variant="ghost" className="ml-auto" disabled={saving} onClick={() => save(null)}>Remove grades</Button>}
          </div>
        </div>
      )}
    </section>
  );
}
