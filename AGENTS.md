# JobTracker engineering guide

Read DEVELOPMENT_PROGRESS.md before resuming. Update it after every major milestone and before pausing. Record completed work, current status, pending work, changed files, checks and failures, Catalyst state, Git state and exact next steps. Keep it public-safe. Never include credentials, tokens, account identifiers or private user data.

## Scope and approvals

- Keep the existing public repository and origin. Use short-lived codex/ branches, conventional commits and reviewed changes to main. Never discard local user work. Push or merge only within explicit scope.
- Target ₹0. Before enabling Development services, verify current account-wide allowances and check existing resources for conflicts. No billing, payments, potentially chargeable operations, permanent data removal or Production promotion without the owner's required approval.
- Use Catalyst in India and the existing JobTracker project. Verify account, project and environment before each remote operation. Never commit .catalystrc, credentials, private records or exports.
- The approved single-write revision design is for Development testing. Measure reads, replay latency, retention of previous edits and storage before deciding on Production.

## Architecture

- Node 24, strict TypeScript, modular Catalyst SDK, Web Client Hosting at /app/, API Gateway, Advanced I/O and Data Store. Use the official CLI to link a checkout. Never replace the provider without approval.
- Vite builds client/dist. Only that directory is for hosting. tests/preview.ts simulates login and storage on loopback. Never deploy the test server, its cookies or its authentication adapter.
- Use the approved Inter and indigo design, responsive navigation, semantic theme variables and accessible status labels. Persist only theme preferences. Respect reduced motion. No external logo lookups.
- Catalyst manages credentials, verification and recovery. The unique profile username is separate. Require a confirmed app user, exact HTTPS origin for mutations, scoped caches and server-side ownership on every private route. Never expose privileged SDKs to the browser.
- Use strict validation, server-assigned ownership, unique revision keys and immutable status events. Do not interpolate untrusted search strings in ZCQL. Avoid logging private content. Keep deletion disabled until recent identity verification and retry-safe erasure are proven.
- See docs/catalyst.md for schema, release gates, cost and operational checks.

## Verification

Run npm ci at the root and npm ci --prefix functions/jobtracker_api. Use npm run verify, npm run e2e and npm audit --audit-level=high in both package roots. Run npm exec -- prettier --write . on a clean working tree for formatting. Verify git status, git diff --check and staged contents before committing.

Distinguish local mocks from deployed results. Rerun every isolation scenario with two independent Catalyst accounts before considering Production. Document deviations and blockers. Never claim deployment from workflow configuration alone.
