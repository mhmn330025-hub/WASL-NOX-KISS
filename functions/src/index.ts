import { createHash } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const app = getApps().length === 0 ? initializeApp() : getApps()[0];
// Must match firebase-applet-config.json; the app uses a named Firestore database.
const firestore = getFirestore(app, 'ai-studio-e45d3248-ce58-4bc6-b3d5-ec1990111d39');
const WELCOME_BONUS_NXC = 100;

// Legacy Firestore wallet writes are deliberately disabled. Supabase is the
// canonical NXC ledger; do not re-enable these handlers until each operation
// has an equivalent atomic Supabase RPC and end-to-end tests.
function rejectLegacyFirestoreWalletWrite(): never {
  throw new HttpsError(
    'failed-precondition',
    'عمليات محفظة NXC متوقفة مؤقتاً لحين اكتمال ربط قاعدة المحفظة الأساسية.'
  );
}

export const ensureWelcomeWallet = onCall(
  { region: 'us-central1', maxInstances: 10 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);


type RechargeSubmission = {
  amountNxc?: unknown;
  amountEgp?: unknown;
  senderPhone?: unknown;
  transferReference?: unknown;
};

function cleanText(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', 'بيانات الطلب غير صحيحة.');
  const result = value.trim();
  if (result.length < min || result.length > max) throw new HttpsError('invalid-argument', 'بيانات الطلب غير صحيحة.');
  return result;
}

async function requireWalletAdmin(uid: string, token: unknown): Promise<void> {
  const claims = token && typeof token === 'object' ? token as Record<string, unknown> : {};
  if (claims.admin === true) return;
  const adminDoc = await firestore.collection('admins').doc(uid).get();
  if (!adminDoc.exists || adminDoc.data()?.active !== true) {
    throw new HttpsError('permission-denied', 'غير مصرح بمراجعة العمليات المالية.');
  }
}

export const submitOrangeCashRecharge = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);

export const reviewOrangeCashRecharge = onCall(
  { region: 'us-central1', maxInstances: 10 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);


type PayoutSubmission = {
  diamondsRequested?: unknown;
  method?: unknown;
  destination?: unknown;
  idempotencyKey?: unknown;
};

export const submitCreatorPayout = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);

export const reviewCreatorPayout = onCall(
  { region: 'us-central1', maxInstances: 10 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);


// Server-owned social and profile purchases. Client-provided prices are never trusted.
const FRAME_PRICES: Record<string, number> = {
  royal_gold: 0, neon_rose: 0, sapphire_crown: 0, vip_crystal: 0,
  emerald_crown: 120, phoenix_flame: 280, aurora_halo: 450,
  sugo_imperial: 750, diamond_halo: 1200, celestial_nova: 2000,
};
const FRAME_MIN_LEVEL: Record<string, number> = {
  royal_gold: 1, neon_rose: 1, sapphire_crown: 1, vip_crystal: 1,
  emerald_crown: 5, phoenix_flame: 12, aurora_halo: 20,
  sugo_imperial: 30, diamond_halo: 45, celestial_nova: 60,
};
const FRAME_MIN_VIP: Record<string, number> = {
  royal_gold: 0, neon_rose: 0, sapphire_crown: 0, vip_crystal: 0,
  emerald_crown: 1, phoenix_flame: 2, aurora_halo: 3,
  sugo_imperial: 4, diamond_halo: 5, celestial_nova: 7,
};
const VIP_PRICES: Record<number, number> = { 1: 150, 2: 400, 3: 900, 4: 1800, 5: 3500, 6: 6500, 7: 12000 };
const FREE_FRAMES = ['royal_gold', 'neon_rose', 'sapphire_crown', 'vip_crystal'];

function safeWalletAmount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new HttpsError('failed-precondition', 'بيانات المحفظة غير صالحة.');
  }
  return value;
}

function operationDocId(uid: string, key: string): string {
  return createHash('sha256').update(uid + ':' + key).digest('hex');
}

function activeVipTier(data: Record<string, unknown>): number {
  const tier = safeWalletAmount(data.vipTier || 0);
  const expiry = data.vipExpiresAt as { toDate?: () => Date } | Date | undefined;
  const expiryDate = expiry instanceof Date ? expiry : expiry?.toDate?.();
  return !expiryDate || expiryDate.getTime() <= Date.now() ? 0 : tier;
}

export const sendNoxGift = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);

export const purchaseNoxFrame = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);

export const equipNoxFrame = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    const frameId = cleanText(request.data?.frameId, 1, 64);
    if (!(frameId in FRAME_PRICES)) throw new HttpsError('invalid-argument', 'الإطار غير معروف.');
    const profileRef = firestore.collection('users_public').doc(uid);
    return firestore.runTransaction(async (tx) => {
      const profile = await tx.get(profileRef);
      if (!profile.exists) throw new HttpsError('not-found', 'الملف الشخصي غير موجود.');
      const data = profile.data()!;
      if (data.isBanned === true) throw new HttpsError('permission-denied', 'الحساب موقوف ولا يمكنه تغيير الإطار.');
      const owned = Array.isArray(data.ownedFrames) ? data.ownedFrames : [];
      const level = safeWalletAmount(data.level || 1);
      const vip = activeVipTier(data);
      if (!owned.includes(frameId) && level < FRAME_MIN_LEVEL[frameId] && vip < FRAME_MIN_VIP[frameId]) {
        throw new HttpsError('permission-denied', 'هذا الإطار غير مفتوح لحسابك.');
      }
      tx.update(profileRef, { activeFrame: frameId, updatedAt: FieldValue.serverTimestamp() });
      return { activeFrame: frameId };
    });
  },
);

export const upgradeNoxVip = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);

export const unlockPaidNoxVideo = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);


export const purchaseNoxStoreProduct = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);


function levelFromXp(totalXp: number): number {
  let level = 1;
  let threshold = 0;
  while (level < 200) {
    threshold += 100 + (level - 1) * 40;
    if (totalXp < threshold) break;
    level += 1;
  }
  return level;
}

export const claimNoxDailyCheckin = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (_request) => {
    rejectLegacyFirestoreWalletWrite();
  },
);


export const getNoxDailyRewardsState = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    const todayKey = new Date().toISOString().slice(0, 10);
    const stateSnap = await firestore.collection('reward_state').doc(uid).get();
    const state = stateSnap.exists ? stateSnap.data()! : {};
    const checkedInToday = state.lastCheckinDateKey === todayKey;
    return {
      todayKey,
      streakCount: safeWalletAmount(state.streakCount || 0),
      checkedInToday,
      questProgress: {},
      claimedQuestIds: [],
      freeWheelUsedToday: false,
      arcadeWinsToday: 0,
    };
  },
);


export const updateNoxStoreOrderStatus = onCall(
  { region: 'us-central1', maxInstances: 10 },
  async (_request) => {
    // Store cancellation can require reversing NXC balances. Keep the entire
    // legacy Firestore workflow disabled until the order and refund ledger are
    // migrated atomically to Supabase.
    rejectLegacyFirestoreWalletWrite();
  },
);
