# JobTracker development progress

## Scope and checkpoints

Local-first Windows development. The hosting budget is ₹0. Creating AWS resources, billing changes, deploying, pushing and merging require explicit owner approval. Use fictional records for verification.

- Catalyst archive `c17b857` on `codex/project-setup`. The cleanup plan for remote Catalyst resources remains separate.
- Local AWS migration `2546e24` on `codex/aws-migration`. Read-only readiness review `fd25745`.
- Verified release hardening `0118f4e` on `codex/aws-migration`. Application source, AWS templates, deployment safeguards and runbooks are committed locally.

## Release findings addressed locally

| Area                | Implementation and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Durable deletion    | The independent control table stores content-free deletion markers and pending purge jobs. Application reads and writes are fenced before purge. Cleanup uses bounded, retryable delete batches and survives an interrupted request or browser reload. The owner can resume without seeing deleted content. Account erasure locks the owner before database cleanup and identity removal.                                                                                 |
| Session revocation  | The authenticated reset flow and Cognito PostConfirmation trigger advance a monotonic per-user cutoff. API authorization rejects sessions whose signed authentication time is at or before the cutoff, including newly refreshed tokens in an old family. Cognito modification time provides a conservative second check. Logout attempts refresh-token revocation even after the access token expires.                                                                   |
| DynamoDB and CSV    | Cleanups use small, nontransactional deletion batches after the deletion fence commits. Retryable capacity failures use bounded exponential backoff with jitter. Queries shrink throttled pages. Snapshot/history writes retain transaction idempotency and conditional versions. Search projects summary fields and CSV exports use authenticated cursor pages. A 253-record local test checked search totals, CSV completeness and multiple batches of account erasure. |
| Backup and recovery | The workspace restore rehearsal keeps the current control ledger outside the restore. Tests verified that an older candidate cannot expose or recreate deleted records and that offline reconciliation physically purges restored snapshots and events without acknowledging live work. CloudFormation retains the data and identity resources and the release script checks a replacement-protection stack policy. PITR remains an explicit, cost-reviewed option.       |

## Verification

- `npm run verify` passed with all 34 Vitest tests enabled, including five DynamoDB Local integration tests. Lint, formatting, strict TypeScript, client and Lambda builds and 40 compiled API denial checks passed.
- Four Playwright browser regressions passed, including cleanup after reload and assembling a multi-page CSV. Two Windows Chrome passes verified fictional-account isolation and persistence across a full app and emulator restart. The synthetic record was removed after verification.
- Both SAM templates passed local lint. Docker Compose configuration and Bash deployment script syntax passed. The Windows app and DynamoDB Local 3.3.2 ran on loopback using Java. The dependency audit reported zero known vulnerabilities.
- Cognito trigger timing, provider timestamp behavior, hosted recovery and logout, AWS IAM, DynamoDB provisioned throughput, native PITR, restore cutover and GitHub Actions still require live Development verification. No AWS resource changes were made.

## Git release verification

The AWS migration and release hardening are the contents of the public repository release from `codex/aws-migration` to `main`. AWS deployment is a separate operation. The Verify workflow runs on pushes to `main`; the deploy workflow is manual.

- Reran the 34 unit and HTTP tests, including five DynamoDB integration tests, using a fresh loopback emulator. An initial run against an older long-running emulator timed out. Isolating the fixture and setting bounded request and suite timeouts made the release run repeatable. Four Playwright cases, the production builds, bundle safety and API denial checks passed.
- Expanded ignore rules for generated starter credentials and database files outside their normal directory. Gitleaks and an independent Git-object audit found no secrets or private artifacts in the migration history. The only Catalyst references in the release tree describe its history, ignore its private config or document the separate cleanup plan.
- Both SAM templates, Compose configuration and both workflows passed local validation. npm reported zero known dependency advisories.
- Added a Git line-ending rule after a fresh Windows checkout converted source files to CRLF and failed Prettier. The rule keeps clean checkouts consistent with the formatter.
- GitHub's live verification result is tied to the release commit in [Actions](https://github.com/Selvaaaaaaa/JobTracker/actions).

## Budget, expiry and next steps

1. Keep using `npm run dev` with Docker or `npm run dev -- --java` on this Windows checkout. The local app is available at `http://127.0.0.1:5174/app/`.
2. Before requesting Development deployment approval, refresh Free Plan eligibility, credit balance, expiration and shared usage. The updated two-table estimate is about US$8.32/month at gross service rates before allowances or credits. The expected bill is ₹0 only while the account stays eligible with enough credits. [AWS cost model and Development checks](docs/aws.md)
3. After explicit approval, set up scoped deployment inputs, review change sets and validate one Mumbai Development pilot with two invited fictional accounts. Require separate approval before Production, paid backups, or restore staging that can incur charges.
4. The Free Plan expiry date is January 25, 2027. If a pilot exists, aim to finish the approved export and shutdown by January 22 and use January 23–24 to verify missing or retained resources. Bring those steps forward if credits approach exhaustion. [Recovery, export and cleanup plan](docs/recovery-and-expiry.md)
