# Proposed Firestore wallet rules migration (not deployed)

Date: 2027-01-02
Branch: `cleanup-demo-content`
Status: design proposal only. The active `firestore.rules` file is unchanged.

## Why this migration is needed

The current wallet rules still permit client-side wallet updates for selected debits, reward credits, diamond withdrawals and paired credits. They also permit client-authored wallet ledger entries for several transaction types. Recharge and payout request documents have client write paths. These controls validate shapes and deltas, but they do not establish a single server-owned financial authority.

## Proposed rule boundary after the server adapter is ready

The trusted server adapter must verify Firebase ID tokens, derive the actor UID from the verified token, authorize each operation, and perform atomic Firestore Admin transactions. Admin SDK writes bypass Firestore Security Rules, so client write permissions can then be removed without blocking the trusted server.

Suggested replacement blocks (review against the complete schema and emulator suite before any deployment):

```javascript
match /wallets/{userId} {
  allow get: if isValidId(userId) && (isSelf(userId) || isAdmin());
  allow list: if isAdmin();
  allow create, update, delete: if false;
}

match /wallet_transactions/{txId} {
  allow get: if isValidId(txId) && isSignedIn()
    && (existing().uid == request.auth.uid
      || existing().counterpartyUid == request.auth.uid
      || isAdmin());
  allow list: if isSignedIn()
    && (resource.data.uid == request.auth.uid
      || resource.data.counterpartyUid == request.auth.uid
      || isAdmin());
  allow create, update, delete: if false;
}

match /recharge_requests/{reqId} {
  allow get: if isValidId(reqId) && isSignedIn()
    && (existing().uid == request.auth.uid || isAdmin());
  allow list: if isSignedIn()
    && (resource.data.uid == request.auth.uid || isAdmin());
  allow create, update, delete: if false;
}

match /payout_requests/{reqId} {
  allow get: if isValidId(reqId) && isSignedIn()
    && (existing().uid == request.auth.uid || isAdmin());
  allow list: if isSignedIn()
    && (resource.data.uid == request.auth.uid || isAdmin());
  allow create, update, delete: if false;
}
```

## Important compatibility and rollout requirements

- This is intentionally not a change to the live or branch rules. Do not copy it into `firestore.rules` until the trusted adapter and client migration are complete.
- The proposed read policy lets an authenticated user read only their own wallet and ledger/request records without requiring verified email. It does not grant financial write access. Admin reads retain the existing `isAdmin()` policy.
- Confirm whether transaction history queries use `uid`, `counterpartyUid`, or both, and add indexes if required. Firestore rules are not filters; each query must prove the allowed predicate.
- Confirm every client callsite has been moved to the server API before denying request creation and updates.
- Keep wallet documents provisioned by trusted server processes only.
- Run Firestore Emulator tests for own/other-user reads, unverified-email reads, admin reads, every denied client write, and trusted server operations before proposing deployment.
- Do not modify balances, migrate documents, or deploy rules as part of this proposal.
