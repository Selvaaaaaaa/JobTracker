# JobTracker development progress

## Current scope

Local-first development on Windows. Deploying, provisioning, changing billing and pushing require explicit owner approval. The hosting budget is ₹0. Keep an operational local checkout even when cloud work is paused. Use fictional records for verification.

## Completed milestones

- Preserved the Catalyst implementation and its final status in local branch `codex/project-setup` at `c17b857`. The AWS migration continues on `codex/aws-migration`. The former provider's remote resources are covered by a separate cleanup plan.
- Removed the active Catalyst authentication and SDK packages, function project, client package metadata, deployment workflows and runbook. Kept the approved user interface, validation and business features.
- Added the shared Node 24 API in `backend/src`, the DynamoDB v3 adapter, account cleanup, conditional application writes, atomic history writes and owner-scoped queries. Updated application metrics to use facts carried by each current snapshot.
- Added persistent loopback startup under `local` and `scripts/local-dev.mjs`. The app supports two seeded test accounts, hashed credentials, expiring cookie sessions and fictional account recovery. Docker Compose and a Java launcher share the same adapter but use separate storage directories.
- Prepared Cognito, Lambda, API Gateway, DynamoDB, IAM, CloudWatch and Amplify configuration in `template.yaml`, `infra/hosting.yaml` and `client/src/auth.ts`.

## Verified locally

- Node 24 passed strict type checking, ESLint, Prettier, both production builds, 25 unit and HTTP tests and 36 compiled Lambda denial checks. The signed Cognito-token tests use local signing keys and mocked AWS responses. Neither bundle contained the local auth implementation or test fixtures.
- Three HTTP/DynamoDB Local integrations passed with real local transactions, pagination, cross-account isolation, session expiry, logout, password reset and account erasure. Three Playwright regression scenarios passed. Both real Windows Chrome passes succeeded with two isolated accounts and a synthetic application that survived restarting both servers. The test removed its record after confirmation.
- Both SAM templates passed local lint. Docker Compose configuration and Bash deployment script syntax passed local checks. The Windows Docker Desktop engine was unavailable, so runtime testing used the Java emulator with DynamoDB Local 3.3.2. Both services were verified on loopback. npm reported zero dependency vulnerabilities.
- Relevant files include `compose.yaml`, `local`, `backend`, `client/src/auth.ts`, `tests`, both SAM templates, the verification and future OIDC deployment workflows, README.md, SECURITY.md and the AWS and Catalyst cleanup runbooks. The local workflow uses Java on the current machine. Docker execution, GitHub Actions execution and live AWS behavior remain pending.

## AWS status and cost

An earlier read-only check reported an active AWS Free plan with remaining credits. Refresh plan state, expiry, credits, allowances, usage and pricing before a future deployment. Local operation uses no AWS credentials. Live Cognito, IAM, CORS, quotas and hosted isolation are release gates. No AWS or Catalyst deployment ran during the local phase.

## Exact next steps

1. Start with `npm run dev` on Docker or `npm run dev -- --java` on this Windows checkout. Open `http://127.0.0.1:5174/app/` and use a fictional account from the ignored starter file.
2. The latest commit on `codex/aws-migration` is the local-first checkpoint. Run `git log -1 --oneline` and `git status -sb` before resuming. The parent Catalyst checkpoint is `c17b857` on `codex/project-setup`.
3. Obtain separate approval and recheck current AWS account cost limits before provisioning. Follow the AWS deployment guide and use two invited fictional accounts for live verification before production.
