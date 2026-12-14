import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ILLUSTRATIONS } from "@/lib/illustrations";
import type { AssessmentTab, NextStep as Step } from "@/lib/next-step";

/**
 * A gentle pointer to the one thing to do next (next-step.ts): its picture, a line of what and why, and a
 * button that goes there. On an assessment, `onTab` switches tab; the button is left out when the teacher is
 * already on the step's tab. The button glows (styles.css), as the next step of the workflow does everywhere.
 */
export function NextStep({ step, currentTab, onTab }: { step: Step; currentTab?: AssessmentTab; onTab?: (t: AssessmentTab) => void }) {
  const showTab = step.tab && step.action && onTab && step.tab !== currentTab;
  return (
    <aside aria-label="Next step" className="mb-6 flex flex-wrap items-center gap-4 rounded-xl border border-primary/15 bg-primary/5 p-3 pr-4 sm:gap-5">
      <img src={ILLUSTRATIONS[step.image]} alt="" className="h-16 w-16 shrink-0 object-contain sm:h-20 sm:w-20" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Next step</p>
        <p className="font-medium leading-snug">{step.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{step.body}</p>
      </div>
      {showTab && <Button size="sm" className="glow ml-auto shrink-0" onClick={() => onTab!(step.tab!)}>{step.action}<ArrowRight className="h-4 w-4" /></Button>}
      {step.to && step.action && <Button asChild size="sm" className="glow ml-auto shrink-0"><Link to={step.to}>{step.action}<ArrowRight className="h-4 w-4" /></Link></Button>}
    </aside>
  );
}
