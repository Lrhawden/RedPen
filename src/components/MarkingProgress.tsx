import { ILLUSTRATIONS } from "@/lib/illustrations";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Clock, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { kickWorker, retryScript } from "@/lib/jobs.functions";
import { agoText, classProgress, leftText, remainingMs, stepsText, type ProgressJob, type ProgressSample, type ProgressScript } from "@/lib/marking-progress";

const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const papers = (n: number) => `${n} paper${n === 1 ? "" : "s"}`;

interface Props {
  scripts: (ProgressScript & { needs_review_count?: number | null })[];
  jobs: ProgressJob[];
  /** Called after a retry or a nudge, so the lists are fetched again at once. */
  onChanged: () => void;
}

/**
 * The answer to "is it working?" while a class is read and marked: how much is done, when something last
 * happened, roughly how long is left, and whether the page has to stay open (it does not). When nothing
 * has moved for three minutes it says so and offers a nudge; when papers have stopped it offers a retry;
 * when everything is marked it says when it finished. All the working out is in marking-progress.ts.
 */
export function MarkingProgress({ scripts, jobs, onChanged }: Props) {
  const kick = useServerFn(kickWorker);
  const retry = useServerFn(retryScript);
  const [now, setNow] = useState(() => Date.now());
  const seenBusy = useRef<number | null>(null);
  const samples = useRef<ProgressSample[]>([]);
  const [nudged, setNudged] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);

  const busyNow = scripts.some((s) => ["pending", "reading", "marking", "refereeing", "feedback"].includes(s.status ?? "pending"));
  if (busyNow && seenBusy.current == null) seenBusy.current = now;
  if (!busyNow) seenBusy.current = null;
  const p = classProgress(scripts, jobs, now, seenBusy.current ?? now);

  // A clock that ticks every second while the class is being worked on, so "6 seconds ago" is seen to move.
  useEffect(() => {
    if (!busyNow) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busyNow]);

  // The pace, for the time left: one reading of how far the class has got every ten seconds or so.
  useEffect(() => {
    if (!busyNow) { samples.current = []; return; }
    const last = samples.current.at(-1);
    if (!last || now - last.at >= 10_000 || p.fraction < last.fraction) samples.current = [...(p.fraction < (last?.fraction ?? 0) ? [] : samples.current), { at: now, fraction: p.fraction }].slice(-60);
  }, [busyNow, now, p.fraction]);

  // The browser tab's own title shows the progress, for a teacher who has gone to another tab.
  const percent = Math.round(p.fraction * 100);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (!busyNow) return;
    const title = document.title;
    document.title = `${percent}% marked · ${title.replace(/^\d+% marked · /, "")}`;
    return () => { document.title = title.replace(/^\d+% marked · /, ""); };
  }, [busyNow, percent]);
  useEffect(() => {
    if (wasBusy.current && !busyNow && p.state === "done") toast.success(`All ${papers(p.total)} are marked.`, { duration: 10000 });
    wasBusy.current = busyNow;
  }, [busyNow, p.state, p.total]);

  if (p.state === "empty") return null;

  const nudge = async () => {
    try { await kick(); setNudged(Date.now()); onChanged(); }
    catch { toast.error("Couldn't reach the marking service. Check your connection and try again."); }
  };
  const retryAll = async () => {
    setRetrying(true);
    try {
      await Promise.all(scripts.filter((s) => s.status === "error").map((s) => retry({ data: { scriptId: s.id } })));
      void kick().catch(() => undefined);
      onChanged();
      toast.success("Trying those papers again.");
    } catch { toast.error("Couldn't start them again."); }
    finally { setRetrying(false); }
  };

  const left = p.state === "working" ? remainingMs(samples.current, now) : null;
  const toCheck = scripts.reduce((n, s) => n + (s.needs_review_count ?? 0), 0);
  const retryButton = p.problems > 0 && scripts.some((s) => s.status === "error") && (
    <Button size="sm" variant="outline" disabled={retrying} onClick={retryAll}><RotateCcw className="h-4 w-4" />{retrying ? "Starting…" : `Try the ${papers(p.problems)} with a problem again`}</Button>
  );

  if (p.state === "done" || p.state === "problem") {
    const done = p.state === "done";
    return (
      <section aria-label="Marking progress" className={`mb-4 flex gap-4 rounded-lg border p-4 ${done ? "bg-card" : "border-mark bg-mark-soft"}`}>
        {done && <img src={ILLUSTRATIONS.done} alt="" className="hidden h-20 w-20 shrink-0 object-contain sm:block" />}
        <div className="grid flex-1 content-start gap-2">
        <div className="flex flex-wrap items-center gap-3">
          {done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" aria-hidden /> : <AlertTriangle className="h-5 w-5 shrink-0 text-mark" aria-hidden />}
          <h2 className="text-lg font-medium">{done ? `All ${papers(p.total)} are marked` : `${papers(p.problems)} stopped with a problem`}</h2>
          {p.lastActivity != null && <span className="text-sm text-muted-foreground">{done ? "Finished" : "Stopped"} {new Date(p.lastActivity).toDateString() === new Date(now).toDateString() ? `at ${clock(p.lastActivity)}` : `on ${new Date(p.lastActivity).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`}</span>}
          {retryButton && <div className="ml-auto">{retryButton}</div>}
        </div>
        <p className="text-sm text-muted-foreground">
          {done ? "Nothing is running now." : `${p.finished} of ${p.total} are marked. Nothing is running now: the papers with a problem wait until you try them again. Each one says what went wrong in the list below.`}
          {toCheck > 0 && ` ${toCheck} answer${toCheck === 1 ? " is" : "s are"} flagged for you to check.`}
        </p>
        </div>
      </section>
    );
  }

  const stalled = p.state === "stalled";
  return (
    <section aria-label="Marking progress" aria-live="polite" className={`mb-4 flex gap-4 rounded-lg border p-4 ${stalled ? "border-mark bg-mark-soft" : "bg-card"}`}>
      <img src={ILLUSTRATIONS.marking} alt="" className="hidden h-24 w-24 shrink-0 self-center object-contain sm:block" />
      <div className="grid min-w-0 flex-1 gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {stalled ? <AlertTriangle className="h-5 w-5 shrink-0 text-mark" aria-hidden /> : p.state === "retrying" ? <Clock className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden /> : <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" aria-hidden />}
        <h2 className="text-lg font-medium">{stalled ? `Nothing has moved for ${Math.floor(p.quietFor / 60_000)} minutes` : `Reading and marking ${papers(p.total)}`}</h2>
        <span className="ml-auto text-sm tabular-nums">{p.finished} of {p.total} finished · {percent}%</span>
      </div>
      <Progress value={percent} aria-label={`${percent}% of the reading and marking is done`} />
      <p className="text-sm">{stepsText(p)}{p.problems > 0 ? ` · ${p.problems} stopped with a problem` : ""}{p.pages > 0 && p.reading > 0 ? ` · ${p.pagesRead} of ${p.pages} pages read` : ""}</p>
      {stalled ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>The marking service should have picked up the next step by now. A nudge usually starts it again; nothing is lost.</span>
          <Button size="sm" onClick={nudge}>Nudge the marking service</Button>
          {nudged != null && <span className="text-muted-foreground">Nudge sent {agoText(now - nudged)}. If nothing moves within a minute, press it again.</span>}
        </div>
      ) : p.state === "retrying" ? (
        <p className="text-sm">A step did not go through and will be tried again {p.retryAt != null && p.retryAt - now > 45_000 ? `at ${clock(p.retryAt)}` : "in a moment"}. You don't need to do anything.</p>
      ) : (
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary motion-safe:animate-pulse" aria-hidden />Working</span>
          <span className="text-muted-foreground">· {p.lastActivity != null ? `last step ${agoText(p.quietFor)}` : "starting"}{left != null ? ` · ${leftText(left)}` : ""}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground">This runs on Test-Marking's servers, not in your browser. You can close this page or shut your laptop: it carries on, and this page catches up when you come back.</p>
        {retryButton && <div className="ml-auto">{retryButton}</div>}
      </div>
      </div>
    </section>
  );
}
