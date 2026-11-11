import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { Assessment } from "@/lib/data";
import { sortFilesByName } from "@/lib/scan-analysis";
import { cn } from "@/lib/utils";

const OK = /\.(pdf|jpe?g|png)$/i;

export function ScanUpload({ assessment, onUploaded }: { assessment: Assessment; onUploaded: (batchId: string) => void }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  async function upload(list: FileList | File[]) {
    const all = [...list];
    const files = sortFilesByName(all.filter((f) => OK.test(f.name)));
    if (files.length < all.length) toast.warning("Some files were skipped. Use PDF, JPG or PNG. On iPhone, set Camera → Formats to “Most Compatible”.");
    if (!files.length) return;
    const id = crypto.randomUUID();
    const paths: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]!;
        setBusy(`Uploading ${i + 1} of ${files.length}…`);
        const path = `${assessment.teacher_id}/${assessment.id}/${id}/originals/${String(i).padStart(3, "0")}-${f.name.replace(/[^\w.\-]+/g, "_")}`;
        const { error } = await supabase.storage.from("scans").upload(path, f, { contentType: f.type || undefined });
        if (error) throw new Error("Upload failed. Please try again.");
        paths.push(path);
      }
      const { error } = await supabase.from("batches").insert({ id, teacher_id: assessment.teacher_id, assessment_id: assessment.id, source: "upload", status: "received", file_paths: paths });
      if (error) throw new Error("Couldn't save the upload.");
      qc.invalidateQueries({ queryKey: ["batches", assessment.id] });
      onUploaded(id);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Upload failed."); }
    finally { setBusy(null); }
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files); }}
      className={cn("rounded-lg border-2 border-dashed p-6 text-center", over ? "border-primary bg-accent" : "border-border bg-card")}>
      <input ref={input} type="file" multiple accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => e.target.files && upload(e.target.files)} />
      {busy ? <p className="flex items-center justify-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{busy}</p> : (
        <>
          <p className="mb-3 text-sm">Drop scanned PDFs or photos here</p>
          <Button variant="outline" onClick={() => input.current?.click()}><Upload className="h-4 w-4" />Choose files</Button>
          <p className="mt-3 text-xs text-muted-foreground">Best results: personalised papers, scanned on the photocopier. Phone photos: use your phone's document scanner, one page per image. Avoid photos of two pages at once.</p>
          <p className="mt-1 text-xs text-muted-foreground">Pages not printed from Test-Marking are read whole: leave out or cover any page that shows a student's name.</p>
          <p className="mt-1 text-xs text-muted-foreground">Files arrive in name order; pages not printed from Test-Marking are then put in question order for you to check. iPhone photos: set Camera → Formats to “Most Compatible”.</p>
        </>
      )}
    </div>
  );
}
