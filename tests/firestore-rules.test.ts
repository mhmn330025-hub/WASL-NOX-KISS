import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

const projectId = 'demo-wasl-nox-rules';
let env: RulesTestEnvironment;

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules },
  });
});

beforeEach(async () => env.clearFirestore());
after(async () => {
  if (env) await env.cleanup();
});

test('unauthenticated clients cannot read user, private, wallet, or NOX ID documents', async () => {
  const db = env.unauthenticatedContext().firestore();
  for (const path of [
    'users_public/new-user',
    'users_private/new-user',
    'wallets/new-user',
    'nox_ids/12345678',
  ]) {
    await assertFails(getDoc(doc(db, path)));
  }
});

test('unverified new users cannot bootstrap protected profile, wallet, or NOX ID documents', async () => {
  const db = env.authenticatedContext('new-user', {
    email: 'new@example.test',
    email_verified: false,
  }).firestore();

  await assertFails(getDoc(doc(db, 'users_public/new-user')));
  await assertFails(getDoc(doc(db, 'users_private/new-user')));
  await assertFails(getDoc(doc(db, 'wallets/new-user')));
  await assertFails(getDoc(doc(db, 'nox_ids/12345678')));

  await assertFails(setDoc(doc(db, 'users_public/new-user'), { uid: 'new-user' }));
  await assertFails(setDoc(doc(db, 'users_private/new-user'), { uid: 'new-user' }));
  await assertFails(setDoc(doc(db, 'wallets/new-user'), { uid: 'new-user', balanceNxc: 100 }));
  await assertFails(setDoc(doc(db, 'nox_ids/12345678'), { uid: 'new-user', noxId: '12345678' }));
});

test('unverified users cannot write wallet transactions or reward claims', async () => {
  const db = env.authenticatedContext('new-user', {
    email: 'new@example.test',
    email_verified: false,
  }).firestore();

  await assertFails(setDoc(doc(db, 'wallet_transactions/tx-1'), {
    uid: 'new-user',
    amountNxc: 100,
  }));
  await assertFails(setDoc(doc(db, 'reward_claims/reward-1'), {
    uid: 'new-user',
    amountNxc: 100,
  }));
});

test('even verified clients cannot create wallets directly', async () => {
  const db = env.authenticatedContext('verified-user', {
    email: 'verified@example.test',
    email_verified: true,
  }).firestore();

  await assertFails(setDoc(doc(db, 'wallets/verified-user'), {
    uid: 'verified-user',
    balanceNxc: 100,
    totalEarnedNxc: 100,
    totalSpentNxc: 0,
    earningsDiamonds: 0,
    withdrawnNxc: 0,
    updatedAt: new Date(),
  }));
});

test('unverified new users are currently blocked from Firestore conversations and messages', async () => {
  const db = env.authenticatedContext('new-user', {
    email: 'new@example.test',
    email_verified: false,
  }).firestore();

  // Known policy mismatch: product registration does not require email verification,
  // while current conversation and message rules require email_verified == true.
  await assertFails(getDoc(doc(db, 'conversations/conversation-1')));
  await assertFails(getDoc(doc(db, 'conversations/conversation-1/messages/message-1')));
  await assertFails(setDoc(doc(db, 'conversations/conversation-1/messages/message-1'), {
    senderUid: 'new-user',
    senderName: 'New User',
    kind: 'text',
    content: 'Hello',
    createdAt: serverTimestamp(),
  }));
});
