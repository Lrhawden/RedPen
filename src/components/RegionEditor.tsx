import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Maximize2, Minus, Plus, Sparkles, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { pagesQuery, regionsQuery, type Paper, type Question, type Region } from "@/lib/data";
import { clampRect, dragRect, paddedRect, type Handle, type Rect } from "@/lib/regions";
import { enqueuePaperJob, kickWorker } from "@/lib/jobs.functions";
import { cn } from "@/lib/utils";

const BASE_W = 800; // width at 100% zoom
const colour = (i: number) => `var(--chart-${(i % 5) + 1})`;
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const handlePos: Record<string, string> = {
  nw: "left-0 top-0 cursor-nwse-resize", n: "left-1/2 top-0 cursor-ns-resize", ne: "left-full top-0 cursor-nesw-resize",
  e: "left-full top-1/2 cursor-ew-resize", se: "left-full top-full cursor-nwse-resize", s: "left-1/2 top-full cursor-ns-resize",
  sw: "left-0 top-full cursor-nesw-resize", w: "left-0 top-1/2 cursor-ew-resize",
};

export function RegionEditor({ paper, questions, busy }: { paper: Paper; questions: Question[]; busy: boolean }) {
  const qc = useQueryClient();
  const { data: pages } = useSuspenseQuery(pagesQuery(paper.id));
  const { data: saved } = useSuspenseQuery(regionsQuery(paper.id));
  const enqueue = useServerFn(enqueuePaperJob);
  const kick = useServerFn(kickWorker);
  const [regions, setRegions] = useState<Region[]>(saved);
  useEffect(() => setRegions(saved), [saved]);
  const [pageNo, setPageNo] = useState(pages[0]?.page_number ?? 1);
  const [selected, setSelected] = useState<string | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [pending, setPending] = useState<Rect | null>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const viewport = useRef<HTMLDivElement>(null);
  const pageEl = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string | null; handle: Handle | "draw"; start: { x: number; y: number }; orig: Rect } | null>(null);
  const [fitW, setFitW] = useState(800);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFitW(el.clientWidth - 32));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const page = pages.find((p) => p.page_number === pageNo) ?? pages[0];
  const aspect = page?.width && page?.height ? page.height / page.width : 1.414;
  const width = zoom === "fit" ? fitW : Math.round(BASE_W * zoom);
  const qIndex = useMemo(() => new Map(questions.map((q, i) => [q.id, i])), [questions]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of regions) m.set(r.question_id, (m.get(r.question_id) ?? 0) + 1);
    return m;
  }, [regions]);
  const onPage = regions.filter((r) => r.page_number === page?.page_number);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["regions", paper.id] });
  async function markDraft() {
    if (paper.status === "ready") {
      await supabase.from("papers").update({ status: "draft" }).eq("id", paper.id);
      qc.invalidateQueries({ queryKey: ["paper", paper.id] });
    }
  }
  async function persist(r: Region) {
    const { error } = await supabase.from("question_regions").update({ x: r.x, y: r.y, w: r.w, h: r.h, question_id: r.question_id, source: "teacher" }).eq("id", r.id);
    if (error) toast.error("Couldn't save the region.");
    setRegions((rs) => rs.map((x) => (x.id === r.id ? { ...x, source: "teacher" } : x)));
    await markDraft();
  }
  async function remove(id: string) {
    setRegions((rs) => rs.filter((r) => r.id !== id));
    setSelected(null);
    const { error } = await supabase.from("question_regions").delete().eq("id", id);
    if (error) toast.error("Couldn't delete.");
    invalidate();
  }
  async function create(rect: Rect, questionId: string) {
    const { data, error } = await supabase.from("question_regions")
      .insert({ teacher_id: paper.teacher_id, question_id: questionId, page_number: page!.page_number, source: "teacher", ...clampRect(rect) })
      .select("*").single();
    setPending(null);
    if (error || !data) { toast.error("Couldn't add the region."); return; }
    setRegions((rs) => [...rs, data]);
    setSelected(data.id);
    await markDraft();
  }
  async function suggest() {
    try {
      await enqueue({ data: { kind: "propose_regions", paperId: paper.id } });
      void kick().catch(() => console.warn("Worker will start on the next scheduled check"));
      qc.invalidateQueries({ queryKey: ["jobs", paper.id, null] });
    } catch { toast.error("Couldn't start."); }
  }

  const frac = (e: { clientX: number; clientY: number }) => {
    const b = pageEl.current!.getBoundingClientRect();
    return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height };
  };
  function startDrag(e: RPE, id: string | null, handle: Handle | "draw") {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const r = id ? regions.find((x) => x.id === id)! : null;
    const p = frac(e);
    drag.current = { id, handle, start: p, orig: r ? { x: r.x, y: r.y, w: r.w, h: r.h } : { x: p.x, y: p.y, w: 0, h: 0 } };
    if (id) setSelected(id);
  }
  function onMove(e: RPE) {
    const d = drag.current;
    if (!d) return;
    const p = frac(e);
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (d.handle === "draw") {
      const x0 = Math.max(0, Math.min(d.start.x, p.x)), y0 = Math.max(0, Math.min(d.start.y, p.y));
      setPending({ x: x0, y: y0, w: Math.min(1, Math.max(d.start.x, p.x)) - x0, h: Math.min(1, Math.max(d.start.y, p.y)) - y0 });
      return;
    }
    const next = dragRect(d.orig, d.handle, dx, dy);
    setRegions((rs) => rs.map((r) => (r.id === d.id ? { ...r, ...next } : r)));
  }
  function onUp() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.handle === "draw") {
      setPending((p) => (p && p.w > 0.01 && p.h > 0.005 ? p : null));
      setDrawMode(false);
      return;
    }
    const r = regions.find((x) => x.id === d.id);
    if (r && (r.x !== d.orig.x || r.y !== d.orig.y || r.w !== d.orig.w || r.h !== d.orig.h)) void persist(r);
  }

  // Arrow-key nudge and delete for the selected region
  const nudgeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!selected || (e.target as HTMLElement).closest("input, textarea, [role=combobox]")) return;
      const r = regions.find((x) => x.id === selected);
      if (!r) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); void remove(r.id); return; }
      const step = e.shiftKey ? 0.01 : 0.002;
      const d: [number, number] | undefined = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
      if (!d) return;
      e.preventDefault();
      const next = { ...r, ...dragRect(r, "move", d[0], d[1]) };
      setRegions((rs) => rs.map((x) => (x.id === r.id ? next : x)));
      clearTimeout(nudgeTimer.current);
      nudgeTimer.current = setTimeout(() => void persist(next), 400);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!page) return <p className="text-sm text-muted-foreground">No question paper pages. Upload a question paper to set answer regions.</p>;
  const sel = regions.find((r) => r.id === selected);
  const zoomBy = (f: number) => setZoom((z) => Math.min(4, Math.max(0.25, (z === "fit" ? fitW / BASE_W : z) * f)));

  return (
    <div className="grid gap-4 lg:grid-cols-[120px_1fr_220px]">
      <div className="flex gap-2 overflow-x-auto lg:max-h-[75vh] lg:flex-col lg:overflow-y-auto">
        {pages.map((p) => {
          const n = regions.filter((r) => r.page_number === p.page_number).length;
          return (
            <button key={p.id} onClick={() => { setPageNo(p.page_number); setSelected(null); setPending(null); }}
              className={cn("relative w-20 shrink-0 overflow-hidden rounded border-2 lg:w-full", p.page_number === page.page_number ? "border-primary" : "border-border")}>
              {p.url && <img src={p.url} alt={`Page ${p.page_number}`} className="block w-full" loading="lazy" />}
              <span className="absolute bottom-0 left-0 right-0 bg-background/90 px-1 text-xs">p{p.page_number} · {n}</span>
            </button>
          );
        })}
      </div>

      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant={drawMode ? "default" : "outline"} onClick={() => setDrawMode((d) => !d)}><Square className="h-4 w-4" />Draw region</Button>
          <Button size="sm" variant="outline" disabled={!sel} onClick={() => sel && remove(sel.id)}><Trash2 className="h-4 w-4" />Delete</Button>
          <div className="ml-auto flex items-center gap-1">
            <Button size="icon" variant="outline" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}><Minus className="h-4 w-4" /></Button>
            <span className="w-14 text-center text-sm tabular-nums">{zoom === "fit" ? "Fit" : `${Math.round(zoom * 100)}%`}</span>
            <Button size="icon" variant="outline" aria-label="Zoom in" onClick={() => zoomBy(1.25)}><Plus className="h-4 w-4" /></Button>
            <Button size="sm" variant="outline" onClick={() => setZoom("fit")}><Maximize2 className="h-4 w-4" />Fit width</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={suggest}><Sparkles className="h-4 w-4" />Suggest regions</Button>
          </div>
        </div>
        {pending && (
          <div className="mb-2 flex items-center gap-2 rounded-md border bg-muted p-2 text-sm">
            <span>Which question is this?</span>
            <Select onValueChange={(v) => create(pending, v)}>
              <SelectTrigger className="h-8 w-40"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{questions.map((q) => <SelectItem key={q.id} value={q.id}>{q.number}</SelectItem>)}</SelectContent>
            </Select>
            <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
          </div>
        )}
        {sel && !pending && (
          <div className="mb-2 flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Selected region belongs to</span>
            <Select value={sel.question_id} onValueChange={(v) => persist({ ...sel, question_id: v }).then(invalidate)}>
              <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
              <SelectContent>{questions.map((q) => <SelectItem key={q.id} value={q.id}>{q.number}</SelectItem>)}</SelectContent>
            </Select>
            <span className="text-muted-foreground">Arrow keys nudge · Shift for bigger steps</span>
          </div>
        )}
        <div ref={viewport} className="max-h-[75vh] overflow-auto rounded-lg border bg-muted p-4">
          <div ref={pageEl} className={cn("relative mx-auto select-none bg-background shadow", drawMode && "cursor-crosshair")}
            style={{ width, height: width * aspect, touchAction: "none" }}
            onPointerDown={(e) => { if (drawMode) startDrag(e, null, "draw"); else { setSelected(null); } }}
            onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            {page.url && <img src={page.url} alt={`Question paper page ${page.page_number}`} className="pointer-events-none absolute inset-0 h-full w-full" draggable={false} />}
            {onPage.map((r) => {
              const i = qIndex.get(r.question_id) ?? 0;
              const pad = paddedRect(r);
              const isSel = r.id === selected;
              return (
                <div key={r.id}>
                  <div className="pointer-events-none absolute border border-dashed" style={{ left: `${pad.x * 100}%`, top: `${pad.y * 100}%`, width: `${pad.w * 100}%`, height: `${pad.h * 100}%`, borderColor: colour(i), opacity: 0.6 }} />
                  <div className={cn("absolute border-2", drawMode ? "pointer-events-none" : "cursor-move")}
                    style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, borderColor: colour(i), background: `color-mix(in oklab, ${colour(i)} ${isSel ? 22 : 10}%, transparent)` }}
                    onPointerDown={(e) => !drawMode && startDrag(e, r.id, "move")}>
                    <span className="absolute -top-5 left-0 rounded px-1 text-xs font-medium text-background" style={{ background: colour(i) }}>
                      {questions[i]?.number}{r.source === "ai" ? " · AI" : ""}
                    </span>
                    {isSel && HANDLES.map((h) => (
                      <span key={h} className={cn("absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-background", handlePos[h])} style={{ borderColor: colour(i) }}
                        onPointerDown={(e) => startDrag(e, r.id, h)} />
                    ))}
                  </div>
                </div>
              );
            })}
            {pending && <div className="pointer-events-none absolute border-2 border-dashed border-primary" style={{ left: `${pending.x * 100}%`, top: `${pending.y * 100}%`, width: `${pending.w * 100}%`, height: `${pending.h * 100}%` }} />}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Dashed outline shows the extra margin included when each answer is cropped.</p>
      </div>

      <div className="lg:max-h-[75vh] lg:overflow-y-auto">
        <h3 className="mb-2 text-sm font-medium">Questions</h3>
        <ul className="grid gap-1 text-sm">
          {questions.map((q, i) => {
            const n = counts.get(q.id) ?? 0;
            const first = regions.find((r) => r.question_id === q.id);
            return (
              <li key={q.id}>
                <button className={cn("flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-muted", n === 0 && "text-destructive")}
                  onClick={() => { if (first) { setPageNo(first.page_number); setSelected(first.id); } else if (q.page_number) setPageNo(q.page_number); }}>
                  <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colour(i) }} />{q.number}</span>
                  <span className="tabular-nums">{n}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
