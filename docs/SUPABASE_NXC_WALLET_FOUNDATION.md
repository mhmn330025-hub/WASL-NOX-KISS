# Supabase NXC wallet foundation

This forward migration introduces an isolated `nox_core` schema for WASL NOX NXC.
It intentionally does not modify the existing `nox_wallet` coin system, `public.profiles`,
Supabase Auth users, or any existing balances. Firebase UID remains the authentication
subject; the new NXC account is keyed by that verified subject without assuming it is
a Supabase Auth UUID.

## First implementation slice

- Supabase PostgreSQL is the intended durable source of truth for NXC.
- The server verifies Firebase ID tokens before passing the verified UID to this adapter.
- The 100 NXC welcome grant is a single SQL transaction with a unique ledger idempotency key.
- Wallet transaction rows are immutable.
- Gift transfers now have dedicated SQL RPCs: an authoritative server-priced catalog and deterministic user/wallet locking for one atomic sender debit + recipient credit, paired immutable ledger rows, and request-fingerprint idempotency. The client reads gift prices from the same Supabase catalog used by the transfer RPC.
- Missing credentials, failed RPCs, invalid identities, and inconsistent pre-existing wallet
  state fail closed; there is no in-memory or Firestore fallback.
- The Supabase service-role key is server-only. It must never be exposed through a VITE_ variable.

## Deliberate rollout boundary

The migration is repository-only and is not applied to the live Supabase project.
The connected project currently contains existing NOX profiles and wallet records in a
separate `nox_wallet` schema. Those records are not imported, linked, reset, or changed.
Before applying this migration, review it on an isolated Supabase development branch and
confirm the project/account and backup plan.

This slice supplies the database foundation and a first server/client gift-transfer path. Migration 004 is repository-only and has not been applied to Supabase, so gift sending will fail closed until the schema and RPC are safely provisioned. The remaining Firestore callable wallet operations and client call sites are not yet migrated. Keep those features disabled until each path is moved to this canonical service and verified with database-level tests.
