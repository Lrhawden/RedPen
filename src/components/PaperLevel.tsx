import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KEY_STAGES, KEY_STAGE_LABELS, keyStageOf, paperLevelLabel, type KeyStage, type PaperLevel as Level } from "@/lib/paper-level";
import { formatReadingAge, parseReadingAge } from "@/lib/reading-age";

export interface LevelValues { key_stage: KeyStage; tier: string | null; reading_age: number | null }

/** The three choices that say who a paper is for (paper-level.ts): level, tier and an optional reading age. */
export function LevelFields({ keyStage, tier, readingAge, onKeyStage, onTier, onReadingAge }: { keyStage: KeyStage; tier: string; readingAge: string; onKeyStage: (v: KeyStage) => void; onTier: (v: string) => void; onReadingAge: (v: string) => void }) {
  const bad = !!readingAge.trim() && parseReadingAge(readingAge) == null;
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="grid gap-1.5"><Label>Level</Label>
        <Select value={keyStage} onValueChange={(v) => onKeyStage(v as KeyStage)}><SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>{KEY_STAGES.map((k) => <SelectItem key={k} value={k}>{KEY_STAGE_LABELS[k]}</SelectItem>)}</SelectContent></Select></div>
      <div className="grid gap-1.5"><Label>Tier</Label>
        <Select value={tier} onValueChange={onTier}><SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="none">Not tiered</SelectItem><SelectItem value="foundation">Foundation</SelectItem><SelectItem value="higher">Higher</SelectItem></SelectContent></Select></div>
      <div className="col-span-2 grid gap-1.5"><Label htmlFor="pl-ra">Reading age (optional)</Label>
        <Input id="pl-ra" placeholder="e.g. 11 or 9y 6m" value={readingAge} onChange={(e) => onReadingAge(e.target.value)} aria-invalid={bad} />
        <p className="text-xs text-muted-foreground">{bad ? "Write it as 11, 9.5 or 9y 6m (5 to 18)." : "Explanations, extension questions and feedback are written for this level. A class's or a student's own reading age still comes first."}</p></div>
    </div>
  );
}

/** Shows a paper's level and lets the teacher change it. */
export function PaperLevel({ paper, onSave }: { paper: Level; onSave: (v: LevelValues) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [keyStage, setKeyStage] = useState<KeyStage>(keyStageOf(paper.key_stage));
  const [tier, setTier] = useState(paper.tier ?? "none");
  const [readingAge, setReadingAge] = useState("");
  const [busy, setBusy] = useState(false);
  const start = () => { setKeyStage(keyStageOf(paper.key_stage)); setTier(paper.tier ?? "none"); setReadingAge(formatReadingAge(paper.reading_age == null ? null : Number(paper.reading_age))); setOpen(true); };
  const bad = !!readingAge.trim() && parseReadingAge(readingAge) == null;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await onSave({ key_stage: keyStage, tier: tier === "none" ? null : tier, reading_age: parseReadingAge(readingAge) }); setOpen(false); } finally { setBusy(false); }
  }
  return (
    <>
      <Button variant="outline" size="sm" onClick={start} title="Who this paper is for: level, tier and reading age. Explanations, extension questions and feedback are written for it.">{paperLevelLabel(paper)}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle className="font-display text-2xl font-medium">Who this paper is for</DialogTitle></DialogHeader>
          <form onSubmit={save} className="grid gap-4">
            <LevelFields keyStage={keyStage} tier={tier} readingAge={readingAge} onKeyStage={setKeyStage} onTier={setTier} onReadingAge={setReadingAge} />
            <DialogFooter><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={busy || bad}>Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
