import type { Config } from "@netlify/functions";

/** Daily at 03:17 UTC: delete scans and answer images that are past their retention period. */
export default async () => {
  const secret = process.env["LOVABLE_CRON_SECRET"];
  const origin = (process.env["APP_ORIGIN"] ?? process.env["URL"] ?? "").replace(/\/+$/, "");
  if (!secret || !origin) {
    console.error("[retention] LOVABLE_CRON_SECRET or the site address is not set");
    return;
  }
  const res = await fetch(`${origin}/api/public/retention`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
  if (!res.ok) console.error(`[retention] HTTP ${res.status}`);
};

export const config: Config = { schedule: "17 3 * * *" };
