// Runs after `vite build` on Netlify (see netlify.toml).
//
// The marking worker can run for several minutes, but Netlify's normal functions stop
// after 60 seconds. Functions whose name ends in "-background" may run for 15 minutes,
// so this makes a second copy of the built server under that name. The copy answers
// one thing only: the worker endpoint.
import { cp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const internal = ".netlify/functions-internal";
const server = `${internal}/server`;
const worker = `${internal}/worker-background`;

if (!existsSync(`${server}/main.mjs`)) {
  throw new Error(`${server}/main.mjs not found: run the Netlify build (vite build) first`);
}

await rm(worker, { recursive: true, force: true });
await cp(server, worker, { recursive: true });
await rm(`${worker}/server.mjs`);
await writeFile(
  `${worker}/worker-background.mjs`,
  `import handler from "./main.mjs";

// Netlify replies 202 to the caller straight away and lets this keep running.
// Errors are only logged: the job queue does its own retries, so Netlify must not retry the run.
export default async (req) => {
  try {
    const res = await handler(
      new Request(new URL("/api/public/worker", req.url), { method: "POST", headers: req.headers, body: await req.text() }),
    );
    if (!res.ok) console.error("[worker] run ended with HTTP " + res.status);
  } catch (e) {
    console.error("[worker] run failed: " + (e instanceof Error ? e.message : String(e)));
  }
};

export const config = {
  name: "marking worker",
  generator: "scanmark",
  nodeBundler: "none",
  includedFiles: ["**"],
};
`,
);
console.log(`Wrote ${worker} (background copy of the server for the marking worker)`);
