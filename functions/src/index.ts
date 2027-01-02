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
  { region: 'us-central1', maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    const orderId = cleanText(request.data?.orderId, 1, 128);
    const nextStatus = request.data?.status;
    const allowedStatuses = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
    if (!allowedStatuses.includes(String(nextStatus))) throw new HttpsError('invalid-argument', 'حالة الطلب غير صحيحة.');
    const trackingNote = typeof request.data?.trackingNote === 'string' ? request.data.trackingNote.trim().slice(0, 240) : '';
    const orderRef = firestore.collection('store_orders').doc(orderId);
    const adminRef = firestore.collection('admins').doc(uid);
    return firestore.runTransaction(async (tx) => {
      const [orderSnap, adminSnap] = await Promise.all([tx.get(orderRef), tx.get(adminRef)]);
      if (!orderSnap.exists) throw new HttpsError('not-found', 'الطلب غير موجود.');
      const order = orderSnap.data()!;
      const isAdmin = request.auth?.token?.admin === true || adminSnap.data()?.active === true;
      const isMerchant = order.merchantUid === uid;
      const isBuyer = order.buyerUid === uid;
      const current = String(order.status || '');
      const target = String(nextStatus);
      if (!isAdmin && !isMerchant && !isBuyer) throw new HttpsError('permission-denied', 'لا تملك صلاحية تحديث هذا الطلب.');
      const transitionAllowed =
        (current === 'pending' && (target === 'processing' || target === 'cancelled')) ||
        (current === 'processing' && (target === 'shipped' || target === 'cancelled')) ||
        (current === 'shipped' && target === 'delivered');
      if (!isAdmin && !transitionAllowed) throw new HttpsError('failed-precondition', 'انتقال حالة الطلب غير مسموح.');
      if (isBuyer && !(current === 'pending' && target === 'cancelled')) {
        throw new HttpsError('permission-denied', 'يمكن للمشتري إلغاء الطلب قبل بدء تجهيزه فقط.');
      }
      if (isMerchant && !isAdmin && !['processing', 'shipped', 'delivered', 'cancelled'].includes(target)) {
        throw new HttpsError('permission-denied', 'التاجر لا يملك هذه الصلاحية.');
      }
      if (current === target) return { status: current, duplicate: true };
      if (['delivered', 'cancelled'].includes(current)) throw new HttpsError('failed-precondition', 'الطلب مغلق بالفعل.');
      let refund: { buyerRef: DocumentReference; merchantRef: DocumentReference; buyerBalance: number; buyerSpent: number; merchantBalance: number; merchantEarned: number; amount: number } | null = null;
      let inventoryRollback: { productRef: DocumentReference; stock: number; salesCount: number; quantity: number; merchantRef: DocumentReference; merchantSalesCount: number | null } | null = null;
      if (target === 'cancelled') {
        const productRef = firestore.collection('store_products').doc(order.productId);
        const merchantRef = firestore.collection('store_merchants').doc(order.merchantUid);
        const [productSnap, merchantSnap] = await Promise.all([tx.get(productRef), tx.get(merchantRef)]);
        if (!productSnap.exists) throw new HttpsError('failed-precondition', 'المنتج غير موجود لإرجاع الكمية للمخزون؛ يلزم تدخل الإدارة.');
        const productData = productSnap.data()!;
        const quantity = safeWalletAmount(order.quantity);
        const stock = safeWalletAmount(productData.stock);
        const salesCount = safeWalletAmount(productData.salesCount || 0);
        if (quantity <= 0 || salesCount < quantity || !Number.isSafeInteger(stock + quantity)) {
          throw new HttpsError('failed-precondition', 'بيانات المخزون غير متطابقة؛ لم يتم إلغاء الطلب.');
        }
        const merchantSalesCount = merchantSnap.exists ? safeWalletAmount(merchantSnap.data()?.salesCount || 0) : null;
        if (merchantSalesCount !== null && merchantSalesCount < quantity) {
          throw new HttpsError('failed-precondition', 'عداد مبيعات المتجر غير متطابق؛ لم يتم إلغاء الطلب.');
        }
        inventoryRollback = { productRef, stock, salesCount, quantity, merchantRef, merchantSalesCount };
        if (order.paymentMethod === 'nxc') {
          const amount = safeWalletAmount(order.totalNxc);
          if (amount <= 0) throw new HttpsError('failed-precondition', 'قيمة الطلب المدفوعة غير صالحة؛ لا يمكن إتمام الإلغاء.');
          const buyerWalletRef = firestore.collection('wallets').doc(order.buyerUid);
          const merchantWalletRef = firestore.collection('wallets').doc(order.merchantUid);
          const [buyerWallet, merchantWallet] = await Promise.all([tx.get(buyerWalletRef), tx.get(merchantWalletRef)]);
          if (!buyerWallet.exists || !merchantWallet.exists) throw new HttpsError('failed-precondition', 'تعذر العثور على محفظة طرف من أطراف الطلب؛ لم يتم الإلغاء.');
          const buyerData = buyerWallet.data()!;
          const merchantData = merchantWallet.data()!;
          const buyerBalance = safeWalletAmount(buyerData.balanceNxc);
          const buyerSpent = safeWalletAmount(buyerData.totalSpentNxc);
          const merchantBalance = safeWalletAmount(merchantData.balanceNxc);
          const merchantEarned = safeWalletAmount(merchantData.totalEarnedNxc);
          if (buyerSpent < amount || merchantBalance < amount || merchantEarned < amount ||
              !Number.isSafeInteger(buyerBalance + amount)) {
            throw new HttpsError('failed-precondition', 'لا يمكن عكس دفعة الطلب دون إنشاء رصيد سالب؛ يلزم تسوية مالية يدوية.');
          }
          refund = { buyerRef: buyerWalletRef, merchantRef: merchantWalletRef, buyerBalance, buyerSpent, merchantBalance, merchantEarned, amount };
        }
      }
      const now = FieldValue.serverTimestamp();
      if (refund) {
        tx.update(refund.buyerRef, {
          balanceNxc: refund.buyerBalance + refund.amount,
          totalSpentNxc: refund.buyerSpent - refund.amount,
          updatedAt: now,
        });
        tx.update(refund.merchantRef, {
          balanceNxc: refund.merchantBalance - refund.amount,
          totalEarnedNxc: refund.merchantEarned - refund.amount,
          updatedAt: now,
        });
        tx.create(firestore.collection('wallet_transactions').doc('store_refund_' + orderId + '_buyer'), {
          uid: order.buyerUid, counterpartyUid: order.merchantUid, type: 'store_purchase',
          amountNxc: refund.amount, direction: 'credit', referenceId: orderId,
          idempotencyKey: 'store_refund:' + orderId + ':buyer', note: 'استرداد قيمة طلب متجر ملغي', createdAt: now,
        });
        tx.create(firestore.collection('wallet_transactions').doc('store_refund_' + orderId + '_merchant'), {
          uid: order.merchantUid, counterpartyUid: order.buyerUid, type: 'store_sale',
          amountNxc: refund.amount, direction: 'debit', referenceId: orderId,
          idempotencyKey: 'store_refund:' + orderId + ':merchant', note: 'عكس إيراد طلب متجر ملغي', createdAt: now,
        });
      }
      if (inventoryRollback) {
        tx.update(inventoryRollback.productRef, {
          stock: inventoryRollback.stock + inventoryRollback.quantity,
          salesCount: inventoryRollback.salesCount - inventoryRollback.quantity,
          updatedAt: now,
        });
        if (inventoryRollback.merchantSalesCount !== null) {
          tx.update(inventoryRollback.merchantRef, {
            salesCount: inventoryRollback.merchantSalesCount - inventoryRollback.quantity,
            updatedAt: now,
          });
        }
      }
      tx.update(orderRef, {
        status: target,
        ...(trackingNote ? { trackingNote } : {}),
        updatedAt: now,
      });
      const notificationRef = firestore.collection('notifications').doc('store_order_' + orderId + '_' + target);
      const recipientUid = isBuyer ? order.merchantUid : order.buyerUid;
      tx.set(notificationRef, {
        recipientUid, actorUid: uid, actorName: 'متجر NOX', type: 'admin',
        title: target === 'shipped' ? 'تم شحن طلبك' :
          target === 'delivered' ? 'تم تسليم طلبك' :
          target === 'cancelled' ? 'تم إلغاء الطلب' :
          target === 'processing' ? 'بدأ تجهيز طلبك' : 'تحديث حالة الطلب',
        body: trackingNote || ('حالة الطلب: ' + target),
        targetModule: 'store', targetId: orderId, read: false, createdAt: now,
      }, { merge: true });
      if (isAdmin) {
        tx.set(firestore.collection('admin_audit_logs').doc('store_order_' + orderId + '_' + target), {
          adminUid: uid, action: 'STORE_ORDER_' + target.toUpperCase(),
          targetType: 'store_orders', targetId: orderId,
          details: trackingNote || 'تحديث حالة طلب المتجر', createdAt: now,
        }, { merge: true });
      }
      return { status: target, duplicate: false };
    });
  },
);
