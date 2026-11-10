import type { Config } from "@netlify/functions";

/**
 * Every minute: ask the app to start the marking worker if any job is ready.
 * A backstop only; uploading work starts the worker straight away.
 */
export default async () => {
  const secret = process.env["LOVABLE_CRON_SECRET"];
  const origin = (process.env["APP_ORIGIN"] ?? process.env["URL"] ?? "").replace(/\/+$/, "");
  if (!secret || !origin) {
    console.error("[worker-wake] LOVABLE_CRON_SECRET or the site address is not set");
    return;
  }
  const res = await fetch(`${origin}/api/public/worker-wake`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
  if (!res.ok) console.error(`[worker-wake] HTTP ${res.status}`);
};

export const config: Config = { schedule: "* * * * *" };
