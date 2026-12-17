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

## Deployment prerequisites

1. Obtain explicit approval. Verify account plan, expiry, credits, account-wide usage, Free plan service eligibility, current pricing and the approved commit.
2. Protect GitHub environments with required reviewers. After approval, configure OIDC trust for `repo:<owner>/<repo>:environment:<target>` and audience `sts.amazonaws.com`. Scope deployment and pass-role permissions to the approved stack, CloudFormation execution role and artifact bucket prefix.
3. Provide environment-specific `AWS_OIDC_ROLE_ARN`, `AWS_EXPECTED_ACCOUNT_ID`, `JOBTRACKER_CFN_ROLE`, `JOBTRACKER_ARTIFACT_BUCKET`, `JOBTRACKER_AUTH_PREFIX` and `JOBTRACKER_APPROVED_SHA`. The artifact bucket and execution role are explicit inputs. Choose a region-unique Cognito prefix for each environment.
4. Dispatch **Deploy approved JobTracker commit to AWS** from main. It verifies the commit and account, checks the active Free plan, deploys the Amplify and SAM templates, then publishes the static build. The workflow is prepared locally.
5. Invite two fictional users privately through Cognito administration. Verify mailbox ownership, login, authorization, direct access denial, cross-account isolation, concurrency, deletion, CORS and log redaction. Check the usage delta before allowing real accounts.

For rollback, reapprove and deploy the last compatible build. Review the CloudFormation change set for table or pool replacement. Review retention and cost before enabling backups or exporting cloud data.

## Cost gate

Local operation incurs no AWS usage. Before release, verify the account plan, expiration and remaining credits using the Billing console or the Free Tier API. AWS Free plan protection ends at expiry or when credits run out, whichever comes first. Certain account changes can automatically upgrade the plan. Permanent hosted operation at ₹0 cannot be guaranteed. [AWS plan rules](https://docs.aws.amazon.com/us_en/awsaccountbilling/latest/aboutv2/free-tier-plans.html) · [Eligible services](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)

For a two-user pilot, model 2,000 HTTP requests and less than 1 GB of combined monthly outbound traffic. At 256 MiB and an assumed 250 ms per invocation, Lambda uses about 125 GB-seconds. Count Amplify traffic and storage, logs, invitations and deployment artifacts separately. The template starts with one DynamoDB Standard table at 5 provisioned RCU and 5 WCU per environment. Check account-wide capacity and storage eligibility and measure transaction retries under that configuration.

- [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/) and [Lambda pricing](https://aws.amazon.com/lambda/pricing/)
- [DynamoDB pricing](https://aws.amazon.com/dynamodb/pricing/) and [Cognito pricing](https://aws.amazon.com/cognito/pricing/)
- [Amplify pricing](https://aws.amazon.com/amplify/pricing/), [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/) and [S3 pricing](https://aws.amazon.com/s3/pricing/)

Provisioned capacity, throttling, limited log retention and minimal services control usage. Budgets, alerts and API throttling do not establish a hard spending cap. The offline application remains available for ongoing ₹0 operation.
