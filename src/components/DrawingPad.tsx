import { useEffect, useRef, useState } from "react";
import { Crosshair, Minus, PenLine, Type, Undo2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_ITEMS, MAX_LABEL, MAX_POINTS, type DrawItem } from "@/lib/typed-drawing";
import { drawStyle } from "@/lib/typed-drawing-style";

/**
 * Drawing on part of the question paper, for a graph or diagram question on the typed-answers page
 * (typed-drawing.ts). The student plots crosses, draws straight or freehand lines and places typed
 * labels. Positions are kept as fractions of the whole page; the pad shows `area` of page `page`.
 */
export type DrawTool = "cross" | "line" | "pen" | "label";
type Area = { x: number; y: number; w: number; h: number };

const TOOLS: { tool: DrawTool; label: string; icon: typeof Crosshair; hint: string }[] = [
  { tool: "cross", label: "Plot", icon: Crosshair, hint: "Tap to put a cross on a point" },
  { tool: "line", label: "Straight line", icon: Minus, hint: "Drag from one end of the line to the other" },
  { tool: "pen", label: "Draw", icon: PenLine, hint: "Drag to draw a curve or a sketch" },
  { tool: "label", label: "Label", icon: Type, hint: "Tap where the label goes, then type it" },
];

export function DrawToolbar({ tool, onTool, onUndo, onClear, canUndo }: { tool: DrawTool; onTool: (t: DrawTool) => void; onUndo: () => void; onClear: () => void; canUndo: boolean }) {
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap gap-1" role="toolbar" aria-label="Drawing tools">
        {TOOLS.map(({ tool: t, label, icon: Icon }) => (
          <Button key={t} type="button" size="sm" variant={tool === t ? "default" : "outline"} aria-pressed={tool === t} onClick={() => onTool(t)}><Icon className="h-4 w-4" aria-hidden />{label}</Button>
        ))}
        <span className="mx-1 w-px self-stretch bg-border" aria-hidden />
        <Button type="button" size="sm" variant="outline" onClick={onUndo} disabled={!canUndo}><Undo2 className="h-4 w-4" aria-hidden />Undo</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClear} disabled={!canUndo}><Trash2 className="h-4 w-4" aria-hidden />Clear</Button>
      </div>
      <p className="text-xs text-muted-foreground">{TOOLS.find((t) => t.tool === tool)!.hint}.</p>
    </div>
  );
}

