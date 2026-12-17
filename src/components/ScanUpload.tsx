import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { Assessment, Batch } from "@/lib/data";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useTabTask } from "@/hooks/use-tab-work";
import { startTabWork } from "@/lib/tab-work";
import { appendedPaths, ignoresQr, UPLOAD_IGNORING_QR } from "@/lib/upload-group";
import { sortFilesByName } from "@/lib/scan-analysis";
import { cn } from "@/lib/utils";
import { PART_LIMIT_BYTES } from "@/lib/pdf-parts";

const OK = /\.(pdf|jpe?g|png)$/i;

/**
 * Scanned files in. While an upload is still open (not yet confirmed), new files join it by default, so a
 * class scanned a few papers at a time is sorted, checked and confirmed once (upload-group.ts).
 */
export function ScanUpload({ assessment, openBatch, onUploaded, onAppended }: {
  assessment: Assessment;
  openBatch: Batch | null;
  onUploaded: (batchId: string) => void;
  onAppended: (batchId: string, paths: string[]) => void;
}) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [join, setJoin] = useState(true);
  const [noQr, setNoQr] = useState(false);
  // An open upload is joined only when it reads QR codes the same way as these files will be.
  const joinable = openBatch && ignoresQr(openBatch) === noQr ? openBatch : null;
  // The upload's state is kept outside this component (tab-work.ts), so it is still shown, and a second
  // upload still held off, if the teacher looks at another tab of the page and comes back.
  const taskId = `upload:${assessment.id}`;
  const busy = useTabTask(taskId)?.detail ?? null;

  async function upload(list: FileList | File[]) {
    const all = [...list];
    const files = sortFilesByName(all.filter((f) => OK.test(f.name)));
    if (files.length < all.length) toast.warning("Some files were skipped. Use PDF, JPG or PNG. On iPhone, set Camera → Formats to “Most Compatible”.");
    if (!files.length || busy) return;
    const task = startTabWork(taskId, "Uploading scans", "Starting…");
    try {
      const ready = await splitBig(files, task.report);
      if (joinable && join && await addTo(joinable, ready, task.report)) return;
      await uploadNew(ready, task.report);
    } finally { task.end(); }
  }

  /** A whole class scanned as one huge PDF is cut into parts small enough to upload, pages kept in order (pdf-split.browser.ts). */
  async function splitBig(files: File[], report: (detail: string, done?: number, total?: number) => void): Promise<File[]> {
    const out: File[] = [];
    for (const f of files) {
      if (f.size <= PART_LIMIT_BYTES) { out.push(f); continue; }
      report(`Splitting ${f.name} into smaller parts`);
      const { splitBigPdf } = await import("@/lib/pdf-split.browser");
      out.push(...await splitBigPdf(f, (done, total) => report(`Splitting ${f.name}: part ${done} of ${total}`, done, total)));
    }
    return out;
  }

  async function uploadNew(files: File[], report: (detail: string, done?: number, total?: number) => void) {
    const id = crypto.randomUUID();
    const paths: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]!;
        report(`File ${i + 1} of ${files.length}`, i, files.length);
        const path = appendedPaths(`${assessment.teacher_id}/${assessment.id}/${id}`, i, [f.name])[0]!;
        const { error } = await supabase.storage.from("scans").upload(path, f, { contentType: f.type || undefined });
        if (error) throw new Error("Upload failed. Please try again.");
        paths.push(path);
      }
      const { error } = await supabase.from("batches").insert({ id, teacher_id: assessment.teacher_id, assessment_id: assessment.id, source: noQr ? UPLOAD_IGNORING_QR : "upload", status: "received", file_paths: paths });
      if (error) throw new Error("Couldn't save the upload.");
      qc.invalidateQueries({ queryKey: ["batches", assessment.id] });
      onUploaded(id);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Upload failed."); }
  }

  /** Adds the files to the open upload. False when it can no longer take them (a student's script already uses its pages). */
  async function addTo(batch: Batch, files: File[], report: (detail: string, done?: number, total?: number) => void): Promise<boolean> {
    const { data: used } = await supabase.from("script_pages").select("id, batch_pages!inner(batch_id)").eq("batch_pages.batch_id", batch.id).limit(1);
    if (used?.length) { toast.message("The open upload has already been partly confirmed, so these files start a new upload."); return false; }
    try {
      const { data: fresh } = await supabase.from("batches").select("file_paths").eq("id", batch.id).single();
      const before = fresh?.file_paths ?? batch.file_paths;
      const paths = appendedPaths(`${assessment.teacher_id}/${assessment.id}/${batch.id}`, before.length, files.map((f) => f.name));
      for (let i = 0; i < files.length; i++) {
        report(`File ${i + 1} of ${files.length}`, i, files.length);
        const { error } = await supabase.storage.from("scans").upload(paths[i]!, files[i]!, { contentType: files[i]!.type || undefined });
        if (error) throw new Error("Upload failed. Please try again.");
      }
      const { error } = await supabase.from("batches").update({ file_paths: [...before, ...paths] }).eq("id", batch.id);
      if (error) throw new Error("Couldn't save the upload.");
      qc.invalidateQueries({ queryKey: ["batches", assessment.id] });
      onAppended(batch.id, paths);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Upload failed."); }
    return true;
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files); }}
      className={cn("rounded-lg border-2 border-dashed p-6 text-center", over ? "border-primary bg-accent" : "border-border bg-card")}>
      <input ref={input} type="file" multiple accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => e.target.files && upload(e.target.files)} />
      {busy ? <p className="flex items-center justify-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Uploading: {busy.toLowerCase()}. Keep this tab open.</p> : (
        <>
          <p className="mb-3 text-sm">Drop scanned PDFs or photos here. A whole class in one big PDF is fine: it is split for you.</p>
          <Button variant="outline" onClick={() => input.current?.click()}><Upload className="h-4 w-4" />Choose files</Button>
          <div className="mx-auto mt-3 flex max-w-md items-start justify-center gap-2 text-left">
            <Checkbox id="ignore-qr" checked={noQr} onCheckedChange={(v) => setNoQr(v === true)} className="mt-0.5" />
            <Label htmlFor="ignore-qr" className="text-sm font-normal">
              Ignore QR codes: for rescanned or photocopied papers, or papers printed for another test. Pages are matched to the question paper by their print, and you give them to students on the split check.
            </Label>
          </div>
          {joinable && (
            <div className="mx-auto mt-3 flex max-w-md items-start justify-center gap-2 text-left">
              <Checkbox id="join-upload" checked={join} onCheckedChange={(v) => setJoin(v === true)} className="mt-0.5" />
              <Label htmlFor="join-upload" className="text-sm font-normal">
                Add to the upload from {new Date(joinable.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}, so the class is sorted and checked together. Its pages are sorted again with the new ones, so page changes you made on its split check are redone.
              </Label>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Best results: personalised papers, scanned on the photocopier. Phone photos: use your phone's document scanner, one page per image. Avoid photos of two pages at once.</p>
          <p className="mt-1 text-xs text-muted-foreground">No student's name is ever sent to the AI: writing outside the answer boxes on the front page is whited out first, and on papers with no question paper a student's first page is not sent at all.</p>
          <p className="mt-1 text-xs text-muted-foreground">Files arrive in name order; drag any page that is out of order into place on the split check. iPhone photos: set Camera → Formats to “Most Compatible”.</p>
        </>
      )}
    </div>
  );
}
