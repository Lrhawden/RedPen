import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import type { Paper, Question, Student } from "@/lib/data";
import { darkRatio } from "@/lib/scan-analysis";
import { stampRect, type StampCorner } from "@/lib/stamp";

const CORNERS: { v: StampCorner; l: string }[] = [
  { v: "top_right", l: "Top right" }, { v: "top_left", l: "Top left" }, { v: "bottom_right", l: "Bottom right" },
];

interface Props { assessmentId: string; title: string; className: string; paper: Paper; students: Student[]; questions: Question[]; pages: { page_number: number; url: string | null }[] }

export function Printables({ assessmentId, title, className, paper, students, questions, pages }: Props) {
  const qc = useQueryClient();
  const [split, setSplit] = useState<"combined" | "each">("combined");
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [overlap, setOverlap] = useState<number[]>([]);
  const corner = paper.stamp_corner as StampCorner;
  const template = paper.layout_mode === "template" && !!paper.question_pdf_path;
  const ctx = { assessmentId, title, className, students };

  // Warn when the stamp corner covers printed content on any page
  useEffect(() => {
    if (!template) return;
    let stop = false;
    (async () => {
      const hits: number[] = [];
      for (const p of pages) {
        if (!p.url) continue;
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = p.url;
        try { await img.decode(); } catch { continue; }
        const r = stampRect(corner, img.height / img.width);
        // include the name label beside the QR
        const x0 = corner === "top_left" ? r.x : Math.max(0, r.x - r.w * 1.8), x1 = corner === "top_left" ? Math.min(1, r.x + r.w * 2.8) : r.x + r.w;
        const c = document.createElement("canvas");
        const w = Math.round((x1 - x0) * img.width), h = Math.round(r.h * img.height);
        c.width = w; c.height = h;
        const g = c.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(img, x0 * img.width, r.y * img.height, w, h, 0, 0, w, h);
        if (darkRatio(g.getImageData(0, 0, w, h).data, w, h, 0) > 0.004) hits.push(p.page_number);
      }
      if (!stop) setOverlap(hits);
    })();
    return () => { stop = true; };
  }, [template, corner, pages]);

  async function setCorner(v: string) {
    await supabase.from("papers").update({ stamp_corner: v }).eq("id", paper.id);
    setPreview(null);
    qc.invalidateQueries({ queryKey: ["assessment", assessmentId] });
  }

  async function run(kind: "cover" | "papers" | "booklet" | "preview") {
    if (!students.length) { toast.error("This class has no students."); return; }
    setBusy(kind);
    try {
      const m = await import("@/lib/printables.browser");
      const base = (title || "assessment").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_");
      let out: { combined: Uint8Array; perStudent: { name: string; bytes: Uint8Array }[] };
      if (kind === "cover") out = await m.coverSheets(ctx);
      else if (kind === "booklet") out = await m.answerBooklets(ctx, questions, corner);
      else {
        const { data, error } = await supabase.storage.from("papers").download(paper.question_pdf_path!);
        if (error || !data) throw new Error("Couldn't read the question paper.");
        const buf = await data.arrayBuffer();
        if (kind === "preview") {
          const r = await m.personalisedPapers({ ...ctx, students: students.slice(0, 1) }, buf, corner, false);
          setPreview(await m.previewFirstPage(r.combined));
          return;
        }
        out = await m.personalisedPapers(ctx, buf, corner, split === "each");
      }
      const suffix = kind === "cover" ? "cover-sheets" : kind === "booklet" ? "answer-booklets" : "papers";
      if (split === "combined") m.download(`${base}-${suffix}.pdf`, out.combined);
      else await m.downloadZip(`${base}-${suffix}.zip`, out.perStudent);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the PDF.");
    } finally { setBusy(null); }
  }

  const btn = (k: "cover" | "papers" | "booklet", label: string) => (
    <Button variant="outline" disabled={!!busy} onClick={() => run(k)}>{busy === k ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}{label}</Button>
  );

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="mb-1 text-lg font-medium">Print</h2>
      <p className="mb-4 text-sm text-muted-foreground">Each sheet carries a QR code so scans are sorted by student automatically.</p>
      <RadioGroup value={split} onValueChange={(v) => setSplit(v as "combined" | "each")} className="mb-4 flex flex-wrap gap-4">
        <div className="flex items-center gap-2"><RadioGroupItem value="combined" id="pr-c" /><Label htmlFor="pr-c">One PDF for printing</Label></div>
        <div className="flex items-center gap-2"><RadioGroupItem value="each" id="pr-e" /><Label htmlFor="pr-e">One PDF per student (zip)</Label></div>
      </RadioGroup>
      <div className="flex flex-wrap gap-2">
        {btn("cover", "Cover sheets")}
        {template && btn("papers", "Personalised papers")}
        {paper.layout_mode === "whole_page" && btn("booklet", "Answer booklets")}
      </div>
      {(template || paper.layout_mode === "whole_page") && (
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <span>QR position</span>
          <Select value={corner} onValueChange={setCorner}><SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
            <SelectContent>{CORNERS.map((c) => <SelectItem key={c.v} value={c.v}>{c.l}</SelectItem>)}</SelectContent></Select>
          {template && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run("preview")}>{busy === "preview" && <Loader2 className="h-4 w-4 animate-spin" />}Preview page 1</Button>}
        </div>
      )}
      {template && overlap.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-md border border-mark bg-mark-soft p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-mark" />
          <p>The QR may cover printed content on page{overlap.length > 1 ? "s" : ""} {overlap.join(", ")}. Try another corner.</p>
        </div>
      )}
      {preview && <img src={preview} alt="Preview of a personalised page" className="mt-4 max-w-md rounded border" />}
    </section>
  );
}
