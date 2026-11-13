import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Sparkles, ZoomIn } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId, type Student } from "@/lib/data";
import { guessPagesPerStudent, NAME_STRIP, pageRuns, suggestStudent } from "@/lib/name-sort";
import { readNameStrip } from "@/lib/name-read.functions";

interface RunPage { id: string; page_index: number; url: string | null }
const NEW = "__new__";

/**
 * Unassigned scans, cut into one run per student, each shown with a close-up of the top of its first
 * page where the name is written. The close-up is the page image already in this browser; nothing is
 * sent anywhere unless the teacher has turned on AI name reading, and then only that strip. The
 * teacher names every run: a suggestion is never applied on its own.
 */
export function NameSort<P extends RunPage>({ pages, students, assignedIds, paperPageCount, classId, assessmentId, aiNames, onAssign, onZoom }: {
  pages: P[]; students: Student[]; assignedIds: Set<string>; paperPageCount: number | null; classId: string; assessmentId: string; aiNames: boolean;
  onAssign: (run: P[], studentId: string) => Promise<void>; onZoom: (p: P) => void;
}) {
  const qc = useQueryClient();
  const readName = useServerFn(readNameStrip);
  const ordered = useMemo(() => [...pages].sort((a, b) => a.page_index - b.page_index), [pages]);
  const withoutScan = students.filter((s) => !assignedIds.has(s.id));
  const [perStudent, setPerStudent] = useState(() => guessPagesPerStudent(paperPageCount, pages.length, withoutScan.length));
  const runs = pageRuns(ordered, perStudent);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState<Record<string, string>>({});
  const [read, setRead] = useState<Record<string, { text: string; suggested: string | null }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function suggestAll() {
    setBusy("reading");
    try {
      const { nameStripJpeg } = await import("@/lib/name-strip.browser");
      const next: Record<string, { text: string; suggested: string | null }> = {};
      for (const run of runs) {
        const first = run[0]!;
        if (!first.url || read[first.id]) continue;
        const { name } = await readName({ data: { assessmentId, image: await nameStripJpeg(first.url) } });
        const match = name ? suggestStudent(name, withoutScan.length ? withoutScan : students) : null;
        next[first.id] = { text: name, suggested: match?.id ?? null };
        if (match && !choice[first.id]) setChoice((c) => ({ ...c, [first.id]: match.id }));
      }
      setRead((r) => ({ ...r, ...next }));
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't read the names."); }
    finally { setBusy(null); }
  }

  async function assign(run: P[]) {
    const key = run[0]!.id;
    let sid = choice[key];
    if (!sid) return;
    setBusy(key);
    try {
      if (sid === NEW) {
        const full = (newName[key] ?? "").trim().replace(/\s+/g, " ");
        const at = full.lastIndexOf(" ");
        if (at < 1) { toast.error("Type the student's first and last name."); return; }
        const { data, error } = await supabase.from("students").insert({ teacher_id: await currentUserId(), class_id: classId, first_name: full.slice(0, at), last_name: full.slice(at + 1) }).select("id").single();
        if (error || !data) { toast.error("Couldn't add the student."); return; }
        sid = data.id;
        await qc.invalidateQueries({ queryKey: ["students", classId] });
        qc.invalidateQueries({ queryKey: ["classes"] });
      }
      await onAssign(run, sid);
    } finally { setBusy(null); }
  }

  const label = (s: Student) => `${s.first_name} ${s.last_name}`;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Pages per student</span>
        <Input type="number" min={1} className="h-8 w-20" value={perStudent} onChange={(e) => setPerStudent(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
        <span className="text-muted-foreground">{runs.length} paper{runs.length === 1 ? "" : "s"}. Name each one from the top of its first page.</span>
        {aiNames && <Button size="sm" variant="outline" className="ml-auto" disabled={!!busy} onClick={suggestAll}>{busy === "reading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Suggest names</Button>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {runs.map((run, i) => {
          const first = run[0]!, key = first.id, r = read[key];
          return (
            <div key={key} className="grid gap-2 rounded-md border bg-card p-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Paper {i + 1} · {run.length} page{run.length === 1 ? "" : "s"}</span>
                <button type="button" className="flex items-center gap-1 hover:text-foreground" onClick={() => onZoom(first)}><ZoomIn className="h-3.5 w-3.5" />Whole page</button>
              </div>
              {/* The top of the first page, where the name is written. */}
              <div className="overflow-hidden rounded border bg-white" style={{ aspectRatio: `${1 / (Math.SQRT2 * NAME_STRIP)}` }}>
                {first.url && <img src={first.url} alt={`Top of paper ${i + 1}`} className="w-full" />}
              </div>
              {r && <p className="text-xs text-muted-foreground">{r.text ? `Read as "${r.text}"` : "No name could be read"}{r.text && !r.suggested ? ": no clear match, choose below" : ""}</p>}
              <Select value={choice[key] ?? ""} onValueChange={(v) => setChoice((c) => ({ ...c, [key]: v }))}>
                <SelectTrigger className="h-8"><SelectValue placeholder="Whose paper is this?" /></SelectTrigger>
                <SelectContent>
                  {withoutScan.map((s) => <SelectItem key={s.id} value={s.id}>{label(s)}{r?.suggested === s.id ? " (suggested)" : ""}</SelectItem>)}
                  {withoutScan.length > 0 && students.length > withoutScan.length && <SelectSeparator />}
                  {students.filter((s) => assignedIds.has(s.id)).map((s) => <SelectItem key={s.id} value={s.id}>{label(s)} (already has pages)</SelectItem>)}
                  <SelectSeparator />
                  <SelectItem value={NEW}>New student in this class…</SelectItem>
                </SelectContent>
              </Select>
              {choice[key] === NEW && <Input className="h-8" placeholder="First and last name" value={newName[key] ?? ""} onChange={(e) => setNewName((n) => ({ ...n, [key]: e.target.value }))} />}
              <Button size="sm" disabled={!choice[key] || !!busy} onClick={() => void assign(run)}>{busy === key && <Loader2 className="h-4 w-4 animate-spin" />}Assign {run.length} page{run.length === 1 ? "" : "s"}</Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
