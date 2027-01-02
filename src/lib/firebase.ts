import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFunctions, httpsCallable } from 'firebase/functions';
import {
  getAuth,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  sendPasswordResetEmail,
  updateProfile,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  enableNetwork,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      experimentalForceLongPolling: true,
      ignoreUndefinedProperties: true,
    },
    firebaseConfig.firestoreDatabaseId,
  );
} catch {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db: Firestore = dbInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
const functions = getFunctions(app, 'us-central1');
const submitOrangeCashRechargeCall = httpsCallable<{ amountNxc: number; amountEgp: number; senderPhone: string; transferReference: string }, { requestId: string; status: string; duplicate: boolean }>(functions, 'submitOrangeCashRecharge');
const reviewOrangeCashRechargeCall = httpsCallable<{ requestId: string; decision: 'approve' | 'reject'; reviewNote?: string }, { status: string; duplicate: boolean }>(functions, 'reviewOrangeCashRecharge');
const submitCreatorPayoutCall = httpsCallable<{ diamondsRequested: number; method: string; destination: string; idempotencyKey: string }, { requestId: string; status: string; duplicate: boolean }>(functions, 'submitCreatorPayout');
const reviewCreatorPayoutCall = httpsCallable<{ requestId: string; status: 'approved' | 'paid' | 'rejected'; reviewNote?: string }, { status: string; duplicate: boolean }>(functions, 'reviewCreatorPayout');

// Idempotent server-side provisioning: safe to call after registration and on later sign-ins.
export async function submitOrangeCashRecharge(data: { amountNxc: number; amountEgp: number; senderPhone: string; transferReference: string }) {
  const result = await submitOrangeCashRechargeCall(data);
  return result.data;
}

export async function reviewOrangeCashRecharge(data: { requestId: string; decision: 'approve' | 'reject'; reviewNote?: string }) {
  const result = await reviewOrangeCashRechargeCall(data);
  return result.data;
}

export async function submitCreatorPayout(data: { diamondsRequested: number; method: string; destination: string; idempotencyKey: string }) {
  const result = await submitCreatorPayoutCall(data);
  return result.data;
}

export async function reviewCreatorPayout(data: { requestId: string; status: 'approved' | 'paid' | 'rejected'; reviewNote?: string }) {
  const result = await reviewCreatorPayoutCall(data);
  return result.data;
}

export async function ensureWelcomeWallet(): Promise<{ granted: boolean; amountNxc: number; status: string; balanceNxc: number }> {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول أولاً.');
  const token = await user.getIdToken();
  const response = await fetch('/api/v1/nxc-wallet/bootstrap', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('خدمة محفظة NXC غير متاحة حالياً.');
  const payload = await response.json() as { wallet?: { granted: boolean; amountNxc: number; status: string; balanceNxc: number } };
  if (!payload.wallet || !Number.isSafeInteger(payload.wallet.balanceNxc)) {
    throw new Error('استجابة المحفظة غير صالحة.');
  }
  return payload.wallet;
}

// Email/password auth deliberately does not send an email-verification message.
// Access to Firestore resources remains governed by the existing security rules.
export const registerWithEmailPassword = async (email: string, password: string, displayName?: string) => {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName?.trim()) {
    try {
      await updateProfile(credential.user, { displayName: displayName.trim() });
    } catch (profileError) {
      // Authentication already succeeded; onboarding lets the user set the display name.
      console.warn('Firebase display-name profile update deferred:', profileError);
    }
  }
  return credential;
};
export const sendFirebasePasswordReset = (email: string) => sendPasswordResetEmail(auth, email.trim());
export const signInWithEmailPassword = (email: string, password: string) =>
  signInWithEmailAndPassword(auth, email.trim(), password);
export const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
export const firebaseLogOut = () => signOut(auth);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestorePermissionError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('cloud_firestore_offline') ||
    msg.includes("backend didn't respond") ||
    msg.includes('failed to get document because the client is offline')
  );
}

export async function ensureFirestoreOnline(): Promise<void> {
  try {
    await enableNetwork(db);
  } catch {
    // ignore network toggle failure
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      await ensureFirestoreOnline();
      await new Promise((r) => setTimeout(r, 500));
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        return true;
      } catch (retryError) {
        if (isFirestoreOfflineError(retryError)) {
          console.error('Please check your Firebase configuration.');
          return false;
        }
      }
    }
    return true;
  }
}


