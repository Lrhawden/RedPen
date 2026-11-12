import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SimilarAnswers } from "@/components/SimilarAnswers";
import { supabase } from "@/integrations/supabase/client";
import { groupByWording } from "@/lib/answer-similarity";
import { fetchAllPages } from "@/lib/query-pagination";
import { applyMarkToAnswers } from "@/lib/similar-answers.functions";
import type { Question, Student } from "@/lib/data";

interface Flagged { id: string; question_id: string; script_id: string; transcription: string; marks: number | null; review_reasons: string[]; student_id: string | null }

/**
 * The class's flagged answers, question by question, with alike answers grouped so each group is
 * settled with one mark. After a group is settled, answers that say the same thing in other words,
 * here and in other classes on the paper, are offered the same mark.
 */
export function FlaggedByQuestion({ assessmentId, questions, students }: { assessmentId: string; questions: Question[]; students: Student[] }) {
  const qc = useQueryClient();
  const apply = useServerFn(applyMarkToAnswers);
  const [saveGuidance, setSaveGuidance] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [settled, setSettled] = useState<{ answerId: string; marks: number; questionId: string } | null>(null);
  const { data: flagged = [] } = useQuery({
    queryKey: ["flagged_answers", assessmentId],
    queryFn: async () => {
      const rows = await fetchAllPages(async (from, to) => {
        const { data, error } = await supabase.from("answers")
          .select("id, question_id, script_id, transcription, marks, review_reasons, scripts!inner(assessment_id, student_id, status)")
          .eq("scripts.assessment_id", assessmentId).in("scripts.status", ["marked", "reviewed"])
          .eq("needs_review", true).is("teacher_marks", null).order("id").range(from, to);
        if (error) throw error;
        return data;
      });
      return rows.map((r) => ({ ...r, student_id: (r.scripts as unknown as { student_id: string | null }).student_id })) as Flagged[];
    },
  });
  const byQuestion = useMemo(() => questions.map((q) => ({ q, groups: groupByWording(flagged.filter((a) => a.question_id === q.id)) })).filter((x) => x.groups.length), [questions, flagged]);
  const name = (id: string | null) => { const s = students.find((x) => x.id === id); return s ? `${s.first_name} ${s.last_name}` : "Unknown student"; };
  if (!flagged.length) return null;
  const decisions = byQuestion.reduce((n, x) => n + x.groups.length, 0);

  async function settle(q: Question, group: Flagged[], marks: number) {
    const ref = group[0]!;
    setBusy(ref.id);
    try {
      // The group's first answer is the reference; every answer in the group, it included, takes the mark.
      await apply({ data: { referenceAnswerId: ref.id, answerIds: group.map((a) => a.id), marks, saveGuidance } });
      qc.invalidateQueries({ queryKey: ["flagged_answers", assessmentId] });
      qc.invalidateQueries({ queryKey: ["scripts", assessmentId] });
      qc.invalidateQueries({ queryKey: ["assessment_answers", assessmentId] });
      for (const a of group) qc.invalidateQueries({ queryKey: ["script_review", a.script_id] });
      setSettled({ answerId: ref.id, marks, questionId: q.id });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't apply the mark."); }
    finally { setBusy(null); }
  }

  return (
    <details className="mb-4 rounded-lg border bg-card p-4" open>
      <summary className="cursor-pointer font-medium">Check flagged answers by question <span className="font-normal text-muted-foreground">· {flagged.length} flagged, {decisions} decision{decisions === 1 ? "" : "s"}</span></summary>
      <p className="mt-2 text-sm text-muted-foreground">Answers that say the same thing are grouped: one mark settles the whole group. Open a student to see their handwriting.</p>
      <label className="mt-2 flex items-center gap-2 text-sm"><Checkbox checked={saveGuidance} onCheckedChange={(v) => setSaveGuidance(v === true)} />Save each decision to the mark scheme guidance, so future marking agrees</label>
      <div className="mt-3 grid gap-4">
        {byQuestion.map(({ q, groups }) => (
          <div key={q.id} className="grid gap-2 border-t pt-3">
            <h3 className="font-medium">{/^\d/.test(q.number) ? `Question ${q.number}` : q.number} <span className="font-normal text-muted-foreground">({q.max_marks} mark{q.max_marks === 1 ? "" : "s"})</span></h3>
            {groups.map((g) => (
              <div key={g[0]!.id} className="grid gap-2 rounded-md bg-muted/50 p-3 text-sm">
                <p className="whitespace-pre-wrap font-mono text-xs">{g[0]!.transcription || "(blank)"}</p>
                <p className="text-xs text-muted-foreground">
                  {g.length} student{g.length === 1 ? "" : "s"}: {g.map((a, i) => (
                    <span key={a.id}>{i > 0 && ", "}<Link to="/assessments/$assessmentId/scripts/$scriptId" params={{ assessmentId, scriptId: a.script_id }} search={{ q: q.number }} className="underline-offset-2 hover:underline">{name(a.student_id)}</Link></span>
                  ))} · AI gave {[...new Set(g.map((a) => a.marks ?? 0))].sort().join(" or ")} · {[...new Set(g.flatMap((a) => a.review_reasons))].join(", ")}
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-xs">Mark for {g.length === 1 ? "this answer" : "all of these"}:</span>
                  {Array.from({ length: q.max_marks + 1 }, (_, m) => (
                    <Button key={m} size="sm" variant="outline" className="h-7 w-9 px-0 tabular-nums" disabled={!!busy} onClick={() => void settle(q, g, m)}>
                      {busy === g[0]!.id ? <Loader2 className="h-3 w-3 animate-spin" /> : m}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
            {settled?.questionId === q.id && <SimilarAnswers answerId={settled.answerId} marks={settled.marks} maxMarks={q.max_marks} />}
          </div>
        ))}
      </div>
    </details>
  );
}
