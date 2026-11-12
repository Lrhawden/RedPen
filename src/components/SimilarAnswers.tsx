import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { applyMarkToAnswers, findSimilarAnswers, type SimilarAnswer } from "@/lib/similar-answers.functions";

/**
 * After the teacher settles one answer's mark: the other students who wrote the same thing, in this
 * class and in other classes on the same paper, ticked, to be given the same mark in one click.
 * The search waits a moment so tapping through marks does not search each one.
 */
export function SimilarAnswers({ answerId, marks, maxMarks, onApplied }: { answerId: string; marks: number; maxMarks: number; onApplied?: () => void }) {
  const qc = useQueryClient();
  const find = useServerFn(findSimilarAnswers);
  const apply = useServerFn(applyMarkToAnswers);
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(false); const t = setTimeout(() => setReady(true), 900); return () => clearTimeout(t); }, [answerId, marks]);
  const { data, isFetching } = useQuery({
    queryKey: ["similar_answers", answerId, marks],
    enabled: ready,
    staleTime: 60_000,
    queryFn: async () => {
      const { matches } = await find({ data: { answerId, marks } });
      const ids = [...new Set(matches.map((m) => m.studentId).filter((x): x is string => !!x))];
      const { data: people } = ids.length ? await supabase.from("students").select("id, first_name, last_name").in("id", ids) : { data: [] };
      const names = new Map((people ?? []).map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
      return matches.map((m) => ({ ...m, name: (m.studentId && names.get(m.studentId)) || "Unknown student" }));
    },
  });
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [saveGuidance, setSaveGuidance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => { setUnticked(new Set()); setDone(null); }, [answerId, marks]);

  if (done) return <p className="rounded-md border bg-muted p-3 text-sm">{done}</p>;
  if (!ready || isFetching) return <p className="flex items-center gap-2 text-sm text-muted-foreground">{ready && <Loader2 className="h-3 w-3 animate-spin" />}Looking for other students who wrote the same…</p>;
  const matches = data ?? [];
  if (!matches.length) return null;
  const chosen = matches.filter((m) => !unticked.has(m.answerId));
  const toggle = (id: string, on: boolean) => setUnticked((s) => { const n = new Set(s); if (on) n.delete(id); else n.add(id); return n; });

  async function go() {
    setBusy(true);
    try {
      const r = await apply({ data: { referenceAnswerId: answerId, answerIds: chosen.map((m) => m.answerId), marks, saveGuidance } });
      for (const m of chosen) qc.invalidateQueries({ queryKey: ["script_review", m.scriptId] });
      qc.invalidateQueries({ queryKey: ["scripts"] });
      qc.invalidateQueries({ queryKey: ["assessment_answers"] });
      qc.invalidateQueries({ queryKey: ["flagged_answers"] });
      qc.invalidateQueries({ queryKey: ["guidance"] });
      setDone(`Gave ${r.updated} more answer${r.updated === 1 ? "" : "s"} ${marks} / ${maxMarks}.${r.guidanceSaved ? " Saved to the mark scheme guidance for future marking." : ""}`);
      onApplied?.();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't apply the mark."); }
    finally { setBusy(false); }
  }

  return (
    <section className="grid gap-2 rounded-md border border-dashed p-3 text-sm">
      <p className="font-medium">{matches.length} other answer{matches.length === 1 ? "" : "s"} say{matches.length === 1 ? "s" : ""} the same. Give {matches.length === 1 ? "it" : "them"} {marks} / {maxMarks} too?</p>
      <ul className="grid max-h-72 gap-1 overflow-auto">
        {matches.map((m: SimilarAnswer & { name: string }) => (
          <li key={m.answerId} className="flex items-start gap-2 rounded bg-muted/50 p-2">
            <Checkbox checked={!unticked.has(m.answerId)} onCheckedChange={(v) => toggle(m.answerId, v === true)} aria-label={`Include ${m.name}`} className="mt-0.5" />
            <div className="grid min-w-0 flex-1 gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{m.name}</span>
                {!m.sameAssessment && <span className="text-xs text-muted-foreground">{m.where}</span>}
                <Badge variant="outline" className="text-xs">{m.match === "same_wording" ? "same wording" : "same meaning"}</Badge>
                <span className="text-xs text-muted-foreground">now {m.currentMarks ?? "–"} / {maxMarks}</span>
              </div>
              <p className="line-clamp-2 whitespace-pre-wrap font-mono text-xs">{m.transcription}</p>
            </div>
          </li>
        ))}
      </ul>
      <label className="flex items-center gap-2"><Checkbox checked={saveGuidance} onCheckedChange={(v) => setSaveGuidance(v === true)} />Also save this decision to the mark scheme guidance, so future marking agrees</label>
      <div><Button size="sm" disabled={busy || !chosen.length} onClick={go}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Give {chosen.length} answer{chosen.length === 1 ? "" : "s"} {marks} / {maxMarks}</Button></div>
    </section>
  );
}
