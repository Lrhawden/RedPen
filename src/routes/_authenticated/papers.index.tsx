import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, PageHeader } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { papersQuery, profileQuery } from "@/lib/data";
import { cn } from "@/lib/utils";
import { LevelFields } from "@/components/PaperLevel";
import { DEFAULT_KEY_STAGE, paperLevelLabel, type KeyStage } from "@/lib/paper-level";
import { parseReadingAge } from "@/lib/reading-age";
import { useFieldGuide } from "@/hooks/use-field-guide";

export const Route = createFileRoute("/_authenticated/papers/")({
  head: () => ({ meta: [{ title: "Papers — RedPen" }, { name: "description", content: "Your exam papers and mark schemes." }, { property: "og:title", content: "Papers — RedPen" }, { property: "og:description", content: "Your exam papers and mark schemes." }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(papersQuery),
  component: Papers,
});

function Papers() {
  const { data: papers } = useSuspenseQuery(papersQuery);
  const { data: profile } = useSuspenseQuery(profileQuery);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [board, setBoard] = useState<string>(profile.default_board);
  const [tier, setTier] = useState<string>("none");
  const [keyStage, setKeyStage] = useState<KeyStage>(DEFAULT_KEY_STAGE);
  const [readingAge, setReadingAge] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState({ board: false, tier: false });
  // A new paper is filled in one field at a time: the next one glows, then Create paper.
  const guide = useFieldGuide([
    { key: "title", done: !!title.trim(), required: true },
    { key: "board", done: touched.board },
    { key: "tier", done: touched.tier },
  ]);
  // The next step glows: New paper when there is none, else the newest paper still a draft when none is ready.
  const draft = papers.some((p) => p.status === "ready") ? undefined : papers.find((p) => p.status !== "ready");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase
      .from("papers")
      .insert({ teacher_id: profile.id, title: title.trim(), board, tier: tier === "none" ? null : tier, key_stage: keyStage, reading_age: parseReadingAge(readingAge) })
      .select("id")
      .single();
    setBusy(false);
    if (error) { toast.error("Couldn't create the paper."); return; }
    qc.invalidateQueries({ queryKey: ["papers"] });
    setOpen(false);
    navigate({ to: "/papers/$paperId", params: { paperId: data.id } });
  }

  const add = <Button className={cn(papers.length === 0 && !open && "glow")} onClick={() => { setTitle(""); setTier("none"); setKeyStage(DEFAULT_KEY_STAGE); setReadingAge(""); setTouched({ board: false, tier: false }); guide.reset(); setOpen(true); }}><Plus className="h-4 w-4" />New paper</Button>;
  return (
    <>
      <PageHeader title="Papers" action={papers.length ? add : undefined} />
      {papers.length === 0 ? (
        <EmptyState image="addTest" title="No papers yet" body="Add a paper, upload its mark scheme (and ideally the question paper), and RedPen will list every question for you to check." action={add} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {papers.map((p) => (
            <Link key={p.id} to="/papers/$paperId" params={{ paperId: p.id }} className={cn("paper block p-5 transition-shadow hover:ring-1 hover:ring-ring", p.id === draft?.id && "glow")}>
              {p.id === draft?.id && <p className="text-xs font-semibold uppercase tracking-wide text-mark">Next: check its answer key</p>}
              <div className="flex items-start justify-between gap-2">
                <p className="font-display text-xl">{p.title}</p>
                <Badge variant={p.status === "ready" ? "default" : "secondary"}>{p.status === "ready" ? "Ready" : "Draft"}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {[p.board, paperLevelLabel(p), `${p.questions?.[0]?.count ?? 0} questions`, `${p.total_marks} marks`].filter(Boolean).join(" · ")}
              </p>
            </Link>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle className="font-display text-2xl font-medium">New paper</DialogTitle></DialogHeader>
          <form onSubmit={create} className="grid gap-4">
            <div className="grid gap-1.5"><Label htmlFor="pt">Title</Label><Input id="pt" required placeholder="Physics Paper 1 — June 2024" className={guide.glow("title")} {...guide.track("title")} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label>Exam board</Label>
                <Select value={board} onValueChange={(v) => { setBoard(v); setTouched((t) => ({ ...t, board: true })); }}><SelectTrigger className={guide.glow("board")} {...guide.track("board")}><SelectValue /></SelectTrigger>
                  <SelectContent>{["AQA", "Edexcel", "OCR"].map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select></div>
            <LevelFields keyStage={keyStage} tier={tier} readingAge={readingAge} onKeyStage={setKeyStage} onTier={(v) => { setTier(v); setTouched((t) => ({ ...t, tier: true })); }} onReadingAge={setReadingAge} />
            <DialogFooter><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button className={guide.glow("submit")} disabled={busy || !title.trim() || (!!readingAge.trim() && parseReadingAge(readingAge) == null)}>Create paper</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
