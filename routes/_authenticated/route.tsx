import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { profileQuery } from "@/lib/data";
import { AppShell } from "@/components/AppShell";
import { Onboarding } from "@/components/Onboarding";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: data.user.id, _role: "admin" });
    if (isAdmin !== true) {
      await supabase.auth.signOut();
      throw redirect({ to: "/auth" });
    }
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(profileQuery),
  component: Layout,
});

function Layout() {
  const { data: profile } = useSuspenseQuery(profileQuery);
  if (!profile.full_name || !profile.school_name) return <Onboarding profile={profile} />;
  return (
    <AppShell profile={profile}>
      <Outlet />
    </AppShell>
  );
}
