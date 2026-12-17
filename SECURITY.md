# Security

Report issues privately to the repository owner. Keep authentication data, private records and screenshots out of public issues and application logs.

## Local

The app and emulator listen on loopback. Local endpoints verify the Host and mutation Origin. There is no public signup. The two fictional accounts receive random starter passwords. Their database stores salted scrypt hashes. A starter password copy and development reset codes are kept in the ignored local directory. Local sessions use random opaque HttpOnly SameSite cookies and expire after one hour. Password changes revoke that account's local sessions. The browser clears private caches on sign-out, session failure and account switching. Production builds use separate auth and entry points, with a bundle check for local secrets, handlers and fixtures.

## AWS

Cognito manages email/password credentials and recovery. The API uses Cognito access tokens issued by a public PKCE app client. API Gateway checks issuer, audience and scope. Lambda independently verifies signature, expiry, token type and client ID before checking the current Cognito user's state and verified email. The frontend keeps tokens in memory and the PKCE transaction in session storage. Workspace cache keys and a request fingerprint detect account switches. Only the verified Cognito `sub` selects the table partition.

IAM scopes the API Lambda to the workspace table, independent control ledger, its pool and log group. The Cognito PostConfirmation trigger can update the cutoff in the control ledger. The application derives partitions inside Lambda. Clients receive no IAM credentials or direct table access. Logout records the token family and attempts Cognito refresh-token revocation even when the access token expired. For password resets the Cognito trigger and API confirmation advance a monotonic cutoff. Lambda rejects signed `auth_time` at or before the cutoff, so a refresh of an older session cannot bypass it. It also checks Cognito's user modification timestamp and fails closed if the authorization state cannot be read.

Workspace writes require origin validation, an active profile and conditional writes. Status snapshots and history commit together. Deletion commits a content-free marker before purge. Application deletion also commits a durable job item, so the owner can resume after closing the browser. Account deletion requires recent authentication and email confirmation. It locks the workspace and releases the username before removing content and then the identity. The retained control ledger also protects stale workspace restores. [Recovery and data retention](docs/recovery-and-expiry.md)

## Before live use

Validate the deployed route and IAM policy with two invited fictional accounts. Test anonymous requests, wrong client and issuer, unverified users, direct function invocation, cross-account data access, auth expiry and logout, concurrency, account cleanup, CORS and quota handling. Inspect logs for personal fields. Validate the retention and restore policy before collecting real records. Local mock, browser and emulator tests establish local behavior.

## Incident response

Restrict access, revoke affected sessions, preserve redacted evidence, and rerun relevant isolation and recovery checks before reopening access.
