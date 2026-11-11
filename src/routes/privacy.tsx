import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";
import { PRIVACY_SECTIONS, PRIVACY_UPDATED, dpiaPdf } from "@/lib/privacy-content";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [
    { title: "Privacy — Test-Marking" },
    { name: "description", content: "What Test-Marking processes, who processes it, how long it's kept, and why student names never reach the AI." },
    { property: "og:title", content: "Privacy — Test-Marking" },
    { property: "og:description", content: "How Test-Marking handles student scripts, names and marks." },
    { property: "og:type", content: "article" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Privacy,
});

function Privacy() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-3xl items-center px-4 py-6"><Link to="/" aria-label="Test-Marking home"><Logo /></Link></header>
      <main className="mx-auto grid max-w-3xl gap-8 px-4 pb-16">
        <div>
          <h1 className="font-display text-4xl">Privacy</h1>
          <p className="mt-2 text-sm text-muted-foreground">Last updated {PRIVACY_UPDATED}</p>
        </div>
        <Button variant="outline" className="w-fit" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const bytes = await dpiaPdf(); const { download } = await import("@/lib/download"); download("Test-Marking DPIA summary.pdf", bytes); }
          catch { toast.error("Couldn't make the PDF."); } finally { setBusy(false); }
        }}><Download className="h-4 w-4" />{busy ? "Preparing…" : "Download DPIA summary"}</Button>
        {PRIVACY_SECTIONS.map((s) => (
          <section key={s.title} className="grid gap-2">
            <h2 className="text-xl font-medium">{s.title}</h2>
            <ul className="list-disc space-y-1.5 pl-5">{s.items.map((i) => <li key={i}>{i}</li>)}</ul>
          </section>
        ))}
      </main>
    </div>
  );
}
