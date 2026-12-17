# Catalyst remote cleanup plan

The prior implementation is preserved on `codex/project-setup` at `c17b857`. The old CLI link and generated local artifacts are archived in the ignored `.local-archive` directory.

1. After separate approval, confirm the Catalyst project and environment. Inventory Authentication, Data Store, Gateway, Functions, hosting, domain mappings, credentials and billing.
2. Check for real data, active users and dependencies. Agree on retention and protect authorized backups. Verify restoration or reconciliation for any records that must be retained. Obtain separate authorization for any data transfer.
3. Obtain explicit resource-level cleanup approval. Revoke obsolete credentials and remove only the named resources in the agreed order.
4. Verify remaining resources and billing status. Record a redacted outcome in the progress file.
