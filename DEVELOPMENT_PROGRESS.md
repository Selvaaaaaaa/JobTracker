# JobTracker development progress

## Current scope

Local-first development on Windows. Deploying, provisioning, changing billing and pushing require explicit owner approval. The hosting budget is ₹0. Keep an operational local checkout even when cloud work is paused. Use fictional records for verification.

## Completed milestones

- Preserved the Catalyst implementation on `codex/project-setup` at `c17b857`. The local-first migration checkpoint is `2546e24` on `codex/aws-migration`.
- Removed the Catalyst SDK, authentication, database, hosting, gateway and deploy configuration from the active application. Preserved the existing tracker, analytics, profiles, settings, themes and responsive UI.
- Added the shared Node 24 API, persistent DynamoDB Local, two isolated test accounts, AWS adapters, SAM and Amplify templates, and future OIDC deployment workflows. Earlier Windows Chrome tests verified that a synthetic record survived a full app and DynamoDB restart.

## Production-readiness review

The local application is verified. Keep Production gated until the findings below are resolved and AWS Development passes live verification. This review changes the progress log and AWS runbook.

| Area                            | Current finding                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Application deletion            | The API hides an application before purging its event rows. After failed cleanup and a reload, the user sees a 404 and loses the UI path to retry. Make purge completion durable or give the owner a retry path that keeps the deleted content hidden.                                                                                                                                     |
| Session recovery and revocation | The hosted password-reset path records no application-level cutoff for older token families. Lambda checks JWT validity, the family-specific logout marker, and current Cognito user state. Test existing sessions after an actual Cognito reset and enforce reset-driven application revocation. Browser logout also skips refresh-token revocation when there is no usable access token. |
| DynamoDB throughput             | The table starts at 5 WCU. History and account cleanup attempt up to 16 transactional deletes at once. Even 16 small items require 32 write units. Use smaller retryable work units with backoff or prove enough headroom within approved capacity. Local DynamoDB does not establish provisioned-throughput behavior.                                                                     |
| Query and bundle costs          | Search, dashboard, analytics and CSV read all matching owner snapshots before building the response. History can read all events for a record. The entry bundle is about 442 kB minified and 140 kB gzip. Charts are lazy-loaded at about 414 kB minified and 117 kB gzip. Measure larger-workspace reads, response size and cold and warm latency before wider access.                    |
| Recovery and deployment         | The templates retain pools and tables. The repository has no configured point-in-time recovery or tested restore procedure. Before real data, agree on recovery and retention and demonstrate deleted data handling during restore. Review CloudFormation replacements before running the deployment script on an environment with real records.                                           |

- Rechecked 25 unit and HTTP tests, 36 compiled Lambda denial checks, 3 DynamoDB Local integration tests, and 3 browser cases. The normal browser runner found the local app occupying its port. The same browser cases passed on a separate loopback port. TypeScript, ESLint, Prettier, both production builds, both SAM template lints and Compose configuration passed. npm reported zero known vulnerabilities.
- Reviewed tracked sources, configured entry points, install and lockfile. No active Catalyst SDK, endpoint or deployment connection appeared in JobTracker. The production bundles contained no Catalyst or Zoho endpoints. The running local app requested only the loopback origin during a Chrome sign-in, navigation and sign-out check. Remaining references belong to migration history, the remote cleanup plan and an ignore rule. The former functions directory is empty. Local auth and test auth are intentional Vite aliases. The bundle check excludes them from release output.
- Emulator tests verified owner scope, conditional updates, atomic snapshot and history consistency, authenticated password reset and deletion. GitHub Actions execution, Docker engine execution and live Cognito, IAM, CORS, quotas and hosted account isolation remain unverified.

## AWS status and cost

Read-only checks confirmed an active Free plan with credits remaining and no active JobTracker CloudFormation stacks in Mumbai. The existing Mumbai DynamoDB table is on demand and empty. The AWS account has no GitHub Actions OIDC provider and no roles matching the JobTracker name. The Free Tier API reports tracked offers and leaves some proposed services unlisted. It showed 20 Lambda requests and 0.68625 GB-seconds used, with minimal CloudWatch Logs usage.

The modeled two-account Development pilot is about US$3.35 per month at gross service rates before allowances and credits, excluding tax and separate API internet transfer. The expected bill is ₹0 while the account stays on the eligible Free plan with sufficient credits. Recheck plan expiry, credit balance, usage and pricing immediately before deployment approval. Permanent ₹0 hosting remains unverified. [Cost model and deployment stages](docs/aws.md)

## Exact next steps

1. Use `npm run dev` with Docker or `npm run dev -- --java` on this Windows checkout. Keep the local environment available for ongoing use and repeatable tests.
2. Address the deletion and session-recovery findings and add regressions. Review backup and restore options and the DynamoDB capacity model. Application code remains at the verified implementation checkpoint `2546e24`.
3. Obtain separate approval for a reviewed commit and the Development-only scope. Recheck AWS eligibility, set up scoped deployment inputs, review change sets, and validate two invited fictional accounts in Mumbai.
4. Obtain a separate Production decision after live verification, the recovery exercise and an updated cost estimate.
