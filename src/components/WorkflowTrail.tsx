import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { ASSESSMENT_STEPS, type AssessmentStage } from "@/lib/workflow";
import type { AssessmentTab } from "@/lib/next-step";

const TAB: Record<AssessmentStage, AssessmentTab> = { print: "scans", scan: "scans", split: "scans", marking: "mark", review: "mark", feedback: "analysis" };

/**
 * An assessment's steps in a row (print, scan, check the split, marking, flagged answers, feedback): done ones ticked,
 * the one to do now in red pen, the rest waiting. Each step opens the tab that holds it.
 */
export function AssessmentTrail({ stage, onTab }: { stage: AssessmentStage; onTab: (t: AssessmentTab) => void }) {
  const at = ASSESSMENT_STEPS.findIndex((s) => s.stage === stage);
  return (
    <nav aria-label="Steps for this assessment" className="mb-4 overflow-x-auto">
      <ol className="flex min-w-max items-center gap-1 text-sm">
        {ASSESSMENT_STEPS.map((s, i) => {
          const done = i < at;
          const now = i === at;
          return (
            <li key={s.stage} className="flex items-center gap-1">
              {i > 0 && <span aria-hidden className={cn("h-px w-4 sm:w-6", done || now ? "bg-primary/50" : "bg-border")} />}
              <button
                type="button"
                onClick={() => onTab(TAB[s.stage])}
                aria-current={now ? "step" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1 transition-colors",
                  done && "border-primary/30 bg-primary/5 text-primary hover:bg-primary/10",
                  now && "border-mark bg-mark-soft font-medium text-foreground",
                  !done && !now && "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("grid h-5 w-5 place-items-center rounded-full text-xs", done ? "bg-primary text-primary-foreground" : now ? "bg-mark text-mark-foreground" : "bg-secondary")}>
                  {done ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                {s.label}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
