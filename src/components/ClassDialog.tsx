import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId, RIGOUR_OPTIONS, type ClassRow, type Rigour } from "@/lib/data";
import { formatReadingAge, parseReadingAge } from "@/lib/reading-age";
import { useFieldGuide } from "@/hooks/use-field-guide";

export function ClassDialog({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (o: boolean) => void; initial?: ClassRow | null }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [year, setYear] = useState("");
  const [rigour, setRigour] = useState<Rigour>("standard");
  const [reading, setReading] = useState("");
  const [busy, setBusy] = useState(false);
  const [rigourChosen, setRigourChosen] = useState(false);
  // A new class is filled in one field at a time: the next one glows, then Create class.
  const guide = useFieldGuide([
    { key: "name", done: !!name.trim(), required: true },
    { key: "year", done: !!year.trim() },
    { key: "reading", done: !!reading.trim() },
    { key: "rigour", done: rigourChosen },
  ], !initial);
  const { reset } = guide;

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? "");
      setYear(initial?.year_group ?? "");
      setRigour((initial?.rigour as Rigour) ?? "standard");
      setReading(formatReadingAge(initial?.reading_age));
      setRigourChosen(false);
      reset();
    }
  }, [open, initial, reset]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const reading_age = parseReadingAge(reading);
    if (reading.trim() && reading_age == null) { toast.error("Enter a reading age between 5 and 18, such as 9y 6m or 9.5."); return; }
    setBusy(true);
    const values = { name: name.trim(), year_group: year.trim() || null, rigour, reading_age };
    const { error } = initial
      ? await supabase.from("classes").update(values).eq("id", initial.id)
      : await supabase.from("classes").insert({ ...values, teacher_id: await currentUserId() });
    setBusy(false);
    if (error) { toast.error("Couldn't save the class."); return; }
    toast.success(initial ? "Class updated" : "Class created");
    qc.invalidateQueries({ queryKey: ["classes"] });
    if (initial) qc.invalidateQueries({ queryKey: ["class", initial.id] });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle className="font-display text-2xl font-medium">{initial ? "Edit class" : "New class"}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <div className="grid gap-1.5"><Label htmlFor="cn">Class name</Label><Input id="cn" required placeholder="10X2 Chemistry" className={guide.glow("name")} {...guide.track("name")} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="yg">Year group</Label><Input id="yg" placeholder="Year 10" className={guide.glow("year")} {...guide.track("year")} value={year} onChange={(e) => setYear(e.target.value)} /></div>
          </div>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="cra">Class reading age <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id="cra" placeholder="e.g. 10y 6m" className={guide.glow("reading")} {...guide.track("reading")} value={reading} onChange={(e) => setReading(e.target.value)} />
            <p className="text-xs text-muted-foreground">Feedback is written so students at this reading age can read it. A student's own reading age, if set, is used instead.</p>
          </div>
          <fieldset className={cn("grid gap-2 rounded-lg", guide.glow("rigour") && "glow p-2")} {...guide.track("rigour")}>
            <legend className="mb-2 text-sm font-medium">Marking rigour</legend>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
              {RIGOUR_OPTIONS.map((o) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={rigour === o.value}
                  key={o.value}
                  onClick={() => { setRigour(o.value); setRigourChosen(true); }}
                  className={cn(
                    "rounded-lg border p-3 text-left transition-colors",
                    rigour === o.value ? "border-primary bg-accent ring-1 ring-primary" : "bg-card hover:border-ring",
                  )}
                >
                  <p className="font-medium">{o.label}</p>
                  <p className="text-xs text-muted-foreground">{o.hint}</p>
                  <p className="mt-2 text-xs leading-relaxed">{o.body}</p>
                </button>
              ))}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button className={guide.glow("submit")} disabled={busy || !name.trim()}>{initial ? "Save changes" : "Create class"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
