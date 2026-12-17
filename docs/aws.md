# AWS architecture and deployment

The cloud configuration targets Mumbai in `ap-south-1`. Amplify serves the Vite build at `/app/`. Cognito Lite supplies hosted email/password authentication and authorization code with PKCE. API Gateway and the Node.js 24 Lambda each validate the Cognito token. Lambda checks current user status before reading their DynamoDB partition. CloudWatch retains restricted logs for seven days. Development and Production have separate stacks, pools, tables and HTTPS origins. [Lambda runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)

## Database access

| Access pattern           | Storage                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| Profile and account lock | `USER#<sub>` partition with `PROFILE` sort key                         |
| Applications             | `APP#<uuid>` entries in the owner partition                            |
| Status history           | `EVENT#<uuid>#<version>`, queried through the current snapshot version |
| Unique username          | A conditional claim in a separate `NAME#<username>` partition          |
| Logout                   | An expiring `SESSION#<family>` marker                                  |

Normal reads use keys and paginated queries. The API sorts, filters and paginates within one owner's applications. Snapshots retain milestone flags for analytics. Conditional transactions protect edits and username claims. Deletion and account locks allow safe cleanup retries. Retained tables and pools require intentional cleanup after stack deletion.

## Deployment plan

1. **Close the release findings.** Add resumable application-history cleanup and regression coverage for interrupted deletes. Test and enforce application session revocation after Cognito reset and logout. Tune cleanup batches for sustained write capacity. Decide the recovery objectives and rehearse restore, including handling records deleted after a restore point. See [the readiness review](../DEVELOPMENT_PROGRESS.md).
2. **Approve Development scope.** Record the reviewed commit, Mumbai target, test participants, plan expiry and estimated usage. Recheck account plan, remaining credits, shared allowances and current prices. The workflow expects an active Free plan. Keep the first deployment to one Development stack pair and synthetic records.
3. **Set up deployment access after approval.** Protect GitHub environments with required reviewers. Configure OIDC trust for `repo:<owner>/<repo>:environment:<target>` and audience `sts.amazonaws.com`. Scope deployment and pass-role permissions to the designated stacks, CloudFormation execution role and private artifact prefix. Reuse an approved private artifact bucket when available. Record artifact retention and lifecycle. The read-only review found no GitHub Actions OIDC provider in the AWS account.
4. **Supply environment-specific inputs.** Set `AWS_OIDC_ROLE_ARN`, `AWS_EXPECTED_ACCOUNT_ID`, `JOBTRACKER_CFN_ROLE`, `JOBTRACKER_ARTIFACT_BUCKET`, `JOBTRACKER_AUTH_PREFIX` and `JOBTRACKER_APPROVED_SHA`. Use a unique Cognito prefix per environment and store account-specific values in approved environment settings. AWS role assumption uses temporary credentials.
5. **Review and deploy to Development.** Inspect CloudFormation change sets for replacement, IAM, storage and cost effects before execution. The checked-in script executes changes after environment approval. Add a review step or use separate change-set creation and execution before using it on an environment with real data. The order is Amplify hosting, the API stack using the exact HTTPS frontend origin, then the static ZIP. Dispatch **Deploy approved JobTracker commit to AWS** only after the GitHub push and merge are separately authorized.
6. **Verify the AWS pilot.** Use two invited fictional Cognito accounts. Check email verification and recovery, callback and logout URLs, PKCE, token expiry and revocation, strict CORS, anonymous and cross-account denial, data isolation, competing edits and resumed erasure. Confirm there is no public Lambda function URL. Inspect build contents, log redaction, CloudWatch errors and latency, DynamoDB throttling and consumed capacity, and the cost and credit delta. Test representative larger workspaces for queries, history and CSV response size.
7. **Decide on Production separately.** Review the Development evidence, tested restoration, database limits, account eligibility and updated costs. Use distinct Production stacks and roles after explicit approval. Exclude real data until recovery and deletion have been verified. Cognito's default email quota allows 50 messages per day per account. Check onboarding and recovery demand before changing the email setup. [Cognito quotas](https://docs.aws.amazon.com/cognito/latest/developerguide/quotas.html)

For code rollback, deploy the last approved compatible artifacts after checking the change set. A retained table is not a backup. A point-in-time restore creates a new table and requires a controlled cutover, permissions review, cost approval and reconciliation of erasures. [DynamoDB restore behavior](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/pointintimerecovery_restores.html)

## Cost gate

Local operation incurs no AWS usage. Before release, verify the account plan, expiration and remaining credits using the Billing console or the Free Tier API. AWS Free plan protection ends at expiry or when credits run out, whichever comes first. Certain account changes can automatically upgrade the plan. Permanent hosted operation at ₹0 cannot be guaranteed. [AWS plan rules](https://docs.aws.amazon.com/us_en/awsaccountbilling/latest/aboutv2/free-tier-plans.html) · [Eligible services](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)

The read-only review confirmed an active Free plan and positive credits. For one Development environment, model two active users, 2,000 API requests, 125 GB-seconds of Lambda compute, 730 hours of provisioned DynamoDB capacity, 0.5 GB of Amplify traffic, 0.05 GB each of hosted and artifact storage, and 0.02 GB of log ingestion. The figures below use public Mumbai list prices before allowances or credits.

| Component                                                                 |      Gross monthly estimate |
| ------------------------------------------------------------------------- | --------------------------: |
| DynamoDB Standard with 5 read units, 5 write units and 0.01 GB of storage |                    US$3.244 |
| API Gateway HTTP requests                                                 |                    US$0.002 |
| ARM Lambda requests and compute                                           |                    US$0.002 |
| Static Amplify hosting and delivery                                       |                    US$0.076 |
| CloudWatch Logs ingestion and retained logs                               |                    US$0.014 |
| S3 artifact storage and a small request allowance                         |                    US$0.002 |
| Cognito Lite at two monthly active users                                  |                    US$0.011 |
| **Total before allowances and credits**                                   | **About US$3.35 per month** |

This model excludes tax, separately metered API internet transfer, paid backups, custom domains, SES, and extra environments. DynamoDB's published free provisioned allowance is 25 read units and 25 write units for eligible Standard tables, with 25 GB of storage. The existing Mumbai table is on demand and consumes no provisioned units. Check account-wide usage elsewhere. Lambda, CloudWatch and Cognito have their own shared allowances. With those allowances available, the model is about US$0.08 per month before credits, plus any applicable transfer. The expected bill during eligible Free plan use is ₹0. Recalculate from measured usage after the pilot. [AWS Price List](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/price-changes.html)

- [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/) and [Lambda pricing](https://aws.amazon.com/lambda/pricing/)
- [DynamoDB pricing](https://aws.amazon.com/dynamodb/pricing/) and [Cognito pricing](https://aws.amazon.com/cognito/pricing/)
- [Amplify pricing](https://aws.amazon.com/amplify/pricing/), [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/) and [S3 pricing](https://aws.amazon.com/s3/pricing/)

Provisioned capacity, throttling, limited log retention and minimal services control usage. Budgets, alerts and API throttling do not establish a hard spending cap. The offline application remains available for ongoing ₹0 operation.
