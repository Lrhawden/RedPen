# Temporary admin-only access
- [x] Restrict new accounts and all signed-in app/server access to the two named admins.
- [x] Verified rejected non-admin sign-up, no created account, and working admin dashboard/admin tools; 133 tests passed.

# Code-review fixes
- [x] Stop expanding mark scheme: signed-in click/reload verified; late results blocked and approved guidance preserved; 121 tests passed.
- [x] Worker timeout and run history; 60 harmless jobs completed exactly once with ended_at.
- [x] Hosted chained-run completion verified during Part A: four published worker runs completed and chained successfully.
- [x] Token-owned leases (live wrong-token and old-token checks passed) and four-minute stale-job recovery.
- [x] Flag omitted reader answers rather than treating them as blank.
- [x] Use teacher-effective exam marks in rewritten feedback.
- [x] Accurate privacy copy and remove booklet name headers from new AI images. Existing stored page halves must be reprocessed before reuse.
- [x] Medium Strict/Sceptic reasoning and auditable credit costs; live synthetic call passed. No verified USD conversion is available.
- [x] Full suite: 119 tests passed; signed-in admin run-history view verified.

# Cost reduction Part A — preserve marking quality
- [x] Same-script comparison: 2.247025 → 1.713129 measured gateway credits (−23.8%); read 0.327210, mark 1.290542, referee 0.082552, feedback 0.012825. All 12 marks/verdicts/review flags match.
- [x] Rule-mark unambiguous single-letter MCQs; conservative aligned blank crops with reopen controls; auto answers excluded from subsequent AI.
- [x] Cache-stable prompt order, cache metrics (0% first-run hits), bounded outputs, text-only corrections and per-role checkpoints.
- [x] Flash Lite returned valid bounded feedback; 1600px/no-upscale JPEG .85 verified; OpenAI low detail cut Reader A image inputs substantially. No documented Gemini low-detail option applied.
- [x] Required tests added; final 153 tests, typecheck and build passed; app code published and same-script hosted trial passed. A later documentation-only republish was declined.

# Cost reduction Part B — explicit quality trade-offs
- [x] Luna vision/ZDR/price verified; Economy/Premium profiles and defaults; Standard/Thorough/Quick modes added.
- [x] Economy selective Reader B and low marker reasoning; Standard escalates disagreements to Sceptic then referee.
- [x] Class-set estimate confirmation and monthly 80% warning/100% pause.
- [x] Store profile/mode/run timestamp per script and show pilot agreement, reading proxy and credits side by side.
- [x] Same script: Economy Standard 0.290453 measured credits, 7 marks/1 flag, ~41s; Premium Thorough 1.731344, 8 marks/3 flags, ~80s. Q9(iii) 0 vs 1; Q2/Q3 flags differ. 179 tests/typecheck passed; final estimate-label publish requested.

# Robust phone-photo intake
- [x] Block confirmation on page-count, spread and page-quality problems; automatic/manual spreads and on-demand OpenCV clean-up.
- [x] Show question-labelled answer crops and quality flags before confirmation; signed-in preview rendered 12 crops.
- [x] Add whole-page fallback reading, answer-area visibility and not-found-safe marking/exports.
- [x] Add upload guidance and spread/page-count/not-found tests; all 139 tests and typecheck passed; synthetic OpenCV clean-up verified.
- [x] Publishing requested; deployment completion and a real phone-photo upload remain unverified.

# Worker follow-up
- [x] Reduced the single-flight lease to caller timeout plus 20 seconds; exact-value test and all 134 tests passed.
- [x] Published worker address responded and processed the same-script trial successfully.
- [ ] AI 90-second abort timer: not applied because the project's streaming AI contract prohibits timer-based cancellation.

# Reading-service reliability
- [x] Diagnose live worker responses, runs, reading jobs and model calls.
- [x] Use APP_ORIGIN for every worker-chain call; production URL currently returns 404 because the app is unpublished.
- [x] Replace batched claims with a four-worker continuous pool and record caller-deadline completion.
- [x] Handle retries due within 90 seconds and run the no-op-aware backup every minute; idle check added no run row.
- [x] Minimise reader reasoning on both model families and measure real latency; both gateway calls accepted low effort.
- [x] Show reading page progress and a stalled-service Nudge action; signed-in UI and toast verified.
- [x] Run all 130 tests and process one real queued script in three completed worker runs totalling 23.3 seconds.