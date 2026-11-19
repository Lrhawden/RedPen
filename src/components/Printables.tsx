import { useEffect, useState } from "react";
import { studentCodes } from "@/lib/anonymity";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileDown, Loader2 } from "lucide-react";
import { startTabWork } from "@/lib/tab-work";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import type { Paper, Question, Student } from "@/lib/data";
import { darkRatio } from "@/lib/scan-analysis";
import { stampRect, type StampCorner } from "@/lib/stamp";
import { printInstructions, printRoomFileName, type PrintFinish } from "@/lib/print-room";

const CORNERS: { v: StampCorner; l: string }[] = [
  { v: "top_right", l: "Top right" }, { v: "top_left", l: "Top left" }, { v: "bottom_right", l: "Bottom right" },
];

interface Props { assessmentId: string; title: string; className: string; paper: Paper; students: Student[]; questions: Question[]; pages: { page_number: number; url: string | null }[] }

export function Printables({ assessmentId, title, className, paper, students, questions, pages }: Props) {
  const qc = useQueryClient();
  const [split, setSplit] = useState<"combined" | "each">("combined");
  const [finish, setFinish] = useState<PrintFinish>("staple");
  const [doubleSided, setDoubleSided] = useState(true);
  // On by default: each set is handed out by the name on its front sheet, with nothing to match up.
  const [named, setNamed] = useState(true);
  const [lastInstructions, setLastInstructions] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [overlap, setOverlap] = useState<number[]>([]);
  const corner = paper.stamp_corner as StampCorner;
  const template = paper.layout_mode === "template" && !!paper.question_pdf_path;
  // Codes are worked out over the whole class, so a single student's preview prints the same code as the class list.
  const ctx = { assessmentId, title, className, students, codes: studentCodes(students.map((s) => s.id)) };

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
    // A class's print file is built in this tab and can take a minute; the one-page preview is quick and is not announced.
    const task = kind === "preview" ? null : startTabWork(`print:${assessmentId}`, "Making the print file", `${students.length} student${students.length === 1 ? "" : "s"}`);
    try {
      const m = await import("@/lib/printables.browser");
      const base = (title || "assessment").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_");
      const roomFile = split === "combined";
      let out: { combined: Uint8Array; perStudent: { name: string; bytes: Uint8Array }[] };
      if (kind === "cover") out = await m.coverSheets(ctx, false);
      else if (kind === "booklet") out = await m.answerBooklets(ctx, questions, corner, false);
      else {
        const { data, error } = await supabase.storage.from("papers").download(paper.question_pdf_path!);
        if (error || !data) throw new Error("Couldn't read the question paper.");
        const buf = await data.arrayBuffer();
        if (kind === "preview") {
          const r = await m.personalisedPapers({ ...ctx, students: students.slice(0, 1) }, buf, corner, false);
          setPreview(await m.previewFirstPage(r.combined));
          return;
        }
        out = await m.personalisedPapers(ctx, buf, corner, true, false);
      }
      if (named && kind !== "cover") {
        // The back of the cover is left blank whenever the set is printed on both sides (a booklet always is).
        const covers = await m.coverSheets(ctx, false, true);
        const blankBack = finish === "booklet" || doubleSided;
        const sets = await m.withCovers(covers.perStudent.map((f) => f.bytes), out.perStudent.map((f) => f.bytes), blankBack);
        out = { combined: out.combined, perStudent: out.perStudent.map((f, i) => ({ ...f, bytes: sets[i]! })) };
      }
      const suffix = kind === "cover" ? "cover-sheets" : kind === "booklet" ? "answer-booklets" : "papers";
      if (roomFile) {
        // Cover sheets are single sheets: they are never stapled or folded, only kept apart when double-sided.
        const opt = { finish: kind === "cover" ? "none" as const : finish, doubleSided: finish === "booklet" && kind !== "cover" ? true : doubleSided };
        const file = await m.printRoomFile(out.perStudent.map((f) => f.bytes), opt);
        m.download(printRoomFileName(`${base}-${suffix}`, students.length, file.pages, opt), file.bytes);
        setLastInstructions(printInstructions(students.length, file.pages, opt));
      } else await m.downloadZip(`${base}-${suffix}.zip`, out.perStudent);
      if (task) toast.success("The print file is in your downloads.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the PDF.");
    } finally { setBusy(null); task?.end(); }
  }

  const btn = (k: "cover" | "papers" | "booklet", label: string) => (
    <Button variant="outline" disabled={!!busy} onClick={() => run(k)}>{busy === k ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}{label}</Button>
  );

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="mb-1 text-lg font-medium">Print</h2>
      <p className="mb-4 text-sm text-muted-foreground">Each sheet carries a QR code so scans are sorted by student automatically.</p>
      <RadioGroup value={split} onValueChange={(v) => setSplit(v as "combined" | "each")} className="mb-4 flex flex-wrap gap-4">
        <div className="flex items-center gap-2"><RadioGroupItem value="combined" id="pr-c" /><Label htmlFor="pr-c">One PDF for the print room</Label></div>
        <div className="flex items-center gap-2"><RadioGroupItem value="each" id="pr-e" /><Label htmlFor="pr-e">One PDF per student (zip)</Label></div>
      </RadioGroup>
      {split === "combined" && (
        <div className="mb-4 grid gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span>Finish each student's set</span>
            <Select value={finish} onValueChange={(v) => setFinish(v as PrintFinish)}><SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="staple">Stapled top left</SelectItem>
                <SelectItem value="booklet">Booklet (A3 folded to A4)</SelectItem>
                <SelectItem value="none">No staples</SelectItem>
              </SelectContent></Select>
            <Select value={finish === "booklet" ? "double" : doubleSided ? "double" : "single"} onValueChange={(v) => setDoubleSided(v === "double")} disabled={finish === "booklet"}>
              <SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="double">Double-sided</SelectItem><SelectItem value="single">Single-sided</SelectItem></SelectContent></Select>
          </div>
          <p className="text-muted-foreground">Every student's set comes out the same length, padded with blank pages where needed, so the print room sets their copier to staple (or fold and staple) every so many sheets. The file name says exactly what to set. Remove staples before scanning; blank pages are ignored and the QR codes put everything back in order.</p>
        </div>
      )}
      {(template || paper.layout_mode === "whole_page") && (
        <div className="mb-4 flex items-start gap-2 text-sm">
          <Checkbox id="pr-named" checked={named} onCheckedChange={(v) => setNamed(v === true)} className="mt-0.5" />
          <Label htmlFor="pr-named" className="font-normal leading-snug">
            Put a front sheet with the student's name on each set
            <span className="block text-muted-foreground">Hand the sets out by name and collect them in as they are. The front sheet is never sent to the AI; the pages behind it carry only the student's code.</span>
          </Label>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {template && btn("papers", "Personalised papers")}
        {paper.layout_mode === "whole_page" && btn("booklet", "Answer booklets")}
        {btn("cover", (template || paper.layout_mode === "whole_page") ? "Cover sheets only" : "Cover sheets")}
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
      {lastInstructions && split === "combined" && <p className="mt-3 rounded-md border bg-muted p-3 text-sm"><span className="font-medium">For the print room:</span> {lastInstructions}.</p>}
      {preview && <img src={preview} alt="Preview of a personalised page" className="mt-4 max-w-md rounded border" />}
    </section>
  );
}
