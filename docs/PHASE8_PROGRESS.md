# Phase 8 progress
Started from ae85fcb3438c4613339221b19e4d92e517a8ade8 on December 6, 2026. Release Record checkpoint 80310f5 contains 52 changed frontend, artwork, browser fixture and documentation files. Recover an independent copy with `git archive --format=zip --output=D:/CloudScale-workspace/checkpoints/release-record.zip 80310f5`. All six artwork files were verified in the tree. The existing working tree changes to null and opencode.json are unrelated.

Baseline resources included 19.71 GiB free on C:, 235.61 GiB on D:, 4.14 GiB host RAM available, 5,293 MiB free VRAM, Docker 29.7.2 with 7.58 GiB. Existing CloudScale, NimbusVault and VibeStream containers were running. Use only disposable names for integration. Evidence root is D:/CloudScale-workspace/test-artifacts/phase8.

Offline Terraform formatting, locked initialization, validation, and eight mock cases passed.

## December 12 checkpoint

- The provider, scoped pgvector retrieval, redacted conversations, explicit approval registry, Copilot screens and operator metrics are implemented. Copilot is disabled by default. Both models and Ollama are already on D:.
- Database rehearsal passed against stock PostgreSQL and pgvector with historical migrations from both lineages, injected rollback, fresh install, data preservation, real embedding retrieval and backup/restore. See `database-real.log`.
- The local held-out generation suite completed 24 runs. The versioned fixture and sanitized output are in `apps/web/integration/fixtures` and `evaluation-v1.json`.
- Current TypeScript and Prisma schema validation passed, 111 unit tests passed, and ESLint has zero errors with 41 warnings. An npm advisory for protobufjs was addressed with 7.6.6.
- Implementation is committed as 2d60e90 and the verified UI follow-up is df730b8. Full integration, Phase 5 Browser, Phase 6A cloud Compose, and public regression across Edge and Firefox passed. Both npm audits report zero advisories.
- The Phase 8 integration passed the real provider, health failure, healthy workload, tenant isolation, resource sampling, provider failure and recovery checks. A cancellation interaction timed out in the initial Chromium run. The fix was exercised with a new genuine Docker failure, and the full focused browser flow passed.
- Phase 7 Browser, all three performance profiles, firing and resolved alert deliveries, PostgreSQL restart recovery, and deployment with the collector stopped passed. The final authenticated scans of 11 routes found zero violations.
- The candidate model evaluation passed all 24 checks. Docker teardown was verified for all disposable suites. External release gates are recorded in PHASE8_FINAL_VERIFICATION.md.
