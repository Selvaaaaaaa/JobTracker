# AWS architecture and deployment

Amplify serves the Vite build at `/app/` in Mumbai. Cognito Lite supplies hosted email and password authentication with OAuth authorization code and PKCE. API Gateway and the Node.js 24 Lambda each validate the Cognito token. Lambda checks live Cognito state and the independent control ledger before accessing DynamoDB. CloudWatch retains logs for seven days. Development and Production have separate stacks, user pools, tables and HTTPS origins. [Lambda runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)

## Database and session controls

| Access pattern                        | Storage                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------ |
| Profile, application data and history | Keyed items in a `USER#<sub>` partition in the workspace table           |
| Unique usernames                      | Conditional name claims in the workspace table                           |
| Application or account erasure        | Permanent markers and retryable purge jobs in the separate control table |
| Logout                                | An expiring token-family marker in the control table                     |
| Password reset                        | A monotonic cutoff per owner in the control table                        |

Normal reads use bounded DynamoDB pages. List reads project the fields needed for summaries, search and analytics. Projection reduces transferred bytes. DynamoDB still bills according to the source item size. Exact search and sort visit all relevant summaries. The browser assembles CSV from authenticated pages. Concurrent edits can change later pages in a normal export. Freeze writes to create a recoverable backup. [Recovery and Free Plan exit](recovery-and-expiry.md)

## Deployment plan

1. Review the verified local checkpoint and the recovery objectives. Check pricing for the pilot, paid backups, artifacts and any live tests before approval.
2. Obtain explicit Development approval for one Mumbai environment with fictional data. Recheck plan eligibility, credits, expiry and shared usage. Configure protected GitHub environments and OIDC trust for `repo:<owner>/<repo>:environment:<target>` and audience `sts.amazonaws.com`. Scope the execution role and artifact permissions to the approved stacks and private bucket prefix.
3. Supply `AWS_OIDC_ROLE_ARN`, `AWS_EXPECTED_ACCOUNT_ID`, `JOBTRACKER_CFN_ROLE`, `JOBTRACKER_ARTIFACT_BUCKET`, `JOBTRACKER_AUTH_PREFIX` and `JOBTRACKER_APPROVED_SHA` for the approved commit and environment. The existing deployment script expects that authorization and temporary OIDC credentials.
4. Review change sets for replacements, IAM and data effects before execution. The stack policy blocks update-driven replacements and deletions of the tables and user pool. Obtain separate authorization to push or merge into main before using the checked-in workflow. The order is Amplify hosting, SAM using the exact Amplify origin, then the static upload. Update retained resources only after an explicit review.
5. Run the Development verification below. Obtain a separate Production decision after live results, an updated cost estimate and a verified recovery exercise.

## Development verification after approval

| Area                 | Exercise and pass criterion                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and reset   | Invite and verify two synthetic Cognito users through the exact Amplify origin. For the same user, hold two independent browser sessions. Repeat once with a Settings password reset and once through hosted recovery. After the cutoff, both old sessions must get 401, including after token refresh. Fresh authentication after the cutoff must work. Confirm Cognito provides stable `auth_time` during refresh and meaningful `UserLastModifiedDate` in `AdminGetUser`. |
| Reset trigger faults | Verify invocation for Cognito's `PostConfirmation_ConfirmForgotPassword` and monotonic cutoff storage. In an approved isolated fault test, verify an unavailable ledger blocks protected responses. If the trigger reports failure after a password change, verify Cognito's modification time detects that change. Treat inconsistent provider behavior as a release blocker. Do not retain passwords, JWTs or email addresses in test logs.                                |
| Access boundaries    | Test anonymous and cross-account API access, incorrect origin and CORS, wrong-client and expired tokens, stale workspace fingerprints, and export cursors from another account. Check revocation of the refresh token if the access token already expired. Confirm the Lambda has no public function URL and that invocation is scoped to the intended Cognito pool or API.                                                                                                  |
| Cleanup              | Interrupt application and account deletion under capacity pressure. Verify hiding happens before purge and survives reload, cross-account reads remain denied, and a retry removes the remaining private data. Check conflicting edits, repeated deletes and authenticated recovery. The Cognito identity is removed after account cleanup.                                                                                                                                  |
| Capacity and exports | Exercise 250+ synthetic records, long Unicode notes, search, cross-page CSV, simultaneous edits and concurrent deletes. Record cold and warm latency, errors, consumed capacity, throttling and actual export counts. Reapprove cost before increasing capacity or enabling extra monitoring.                                                                                                                                                                                |
| Restore              | Reconcile a private stale workspace candidate using the authoritative control ledger. Verify deleted records and retired accounts are denied before and after reconciliation and inspect that stale private rows are physically removed. Check the pre-cutover manifest, installed stack policy and rollback steps.                                                                                                                                                          |
| Cost and closeout    | Compare credit and usage readings before and after the pilot. Verify seven-day logs and review artifact versions and retention. Schedule [the expiry export and cleanup](recovery-and-expiry.md) ahead of January 25, 2027.                                                                                                                                                                                                                                                  |

For rollback, review the change set and deploy the last approved compatible artifacts. Restore a workspace only against the live authoritative control ledger and reconcile before exposure. [DynamoDB restore behavior](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/pointintimerecovery_restores.html)

## Cost gate

Local operation uses no AWS resources. Recheck the account plan, expiration and credits before a future pilot. AWS Free Plan protection ends at expiry or when credits run out, whichever occurs first. Certain account changes can automatically move it to Paid. Permanent hosted operation at ₹0 cannot be guaranteed. [AWS Free Plan rules](https://docs.aws.amazon.com/us_en/awsaccountbilling/latest/aboutv2/free-tier-plans.html)

This estimate is for one Development environment with two users, 2,000 HTTP requests, 125 GB-seconds of Lambda compute, 0.5 GB of Amplify traffic and a small log and artifact footprint. It uses public Mumbai list rates before discounts or free allowances.

| Component                                                                           | Gross monthly estimate |
| ----------------------------------------------------------------------------------- | ---------------------: |
| DynamoDB Standard, 16 RCU and 12 WCU across the two tables, plus 0.01 GB of storage |                US$8.21 |
| API Gateway and ARM Lambda                                                          |               US$0.004 |
| Static Amplify hosting                                                              |               US$0.076 |
| CloudWatch Logs, S3 artifacts and two Cognito users                                 |               US$0.026 |
| **Total before allowances and credits**                                             |      **About US$8.32** |

The workspace table starts with 8 RCU and 8 WCU. The control table starts with 8 RCU and 4 WCU. Eligible Standard tables share DynamoDB's 25 RCU, 25 WCU and 25 GB allowances. Two environments at these defaults total 32 RCU and 24 WCU before other usage. Budget for only one Development environment in the Free Plan pilot. If shared allowances cover DynamoDB, Lambda, logs and Cognito, the residual model is about US$0.08 before credits. The model excludes tax, separate API transfer, PITR, restore staging, SES and extra environments. AWS Budget alerts and API throttling do not enforce a spending cap. [AWS Price List](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/price-changes.html) · [DynamoDB pricing](https://aws.amazon.com/dynamodb/pricing/)