const purchaseNoxFrameCall = httpsCallable<{ frameId: string }, { status: string; duplicate: boolean; ownedFrames: string[]; activeFrame: string }>(functions, 'purchaseNoxFrame');
const equipNoxFrameCall = httpsCallable<{ frameId: string }, { activeFrame: string }>(functions, 'equipNoxFrame');
const upgradeNoxVipCall = httpsCallable<{ tier: number }, { status: string; vipTier: number; ownedFrames: string[]; activeFrame: string }>(functions, 'upgradeNoxVip');

export async function sendGiftSecure(data: { recipientUid: string; giftId: string; contextLabel: string; liveSessionId?: string; idempotencyKey: string }) {
  const user = auth.currentUser;
  if (!user) throw new Error('يجب تسجيل الدخول أولاً.');
  const token = await user.getIdToken();
  const response = await fetch('/api/v1/nxc-wallet/gifts/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('لم يتم تنفيذ إرسال الهدية. لم يتم خصم أي رصيد إلا إذا أكدت قاعدة المحفظة العملية.');
  const payload = await response.json() as { gift?: {
    ok: true; duplicate: boolean; transactionId: string; giftId: string;
    amountNxc: number; balanceNxc: number;
  } };
  if (!payload.gift || payload.gift.ok !== true ||
      !Number.isSafeInteger(payload.gift.amountNxc) || !Number.isSafeInteger(payload.gift.balanceNxc)) {
    throw new Error('استجابة عملية الهدية غير صالحة.');
  }
  return payload.gift;
}
export async function purchaseAvatarFrameSecure(frameId: string) {
  const result = await purchaseNoxFrameCall({ frameId });
  return result.data;
}
export async function equipAvatarFrameSecure(frameId: string) {
  const result = await equipNoxFrameCall({ frameId });
  return result.data;
}
export async function upgradeVipTierSecure(tier: number) {
  const result = await upgradeNoxVipCall({ tier });
  return result.data;
}


const unlockPaidNoxVideoCall = httpsCallable<{ videoId: string }, { status: string; duplicate: boolean; amountNxc?: number }>(functions, 'unlockPaidNoxVideo');
export async function unlockPaidNoxVideoSecure(videoId: string) {
  const result = await unlockPaidNoxVideoCall({ videoId });
  return result.data;
}


const purchaseNoxStoreProductCall = httpsCallable<{
  productId: string; quantity: number; recipientName: string; shippingPhone: string;
  shippingAddress: string; shippingCity: string; paymentMethod: 'nxc' | 'cash';
  gpsLat?: number; gpsLng?: number; idempotencyKey: string;
}, { status: string; duplicate: boolean; orderId: string; balanceNxc: number; order: Record<string, unknown> }>(functions, 'purchaseNoxStoreProduct');
export async function purchaseNoxStoreProductSecure(data: {
  productId: string; quantity: number; recipientName: string; shippingPhone: string;
  shippingAddress: string; shippingCity: string; paymentMethod: 'nxc' | 'cash';
  gpsLat?: number; gpsLng?: number; idempotencyKey: string;
}) {
  const result = await purchaseNoxStoreProductCall(data);
  return result.data;
}


const claimNoxDailyCheckinCall = httpsCallable<void, {
  ok: boolean; category: 'checkin'; claimKey: string; amountNxc: number; xpAwarded: number;
  streakDay: number; note: string; balanceNxc: number; xp: number; level: number;
  snapshot: { todayKey: string; streakCount: number; checkedInToday: boolean; questProgress: Record<string, number>; claimedQuestIds: string[]; freeWheelUsedToday: boolean; arcadeWinsToday: number };
}>(functions, 'claimNoxDailyCheckin');
export async function claimNoxDailyCheckinSecure() {
  const result = await claimNoxDailyCheckinCall();
  return result.data;
}


const getNoxDailyRewardsStateCall = httpsCallable<void, {
  todayKey: string; streakCount: number; checkedInToday: boolean;
  questProgress: Record<string, number>; claimedQuestIds: string[];
  freeWheelUsedToday: boolean; arcadeWinsToday: number;
}>(functions, 'getNoxDailyRewardsState');
export async function getNoxDailyRewardsStateSecure() {
  const result = await getNoxDailyRewardsStateCall();
  return result.data;
}


const updateNoxStoreOrderStatusCall = httpsCallable<{
  orderId: string; status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled'; trackingNote?: string;
}, { status: string; duplicate: boolean }>(functions, 'updateNoxStoreOrderStatus');
export async function updateNoxStoreOrderStatusSecure(data: {
  orderId: string; status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled'; trackingNote?: string;
}) {
  const result = await updateNoxStoreOrderStatusCall(data);
  return result.data;
}