export function DrawingPad({ url, page, aspect, area, items, tool, onAdd }: {
  url: string | null; page: number; aspect: number; area: Area; items: DrawItem[]; tool: DrawTool; onAdd: (item: DrawItem) => void;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const ratio = (area.h / area.w) * aspect;
  const [live, setLive] = useState<[number, number][] | null>(null);
  const [pending, setPending] = useState<{ x: number; y: number } | null>(null);
  const [text, setText] = useState("");
  const h = w * ratio;

  // As wide as there is room for, but never taller than most of the screen, so the whole graph is in view while drawing.
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const fit = () => setW(Math.floor(Math.min(el.clientWidth, (window.innerHeight * 0.62) / ratio)));
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener("resize", fit);
    fit();
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, [ratio]);
  useEffect(() => { setPending(null); setLive(null); }, [tool]);

  // Screen pixels in the pad to fractions of the page, and back.
  const toPage = (e: React.PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), v = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return [area.x + u * area.w, area.y + v * area.h];
  };
  const px = (x: number, y: number): [number, number] => [((x - area.x) / area.w) * w, ((y - area.y) / area.h) * h];
  const style = drawStyle(w);

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toPage(e);
    if (tool === "line" || tool === "pen") setLive([p, p]);
  };
  const move = (e: React.PointerEvent) => {
    if (!live) return;
    const p = toPage(e);
    if (tool === "line") setLive([live[0]!, p]);
    else {
      const [lu, lv] = px(...live[live.length - 1]!), [u, v] = px(...p);
      if (Math.hypot(u - lu, v - lv) >= 2 && live.length < MAX_POINTS) setLive([...live, p]);
    }
  };
  const up = (e: React.PointerEvent) => {
    const p = toPage(e);
    if (items.length >= MAX_ITEMS) { setLive(null); return; }
    if (tool === "cross") onAdd({ kind: "cross", page, x: p[0], y: p[1] });
    else if (tool === "label") { setPending({ x: p[0], y: p[1] }); setText(""); }
    else if (live) {
      const pts = tool === "line" ? [live[0]!, p] : live;
      const [a, b] = [px(...pts[0]!), px(...pts[pts.length - 1]!)];
      // A tap with a line tool is not a line.
      if (pts.length >= 2 && (tool === "pen" ? pts.length > 2 : Math.hypot(b[0] - a[0], b[1] - a[1]) > 6)) onAdd({ kind: "line", page, points: pts });
      setLive(null);
    }
  };
  const addLabel = () => {
    const t = text.trim().slice(0, MAX_LABEL);
    if (pending && t) onAdd({ kind: "label", page, x: pending.x, y: pending.y, text: t });
    setPending(null);
    setText("");
  };

  const shown = items.filter((i) => i.page === page);
  return (
    <div ref={outer} className="grid gap-2">
      <div ref={box} className="relative mx-auto overflow-hidden rounded-md border bg-white" style={{ width: w || "100%", height: h || undefined }}>
        {url && (
          <img src={url} alt="" draggable={false} className="pointer-events-none absolute max-w-none select-none"
            style={{ width: `${100 / area.w}%`, height: `${100 / area.h}%`, left: `${(-area.x / area.w) * 100}%`, top: `${(-area.y / area.h) * 100}%` }} />
        )}
        <svg className="absolute inset-0 h-full w-full cursor-crosshair touch-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setLive(null)} role="img" aria-label={`Your drawing: ${shown.length} mark${shown.length === 1 ? "" : "s"}`}>
          {shown.map((it, i) => <Shape key={i} item={it} px={px} style={style} />)}
          {live && <polyline points={live.map((p) => px(...p).join(",")).join(" ")} fill="none" stroke={style.colour} strokeWidth={style.line} strokeLinecap="round" strokeLinejoin="round" opacity={0.7} />}
          {pending && (() => { const [u, v] = px(pending.x, pending.y); return <circle cx={u} cy={v} r={style.cross / 2} fill={style.colour} />; })()}
        </svg>
      </div>
      {pending && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addLabel(); }}>
          <Input autoFocus value={text} maxLength={MAX_LABEL} onChange={(e) => setText(e.target.value)} placeholder="Type the label" aria-label="Label text" />
          <Button type="submit" size="sm">Add label</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
        </form>
      )}
    </div>
  );
}

/** One drawn item in pad pixels. */
function Shape({ item, px, style }: { item: DrawItem; px: (x: number, y: number) => [number, number]; style: ReturnType<typeof drawStyle> }) {
  if (item.kind === "cross") {
    const [u, v] = px(item.x, item.y), s = style.cross;
    return <path d={`M${u - s},${v - s}L${u + s},${v + s}M${u - s},${v + s}L${u + s},${v - s}`} stroke={style.colour} strokeWidth={style.line} strokeLinecap="round" />;
  }
  if (item.kind === "line") {
    return <polyline points={item.points.map((p) => px(p[0], p[1]).join(",")).join(" ")} fill="none" stroke={style.colour} strokeWidth={style.line} strokeLinecap="round" strokeLinejoin="round" />;
  }
  const [u, v] = px(item.x, item.y);
  return (
    <g>
      <circle cx={u} cy={v} r={style.line * 1.2} fill={style.colour} />
      <text x={u + style.cross * 0.8} y={v + style.font * 0.35} fontSize={style.font} fill={style.colour} stroke="white" strokeWidth={style.font * 0.25} paintOrder="stroke" fontFamily="Arial, Helvetica, sans-serif">{item.text}</text>
    </g>
  );
}
