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
- Missing credentials, failed RPCs, invalid identities, and inconsistent pre-existing wallet
  state fail closed; there is no in-memory or Firestore fallback.
- The Supabase service-role key is server-only. It must never be exposed through a VITE_ variable.

## Deliberate rollout boundary

The migration is repository-only and is not applied to the live Supabase project.
The connected project currently contains existing NOX profiles and wallet records in a
separate `nox_wallet` schema. Those records are not imported, linked, reset, or changed.
Before applying this migration, review it on an isolated Supabase development branch and
confirm the project/account and backup plan.

This slice supplies only the database foundation and server adapter. Existing Firestore
callable wallet operations and client call sites are not yet migrated. Keep all financial
features disabled unless their path has been migrated to this canonical Supabase service
and covered by integration tests.
