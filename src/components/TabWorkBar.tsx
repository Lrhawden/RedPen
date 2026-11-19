import { Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import type { TabTask } from "@/lib/tab-work";
import { taskLine } from "@/lib/tab-work";

/**
 * The bar at the foot of every page while something is running in this tab. It says what is running,
 * where it has got to, and the one thing the teacher has to do: keep the tab open. It follows the
 * teacher round the app, so they can look at another page without wondering whether the work stopped.
 */
export function TabWorkBar({ tasks }: { tasks: readonly TabTask[] }) {
  if (!tasks.length) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur">
      <div className="mx-auto grid max-w-6xl gap-2 px-4 py-3 sm:px-6">
        {tasks.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden />
            <span className="font-medium">{taskLine(t)}</span>
            {t.total != null && t.total > 0 && t.done != null && <Progress value={Math.min(100, Math.round((t.done / t.total) * 100))} className="h-1.5 w-32" aria-label={`${taskLine(t)}, ${t.done} of ${t.total}`} />}
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          <strong className="font-medium text-foreground">Keep this tab open until {tasks.length === 1 ? "this finishes" : "these finish"}.</strong> You can use other pages of Test-Marking and other tabs meanwhile. Closing or refreshing this tab stops the work.
        </p>
      </div>
    </div>
  );
}
