# JobTracker development progress

## Resume here

Development only, 2026-12-17. Paused at the ₹0 requirement. The owner approved Development Gateway activation only if the restricted Free Tier prevents paid overages. Stop when zero cost cannot be confirmed. No billing, upgrade, charges, GitHub push or Production deployment. Keep the existing checkout and cloud project. Read AGENTS.md, docs/catalyst.md and SECURITY.md. Refresh this file after each milestone. Use synthetic records only.

## Completed milestones and modified files

- Phases 0 and 1 approved. Email and password with a separate unique username, responsive Inter and indigo UI, system, light and dark themes. The single-write revision approach is approved for Development testing only.
- Local tooling and Catalyst configuration in 1b07bee. See catalyst.json, package manifests, TypeScript, Vite and lint configuration.
- Owner-scoped API and history in 843e32c under functions/jobtracker_api and shared. Responsive tracker, dashboard, analytics and settings in 7f41a11 under client.
- Tests and gated workflows in d5e7f13 under tests and .github/workflows. Operating instructions in 5b0f808 under docs/catalyst.md, README.md, SECURITY.md and AGENTS.md.
- Development preflight and progress tracking. Changed AGENTS.md and DEVELOPMENT_PROGRESS.md. CLI authentication and live project listing succeeded. Chrome and CLI matched JobTracker Development in India. The December console showed Free Tier restricted to free limits and a zero forecast. Reports had no usage data and can lag 30 minutes. Recheck before additional use.
- Phase 3 database setup in Development. Created Users_Profile (five custom fields) and Application_Revisions (eight) per docs/catalyst.md. Verified both profile unique keys, the unique revision key and both encrypted text types in Schema View. Corrected the Owner_ID privacy flag after checking the saved result. Both tables defaulted to global Select for App User. Disabled that grant and confirmed User scope with no direct CRUD grants after reload. No rows inserted.

- Phase 3 authentication. Enabled native Hosted Authentication in JobTracker Development, with public signup off and no external domains added. The console showed the login URL and no application users. No invitations sent. Updated client/src/main.tsx for invitation-only sign-in and a sign-in option on HTTP 403. Added regression coverage in tests/workspace.spec.ts and tests/build-check.mjs.

- Phase 4 and 6 follow-up. A new interruption test reproduced private content being accepted again under a deleted application's freed key. Added scoped deletion checks before creation and after saves, with cleanup on a late insert. Changed functions/jobtracker_api/src/index.ts, functions/jobtracker_api/src/store.ts, tests/memory.ts, tests/api.test.ts and docs/catalyst.md. Budget two additional single-row lookups per creation and one per edit.

## Verification and blockers

- Node 24 passed npm run verify including 24 tests, lint, types, formatting and 51 compiled-handler denial checks across 17 method/path combinations. All three Playwright scenarios passed locally, including invitation-only sign-in on HTTP 401 and 403. Both npm audits reported zero vulnerabilities. Vite warns about future native config loading in the local test harness. The current loader works. GitHub workflows have not been exercised.
- Confirm the new marker query, read-after-write consistency and retries after a failed post-write check on Catalyst. The local recovery test uses an in-memory database and cannot prove provider behavior.
- Real identity, direct-access denial, isolation, quota use and revision replay performance remain unverified. Live account deletion stays blocked until recent identity verification and safe erasure are proven. Never deploy the local preview.

## Current Catalyst and Git state

- Development database and hosted login configured. No deployed Web Client or Functions. Read-only CLI checks confirmed authentication, active JobTracker and disabled API Gateway. After the earlier automatic review block the owner gave conditional approval. No activation was attempted during this recheck.
- The console showed restricted Free Tier and a zero December forecast. Breakdown reported no data. Zoho Store offered a separate pay-as-you-go selection. No plan was selected. The [free-tier documentation](https://docs.catalyst.zoho.com/en/deployment-and-billing/billing/free-tier/) describes billable excess usage under pay-as-you-go. It does not specify how this restricted account handles excess requests before subscription. An enforced zero-cost cutoff could not be confirmed.
- No cloud changes or live application tests in this check. Authentication rules, all API permissions, unauthorized requests and two-account isolation remain unverified in Development. Prior local test results above are unchanged.
- Local branch codex/project-setup, application checkpoint 25f94ef. Only DEVELOPMENT_PROGRESS.md changed for the billing recheck. No push or merge. Run git status -sb and git log -5 --oneline to confirm the latest checkpoint.

## Pending work in order

1. Use Node 24. If necessary prepend .tools/node_modules/node-win-x64/bin and .tools/node_modules/.bin to PATH in this checkout. Run catalyst whoami and catalyst project:list. Verify JobTracker Development, the current Free Tier restrictions and usage. Do not reinitialize.
2. Obtain authoritative confirmation that the restricted account refuses excess usage without accruing charges across Gateway, Functions, hosting, authentication, mail and Data Store. Do not test by exhausting quotas. The existing conditional approval applies only after this is confirmed.
3. Preserve both tables and hosted login. Verify quotas and absence of conflicting resources. Enable Gateway only in Development. Use the origin of the console's Hosted Login URL for JOBTRACKER_ORIGIN, excluding the path. Review email redirects, protected routes and throttling per docs/catalyst.md.
4. Run npm run verify and npm run e2e. Review the bundles, deploy only approved Development components within free allowances and test the documented matrix with two independent synthetic App User accounts. Include anonymous and direct function requests, direct table access, cross-account reads and mutations, session expiry and exports. Record results here before any further release decisions.
