import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { profileQuery } from "@/lib/data";
import { useInboundInfo } from "@/components/EmailScans";
import { budgetStatus } from "@/lib/jobs.functions";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Settings — Test-Marking" }, { name: "description", content: "Your profile and marking defaults." }, { property: "og:title", content: "Settings — Test-Marking" }, { property: "og:description", content: "Your profile and marking defaults." }] }),
  component: Settings,
});

function Settings() {
  const { data: p } = useSuspenseQuery(profileQuery);
  const qc = useQueryClient();
  const getBudget = useServerFn(budgetStatus);
  const { data: monthly } = useQuery({ queryKey: ["monthly-budget"], queryFn: () => getBudget() });
  const [form, setForm] = useState({
    full_name: p.full_name ?? "",
    school_name: p.school_name ?? "",
    default_board: p.default_board,
    monthly_credit_limit: p.monthly_credit_limit == null ? "" : String(p.monthly_credit_limit),
    retention_days: String(p.retention_days),
    marking_style: p.marking_style ?? "",
  });
  const [readNames, setReadNames] = useState(p.read_names_with_ai === true);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const days = Math.round(Number(form.retention_days));
    if (!Number.isFinite(days) || days < 1 || days > 3650) { toast.error("Retention must be between 1 and 3650 days."); return; }
    const creditLimit = form.monthly_credit_limit.trim() ? Number(form.monthly_credit_limit) : null;
    if (creditLimit != null && (!Number.isFinite(creditLimit) || creditLimit <= 0)) { toast.error("Monthly spend limit must be greater than zero."); return; }
    setBusy(true);
    const { error } = await supabase.from("profiles").update({
      full_name: form.full_name.trim(),
      school_name: form.school_name.trim(),
      default_board: form.default_board,
      monthly_credit_limit: creditLimit,
      retention_days: days,
      marking_style: form.marking_style.trim(),
      read_names_with_ai: readNames,
    }).eq("id", p.id);
    setBusy(false);
    if (error) { toast.error("Couldn't save settings."); return; }
    toast.success("Settings saved");
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["monthly-budget"] });
  }

  return (
    <>
      <PageHeader title="Settings" description="Read how student data is handled on the privacy page." />
      <p className="-mt-4 mb-6 text-sm"><a href="/privacy" className="underline underline-offset-4">Privacy and DPIA summary</a></p>
      <form onSubmit={save} className="grid max-w-2xl gap-6">
        <section className="paper grid gap-4 p-6">
          <h2 className="text-lg font-medium">Profile</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="fn">Full name</Label><Input id="fn" required value={form.full_name} onChange={(e) => set("full_name")(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sn">School</Label><Input id="sn" required value={form.school_name} onChange={(e) => set("school_name")(e.target.value)} /></div>
          </div>
        </section>
        <section className="paper grid gap-5 p-6">
          <h2 className="text-lg font-medium">Marking defaults</h2>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label>Default exam board</Label>
            <Select value={form.default_board} onValueChange={set("default_board")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["AQA", "Edexcel", "OCR"].map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="mcl">Monthly AI spend limit in US$ (optional)</Label>
            <Input id="mcl" type="number" min={1} step="any" value={form.monthly_credit_limit} onChange={(e) => set("monthly_credit_limit")(e.target.value)} placeholder="No limit" />
            <p className="text-xs text-muted-foreground">Warning at 80%; new marking calls pause at 100%. Calls already running may finish.</p>
            {monthly && <p className={`text-sm ${monthly.level === "stopped" ? "text-destructive" : monthly.level === "warning" ? "text-mark" : "text-muted-foreground"}`}>US${monthly.spent.toFixed(3)} estimated AI spend this month{monthly.limit == null ? "; no limit set" : ` of US$${monthly.limit}`}.</p>}
          </div>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="rd">Keep scans for (days)</Label>
            <Input id="rd" type="number" min={1} max={3650} value={form.retention_days} onChange={(e) => set("retention_days")(e.target.value)} />
            <p className="text-xs text-muted-foreground">Scanned scripts are deleted after this many days.</p>
          </div>
        </section>
        <section className="paper grid gap-3 p-6">
          <h2 className="text-lg font-medium">Your marking style</h2>
          <p className="text-sm text-muted-foreground">For tests you mark yourself before scanning. Describe how you mark, so your marks can be read off the page. Each time you correct a mark that was read wrongly, it is remembered for next time.</p>
          <Textarea id="ms" rows={4} value={form.marking_style} onChange={(e) => set("marking_style")(e.target.value)} placeholder="For example: I mark in red. Each tick is one mark. I write the total for each question part in the right margin and circle it. A cross on its own means no marks." />
          <MarkingExamples />
        </section>
        <section className="paper grid gap-3 p-6">
          <h2 className="text-lg font-medium">Sorting scans by name</h2>
          <p className="text-sm text-muted-foreground">Papers not printed by Test-Marking are sorted by name on the split check: you name each paper from a close-up of the top of its front page. That close-up never leaves your browser.</p>
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={readNames} onCheckedChange={setReadNames} className="mt-0.5" />
            <span><span className="font-medium">Suggest names with AI</span> (off by default). The top strip of each front page is sent to the AI to read the handwritten name, and the app suggests the matching student for you to confirm. Your class list is never sent, the image is not kept, and nothing is assigned until you choose. Check with your school's data protection officer before turning this on: it means students' names are sent to Anthropic.</span>
          </label>
        </section>
        <div><Button disabled={busy}>Save settings</Button></div>
      </form>
      <ScanByEmail id={p.id} domains={p.allowed_sender_domains} />
    </>
  );
}

function ScanByEmail({ id, domains }: { id: string; domains: string[] }) {
  const qc = useQueryClient();
  const { data: info } = useInboundInfo();
  const [list, setList] = useState(domains);
  const [draft, setDraft] = useState("");
  const webhook = typeof window !== "undefined" ? `${window.location.origin}/api/public/inbound-scan?token=YOUR_TOKEN` : "";
  async function save(next: string[]) {
    setList(next);
    const { error } = await supabase.from("profiles").update({ allowed_sender_domains: next }).eq("id", id);
    if (error) { toast.error("Couldn't save the domains."); setList(list); return; }
    qc.invalidateQueries({ queryKey: ["profile"] });
  }
  function add(e: React.FormEvent) {
    e.preventDefault();
    const d = draft.trim().toLowerCase().replace(/^.*@/, "");
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) { toast.error("Enter a domain like school.org.uk"); return; }
    if (!list.includes(d)) void save([...list, d]);
    setDraft("");
  }
  return (
    <section id="scan-by-email" className="paper mt-6 grid max-w-2xl gap-5 p-6">
      <h2 className="text-lg font-medium">Scan by email</h2>
      <p className="text-sm text-muted-foreground">Each assessment has its own email address. Send scans there from the photocopier and they appear on the assessment, ready to process.</p>
      <div className="grid gap-2">
        <h3 className="font-medium">Who can send scans</h3>
        <p className="text-sm text-muted-foreground">Your own sign-in email always works. Add your school's email domain so the photocopier can send too. Emails from anyone else are turned away.</p>
        <div className="flex flex-wrap gap-2">
          {list.map((d) => (
            <span key={d} className="inline-flex items-center gap-1 rounded-full border bg-card px-3 py-1 text-sm">{d}
              <button type="button" aria-label={`Remove ${d}`} className="text-muted-foreground hover:text-foreground" onClick={() => save(list.filter((x) => x !== d))}>×</button>
            </span>
          ))}
          {!list.length && <span className="text-sm text-muted-foreground">No extra domains yet.</span>}
        </div>
        <form onSubmit={add} className="flex gap-2 sm:max-w-sm"><Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="school.org.uk" aria-label="Allowed domain" /><Button variant="outline">Add</Button></form>
      </div>
      <div className="grid gap-2 text-sm">
        <h3 className="font-medium">Photocopier tips</h3>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Scan at 300 dpi in greyscale, as a PDF.</li>
          <li>Scan the whole class set in one go, with cover sheets on top of each script.</li>
          <li>If the copier only emails school addresses, scan to your own school email and forward it.</li>
        </ul>
      </div>
      <div className="grid gap-2 text-sm">
        <h3 className="font-medium">Setting up (for your IT team)</h3>
        <p className="text-muted-foreground">Status: {info?.domain && info.tokenSet ? `ready, receiving at *@${info.domain}` : "not set up yet"}.</p>
        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>In Postmark, create an inbound server and set its inbound domain to a subdomain such as scans.yourschool.org.uk.</li>
          <li>Add an MX record for that subdomain pointing to <code>inbound.postmarkapp.com</code> (priority 10).</li>
          <li>Set the inbound webhook URL to <code className="break-all">{webhook}</code>, replacing YOUR_TOKEN with the inbound token saved for Test-Marking.</li>
        </ol>
      </div>
    </section>
  );
}

/** The corrections remembered from teacher-marked scripts, newest first, with a way to forget one. */
function MarkingExamples() {
  const qc = useQueryClient();
  const { data: examples = [] } = useQuery({
    queryKey: ["marking-examples"],
    queryFn: async () => {
      const { data, error } = await supabase.from("teacher_marking_examples").select("id, seen, read_marks, correct_marks, max_marks, created_at").order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data;
    },
  });
  if (!examples.length) return <p className="text-xs text-muted-foreground">No corrections remembered yet.</p>;
  async function forget(id: string) {
    const { error } = await supabase.from("teacher_marking_examples").delete().eq("id", id);
    if (error) { toast.error("Couldn't forget that one."); return; }
    qc.invalidateQueries({ queryKey: ["marking-examples"] });
  }
  return (
    <div className="grid gap-1">
      <span className="text-sm font-medium">Remembered corrections ({examples.length})</span>
      <ul className="grid gap-1 text-sm">
        {examples.map((e) => (
          <li key={e.id} className="flex items-start justify-between gap-3 rounded-md bg-muted px-2 py-1">
            <span>{e.seen} → {e.correct_marks} / {e.max_marks}{e.read_marks != null && e.read_marks !== e.correct_marks ? ` (was read as ${e.read_marks})` : ""}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => void forget(e.id)}>Forget</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
