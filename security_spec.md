# NOX Platform Security Specification (Phase 0)

## Data Invariants
1. **Unified Identity & PII Isolation**: `users_public/{uid}` never stores `email` or `phone`; PII lives exclusively in `users_private/{uid}` readable only by the owner or an admin.
2. **No Self-Assigned Roles**: Users cannot create or mutate `admins/{uid}` or set `verified: true` / `isBanned: true` on their own `users_public/{uid}`.
3. **Wallet Integrity & Non-Negative Balance**: `wallets/{uid}` can never have `balanceNxc < 0`, cannot be arbitrarily credited by the owner, and can only receive peer gift credits when the sender's wallet atomically decreases by the exact same amount in the same transaction (or via an admin-approved recharge).
4. **Immutable Ledger**: `wallet_transactions/{txId}` and `admin_audit_logs/{logId}` are append-only (`update` and `delete` denied).
5. **Terminal State Locking**: `recharge_requests` in `approved` or `rejected` status, `live_sessions` in `ended` status, and `game_rooms` in `ended` status cannot be reopened or mutated by non-admins.
6. **Conversation Membership Master Gate**: Messages and member lists under `conversations/{convId}` are strictly restricted to verified participants of that conversation (explicit `/members/{uid}` subcollection record, conversation `createdBy`, or bounded `participantUids`).

## The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self-Verify Spoof**: Update `users_public/{uid}` setting `verified: true` as non-admin.
2. **Ghost Field Injection**: Create `posts/{id}` with extra shadow field `isPinned: true`.
3. **PII Snooping**: Authenticated user A reads `users_private/{userB}`.
4. **Self-Credit Wallet Attack**: User A updates `wallets/{A}` increasing `balanceNxc` by `+5000`.
5. **Negative Balance Debit**: User A updates `wallets/{A}` setting `balanceNxc: -10`.
6. **Unbacked Gift Credit**: User A updates `wallets/{B}` increasing `balanceNxc` without debiting `wallets/{A}`.
7. **Ledger Tampering**: User A updates or deletes `wallet_transactions/{txId}`.
8. **Self-Approve Orange Cash**: User A creates `recharge_requests/{id}` with `status: "approved"`.
9. **Double-Approval Replay**: Admin or user tries to update a `recharge_requests/{id}` whose existing status is `"approved"`.
10. **Non-Member Chat Read**: User C reads `conversations/{convId}/messages/{msgId}` without membership.
11. **ID Poisoning**: Create `posts/{id}` with a 200-character ID or invalid characters (`../hack`).
12. **Blanket Query Scrape**: Non-admin lists `wallet_transactions` without `where("uid", "==", auth.uid)`.
