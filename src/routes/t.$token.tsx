import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, List, Loader2, ScrollText } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { handInTypedAnswers, loadTypedTest, saveTypedAnswers } from "@/lib/typed.functions";
import { chosenFromText, chosenText } from "@/lib/typed-answers";
import type { TypedQuestion, DrawnImage } from "@/lib/typed.server";
import { DrawingPad, DrawToolbar, type DrawTool } from "@/components/DrawingPad";
import { drawingArea, drawsAnswer, type DrawItem, type Drawings } from "@/lib/typed-drawing";
import { drawStyle } from "@/lib/typed-drawing-style";

/**
 * The page a student opens from their typed-answers link: the test's pages with each answer box
 * clickable, or the questions as a list, a box to type in, saving as they go, and Hand in.
 * No sign-in; the token in the address is the key (typed.functions.ts).
 */
export const Route = createFileRoute("/t/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Type your answers — RedPen" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
  component: TypedTestPage,
});

type Save = "saved" | "saving" | "unsaved" | "error";
const SAVE_DELAY_MS = 1200;
const label = (n: string) => (/^\d/.test(n) ? `Question ${n}` : n);
const marks = (m: number) => `${m} mark${m === 1 ? "" : "s"}`;

function TypedTestPage() {
  const { token } = Route.useParams();
  const load = useServerFn(loadTypedTest);
  const save = useServerFn(saveTypedAnswers);
  const handIn = useServerFn(handInTypedAnswers);
  const { data: test, error, isLoading } = useQuery({ queryKey: ["typed", token], queryFn: () => load({ data: { token } }), staleTime: Infinity, refetchOnWindowFocus: false, retry: 1 });

  const backupKey = `redpen-typed:${token}`;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [drawings, setDrawings] = useState<Drawings>({});
  const [tool, setTool] = useState<DrawTool>("cross");
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<Save>("saved");
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<"pages" | "list">("pages");
  const [confirming, setConfirming] = useState(false);
  const [handingIn, setHandingIn] = useState(false);
  const [done, setDone] = useState<{ answered: number; questions: number } | null>(null);
  const [handInError, setHandInError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(answers);
  latest.current = answers;
  const latestDrawings = useRef(drawings);
  latestDrawings.current = drawings;

  // What the server holds, with anything typed here that never reached it (kept in the browser as a backup).
  useEffect(() => {
    if (!test || ready) return;
    let backup: { a?: Record<string, string>; d?: Drawings } = {};
    try { backup = JSON.parse(localStorage.getItem(backupKey) ?? "{}") as typeof backup; } catch { /* none */ }
    if (test.handedIn) backup = {};
    setAnswers({ ...test.draft, ...(backup.a ?? {}) });
    setDrawings({ ...test.drawings, ...(backup.d ?? {}) });
    setReady(true);
    // Questions without a box on a page can only be answered in the list.
    if (!test.pages.length) setView("list");
  }, [test, ready, backupKey]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setStatus("saving");
    try {
      await save({ data: { token, answers: latest.current, drawings: latestDrawings.current } });
      setStatus("saved");
      try { localStorage.removeItem(backupKey); } catch { /* ignore */ }
    } catch {
      setStatus("error");
    }
  }, [save, token, backupKey]);

  const changed = () => {
    try { localStorage.setItem(backupKey, JSON.stringify({ a: latest.current, d: latestDrawings.current })); } catch { /* ignore */ }
    setStatus("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  const setAnswer = (id: string, text: string) => {
    latest.current = { ...latest.current, [id]: text };
    setAnswers(latest.current);
    changed();
  };
  const setDrawing = (id: string, items: DrawItem[]) => {
    latestDrawings.current = { ...latestDrawings.current, [id]: items };
    setDrawings(latestDrawings.current);
    changed();
  };

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (status === "unsaved" || status === "saving") { e.preventDefault(); } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  const questions = test?.questions ?? [];
  const answered = useMemo(() => questions.filter((q) => (answers[q.id] ?? "").trim() || (drawings[q.id]?.length ?? 0) > 0).length, [questions, answers, drawings]);
  const pageOf = (n: number) => test?.pages.find((p) => p.page_number === n);
  const aspectOf = (n: number) => { const p = pageOf(n); return p?.width && p.height ? p.height / p.width : 297 / 210; };
  const unboxed = questions.filter((q) => !q.regions.length);
  const order = questions.map((q) => q.id);
  const current = questions.find((q) => q.id === open) ?? null;
  const step = (d: number) => { const i = order.indexOf(open ?? ""); const n = order[i + d]; if (n) setOpen(n); };

  const submit = async () => {
    setHandingIn(true);
    setHandInError(null);
    try {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      // Each drawn answer's picture is made here, from the page the student drew on.
      const images: Record<string, DrawnImage[]> = {};
      const drawn = questions.filter((q) => drawsAnswer(q) && (latestDrawings.current[q.id]?.length ?? 0) > 0);
      if (drawn.length) {
        const { drawnImage } = await import("@/lib/typed-drawing.browser");
        for (const q of drawn) {
          const items = latestDrawings.current[q.id]!;
          images[q.id] = [];
          for (const r of q.regions) {
            if (!items.some((i) => i.page === r.page_number)) continue;
            images[q.id]!.push({ page: r.page_number, data: await drawnImage(pageOf(r.page_number)?.url ?? null, aspectOf(r.page_number), r.page_number, drawingArea(r), items) });
          }
        }
      }
      const r = await handIn({ data: { token, answers: latest.current, drawings: latestDrawings.current, images } });
      try { localStorage.removeItem(backupKey); } catch { /* ignore */ }
      setDone(r);
    } catch (e) {
      setHandInError(e instanceof Error ? e.message : "Couldn't hand in. Check your internet connection and try again.");
    } finally {
      setHandingIn(false);
      setConfirming(false);
    }
  };

  if (isLoading) return <Shell><p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Opening your test…</p></Shell>;
  if (error || !test) return <Shell><h1 className="text-2xl font-medium">This link isn't working</h1><p className="mt-2 text-muted-foreground">{error instanceof Error ? error.message : "Ask your teacher for a new link."}</p></Shell>;
  if (done || test.handedIn) {
    return (
      <Shell>
        <div className="grid gap-3 rounded-lg border bg-card p-6">
          <h1 className="flex items-center gap-2 text-2xl font-medium"><Check className="h-6 w-6 text-primary" aria-hidden />Handed in</h1>
          <p>{done ? `You answered ${done.answered} of ${done.questions} questions.` : "You've already handed in this test."} Your teacher will get your answers and your feedback will come back to you from them.</p>
          <p className="text-sm text-muted-foreground">You can close this page now.</p>
        </div>
      </Shell>
    );
  }

  return (
    <div className="min-h-dvh bg-muted/30 pb-28">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-3 px-4 py-3">
          <Logo />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-medium">{test.title}</h1>
            <p className="text-sm text-muted-foreground" aria-live="polite">{answered} of {questions.length} answered · <SaveText status={status} onRetry={() => void flush()} /></p>
          </div>
          {test.pages.length > 0 && (
            <div className="flex gap-1" role="group" aria-label="How to show the test">
              <Button size="sm" variant={view === "pages" ? "default" : "outline"} onClick={() => setView("pages")}><ScrollText className="h-4 w-4" aria-hidden />Test pages</Button>
              <Button size="sm" variant={view === "list" ? "default" : "outline"} onClick={() => setView("list")}><List className="h-4 w-4" aria-hidden />List</Button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto grid max-w-4xl gap-6 px-4 py-6">
        <p className="rounded-md bg-background p-3 text-sm">
          {view === "pages" ? "Tap a blue box on the test to type your answer there." : "Type each answer in its box."} Your answers save as you go, so you can close this page and come back to the same link. Press <strong>Hand in</strong> when you've finished.
        </p>

        {view === "pages" ? (
          <>
            {test.pages.map((p) => (
              <section key={p.page_number} aria-label={`Page ${p.page_number}`} className="relative overflow-hidden rounded-md border bg-white shadow-sm">
                {p.url ? <img src={p.url} alt={`Page ${p.page_number} of the test`} className="block w-full select-none" draggable={false} /> : <div className="p-8 text-muted-foreground">This page couldn't be loaded. Use the List view.</div>}
                <PageDrawings drawings={drawings} page={p.page_number} aspect={aspectOf(p.page_number)} />
                {questions.flatMap((q) => q.regions.filter((r) => r.page_number === p.page_number).map((r, i) => {
                  const draws = drawsAnswer(q);
                  const drawnHere = draws && (drawings[q.id] ?? []).length > 0;
                  const text = (answers[q.id] ?? "").trim();
                  return (
                    <button key={`${q.id}-${i}`} type="button" onClick={() => setOpen(q.id)}
                      aria-label={`${label(q.number)}: ${text || drawnHere ? "answered, tap to change" : draws ? "tap to draw your answer" : "tap to answer"}`}
                      className={`absolute overflow-hidden rounded-sm border-2 p-1 text-left text-xs leading-tight transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/40 sm:text-sm ${drawnHere ? "border-primary bg-transparent" : text ? "border-primary bg-primary/10 text-foreground" : "border-dashed border-sky-500 bg-sky-400/15 text-sky-900 hover:bg-sky-400/25"}`}
                      style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}>
                      {drawnHere ? null : text ? <span className="whitespace-pre-wrap">{shown(q, text)}</span> : <span className="font-medium">{draws ? `Tap to draw ${q.number}` : `Tap to answer ${q.number}`}</span>}
                    </button>
                  );
                }))}
              </section>
            ))}
            {unboxed.length > 0 && (
              <section className="grid gap-4">
                <h2 className="text-lg font-medium">More questions</h2>
                {unboxed.map((q) => <ListItem key={q.id} q={q} value={answers[q.id] ?? ""} drawn={(drawings[q.id] ?? []).length} onDraw={() => setOpen(q.id)} onChange={(t) => setAnswer(q.id, t)} onBlur={() => void flush()} />)}
              </section>
            )}
          </>
        ) : (
          <section className="grid gap-4">
            {questions.map((q) => <ListItem key={q.id} q={q} value={answers[q.id] ?? ""} drawn={(drawings[q.id] ?? []).length} onDraw={() => setOpen(q.id)} onChange={(t) => setAnswer(q.id, t)} onBlur={() => void flush()} />)}
          </section>
        )}
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-20 border-t bg-background">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <p className="flex-1 text-sm text-muted-foreground">{answered} of {questions.length} answered</p>
          {handInError && <p role="alert" className="text-sm text-destructive">{handInError}</p>}
          <Button size="lg" onClick={() => setConfirming(true)} disabled={handingIn}>Hand in</Button>
        </div>
      </footer>

      <Dialog open={!!current} onOpenChange={(o) => { if (!o) { setOpen(null); void flush(); } }}>
        {current && (
          <DialogContent className={drawsAnswer(current) ? "max-h-[95dvh] max-w-4xl overflow-y-auto" : "max-w-2xl"}>
            <DialogHeader>
              <DialogTitle>{label(current.number)} <span className="font-normal text-muted-foreground">({marks(current.max_marks)})</span></DialogTitle>
              <DialogDescription>{drawsAnswer(current) ? "Draw your answer on the paper. Press Done when you've finished." : current.options.length ? "Choose your answer." : "Type your answer. Press Done when you've finished."}</DialogDescription>
            </DialogHeader>
            {drawsAnswer(current) ? (
              <div className="grid gap-3">
                <DrawToolbar tool={tool} onTool={setTool} canUndo={(drawings[current.id] ?? []).length > 0}
                  onUndo={() => setDrawing(current.id, (drawings[current.id] ?? []).slice(0, -1))} onClear={() => setDrawing(current.id, [])} />
                {current.regions.map((r, i) => (
                  <DrawingPad key={i} url={pageOf(r.page_number)?.url ?? null} page={r.page_number} aspect={aspectOf(r.page_number)} area={drawingArea(r)} tool={tool}
                    items={drawings[current.id] ?? []} onAdd={(it) => setDrawing(current.id, [...(drawings[current.id] ?? []), it])} />
                ))}
                <label className="grid gap-1 text-sm">
                  <span className="text-muted-foreground">Anything you want to add in words (optional)</span>
                  <Textarea value={answers[current.id] ?? ""} onChange={(e) => setAnswer(current.id, e.target.value)} rows={2} className="text-base" />
                </label>
              </div>
            ) : (
              <AnswerInput q={current} value={answers[current.id] ?? ""} onChange={(t) => setAnswer(current.id, t)} autoFocus />
            )}
            <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
              <div className="flex gap-1">
                <Button variant="outline" size="sm" onClick={() => step(-1)} disabled={order.indexOf(current.id) === 0}><ChevronLeft className="h-4 w-4" aria-hidden />Previous</Button>
                <Button variant="outline" size="sm" onClick={() => step(1)} disabled={order.indexOf(current.id) === order.length - 1}>Next<ChevronRight className="h-4 w-4" aria-hidden /></Button>
              </div>
              <Button onClick={() => { setOpen(null); void flush(); }}>Done</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hand in your answers?</AlertDialogTitle>
            <AlertDialogDescription>
              You've answered {answered} of {questions.length} questions.{answered < questions.length ? " Questions you left empty will get no marks." : ""} Once you hand in, you can't change your answers.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={handingIn}>Keep working</AlertDialogCancel>
            <AlertDialogAction disabled={handingIn} onClick={(e) => { e.preventDefault(); void submit(); }}>{handingIn ? "Handing in…" : "Hand in"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** A chosen tick box reads as the option's words, not the bracketed note marking uses. */
function shown(q: TypedQuestion, text: string) {
  if (!q.options.length) return text;
  const picked = chosenFromText(q.options, text);
  return picked.length ? picked.map((p) => { const o = q.options[p - 1]!; return [o.label, o.text].filter(Boolean).join(" "); }).join(", ") : text;
}

function AnswerInput({ q, value, onChange, autoFocus }: { q: TypedQuestion; value: string; onChange: (t: string) => void; autoFocus?: boolean }) {
  if (q.options.length) {
    const picked = chosenFromText(q.options, value);
    const toggle = (p: number) => onChange(chosenText(q.options, picked.includes(p) ? picked.filter((x) => x !== p) : [...picked, p]));
    return (
      <div className="grid gap-2" role="group" aria-label={`Options for ${label(q.number)}`}>
        {q.options.map((o, i) => {
          const on = picked.includes(i + 1);
          return (
            <Button key={i} type="button" variant={on ? "default" : "outline"} aria-pressed={on} className="h-auto justify-start whitespace-normal py-3 text-left text-base" onClick={() => toggle(i + 1)}>
              <span className={`mr-2 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${on ? "border-primary-foreground" : "border-foreground/40"}`}>{on && <Check className="h-4 w-4" aria-hidden />}</span>
              {[o.label, o.text].filter(Boolean).join(" ")}
            </Button>
          );
        })}
        <p className="text-xs text-muted-foreground">Tap an option again to take your choice away. Only choose more than one if the question asks you to.</p>
      </div>
    );
  }
  const rows = q.max_marks >= 4 ? 12 : q.max_marks >= 2 ? 6 : 3;
  return <Textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} autoFocus={autoFocus} spellCheck autoCapitalize="sentences" aria-label={`Your answer to ${label(q.number)}`} className="text-lg leading-relaxed" placeholder="Type your answer here" />;
}

function ListItem({ q, value, drawn, onDraw, onChange, onBlur }: { q: TypedQuestion; value: string; drawn: number; onDraw: () => void; onChange: (t: string) => void; onBlur: () => void }) {
  return (
    <div className="grid gap-2 rounded-md border bg-background p-4" onBlur={onBlur}>
      <h3 className="font-medium">{label(q.number)} <span className="font-normal text-muted-foreground">({marks(q.max_marks)})</span></h3>
      {q.text && <p className="whitespace-pre-wrap text-sm">{q.text}</p>}
      {q.regions.length > 0 && <p className="text-xs text-muted-foreground">Any diagram or table for this question is on the test pages.</p>}
      {drawsAnswer(q)
        ? <Button type="button" variant={drawn ? "outline" : "default"} className="w-fit" onClick={onDraw}>{drawn ? "Change your drawing" : "Draw your answer"}</Button>
        : <AnswerInput q={q} value={value} onChange={onChange} />}
    </div>
  );
}

/** The student's drawings over a whole page in the Test pages view. */
function PageDrawings({ drawings, page, aspect }: { drawings: Drawings; page: number; aspect: number }) {
  const items = Object.values(drawings).flat().filter((i) => i.page === page);
  if (!items.length) return null;
  // Drawn in a box 1000 wide, as tall as the page, so it scales with the image.
  const W = 1000, H = 1000 * aspect, s = drawStyle(W * 0.6);
  const px = (x: number, y: number) => `${x * W},${y * H}`;
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      {items.map((it, i) => it.kind === "cross"
        ? <path key={i} d={`M${it.x * W - s.cross},${it.y * H - s.cross}L${it.x * W + s.cross},${it.y * H + s.cross}M${it.x * W - s.cross},${it.y * H + s.cross}L${it.x * W + s.cross},${it.y * H - s.cross}`} stroke={s.colour} strokeWidth={s.line} strokeLinecap="round" />
        : it.kind === "line"
          ? <polyline key={i} points={it.points.map((p) => px(p[0], p[1])).join(" ")} fill="none" stroke={s.colour} strokeWidth={s.line} strokeLinecap="round" strokeLinejoin="round" />
          : <text key={i} x={it.x * W + s.cross * 0.8} y={it.y * H + s.font * 0.35} fontSize={s.font} fill={s.colour} fontFamily="Arial, Helvetica, sans-serif">{it.text}</text>)}
    </svg>
  );
}

function SaveText({ status, onRetry }: { status: Save; onRetry: () => void }) {
  if (status === "saving") return <span>Saving…</span>;
  if (status === "unsaved") return <span>Not saved yet</span>;
  if (status === "error") return <span className="text-destructive">Not saved: check your internet. <button type="button" className="underline" onClick={onRetry}>Try again</button></span>;
  return <span>All saved</span>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-2xl items-center px-4 py-6"><Logo /></header>
      <main className="mx-auto max-w-2xl px-4 pb-16">{children}</main>
    </div>
  );
}
