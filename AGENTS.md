<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI calls.** This project calls Anthropic's API directly, not Lovable's
  gateway (owner's decision, November 2026). Keep `ANTHROPIC_API_KEY` out of
  browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## ScanMark architecture
- Every app table carries teacher_id with RLS (own rows + parent-ownership check on insert/update); ai_jobs/ai_calls are select-only for teachers, written by service role. Why: student data isolation.
- Storage buckets papers/scans/crops/exports are private; object paths begin with `{uid}/`. Why: storage policies key on the first folder.
- Pure parsing/marking logic lives in src/lib/*.ts with Vitest tests beside it. Why: shared and unit-tested core logic.
- Signed-in pages live under src/routes/_authenticated/ (ssr:false gate, onboarding until name and school are set).
- AI calls go only through src/lib/ai/call-model.server.ts (Anthropic Messages API through the official SDK, zod-validated JSON, one correction retry, 429/5xx backoff, ai_calls usage row, no content logged; Opus/Sonnet requests opt into server-side refusal fallback, Haiku has none). The model catalogue and list prices live in src/lib/ai/models.ts. Why: one audited path for student data.
- AI jobs: token-owned acquire_worker_lease/release_worker_lease prevents cross-run release; the lease expires 20 seconds after the caller deadline; worker_runs records start/end and caller-deadline completion. Enqueue kicks and the one-minute no-op-aware worker-wake backstop call chain_worker at APP_ORIGIN (Netlify's URL by default), which posts to the worker-background function: Netlify answers 202 at once and lets it run for up to 15 minutes, where an ordinary function stops at 60 seconds. Four workers claim one job at a time for 45 seconds, then finish in-flight work and chain near retries. 402/403 persists ai_pause; unknown handlers park jobs and mark scripts stuck. Why: request lifetime and lease ownership must survive browser disconnects.
- Answer regions are stored only as page fractions (0..1); geometry, crop padding constants and the ready rule live in src/lib/regions.ts. Why: zoom-independent editing and one shared source for cropping.
- Scan processing, printables and split confirmation run in the browser (src/lib/*.browser.ts, loaded only via dynamic import, QR + blank detection in src/lib/scan.worker.ts); OpenCV loads on demand for page perspective clean-up. Pure QR/blank/spread/assignment/stamp/alignment maths lives in qr-payload.ts, scan-analysis.ts, qr-detect.ts and stamp.ts. Use @cantoo/pdf-lib (not pdf-lib) because exam-board PDFs are encrypted. 
- Reading: read_page stays blind; Economy Reader B handles only digit/uncertain/unclear/extended/diagram answers, Premium two readers throughout. Per-role job checkpoints skip completed work; combineReadings is pure. Why: independent transcription without repeated AI work.
- Marking: every AI job has its own model line in ai/profiles.ts (PAPER_MODELS for paper set-up jobs, PROFILE_MODELS for the Economy/Premium marking jobs) so one job's model can be trialled without touching another; Standard resolves Strict+Meaning then scopes Sceptic to unresolved answers, Thorough uses all three, Quick Strict only. Scripts snapshot profile/mode/run_started_at. Job-linked checkpoints resume work; referee handles remaining disputes, then feedback. Why: bounded cost without rewriting run history.
- Exports and analysis: marked papers PDF is browser-only in src/lib/marked-papers.browser.ts (jsPDF with embedded DejaVu Sans, registered by src/lib/pdf-fonts.browser.ts for this and the DPIA PDF; question blocks never split; pdf-fonts.test.ts guards that both weights have every science symbol, because jsPDF drops characters with no glyph). Analysis/CSV maths is pure in src/lib/analysis.ts (exam-standard marks) and pilot comparison in src/lib/pilot.ts; saved pilot snapshots live in pilot_reports. Why: tested maths, Unicode-safe output.
- Scan by email: Postmark inbound webhook at /api/public/inbound-scan (token in query, constant-time check, always 200 once authorised); pure matching/limits in src/lib/inbound.ts, writes in inbound.server.ts. Needs INBOUND_DOMAIN and POSTMARK_INBOUND_TOKEN secrets.
- Retention and file deletion: rule is pure in src/lib/retention.ts; runRetention (src/lib/retention.server.ts) runs daily via the Netlify scheduled function netlify/functions/retention.mts on /api/public/retention and nulls image paths after removing objects. Row deletes queue files in storage_purge via triggers; drainPurge empties it (after teacher deletes and in the daily run). Why: storage objects can't be removed from SQL.
- Admin and private access: roles live in user_roles (has_role); /admin is hidden unless admin and admin handlers re-check before using the service client. During the private preview, an auth signup allowlist, the signed-in gate, requireAppAdmin and restrictive RLS/storage policies limit all account access to admins. Why: page gating alone is not security.
- Privacy copy lives once in src/lib/privacy-content.ts (page + DPIA PDF); src/lib/privacy-audit.test.ts guards that prompts and logs never carry names or student work.
- Booklet identity-band geometry is shared by printables and split confirmation through answer-images.ts; provider retention claims describe configured endpoints, not an unverified training guarantee. Why: prevent identity headers reaching readers and avoid overstated privacy assurances.
- Cost is estimated in US dollars from Anthropic list prices (cost_source catalogue_estimate) and written to both cost_usd and cost_credits: one credit is one US dollar, and budgets sum cost_credits. Economy markers use low reasoning; Premium Strict/Sceptic medium. Monthly limits are checked before every marking AI request. Why: auditable cost and bounded spend.
- Expansion Stop persists cancelled jobs, polls that state into model AbortSignals and saves guidance through the job-row-locked save_expanded_scheme RPC. Why: stopping must survive reloads and prevent late output overwriting guidance.
- Hosting is Netlify (netlify.toml, nitro preset "netlify"): the app is one server function; scripts/netlify-worker.mjs copies it after the build as worker-background, which serves only /api/public/worker; netlify/functions holds the worker-wake (every minute) and retention (daily) schedules. Secrets live in Netlify environment variables, never in the repo. Why: the worker outlasts the 60-second function limit only as a background function.
