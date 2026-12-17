# JobTracker

A private job and internship tracker with a React and Tailwind interface, a TypeScript API and persistent DynamoDB storage. It runs on Windows locally with two fictional accounts. Future AWS deployment uses the same application and database logic.

## Start locally

Install Node.js 24 from `.nvmrc`, npm and Docker Desktop with the Compose plugin. From the repository root:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [JobTracker](http://127.0.0.1:5174/app/). On first startup, the app writes randomly generated starter passwords to the ignored `.local-data/starter-accounts.json`. The fictional emails are `alex@example.test` and `sam@example.test`. Each account has its own profile and sample application. The starter file contains the original passwords. A password reset changes the account's current password. Keep this directory private and use fictional data.

After the initial dependency and image downloads, the local app can run offline with the saved image. Ports 5174 and 8765 bind to loopback. Data lives in the Compose named volume. Sign in again after restarting the app.

### Windows without Docker

Install a Java 17+ JDK. Download the official DynamoDB Local ZIP and SHA-256 file, verify the archive checksum and extract it to `.tools/dynamodb-local`. Set `JOBTRACKER_DYNAMODB_JAR_DIR` if you extract it elsewhere. The Java launcher was verified with JDK 25 and DynamoDB Local 3.3.2. The launcher binds the emulator to loopback and stops if it cannot verify the connector layout. [AWS DynamoDB Local installation](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html)

```powershell
npm.cmd run dev -- --java
```

This mode stores its separate database under `.local-data/dynamodb`. If the checkout already has its Node 24 tools, you can prepend `.tools/node_modules/node-win-x64/bin` and `.tools/node_modules/.bin` to PATH for the current shell.

### Storage, sessions and recovery

- Use **Reset password** in Settings and read the verification code from `.local-data/<email>.reset.json`. The local mailbox simulates email delivery. The code is short-lived and can be used once.
- **Delete account** removes the selected fictional identity's profile, applications and history. Sign in within five minutes of the request. If cleanup is interrupted, sign in and use **Resume deletion**. A deleted demo account stays deleted through restarts. Application deletion hides the record immediately. If its history purge is still pending, **Resume deletion cleanup** appears in the workspace.
- Stop the app with Ctrl+C. `docker compose down` stops Docker resources while preserving the volume. If you intentionally want to reset **all local data**, close the app and run `docker compose down --volumes` for Docker, or rename `.local-data/dynamodb` for Java. Start again to seed an empty database. Preserve the database or export first if you need the records.
- If startup reports a blocked port, close the old app or emulator on 5174 or 8765. If Docker is unavailable, start Docker Desktop or use the Java instructions above. Use the exact 127.0.0.1 URL so the origin and cookies agree.

## Verification

- `npm run verify` runs lint, formatting, Vitest, TypeScript, both production builds and the compiled API rejection matrix.
- `npm run e2e` runs browser regressions against the isolated fixture server on port 5175. The persistent app can keep running on port 5174.
- With DynamoDB Local on port 8765, set `$env:JOBTRACKER_TEST_DYNAMODB='1'` and run `npm exec -- vitest run tests/local.integration.test.ts`. Set `JOBTRACKER_TEST_DYNAMODB_PORT` to use a separate loopback emulator. The tests create and remove their own synthetic tables.
- To check browser persistence on the running local app, run `npm exec -- playwright test --config playwright.local.config.ts`. Restart the app and database, set `$env:JOBTRACKER_PERSISTENCE_PHASE='after'` and rerun the same command. The second pass verifies and removes its synthetic record.
- `npm run validate:infra` lints both SAM templates. `npm audit --audit-level=high` checks the locked dependencies.

GitHub runs the Verify workflow on pushes to `main` and pull requests. The AWS deployment workflow requires manual dispatch and separate approval. See [GitHub Actions](https://github.com/Selvaaaaaaa/JobTracker/actions) for the result on each commit. Live AWS Development verification remains a separate release step.

## Code map

- `client/src` contains the existing dashboard, tracker, analytics, forms, settings and themes.
- `shared` contains schemas, metrics and types.
- `backend/src` contains the shared HTTP and domain code, DynamoDB adapter and AWS Lambda and Cognito entry points.
- `local` contains the local auth and bootstrapping code. `tests` contains separate development fixtures and verification.
- `template.yaml` and `infra/hosting.yaml` describe the future AWS API and static frontend.

See [AWS deployment and cost review](docs/aws.md), [recovery and Free Plan exit](docs/recovery-and-expiry.md), [security](SECURITY.md) and [development progress](DEVELOPMENT_PROGRESS.md).
