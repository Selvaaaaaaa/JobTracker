# Security

Report an issue privately to the repository owner. Exclude tokens, private records, cookies and screenshots containing user information from public issues.

## Boundary

Only Catalyst Authentication handles passwords. The Advanced I/O entry point requests user scope first, checks active and confirmed status and the App User role, then scopes a request-specific database adapter to that verified ID. The workspace fingerprint detects account switches. It grants no authority. Never add a shared admin credential to a client, authorize by username, or enable direct App User table access.

API calls require a custom header. Writes require the exact configured HTTPS origin, and JSON endpoints reject other content types. Keep cross-origin access disabled. Inspect actual gateway headers and test the direct function route before launch. Error handling must not include raw exceptions, URLs with private search terms, bodies, notes, tokens or recruiter information. A CSV export leaves the managed workspace and must be handled as private.

## Release gates

- Confirm that App Users cannot read or write either table directly, including through ZCQL. Test ordinary users, unconfirmed users, anonymous calls, stale sessions and account switching.
- Repeat tests/api.test.ts and tests/workspace.spec.ts against a controlled Development deployment with independent test logins. Check each record, change, history, analytics, dashboard, export, profile, mass assignment, malicious parameters, direct route and cached screen. Verify access restrictions on failed requests and every page of results.
- Prove encrypted column round trips, duplicate revision rejection, simultaneous writes, partial deletion recovery, throttling, quota exhaustion behavior, session revocation and log redaction. Verify a current clean dependency scan.
- Account deletion currently fails closed on Catalyst. Only tests/memory.ts supplies simulated recent verification. Do not enable a destructive adapter until there is provider-backed step-up proof, write exclusion during erasure and a recoverable cleanup process covering identity, database, backups and retry failures. A typed email alone is insufficient.
- Review provisional privacy and terms text with the owner before collecting real data. Validate retention, deletion and restore procedures.

## Incident response

Restrict affected routes, revoke compromised tokens, stop further writes if integrity is uncertain and notify the owner privately. Use redacted timestamps and request metadata to investigate. Preserve only authorized evidence. Re-run isolation checks and review the fix before restoring access.
