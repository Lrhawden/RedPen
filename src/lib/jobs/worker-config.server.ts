import type { Admin } from "./types";

export const CALLER_TIMEOUT_MS = 280_000;

/**
 * On Netlify the worker runs as a background function (up to 15 minutes; an ordinary
 * function stops at 60 seconds). It is the built server under another name, answering
 * only /api/public/worker: see scripts/netlify-worker.mjs.
 */
export const WORKER_PATH = "/.netlify/functions/worker-background";

/**
 * The stable production address, never the address of an incoming preview/cron request.
 * Netlify sets URL to the site's main address; APP_ORIGIN overrides it.
 */
export function appOrigin(): string {
  const origin = (process.env["APP_ORIGIN"] ?? process.env["URL"])?.trim().replace(/\/+$/, "");
  if (!origin) throw new Error("Worker address is not configured");
  return origin;
}

export async function chainWorker(admin: Admin, depth: number): Promise<void> {
  const secret = process.env["LOVABLE_CRON_SECRET"];
  if (!secret) throw new Error("Worker configuration missing");
  const { error } = await admin.rpc("chain_worker", {
    p_url: `${appOrigin()}${WORKER_PATH}`,
    p_secret: secret,
    p_depth: depth,
  });
  if (error) throw new Error("Couldn't start worker");
}
