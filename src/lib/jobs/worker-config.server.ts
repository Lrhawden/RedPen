import type { Admin } from "./types";

export const CALLER_TIMEOUT_MS = 280_000;

/** The stable production address, never the address of an incoming preview/cron request. */
export function appOrigin(): string {
  const origin = process.env["APP_ORIGIN"]?.trim().replace(/\/+$/, "");
  if (!origin) throw new Error("Worker address is not configured");
  return origin;
}

export async function chainWorker(admin: Admin, depth: number): Promise<void> {
  const secret = process.env["LOVABLE_CRON_SECRET"];
  if (!secret) throw new Error("Worker configuration missing");
  const { error } = await admin.rpc("chain_worker", {
    p_url: `${appOrigin()}/api/public/worker`,
    p_secret: secret,
    p_depth: depth,
  });
  if (error) throw new Error("Couldn't start worker");
}
