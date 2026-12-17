# JobTracker engineering guide

Read DEVELOPMENT_PROGRESS.md before resuming. Update it after each major milestone with verification results, changed files, blockers, Git state and exact next steps. Exclude credentials, account identifiers and private records.

## Scope

- Use the existing public repository. Keep your work on a `codex/` branch and make verified conventional commits. Push only with explicit approval.
- Local development is independent of AWS and Catalyst. Resource creation, deployment, billing changes and paid operations require explicit approval. Target ₹0. Use fictional records in local and cloud tests.
- The former provider's implementation is recoverable at `c17b857` on `codex/project-setup`. Remote cleanup requires separate approval.

## Architecture

- Use Node 24, strict TypeScript, the shared HTTP/domain API and the official AWS SDK v3. Use DynamoDB Local for persistent development and Cognito, DynamoDB, Lambda and Amplify for the future AWS stack.
- Use only verified identities for table partition keys. Keep application versions and status events atomic, make deletions retryable and keep passwords and request bodies out of logs.
- The app uses Inter, indigo, existing responsive navigation and accessible components. Preserve theme choices and clear cached private data on session changes.
- Keep local login, credentials and fixtures out of both deployment bundles. Run `npm run verify`, `npm run e2e`, the opt-in DynamoDB tests, the local restart test when storage changes, the npm audit and SAM validation. Distinguish local verification from a live AWS result.
