# Catalyst Development and release checklist

## Before enabling any resources

1. Open the [India console](https://console.catalyst.zoho.in/) in the same account as the CLI. Select JobTracker and Development. Verify the project timezone and environment, then review Settings → Billing → Breakdown and Project Usage Stats, account-wide remaining allowances, pending charges, plan and payment settings. Look for usage by other projects. Do not add a card or change plans.
2. Compare usage to the [current free tier](https://catalyst.zoho.com/free-tier/). Include Development and Production together. The published Data Store allowance is measured in GB-days. Compute uses GB-seconds. Include reads, inserts, updates, deletions, emails, request counts and monitoring. Do not rely on trial credits as a recurring free allowance. If remaining allowances or applicable charges are unclear, stop before provisioning. [Billing guidance](https://docs.catalyst.zoho.com/en/faq/billing/development-environment-billing/).
3. Inspect existing Web Client versions, functions, tables, Gateway rules and authentication. Preserve any existing resources. Enabling Gateway changes how the client and functions can be reached. Confirm there are no service conflicts and never overwrite an existing configuration without review.

## Configure in Development only

Use Cloud Scale → Data Store → Tables. Create the following tables only after the checks above. Keep Catalyst system columns unchanged. All columns below are mandatory except Deletion and Change_Note. Use unique constraints and mark appropriate PII fields. Verify actual sizes and encrypted column support on the account.

| Table                 | Column         | Type           | Additional constraint       |
| --------------------- | -------------- | -------------- | --------------------------- |
| Users_Profile         | Owner_ID       | Var Char 25    | Unique                      |
| Users_Profile         | Username       | Var Char 30    | Unique, canonical lowercase |
| Users_Profile         | Display_Name   | Var Char 150   | Private                     |
| Users_Profile         | Time_Zone      | Var Char 70    | IANA timezone               |
| Users_Profile         | Deletion       | Var Char 12    | Optional pending flag       |
| Application_Revisions | Owner_ID       | Var Char 25    | Verified identity only      |
| Application_Revisions | Application_ID | Var Char 36    | UUID v4                     |
| Application_Revisions | Revision       | Int            | Positive sequence           |
| Application_Revisions | Revision_Key   | Var Char 80    | Unique                      |
| Application_Revisions | Changed_At     | Var Char 24    | ISO UTC instant             |
| Application_Revisions | Kind           | Var Char 10    | save or delete              |
| Application_Revisions | Changes        | Encrypted Text | JSON of validated fields    |
| Application_Revisions | Change_Note    | Encrypted Text | Optional timeline note      |

For each table open Scopes and Permissions. Apply user scope and remove all direct CRUD privileges from App User and inherited custom roles. Test that the server's explicit admin-scoped Datastore can operate while direct calls fail. Do not broaden permissions to resolve a failing adapter.

The first revision stores a complete validated record. Later ones contain only changes. A status change and its note share an insert. A unique application/version key detects contention. Read order is reconstructed by version and checked for gaps. Deletion writes a marker then removes earlier rows, leaving only a non-content marker. Retry the same delete to resume cleanup. Verify this after partial failures. Previous versions can contain older private values until deletion. List and analytics currently replay that user's revisions in 300-row batches, then filter and paginate in memory. Measure execution time and consumption before increasing scope. No cross-table transaction is assumed.

Creation checks for an owner-scoped deletion marker before inserting. Each save checks again after insertion to catch a delayed write racing cleanup. Budget two extra single-row queries per create and one per edit. If the second check sees a marker, cleanup runs again and the write returns a conflict. A failed post-write check can leave an ambiguous result. Reconcile against stored revisions and retry interrupted deletions before considering erasure complete. Verify read consistency and interrupted cleanup on Catalyst with synthetic records.

Under Cloud Scale → Authentication select native hosted login, restrict redirects to this environment's /app/ URL, configure email verification and reset templates, and restrict test enrollment. Assign only the App User role. Keep public signup disabled until the security review. Verify actual login, password setup, recovery and logout. Never copy Production identifiers into Development.

Set the Advanced I/O environment variable JOBTRACKER_ORIGIN to the exact client origin including https and excluding trailing slash or path. Ensure the environment setting is retained on deployment. Missing configuration fails closed. Require authentication on the function and deny open CORS.

Configure Cloud Scale → API Gateway. Enabling Gateway supersedes Security Rules. Keep /app/ assets, theme bootstrap and Catalyst-managed authentication redirects available. For each route below use Catalyst Users Authentication, an explicit method and the target jobtracker_api. Preserve the suffix after /api/v1 when routing to /server/jobtracker_api/. Use a constrained UUID placeholder for the id. Apply general and IP throttling. Verify anonymous and direct function denial. Check that a signed-out client receives a clear authentication response, and inspect the console-generated Gateway rules before deploying automated changes. [Gateway reference](https://docs.catalyst.zoho.com/en/cloud-scale/help/api-gateway/key-concepts/).

| Method             | Path under /api/v1        |
| ------------------ | ------------------------- |
| GET, POST, PATCH   | /profile                  |
| GET, POST          | /applications             |
| POST               | /applications/search      |
| GET, PATCH, DELETE | /applications/:id         |
| PATCH              | /applications/:id/status  |
| GET                | /applications/:id/history |
| GET                | /dashboard                |
| GET, POST          | /analytics                |
| GET                | /export                   |
| POST               | /password-reset           |
| DELETE             | /account                  |

## Deployment

- Check the active project with the official CLI. Build and verify locally. Review the local bundle and protect the function before allowing external use. Deploy only the client and function using catalyst deploy --only functions,client after clearing the above gates. Verify Development URLs, same-origin requests, response headers and two-user tests. Inspect logs for sensitive data. Do not enable paid monitoring.
- Configure the GitHub development environment with required review, main-only deployments, CATALYST_PROJECT_ID and CATALYST_ORG_ID variables, a limited-access CATALYST_CLI_TOKEN environment secret and CATALYST_DEVELOPMENT_READY set to yes only after completing the prerequisites. Use CLI token:generate locally and never paste it into chat. Check India data center selection on the runner before using CI. Revoke tokens when unused.
- Configure the production environment with required owner review and disabled bypass. CATALYST_VERIFIED_SHA must match the commit actually verified in Development. The production workflow checks release readiness only. Freeze Development changes, confirm the diff is still the verified version, obtain separate explicit payment and Production approvals and use Settings → Environments → Deployments → Create Deployment → Development to Production. Confirm the features, compare the diff, promote and verify HTTPS, application URL, production-specific configuration and private access. [Console promotion requirement](https://docs.catalyst.zoho.com/en/faq/general/deploy-to-production-from-cli-or-ci/).

## Operations and recovery

Review Catalyst Logs, Metrics and Billing for availability, authentication failures, 4xx/5xx rates, slow queries, quota drift and storage. Keep logs restricted. Budget cutoffs can lag. Do not infer a guaranteed zero bill. For rollback, restore the last verified compatible code in Development and review the new promotion. Never roll back by deleting tables.

A project export or deployment does not back up records. Before real data use, obtain owner approval for protected bulk exports, document retention, test restores in isolation, verify owner mapping, revision continuity and counts, and establish deletion handling across retained copies. CSV downloads are personal exports, not a database recovery plan. No point-in-time restore guarantee has been established.
