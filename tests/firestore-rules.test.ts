import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  initializeTestEnvironment,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

const projectId = 'demo-wasl-nox-rules';
const databaseId = 'ai-studio-e45d3248-ce58-4bc6-b3d5-ec1990111d39';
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
  const db = env.unauthenticatedContext().firestore(databaseId);
  for (const path of [
    'users_public/new-user',
    'users_private/new-user',
    'wallets/new-user',
    'nox_ids/12345678',
  ]) {
    await assertFails(getDoc(doc(db, path)));
  }
});

test('unverified new users can create and access only their own basic profile and NOX ID', async () => {
  const db = env.authenticatedContext('new-user', { email: 'new@example.test', email_verified: false }).firestore(databaseId);
  const stamp = serverTimestamp();
  await setDoc(doc(db, 'users_public/new-user'), {
    uid: 'new-user', username: 'newuser', displayName: 'New User', bio: 'عضو جديد',
    avatarUrl: 'https://example.test/avatar.png', coverUrl: 'https://example.test/cover.png',
    level: 1, xp: 0, activeFrame: 'royal_gold', ownedFrames: [], vipTier: 0,
    supporterXp: 0, charmXp: 0, verified: false, followersCount: 0, followingCount: 0,
    friendsCount: 0, giftsReceivedCount: 0, giftsSentCount: 0, isBanned: false,
    createdAt: stamp, updatedAt: stamp,
  });
  assert.equal((await getDoc(doc(db, 'users_public/new-user'))).exists(), true);
  await setDoc(doc(db, 'users_private/new-user'), {
    uid: 'new-user', email: 'new@example.test', phone: '', allowPhoneSearch: false, showGender: false,
    privacyComments: 'everyone', privacyMessages: 'everyone', privacyGifts: 'public',
    notifyFollow: true, notifyGift: true, notifyLive: true, notifyRecharge: true, updatedAt: serverTimestamp(),
  });
  assert.equal((await getDoc(doc(db, 'users_private/new-user'))).exists(), true);
  await setDoc(doc(db, 'nox_ids/newuser123'), {
    uid: 'new-user', noxId: 'newuser123', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  assert.equal((await getDoc(doc(db, 'nox_ids/newuser123'))).exists(), true);
  const otherDb = env.authenticatedContext('other-user', { email: 'other@example.test', email_verified: false }).firestore(databaseId);
  await assertFails(getDoc(doc(otherDb, 'users_public/new-user')));
  await assertFails(getDoc(doc(otherDb, 'users_private/new-user')));
  await assertFails(setDoc(doc(otherDb, 'users_private/new-user'), {
    uid: 'new-user', privacyComments: 'everyone', privacyMessages: 'everyone',
    privacyGifts: 'public', updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(db, 'wallets/new-user'), { uid: 'new-user', balanceNxc: 100 }));
  await assertFails(setDoc(doc(otherDb, 'nox_ids/otherid123'), {
    uid: 'new-user', noxId: 'otherid123', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
});

test('unverified users cannot write wallet transactions or reward claims', async () => {
  const db = env.authenticatedContext('new-user', {
    email: 'new@example.test',
    email_verified: false,
  }).firestore(databaseId);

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
  }).firestore(databaseId);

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

test('unverified authenticated members can read and send chat messages, but non-members cannot', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore(databaseId);
    const now = new Date();
    await setDoc(doc(adminDb, 'conversations/conversation-1'), {
      type: 'direct',
      title: 'Test conversation',
      createdBy: 'new-user',
      participantUids: ['new-user', 'other-user'],
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(adminDb, 'conversations/conversation-1/members/new-user'), {
      userId: 'new-user',
      displayName: 'New User',
      username: 'newuser',
      role: 'owner',
      joinedAt: now,
    });
    await setDoc(doc(adminDb, 'conversations/conversation-1/members/other-user'), {
      userId: 'other-user',
      displayName: 'Other User',
      username: 'otheruser',
      role: 'member',
      joinedAt: now,
    });
    await setDoc(doc(adminDb, 'conversations/conversation-1/messages/message-1'), {
      senderUid: 'other-user',
      senderName: 'Other User',
      kind: 'text',
      content: 'Hello',
      createdAt: now,
    });
  });

  const memberDb = env.authenticatedContext('new-user', {
    email: 'new@example.test',
    email_verified: false,
  }).firestore(databaseId);

  assert.equal((await getDoc(doc(memberDb, 'conversations/conversation-1'))).exists(), true);
  assert.equal((await getDoc(doc(memberDb, 'conversations/conversation-1/members/new-user'))).exists(), true);
  await updateDoc(doc(memberDb, 'conversations/conversation-1/members/new-user'), { muted: true });
  assert.equal((await getDoc(doc(memberDb, 'conversations/conversation-1/messages/message-1'))).exists(), true);

  await setDoc(doc(memberDb, 'conversations/conversation-1/messages/message-2'), {
    senderUid: 'new-user',
    senderName: 'New User',
    kind: 'text',
    content: 'Reply',
    createdAt: serverTimestamp(),
  });
  assert.equal((await getDoc(doc(memberDb, 'conversations/conversation-1/messages/message-2'))).exists(), true);
  await setDoc(doc(memberDb, 'conversations/conversation-1/members/invited-user'), {
    userId: 'invited-user',
    displayName: 'Invited User',
    username: 'inviteduser',
    role: 'member',
    joinedAt: serverTimestamp(),
  });
  assert.equal((await getDoc(doc(memberDb, 'conversations/conversation-1/members/invited-user'))).exists(), true);


  const outsiderDb = env.authenticatedContext('outsider', {
    email: 'outsider@example.test',
    email_verified: false,
  }).firestore(databaseId);
  await assertFails(setDoc(doc(outsiderDb, 'conversations/conversation-1/members/outsider'), {
    userId: 'outsider',
    displayName: 'Outsider',
    username: 'outsider',
    role: 'member',
    joinedAt: serverTimestamp(),
  }));
  await assertFails(getDoc(doc(outsiderDb, 'conversations/conversation-1')));
  await assertFails(updateDoc(doc(outsiderDb, 'conversations/conversation-1/members/new-user'), { muted: false }));
  await assertFails(getDoc(doc(outsiderDb, 'conversations/conversation-1/messages/message-1')));
  await assertFails(setDoc(doc(outsiderDb, 'conversations/conversation-1/messages/forged'), {
    senderUid: 'outsider',
    senderName: 'Outsider',
    kind: 'text',
    content: 'Not a member',
    createdAt: serverTimestamp(),
  }));
});

test('verified clients cannot self-issue the one-time welcome bonus ledger entry', async () => {
  const db = env.authenticatedContext('verified-user', {
    email: 'verified@example.test',
    email_verified: true,
  }).firestore(databaseId);

  await assertFails(setDoc(doc(db, 'wallet_transactions/welcome-bonus-verified-user'), {
    uid: 'verified-user',
    type: 'welcome_bonus',
    amountNxc: 100,
    direction: 'credit',
    idempotencyKey: 'welcome_bonus:verified-user',
    createdAt: serverTimestamp(),
  }));
});

test('unverified authenticated users can read their own provisioned wallet and ledger', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore(databaseId);
    await setDoc(doc(adminDb, 'wallets/new-user'), {
      uid: 'new-user', balanceNxc: 100, totalEarnedNxc: 100,
      totalSpentNxc: 0, earningsDiamonds: 0, withdrawnNxc: 0,
      updatedAt: new Date(),
    });
    await setDoc(doc(adminDb, 'wallet_transactions/welcome_bonus_new-user'), {
      uid: 'new-user', type: 'welcome_bonus', amountNxc: 100,
      direction: 'credit', idempotencyKey: 'welcome_bonus:new-user',
      createdAt: new Date(),
    });
  });

  const ownerDb = env.authenticatedContext('new-user', {
    email: 'new@example.test', email_verified: false,
  }).firestore(databaseId);
  assert.equal((await getDoc(doc(ownerDb, 'wallets/new-user'))).data()?.balanceNxc, 100);
  assert.equal((await getDoc(doc(ownerDb, 'wallet_transactions/welcome_bonus_new-user'))).data()?.amountNxc, 100);

  const otherDb = env.authenticatedContext('other-user', {
    email: 'other@example.test', email_verified: false,
  }).firestore(databaseId);
  await assertFails(getDoc(doc(otherDb, 'wallets/new-user')));
  await assertFails(getDoc(doc(otherDb, 'wallet_transactions/welcome_bonus_new-user')));
});

test('wallet balances and ledger entries are server-write-only, even for verified users', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(databaseId), 'wallets/verified-user'), {
      uid: 'verified-user', balanceNxc: 100, totalEarnedNxc: 100,
      totalSpentNxc: 0, earningsDiamonds: 0, withdrawnNxc: 0,
      updatedAt: new Date(),
    });
  });
  const db = env.authenticatedContext('verified-user', {
    email: 'verified@example.test', email_verified: true,
  }).firestore(databaseId);
  await assertFails(updateDoc(doc(db, 'wallets/verified-user'), { balanceNxc: 999, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'wallet_transactions/fake-gift'), {
    uid: 'verified-user', type: 'gift_send', amountNxc: 1,
    direction: 'debit', createdAt: serverTimestamp(),
  }));
});
