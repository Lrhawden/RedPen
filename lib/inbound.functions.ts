import { createServerFn } from "@tanstack/react-start";
import { requireAppAdmin } from "./admin-access";

/** Public config for the "Scan by email" screens. Never returns the token itself. */
export const inboundInfo = createServerFn({ method: "GET" })
  .middleware([requireAppAdmin])
  .handler(async () => ({
    domain: process.env["INBOUND_DOMAIN"] ?? null,
    tokenSet: !!process.env["POSTMARK_INBOUND_TOKEN"],
  }));
