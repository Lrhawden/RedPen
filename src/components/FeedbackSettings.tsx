import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { kickWorker, saveFeedbackSettings } from "@/lib/jobs.functions";
import {
  BREAKDOWN_PARTS, FEEDBACK_PART_LABELS, FEEDBACK_PARTS, FEEDBACK_PRIORITIES, FEEDBACK_PRIORITY_LABELS,
  feedbackLimit, feedbackParts, feedbackPriority, type FeedbackPart, type FeedbackPriority,
} from "@/lib/feedback-tailoring";

const LIMITS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20];

/**
 * What students are told and about how many questions. Applies to feedback written from now on;
 * "Rewrite feedback" on a script applies it to one already marked.
 */
export function FeedbackSettings({ assessment }: { assessment: { id: string; feedback_parts: string[]; feedback_limit: number | null; feedback_priority: string } }) {
  const qc = useQueryClient();
  const save = useServerFn(saveFeedbackSettings);
  const kick = useServerFn(kickWorker);
  const [parts, setParts] = useState<FeedbackPart[]>(feedbackParts(assessment.feedback_parts));
  const [limit, setLimit] = useState<number | null>(feedbackLimit(assessment.feedback_limit));
  const [priority, setPriority] = useState<FeedbackPriority>(feedbackPriority(assessment.feedback_priority));

  async function update(next: { parts?: FeedbackPart[]; limit?: number | null; priority?: FeedbackPriority }) {
    const value = { parts: next.parts ?? parts, limit: next.limit === undefined ? limit : next.limit, priority: next.priority ?? priority };
    setParts(value.parts); setLimit(value.limit); setPriority(value.priority);
    try {
      await save({ data: { assessmentId: assessment.id, ...value } });
      if (value.parts.some((p) => BREAKDOWN_PARTS.includes(p))) void kick().catch(() => {});
      qc.invalidateQueries({ queryKey: ["assessment", assessment.id] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save the feedback settings."); }
  }

  return (
    <section className="mb-6 rounded-lg border bg-card p-4">
      <h2 className="text-lg font-medium">Feedback</h2>
      <p className="mb-3 text-sm text-muted-foreground">Students get feedback only on questions they lost marks on. Changes apply to feedback written from now on; use Rewrite feedback on a script to update one already marked.</p>
      <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Include for each question</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {FEEDBACK_PARTS.map((p) => (
              <label key={p} className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={parts.includes(p)} onCheckedChange={(v) => void update({ parts: FEEDBACK_PARTS.filter((x) => (x === p ? v === true : parts.includes(x))) })} />
                {FEEDBACK_PART_LABELS[p]}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">How to answer it, the model answer, the common mistake and the practice question come from each question's breakdown on the paper page, written once for the paper.</p>
        </fieldset>
        <div className="grid content-start gap-3">
          <div className="grid gap-1">
            <Label className="text-sm">Most questions with feedback</Label>
            <Select value={limit == null ? "all" : String(limit)} onValueChange={(v) => void update({ limit: v === "all" ? null : Number(v) })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {[...new Set([...LIMITS, ...(limit == null ? [] : [limit])])].sort((x, y) => x - y).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                <SelectItem value="all">Every question lost marks on</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1">
            <Label className="text-sm">Which come first</Label>
            <Select value={priority} onValueChange={(v) => void update({ priority: v as FeedbackPriority })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{FEEDBACK_PRIORITIES.map((p) => <SelectItem key={p} value={p}>{FEEDBACK_PRIORITY_LABELS[p]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
      </div>
    </section>
  );
}
