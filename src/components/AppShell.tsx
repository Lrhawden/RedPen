import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Menu, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Logo } from "@/components/Logo";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/lib/data";
import { TabWorkBar } from "@/components/TabWorkBar";
import { useKeepWorking } from "@/hooks/use-keep-working";
import { useTabTasks } from "@/hooks/use-tab-work";
import { ILLUSTRATIONS, type Illustration } from "@/lib/illustrations";
import { leaveWarning } from "@/lib/tab-work";
import { useJourney } from "@/hooks/use-journey";
import { navGlow } from "@/lib/workflow";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/classes", label: "Classes" },
  { to: "/papers", label: "Papers" },
  { to: "/assessments", label: "Assessments" },
  { to: "/settings", label: "Settings" },
  { to: "/how-it-works", label: "How it works" },
] as const;

const linkCls =
  "rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:font-medium data-[status=active]:text-foreground";

export function AppShell({ profile, children }: { profile: Profile; children: ReactNode }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const nav = profile.is_admin ? [...NAV, { to: "/admin", label: "Admin" } as const] : NAV;
  // Work running in this tab (uploads, sorting, confirming, building PDFs): the browser warns before the tab is
  // closed or refreshed for as long as any of it runs, wherever in the app the teacher is.
  const working = useTabTasks();
  useKeepWorking(working.length > 0);
  // The menu item that holds the next step of the journey glows, until the teacher is on that page (workflow.ts).
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const glowTo = navGlow(useJourney(), pathname);

  async function signOut() {
    // Signing out ends the session the running work is using.
    if (working.length && !window.confirm(`${leaveWarning(working)}\n\nSign out anyway?`)) return;
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Link to="/dashboard"><Logo /></Link>
          <nav className="hidden flex-1 items-center gap-1 md:flex">
            {nav.map((n) => (
              <Link key={n.to} to={n.to} className={cn(linkCls, glowTo === n.to && "glow")}>{n.label}</Link>
            ))}
          </nav>
          <div className="ml-auto hidden items-center gap-3 md:flex">
            <span className="text-sm text-muted-foreground">{profile.full_name}</span>
            <Button variant="ghost" size="sm" onClick={signOut}><LogOut className="h-4 w-4" />Sign out</Button>
          </div>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className={cn("ml-auto md:hidden", glowTo && "glow")} aria-label="Open menu"><Menu /></Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-64">
              <SheetTitle className="font-display">Menu</SheetTitle>
              <nav className="mt-6 grid gap-1">
                {nav.map((n) => (
                  <Link key={n.to} to={n.to} className={cn(linkCls, glowTo === n.to && "glow")} onClick={() => setOpen(false)}>{n.label}</Link>
                ))}
                <button className={`${linkCls} text-left`} onClick={signOut}>Sign out</button>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <main className={`mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 ${working.length ? "pb-32 sm:pb-32" : ""}`}>{children}</main>
      <TabWorkBar tasks={working} />
    </div>
  );
}

export function PageHeader({ title, description, action }: { title: string; description?: string | undefined; action?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-medium sm:text-4xl">{title}</h1>
        {description && <p className="mt-1 text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, body, action, image }: { title: string; body: string; action?: ReactNode | undefined; image?: Illustration }) {
  return (
    <div className="paper flex flex-col items-center px-6 py-14 text-center">
      {image && <img src={ILLUSTRATIONS[image]} alt="" className="mb-6 h-36 w-60 max-w-full object-contain" />}
      <h2 className="text-xl font-medium">{title}</h2>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{body}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
