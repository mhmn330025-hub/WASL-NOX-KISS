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
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    }
    rejectLegacyFirestoreWalletWrite();

    const walletRef = firestore.collection('wallets').doc(uid);
    const grantRef = firestore.collection('wallet_welcome_grants').doc(uid);
    const ledgerId = `welcome_bonus_${uid}`;
    const ledgerRef = firestore.collection('wallet_transactions').doc(ledgerId);

    return firestore.runTransaction(async (transaction) => {
      const [grantSnapshot, walletSnapshot, ledgerSnapshot] = await Promise.all([
        transaction.get(grantRef),
        transaction.get(walletRef),
        transaction.get(ledgerRef),
      ]);

      if (grantSnapshot.exists) {
        const grant = grantSnapshot.data();
        const wallet = walletSnapshot.data();
        const ledger = ledgerSnapshot.data();
        if (grant?.uid !== uid || grant?.amountNxc !== WELCOME_BONUS_NXC || grant?.ledgerId !== ledgerId ||
            !walletSnapshot.exists || !ledgerSnapshot.exists ||
            !wallet || wallet.uid !== uid || !Number.isSafeInteger(wallet.balanceNxc) || wallet.balanceNxc < 0 ||
            ledger?.uid !== uid || ledger?.type !== 'welcome_bonus' ||
            ledger?.amountNxc !== WELCOME_BONUS_NXC || ledger?.direction !== 'credit' ||
            ledger?.idempotencyKey !== `welcome_bonus:${uid}`) {
          throw new HttpsError('failed-precondition', 'سجل منحة الترحيب أو المحفظة غير متطابق؛ يلزم فحص آمن قبل المتابعة.');
        }
        return { granted: false, amountNxc: WELCOME_BONUS_NXC, status: 'already_granted' };
      }

      // Never infer or repair a wallet without its grant marker: that requires reconciliation.
      if (walletSnapshot.exists || ledgerSnapshot.exists) {
        throw new HttpsError('failed-precondition', 'المحفظة موجودة دون سجل منحة مطابق؛ يلزم فحصها قبل أي إضافة.');
      }

      const now = FieldValue.serverTimestamp();
      transaction.create(walletRef, {
        uid,
        balanceNxc: WELCOME_BONUS_NXC,
        totalEarnedNxc: WELCOME_BONUS_NXC,
        totalSpentNxc: 0,
        earningsDiamonds: 0,
        withdrawnNxc: 0,
        updatedAt: now,
      });
      transaction.create(ledgerRef, {
        uid,
        type: 'welcome_bonus',
        amountNxc: WELCOME_BONUS_NXC,
        direction: 'credit',
        idempotencyKey: `welcome_bonus:${uid}`,
        note: 'منحة ترحيب للحساب الجديد',
        createdAt: now,
      });
      transaction.create(grantRef, {
        uid,
        amountNxc: WELCOME_BONUS_NXC,
        ledgerId,
        createdAt: now,
      });

      return { granted: true, amountNxc: WELCOME_BONUS_NXC, status: 'granted' };
    });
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
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const data = (request.data ?? {}) as RechargeSubmission;
    const amountNxc = data.amountNxc;
    const amountEgp = data.amountEgp;
    if (!Number.isSafeInteger(amountNxc) || (amountNxc as number) <= 0 ||
        !Number.isSafeInteger(amountEgp) || (amountEgp as number) <= 0) {
      throw new HttpsError('invalid-argument', 'اختر باقة شحن صحيحة.');
    }
    const senderPhone = cleanText(data.senderPhone, 6, 30);
    const transferReference = cleanText(data.transferReference, 3, 120);
    const userSnap = await firestore.collection('users_public').doc(uid).get();
    const username = typeof userSnap.data()?.username === 'string' ? userSnap.data()!.username : 'member';
    const packageSnap = await firestore.collection('nxc_packages').where('active', '==', true).get();
    const matched = packageSnap.docs.find((doc) => {
      const item = doc.data();
      return item.amountNxc + item.bonusNxc === amountNxc && item.priceEgp === amountEgp;
    });
    if (!matched) throw new HttpsError('failed-precondition', 'باقة الشحن لم تعد متاحة أو تغير سعرها.');

    const normalizedReference = transferReference.toUpperCase();
    const suffix = createHash('sha256').update(uid + ':' + normalizedReference).digest('hex').slice(0, 40);
    const referenceHash = createHash('sha256').update(normalizedReference).digest('hex');
    const reqRef = firestore.collection('recharge_requests').doc('rc_' + suffix);
    // Reserve the transfer reference globally, not per account, to stop cross-account reuse.
    const referenceRef = firestore.collection('recharge_reference_claims').doc(referenceHash);
    return firestore.runTransaction(async (transaction) => {
      const [existing, referenceClaim] = await Promise.all([
        transaction.get(reqRef),
        transaction.get(referenceRef),
      ]);
      if (referenceClaim.exists) {
        const claim = referenceClaim.data()!;
        if (claim.uid !== uid || claim.requestId !== reqRef.id) {
          throw new HttpsError('already-exists', 'رقم التحويل مستخدم بالفعل في طلب آخر.');
        }
      }
      if (existing.exists) {
        const prior = existing.data()!;
        if (prior.uid !== uid || prior.amountNxc !== amountNxc || prior.amountEgp !== amountEgp) {
          throw new HttpsError('already-exists', 'مرجع التحويل مستخدم في طلب آخر.');
        }
        return { requestId: reqRef.id, status: prior.status, duplicate: true };
      }
      if (referenceClaim.exists) {
        throw new HttpsError('already-exists', 'رقم التحويل محجوز بالفعل.');
      }
      transaction.create(referenceRef, {
        uid,
        requestId: reqRef.id,
        referenceHash,
        createdAt: FieldValue.serverTimestamp(),
      });
      transaction.create(reqRef, {
        uid, username, amountNxc, amountEgp, senderPhone, transferReference: normalizedReference,
        status: 'pending', createdAt: FieldValue.serverTimestamp(),
      });
      return { requestId: reqRef.id, status: 'pending', duplicate: false };
    });
  },
);

export const reviewOrangeCashRecharge = onCall(
  { region: 'us-central1', maxInstances: 10 },
  async (request) => {
    const adminUid = request.auth?.uid;
    if (!adminUid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    await requireWalletAdmin(adminUid, request.auth?.token ?? {});
    const requestId = cleanText(request.data?.requestId, 3, 128);
    const decision = request.data?.decision;
    const reviewNote = typeof request.data?.reviewNote === 'string' ? request.data.reviewNote.trim().slice(0, 300) : '';
    if (decision !== 'approve' && decision !== 'reject') {
      throw new HttpsError('invalid-argument', 'قرار المراجعة غير صحيح.');
    }

    const reqRef = firestore.collection('recharge_requests').doc(requestId);
    return firestore.runTransaction(async (transaction) => {
      const reqSnap = await transaction.get(reqRef);
      if (!reqSnap.exists) throw new HttpsError('not-found', 'طلب الشحن غير موجود.');
      const item = reqSnap.data()!;
      if (item.status !== 'pending') {
        if ((decision === 'approve' && item.status === 'approved') ||
            (decision === 'reject' && item.status === 'rejected')) {
          return { status: item.status, duplicate: true };
        }
        throw new HttpsError('failed-precondition', 'تمت مراجعة الطلب مسبقاً بقرار مختلف.');
      }
      const now = FieldValue.serverTimestamp();
      if (decision === 'reject') {
        transaction.update(reqRef, {
          status: 'rejected', reviewedBy: adminUid, reviewNote: reviewNote || 'تم رفض طلب الشحن',
          reviewedAt: now,
        });
        const auditRef = firestore.collection('admin_audit_logs').doc('recharge_' + requestId);
        transaction.create(auditRef, {
          adminUid, action: 'REJECT_RECHARGE', targetType: 'recharge_requests',
          targetId: requestId, details: 'رفض طلب شحن Orange Cash', createdAt: now,
        });
        return { status: 'rejected', duplicate: false };
      }

      if (typeof item.uid !== 'string' || !Number.isSafeInteger(item.amountNxc) || item.amountNxc <= 0) {
        throw new HttpsError('failed-precondition', 'بيانات طلب الشحن غير صالحة.');
      }
      const walletRef = firestore.collection('wallets').doc(item.uid);
      const ledgerRef = firestore.collection('wallet_transactions').doc('recharge_' + requestId);
      const [walletSnap, ledgerSnap] = await Promise.all([
        transaction.get(walletRef), transaction.get(ledgerRef),
      ]);
      if (!walletSnap.exists || ledgerSnap.exists) {
        throw new HttpsError('failed-precondition', 'المحفظة أو سجل العملية يحتاج إلى مراجعة.');
      }
      const wallet = walletSnap.data()!;
      const balance = wallet.balanceNxc;
      const earned = wallet.totalEarnedNxc;
      if (!Number.isSafeInteger(balance) || !Number.isSafeInteger(earned) ||
          balance + item.amountNxc > Number.MAX_SAFE_INTEGER ||
          earned + item.amountNxc > Number.MAX_SAFE_INTEGER) {
        throw new HttpsError('failed-precondition', 'تعذر تحديث الرصيد بسبب تجاوز الحدود الآمنة.');
      }
      transaction.update(walletRef, {
        balanceNxc: balance + item.amountNxc,
        totalEarnedNxc: earned + item.amountNxc,
        updatedAt: now,
      });
      transaction.create(ledgerRef, {
        uid: item.uid, type: 'recharge', amountNxc: item.amountNxc,
        direction: 'credit', referenceId: requestId,
        idempotencyKey: 'recharge_approve:' + requestId,
        note: 'اعتماد شحن Orange Cash بعد التحقق', createdAt: now,
      });
      transaction.update(reqRef, {
        status: 'approved', reviewedBy: adminUid,
        reviewNote: reviewNote || 'تم التحقق من التحويل وإضافة الرصيد', reviewedAt: now,
      });
      const auditRef = firestore.collection('admin_audit_logs').doc('recharge_' + requestId);
      transaction.create(auditRef, {
        adminUid, action: 'APPROVE_RECHARGE', targetType: 'recharge_requests',
        targetId: requestId, details: 'اعتماد طلب شحن Orange Cash',
        createdAt: now,
      });
      const notificationRef = firestore.collection('notifications').doc('recharge_' + requestId);
      transaction.create(notificationRef, {
        recipientUid: item.uid, actorUid: adminUid, actorName: 'إدارة NOX المالية',
        type: 'recharge', title: 'تمت الموافقة على طلب الشحن',
        body: 'تمت إضافة ' + item.amountNxc + ' NXC إلى محفظتك.',
        targetModule: 'wallet', targetId: requestId, read: false, createdAt: now,
      });
      return { status: 'approved', duplicate: false };
    });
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
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const data = (request.data ?? {}) as PayoutSubmission;
    const diamonds = data.diamondsRequested;
    if (!Number.isSafeInteger(diamonds) || (diamonds as number) < 500 || (diamonds as number) > 10000000) {
      throw new HttpsError('invalid-argument', 'الحد الأدنى للسحب 500 ماسة.');
    }
    if (!['orange_cash', 'vodafone_cash', 'instapay', 'bank'].includes(String(data.method))) {
      throw new HttpsError('invalid-argument', 'وسيلة السحب غير صحيحة.');
    }
    const method = data.method as string;
    const destination = cleanText(data.destination, 4, 140);
    const idempotencyKey = cleanText(data.idempotencyKey, 8, 128);
    const requestId = 'po_' + createHash('sha256').update(uid + ':' + idempotencyKey).digest('hex').slice(0, 40);
    const reqRef = firestore.collection('payout_requests').doc(requestId);
    const walletRef = firestore.collection('wallets').doc(uid);
    const profileSnap = await firestore.collection('users_public').doc(uid).get();
    const username = typeof profileSnap.data()?.username === 'string' ? profileSnap.data()!.username : 'member';
    const displayName = typeof profileSnap.data()?.displayName === 'string' ? profileSnap.data()!.displayName : '';
    const diamondsNumber = diamonds as number;
    const amountNxc = Math.max(1, Math.round(diamondsNumber / 10));
    const payoutSettingsRef = firestore.collection('system_settings').doc('payout');

    return firestore.runTransaction(async (transaction) => {
      const [existing, walletSnap, payoutSettingsSnap] = await Promise.all([
        transaction.get(reqRef), transaction.get(walletRef), transaction.get(payoutSettingsRef),
      ]);
      if (existing.exists) {
        const prior = existing.data()!;
        if (prior.uid !== uid || prior.diamondsRequested !== diamondsNumber || prior.method !== method || prior.destination !== destination) {
          throw new HttpsError('already-exists', 'مفتاح العملية مستخدم لطلب مختلف.');
        }
        return { requestId, status: prior.status, duplicate: true };
      }
      const payoutSettings = payoutSettingsSnap.data();
      const egpPer100Diamonds = payoutSettings?.egpPer100Diamonds;
      if (payoutSettings?.enabled !== true || typeof egpPer100Diamonds !== 'number' ||
          !Number.isFinite(egpPer100Diamonds) || egpPer100Diamonds <= 0 || egpPer100Diamonds > 100000) {
        throw new HttpsError('failed-precondition', 'طلبات السحب متوقفة لحين اعتماد سعر التحويل وتفعيله من إعدادات الإدارة.');
      }
      const amountEgp = Math.round((diamondsNumber / 100) * egpPer100Diamonds * 100) / 100;
      if (!Number.isFinite(amountEgp) || amountEgp <= 0 || !Number.isSafeInteger(Math.round(amountEgp * 100))) {
        throw new HttpsError('failed-precondition', 'تعذر حساب قيمة السحب وفق إعدادات التحويل الحالية.');
      }
      if (!walletSnap.exists) throw new HttpsError('failed-precondition', 'المحفظة غير موجودة.');
      const wallet = walletSnap.data()!;
      if (!Number.isSafeInteger(wallet.earningsDiamonds) || wallet.earningsDiamonds < diamondsNumber) {
        throw new HttpsError('failed-precondition', 'رصيد الماسات غير كافٍ.');
      }
      const withdrawn = Number.isSafeInteger(wallet.withdrawnNxc) ? wallet.withdrawnNxc : 0;
      if (withdrawn + amountNxc > Number.MAX_SAFE_INTEGER) {
        throw new HttpsError('failed-precondition', 'تعذر تسجيل طلب السحب بسبب تجاوز الحدود الآمنة.');
      }
      const now = FieldValue.serverTimestamp();
      transaction.update(walletRef, {
        earningsDiamonds: wallet.earningsDiamonds - diamondsNumber,
        withdrawnNxc: withdrawn + amountNxc,
        updatedAt: now,
      });
      transaction.create(reqRef, {
        uid, username, ...(displayName ? { displayName } : {}),
        diamondsRequested: diamondsNumber, amountNxc, amountEgp,
        method, destination, status: 'pending', createdAt: now,
      });
      transaction.create(firestore.collection('diamond_transactions').doc(requestId + '_reserve'), {
        uid, type: 'creator_payout_reserve', amountDiamonds: diamondsNumber,
        direction: 'debit', referenceId: requestId,
        idempotencyKey: 'creator_payout_reserve:' + requestId,
        createdAt: now,
      });
      return { requestId, status: 'pending', duplicate: false };
    });
  },
);

export const reviewCreatorPayout = onCall(
  { region: 'us-central1', maxInstances: 10 },
  async (request) => {
    const adminUid = request.auth?.uid;
    if (!adminUid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    await requireWalletAdmin(adminUid, request.auth?.token ?? {});
    const requestId = cleanText(request.data?.requestId, 3, 128);
    const nextStatus = request.data?.status;
    if (!['approved', 'paid', 'rejected'].includes(String(nextStatus))) {
      throw new HttpsError('invalid-argument', 'حالة طلب السحب غير صحيحة.');
    }
    const note = typeof request.data?.reviewNote === 'string' ? request.data.reviewNote.trim().slice(0, 300) : '';
    const reqRef = firestore.collection('payout_requests').doc(requestId);
    return firestore.runTransaction(async (transaction) => {
      const reqSnap = await transaction.get(reqRef);
      if (!reqSnap.exists) throw new HttpsError('not-found', 'طلب السحب غير موجود.');
      const item = reqSnap.data()!;
      if (item.status === nextStatus) return { status: item.status, duplicate: true };
      if (item.status === 'paid' || item.status === 'rejected' ||
          (nextStatus === 'paid' && item.status !== 'approved') ||
          (nextStatus === 'approved' && item.status !== 'pending')) {
        throw new HttpsError('failed-precondition', 'انتقال حالة طلب السحب غير مسموح.');
      }
      const now = FieldValue.serverTimestamp();
      if (nextStatus === 'rejected') {
        const walletRef = firestore.collection('wallets').doc(item.uid);
        const walletSnap = await transaction.get(walletRef);
        if (!walletSnap.exists || !Number.isSafeInteger(item.diamondsRequested) ||
            !Number.isSafeInteger(item.amountNxc) || item.diamondsRequested <= 0 || item.amountNxc <= 0) {
          throw new HttpsError('failed-precondition', 'تعذر إرجاع الرصيد المحجوز؛ يلزم فحص المحفظة.');
        }
        const wallet = walletSnap.data()!;
        const diamonds = wallet.earningsDiamonds;
        const withdrawn = wallet.withdrawnNxc;
        if (!Number.isSafeInteger(diamonds) || !Number.isSafeInteger(withdrawn) ||
            diamonds + item.diamondsRequested > Number.MAX_SAFE_INTEGER || withdrawn < item.amountNxc) {
          throw new HttpsError('failed-precondition', 'بيانات الرصيد غير متطابقة؛ يلزم فحص يدوي.');
        }
        transaction.update(walletRef, {
          earningsDiamonds: diamonds + item.diamondsRequested,
          withdrawnNxc: withdrawn - item.amountNxc,
          updatedAt: now,
        });
        transaction.create(firestore.collection('diamond_transactions').doc(requestId + '_refund'), {
          uid: item.uid, type: 'creator_payout_refund', amountDiamonds: item.diamondsRequested,
          direction: 'credit', referenceId: requestId,
          idempotencyKey: 'creator_payout_refund:' + requestId,
          createdAt: now,
        });
      }
      transaction.update(reqRef, {
        status: nextStatus, reviewedBy: adminUid,
        reviewNote: note || (nextStatus === 'rejected' ? 'تم رفض الطلب وإرجاع الماسات' : 'تمت المراجعة المالية'),
        reviewedAt: now,
      });
      const auditRef = firestore.collection('admin_audit_logs').doc('payout_' + requestId + '_' + String(nextStatus));
      transaction.set(auditRef, {
        adminUid, action: 'PAYOUT_' + String(nextStatus).toUpperCase(),
        targetType: 'payout_requests', targetId: requestId,
        details: 'مراجعة طلب سحب أرباح المبدع', createdAt: now,
      }, { merge: true });
      const notificationRef = firestore.collection('notifications').doc('payout_' + requestId + '_' + String(nextStatus));
      transaction.set(notificationRef, {
        recipientUid: item.uid, actorUid: adminUid, actorName: 'إدارة أرباح NOX',
        type: 'admin',
        title: nextStatus === 'paid' ? 'تم تحويل أرباحك بنجاح' :
          nextStatus === 'approved' ? 'تمت الموافقة على طلب السحب' :
          'تم رفض طلب السحب وإرجاع الماسات',
        body: 'طلب سحب ' + item.diamondsRequested + ' ماسة.',
        targetModule: 'wallet', targetId: requestId, read: false, createdAt: now,
      }, { merge: true });
      return { status: nextStatus, duplicate: false };
    });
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
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const recipientUid = cleanText(request.data?.recipientUid, 1, 128);
    const giftId = cleanText(request.data?.giftId, 1, 128);
    const idempotencyKey = cleanText(request.data?.idempotencyKey, 8, 128);
    const contextLabel = cleanText(request.data?.contextLabel || 'social', 1, 80);
    const liveSessionId = typeof request.data?.liveSessionId === 'string' ? request.data.liveSessionId.trim().slice(0, 128) : '';
    if (recipientUid === uid) throw new HttpsError('invalid-argument', 'لا يمكنك إرسال هدية لنفسك.');
    const senderWalletRef = firestore.collection('wallets').doc(uid);
    const recipientWalletRef = firestore.collection('wallets').doc(recipientUid);
    const senderProfileRef = firestore.collection('users_public').doc(uid);
    const recipientProfileRef = firestore.collection('users_public').doc(recipientUid);
    const recipientPrivateRef = firestore.collection('users_private').doc(recipientUid);
    const giftRef = firestore.collection('gift_catalog').doc(giftId);
    const opRef = firestore.collection('wallet_operations').doc(operationDocId(uid, idempotencyKey));
    const debitRef = firestore.collection('wallet_transactions').doc(operationDocId(uid, idempotencyKey) + '_debit');
    const creditRef = firestore.collection('wallet_transactions').doc(operationDocId(uid, idempotencyKey) + '_credit');
    const notificationRef = firestore.collection('notifications').doc(operationDocId(uid, idempotencyKey) + '_notice');
    const liveRef = liveSessionId ? firestore.collection('live_sessions').doc(liveSessionId) : null;
    return firestore.runTransaction(async (tx) => {
      const [op, gift, senderWallet, recipientWallet, senderProfile, recipientProfile, recipientPrivate, live] = await Promise.all([
        tx.get(opRef), tx.get(giftRef), tx.get(senderWalletRef), tx.get(recipientWalletRef),
        tx.get(senderProfileRef), tx.get(recipientProfileRef), tx.get(recipientPrivateRef),
        liveRef ? tx.get(liveRef) : Promise.resolve(undefined),
      ]);
      if (op.exists) return { status: 'already_sent', duplicate: true };
      if (!gift.exists || gift.data()?.active !== true) throw new HttpsError('not-found', 'الهدية غير متاحة.');
      if (!senderWallet.exists || !recipientWallet.exists || !senderProfile.exists || !recipientProfile.exists) {
        throw new HttpsError('failed-precondition', 'محفظة أحد الحسابين غير مهيأة.');
      }
      if (recipientProfile.data()?.isBanned === true || senderProfile.data()?.isBanned === true) {
        throw new HttpsError('permission-denied', 'لا يمكن تنفيذ الهدية لهذا الحساب.');
      }
      if (recipientPrivate.exists && recipientPrivate.data()?.privacyGifts === 'private') {
        throw new HttpsError('permission-denied', 'هذا الحساب لا يستقبل الهدايا حالياً.');
      }
      if (liveRef && !live?.exists) throw new HttpsError('not-found', 'جلسة البث غير موجودة.');
      const giftData = gift.data()!;
      const price = safeWalletAmount(giftData.priceNxc);
      if (price <= 0) throw new HttpsError('failed-precondition', 'سعر الهدية غير صالح.');
      const liveGiftTotal = liveRef ? safeWalletAmount(live?.data()?.totalGiftsNxc || 0) : 0;
      if (liveRef && !Number.isSafeInteger(liveGiftTotal + price)) {
        throw new HttpsError('failed-precondition', 'عداد هدايا البث تجاوز الحد الآمن.');
      }
      const sender = senderWallet.data()!;
      const recipient = recipientWallet.data()!;
      const balance = safeWalletAmount(sender.balanceNxc);
      const spent = safeWalletAmount(sender.totalSpentNxc);
      const recipientBalance = safeWalletAmount(recipient.balanceNxc);
      const recipientEarned = safeWalletAmount(recipient.totalEarnedNxc);
      const diamonds = safeWalletAmount(recipient.earningsDiamonds || 0);
      if (balance < price) throw new HttpsError('failed-precondition', 'رصيد NXC غير كافٍ.');
      const nextBalance = recipientBalance + price;
      const nextEarned = recipientEarned + price;
      const nextDiamonds = diamonds + price * 10;
      if (![nextBalance, nextEarned, nextDiamonds, spent + price].every(Number.isSafeInteger)) {
        throw new HttpsError('failed-precondition', 'تجاوزت العملية الحد الآمن للأرصدة.');
      }
      const now = FieldValue.serverTimestamp();
      tx.update(senderWalletRef, { balanceNxc: balance - price, totalSpentNxc: spent + price, updatedAt: now });
      tx.update(recipientWalletRef, { balanceNxc: nextBalance, totalEarnedNxc: nextEarned, earningsDiamonds: nextDiamonds, updatedAt: now });
      const senderData = senderProfile.data()!;
      const recipientData = recipientProfile.data()!;
      const giftsSentCount = safeWalletAmount(senderData.giftsSentCount || 0) + 1;
      const supporterXp = safeWalletAmount(senderData.supporterXp || 0) + price * 2;
      const giftsReceivedCount = safeWalletAmount(recipientData.giftsReceivedCount || 0) + 1;
      const charmXp = safeWalletAmount(recipientData.charmXp || 0) + price * 3;
      if (![giftsSentCount, supporterXp, giftsReceivedCount, charmXp].every(Number.isSafeInteger)) {
        throw new HttpsError('failed-precondition', 'تجاوزت نقاط التفاعل الحد الآمن للعملية.');
      }
      tx.update(senderProfileRef, { giftsSentCount, supporterXp, updatedAt: now });
      tx.update(recipientProfileRef, { giftsReceivedCount, charmXp, updatedAt: now });
      tx.create(debitRef, { uid, counterpartyUid: recipientUid, type: 'gift_send', amountNxc: price, direction: 'debit', referenceId: liveSessionId || recipientUid, idempotencyKey: idempotencyKey + ':debit', note: 'إرسال هدية ' + String(giftData.name || giftId).slice(0, 80), createdAt: now });
      tx.create(creditRef, { uid: recipientUid, counterpartyUid: uid, type: 'gift_receive', amountNxc: price, direction: 'credit', referenceId: liveSessionId || uid, idempotencyKey: idempotencyKey + ':credit', note: 'استلام هدية ' + String(giftData.name || giftId).slice(0, 80), createdAt: now });
      if (liveRef) tx.update(liveRef, { totalGiftsNxc: liveGiftTotal + price });
      tx.create(opRef, { uid, type: 'gift', recipientUid, giftId, amountNxc: price, createdAt: now });
      tx.create(notificationRef, { recipientUid, actorUid: uid, actorName: String(senderData.displayName || '').slice(0, 80), type: 'gift', title: 'وصلتك هدية ' + String(giftData.name || giftId).slice(0, 80), body: 'أرسل لك أحد الأعضاء هدية بقيمة ' + price + ' NXC.', targetModule: liveSessionId ? 'live' : 'wallet', targetId: liveSessionId || uid, read: false, createdAt: now });
      return { status: 'sent', duplicate: false, amountNxc: price };
    });
  },
);

export const purchaseNoxFrame = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const frameId = cleanText(request.data?.frameId, 1, 64);
    if (!(frameId in FRAME_PRICES)) throw new HttpsError('invalid-argument', 'الإطار غير معروف.');
    const profileRef = firestore.collection('users_public').doc(uid);
    const walletRef = firestore.collection('wallets').doc(uid);
    const key = 'frame:' + frameId;
    const opRef = firestore.collection('wallet_operations').doc(operationDocId(uid, key));
    const ledgerRef = firestore.collection('wallet_transactions').doc(operationDocId(uid, key));
    return firestore.runTransaction(async (tx) => {
      const [profile, wallet, op] = await Promise.all([tx.get(profileRef), tx.get(walletRef), tx.get(opRef)]);
      if (!profile.exists || !wallet.exists) throw new HttpsError('failed-precondition', 'الحساب أو المحفظة غير مهيأة.');
      const data = profile.data()!;
      if (data.isBanned === true) throw new HttpsError('permission-denied', 'الحساب موقوف ولا يمكنه الشراء.');
      const owned = Array.isArray(data.ownedFrames) ? data.ownedFrames.filter((x): x is string => typeof x === 'string') : [];
      if (owned.includes(frameId)) return { status: 'already_owned', duplicate: true, ownedFrames: owned, activeFrame: data.activeFrame || 'royal_gold' };
      const price = FRAME_PRICES[frameId];
      if (price === 0) throw new HttpsError('failed-precondition', 'هذا الإطار مجاني ويمكن تفعيله مباشرة.');
      if (op.exists) throw new HttpsError('already-exists', 'تم تسجيل شراء الإطار مسبقاً.');
      const level = safeWalletAmount(data.level || 1);
      const vip = activeVipTier(data);
      if (level < FRAME_MIN_LEVEL[frameId] && vip < FRAME_MIN_VIP[frameId]) {
        throw new HttpsError('failed-precondition', 'مستوى الحساب أو رتبة VIP لا تسمح بشراء هذا الإطار.');
      }
      const walletData = wallet.data()!;
      const balance = safeWalletAmount(walletData.balanceNxc);
      const spent = safeWalletAmount(walletData.totalSpentNxc);
      if (balance < price) throw new HttpsError('failed-precondition', 'رصيد NXC غير كافٍ.');
      const now = FieldValue.serverTimestamp();
      const nextOwned = [...owned, frameId];
      tx.update(walletRef, { balanceNxc: balance - price, totalSpentNxc: spent + price, updatedAt: now });
      tx.update(profileRef, { ownedFrames: nextOwned, updatedAt: now });
      tx.create(ledgerRef, { uid, type: 'frame_purchase', amountNxc: price, direction: 'debit', referenceId: frameId, idempotencyKey: key, note: 'شراء إطار ' + frameId, createdAt: now });
      tx.create(opRef, { uid, type: 'frame_purchase', frameId, amountNxc: price, createdAt: now });
      return { status: 'purchased', duplicate: false, ownedFrames: nextOwned, activeFrame: data.activeFrame || 'royal_gold' };
    });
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
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const targetTier = Number(request.data?.tier);
    if (!Number.isInteger(targetTier) || !(targetTier in VIP_PRICES)) throw new HttpsError('invalid-argument', 'رتبة VIP غير صحيحة.');
    const profileRef = firestore.collection('users_public').doc(uid);
    const walletRef = firestore.collection('wallets').doc(uid);
    return firestore.runTransaction(async (tx) => {
      const [profile, wallet] = await Promise.all([tx.get(profileRef), tx.get(walletRef)]);
      if (!profile.exists || !wallet.exists) throw new HttpsError('failed-precondition', 'الحساب أو المحفظة غير مهيأة.');
      const data = profile.data()!;
      if (data.isBanned === true) throw new HttpsError('permission-denied', 'الحساب موقوف ولا يمكنه الترقية.');
      const currentTier = activeVipTier(data);
      const owned = Array.isArray(data.ownedFrames) ? data.ownedFrames.filter((x): x is string => typeof x === 'string') : [];
      if (targetTier === currentTier) {
        return { status: 'already_upgraded', vipTier: currentTier, ownedFrames: owned, activeFrame: data.activeFrame || 'royal_gold' };
      }
      if (targetTier < currentTier) throw new HttpsError('failed-precondition', 'لا يمكن الرجوع إلى رتبة VIP أقل.');
      if (targetTier !== currentTier + 1) throw new HttpsError('failed-precondition', 'يجب ترقية رتب VIP بالتتابع.');
      const expiryValue = data.vipExpiresAt as { toDate?: () => Date } | Date | undefined;
      const oldExpiry = expiryValue instanceof Date ? expiryValue : expiryValue?.toDate?.();
      const key = 'vip:' + targetTier + ':' + (oldExpiry?.getTime() || 0);
      const opId = operationDocId(uid, key);
      const opRef = firestore.collection('wallet_operations').doc(opId);
      const ledgerRef = firestore.collection('wallet_transactions').doc(opId);
      const op = await tx.get(opRef);
      if (op.exists) throw new HttpsError('failed-precondition', 'سجل الترقية موجود لكن رتبة الحساب غير متطابقة؛ يلزم فحص السجل.');
      const walletData = wallet.data()!;
      const balance = safeWalletAmount(walletData.balanceNxc);
      const spent = safeWalletAmount(walletData.totalSpentNxc);
      const price = VIP_PRICES[targetTier];
      if (balance < price) throw new HttpsError('failed-precondition', 'رصيد NXC غير كافٍ.');
      const nowDate = new Date();
      const base = oldExpiry && oldExpiry.getTime() > nowDate.getTime() ? oldExpiry : nowDate;
      const expiry = new Date(base.getTime() + 30 * 24 * 60 * 60 * 1000);
      const now = FieldValue.serverTimestamp();
      const unlockedFrame = ['emerald_crown','phoenix_flame','aurora_halo','sugo_imperial','diamond_halo','diamond_halo','celestial_nova'][targetTier - 1];
      const nextOwned = Array.from(new Set([...owned, unlockedFrame]));
      tx.update(walletRef, { balanceNxc: balance - price, totalSpentNxc: spent + price, updatedAt: now });
      tx.update(profileRef, { vipTier: targetTier, vipExpiresAt: expiry, ownedFrames: nextOwned, updatedAt: now });
      tx.create(ledgerRef, { uid, type: 'vip_upgrade', amountNxc: price, direction: 'debit', referenceId: String(targetTier), idempotencyKey: key, note: 'ترقية VIP إلى المستوى ' + targetTier, createdAt: now });
      tx.create(opRef, { uid, type: 'vip_upgrade', tier: targetTier, amountNxc: price, createdAt: now });
      return { status: 'upgraded', vipTier: targetTier, ownedFrames: nextOwned, activeFrame: data.activeFrame || 'royal_gold' };
    });
  },
);

export const unlockPaidNoxVideo = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const videoId = cleanText(request.data?.videoId, 1, 128);
    const key = 'video_unlock:' + videoId;
    const opId = operationDocId(uid, key);
    const videoRef = firestore.collection('videos').doc(videoId);
    const buyerWalletRef = firestore.collection('wallets').doc(uid);
    const buyerProfileRef = firestore.collection('users_public').doc(uid);
    const unlockRef = firestore.collection('video_unlocks').doc(videoId + '_' + uid);
    const opRef = firestore.collection('wallet_operations').doc(opId);
    const debitRef = firestore.collection('wallet_transactions').doc(opId + '_debit');
    return firestore.runTransaction(async (tx) => {
      const [video, buyerWallet, buyerProfile, unlock, op] = await Promise.all([
        tx.get(videoRef), tx.get(buyerWalletRef), tx.get(buyerProfileRef), tx.get(unlockRef), tx.get(opRef),
      ]);
      if (!video.exists) throw new HttpsError('not-found', 'الفيديو غير موجود.');
      const data = video.data()!;
      const authorUid = cleanText(data.authorUid, 1, 128);
      if (authorUid === uid) return { status: 'author_access', duplicate: false };
      if (data.isPaid !== true) throw new HttpsError('failed-precondition', 'هذا الفيديو ليس مدفوعاً.');
      if (unlock.exists || op.exists) return { status: 'already_unlocked', duplicate: true };
      if (!buyerWallet.exists || !buyerProfile.exists) throw new HttpsError('failed-precondition', 'محفظتك غير مهيأة.');
      if (buyerProfile.data()?.isBanned === true) throw new HttpsError('permission-denied', 'الحساب موقوف ولا يمكنه فتح الفيديوهات المدفوعة.');
      const price = safeWalletAmount(data.priceNxc);
      if (price <= 0 || price > 100000) throw new HttpsError('failed-precondition', 'سعر الفيديو غير صالح.');
      const buyer = buyerWallet.data()!;
      const balance = safeWalletAmount(buyer.balanceNxc);
      const spent = safeWalletAmount(buyer.totalSpentNxc);
      if (balance < price) throw new HttpsError('failed-precondition', 'رصيد NXC غير كافٍ.');
      const creatorWalletRef = firestore.collection('wallets').doc(authorUid);
      const creatorWallet = await tx.get(creatorWalletRef);
      if (!creatorWallet.exists) throw new HttpsError('failed-precondition', 'محفظة صاحب الفيديو غير مهيأة؛ لم يتم الخصم.');
      const creator = creatorWallet.data()!;
      const creatorBalance = safeWalletAmount(creator.balanceNxc);
      const creatorEarned = safeWalletAmount(creator.totalEarnedNxc);
      const creatorDiamonds = safeWalletAmount(creator.earningsDiamonds || 0);
      const nextSpent = spent + price;
      const nextCreatorBalance = creatorBalance + price;
      const nextCreatorEarned = creatorEarned + price;
      const nextCreatorDiamonds = creatorDiamonds + price * 10;
      if (![nextSpent, nextCreatorBalance, nextCreatorEarned, nextCreatorDiamonds].every(Number.isSafeInteger)) {
        throw new HttpsError('failed-precondition', 'تجاوزت العملية الحد الآمن للأرصدة؛ لم يتم الخصم.');
      }
      const now = FieldValue.serverTimestamp();
      tx.update(buyerWalletRef, { balanceNxc: balance - price, totalSpentNxc: nextSpent, updatedAt: now });
      tx.update(creatorWalletRef, {
        balanceNxc: nextCreatorBalance, totalEarnedNxc: nextCreatorEarned,
        earningsDiamonds: nextCreatorDiamonds, updatedAt: now,
      });
      tx.create(unlockRef, { userId: uid, videoId, authorUid, amountNxc: price, createdAt: now });
      const unlocksCount = safeWalletAmount(data.unlocksCount || 0) + 1;
      if (!Number.isSafeInteger(unlocksCount)) throw new HttpsError('failed-precondition', 'عداد فتح الفيديو تجاوز الحد الآمن.');
      tx.update(videoRef, { unlocksCount });
      tx.create(debitRef, { uid, counterpartyUid: authorUid, type: 'video_unlock', amountNxc: price, direction: 'debit', referenceId: videoId, idempotencyKey: key + ':debit', note: 'فتح فيديو مدفوع', createdAt: now });
      tx.create(firestore.collection('wallet_transactions').doc(opId + '_credit'), {
        uid: authorUid, counterpartyUid: uid, type: 'video_earning', amountNxc: price,
        direction: 'credit', referenceId: videoId, idempotencyKey: key + ':credit',
        note: 'أرباح فيديو مدفوع', createdAt: now,
      });
      tx.create(opRef, { uid, type: 'video_unlock', videoId, amountNxc: price, createdAt: now });
      return { status: 'unlocked', duplicate: false, amountNxc: price };
    });
  },
);


export const purchaseNoxStoreProduct = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const productId = cleanText(request.data?.productId, 1, 128);
    const idempotencyKey = cleanText(request.data?.idempotencyKey, 8, 128);
    const quantity = Number(request.data?.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 50) {
      throw new HttpsError('invalid-argument', 'الكمية يجب أن تكون من 1 إلى 50.');
    }
    const paymentMethod = request.data?.paymentMethod === 'cash' ? 'cash' : 'nxc';
    const recipientName = cleanText(request.data?.recipientName, 2, 80);
    const shippingPhone = cleanText(request.data?.shippingPhone, 6, 30);
    const shippingAddress = cleanText(request.data?.shippingAddress, 5, 300);
    const shippingCity = cleanText(request.data?.shippingCity, 2, 80);
    const gpsLat = request.data?.gpsLat;
    const gpsLng = request.data?.gpsLng;
    if ((gpsLat !== undefined || gpsLng !== undefined) &&
        (typeof gpsLat !== 'number' || typeof gpsLng !== 'number' ||
         !Number.isFinite(gpsLat) || !Number.isFinite(gpsLng) ||
         Math.abs(gpsLat) > 90 || Math.abs(gpsLng) > 180)) {
      throw new HttpsError('invalid-argument', 'إحداثيات التوصيل غير صحيحة.');
    }
    const opId = operationDocId(uid, idempotencyKey);
    const opRef = firestore.collection('wallet_operations').doc(opId);
    const productRef = firestore.collection('store_products').doc(productId);
    const buyerWalletRef = firestore.collection('wallets').doc(uid);
    const buyerProfileRef = firestore.collection('users_public').doc(uid);
    const orderId = 'order_' + opId.slice(0, 40);
    const orderRef = firestore.collection('store_orders').doc(orderId);
    const debitRef = firestore.collection('wallet_transactions').doc(opId + '_debit');
    const creditRef = firestore.collection('wallet_transactions').doc(opId + '_credit');
    return firestore.runTransaction(async (tx) => {
      const [op, product, buyerProfile, existingOrder, buyerWallet] = await Promise.all([
        tx.get(opRef), tx.get(productRef), tx.get(buyerProfileRef), tx.get(orderRef), tx.get(buyerWalletRef),
      ]);
      if (op.exists) {
        if (!existingOrder.exists) throw new HttpsError('failed-precondition', 'سجل الطلب موجود دون الطلب نفسه؛ يلزم فحص السجل.');
        const existing = existingOrder.data()!;
        const dateValue = existing.createdAt?.toDate ? existing.createdAt.toDate() as Date : new Date();
        return {
          status: 'already_ordered', duplicate: true, orderId,
          balanceNxc: buyerWallet.exists ? safeWalletAmount(buyerWallet.data()?.balanceNxc) : 0,
          order: { id: orderId, ...existing, createdAt: dateValue.toISOString(), updatedAt: dateValue.toISOString() },
        };
      }
      if (!product.exists || product.data()?.active !== true) throw new HttpsError('not-found', 'المنتج غير متاح حالياً.');
      if (!buyerProfile.exists) throw new HttpsError('failed-precondition', 'الملف الشخصي غير مكتمل.');
      const prod = product.data()!;
      const merchantUid = cleanText(prod.merchantUid, 1, 128);
      if (merchantUid === uid) throw new HttpsError('failed-precondition', 'لا يمكنك شراء منتج من متجرك.');
      const merchantRef = firestore.collection('store_merchants').doc(merchantUid);
      const merchantWalletRef = firestore.collection('wallets').doc(merchantUid);
      const [merchant, merchantWallet] = await Promise.all([
        tx.get(merchantRef),
        paymentMethod === 'nxc' ? tx.get(merchantWalletRef) : Promise.resolve(null),
      ]);
      if (!merchant.exists || merchant.data()?.active !== true || merchant.data()?.verified !== true) throw new HttpsError('failed-precondition', 'المتجر غير نشط أو غير معتمد.');
      const stock = safeWalletAmount(prod.stock);
      const unitPrice = safeWalletAmount(prod.priceNxc);
      if (unitPrice <= 0 || stock < quantity) throw new HttpsError('failed-precondition', 'المخزون أو سعر المنتج غير صالح.');
      const totalNxc = unitPrice * quantity;
      if (!Number.isSafeInteger(totalNxc)) throw new HttpsError('failed-precondition', 'قيمة الطلب تتجاوز الحد الآمن.');
      const buyerData = buyerProfile.data()!;
      if (buyerData.isBanned === true) throw new HttpsError('permission-denied', 'الحساب موقوف ولا يمكنه الشراء.');
      let balanceAfter = 0;
      if (paymentMethod === 'nxc') {
        if (!buyerWallet?.exists || !merchantWallet?.exists) throw new HttpsError('failed-precondition', 'محفظة المشتري أو التاجر غير مهيأة؛ لم يتم إنشاء الطلب.');
        const buyer = buyerWallet.data()!;
        const merchantBalance = merchantWallet.data()!;
        const balance = safeWalletAmount(buyer.balanceNxc);
        const spent = safeWalletAmount(buyer.totalSpentNxc);
        const sellerBalance = safeWalletAmount(merchantBalance.balanceNxc);
        const sellerEarned = safeWalletAmount(merchantBalance.totalEarnedNxc);
        if (balance < totalNxc) throw new HttpsError('failed-precondition', 'رصيد NXC غير كافٍ.');
        if (!Number.isSafeInteger(sellerBalance + totalNxc) || !Number.isSafeInteger(sellerEarned + totalNxc) || !Number.isSafeInteger(spent + totalNxc)) {
          throw new HttpsError('failed-precondition', 'تجاوزت العملية الحد الآمن للأرصدة.');
        }
        balanceAfter = balance - totalNxc;
        const now = FieldValue.serverTimestamp();
        tx.update(buyerWalletRef, { balanceNxc: balanceAfter, totalSpentNxc: spent + totalNxc, updatedAt: now });
        tx.update(merchantWalletRef, { balanceNxc: sellerBalance + totalNxc, totalEarnedNxc: sellerEarned + totalNxc, updatedAt: now });
        tx.create(debitRef, { uid, counterpartyUid: merchantUid, type: 'store_purchase', amountNxc: totalNxc, direction: 'debit', referenceId: orderId, idempotencyKey: idempotencyKey + ':debit', note: 'شراء من متجر NOX', createdAt: now });
        tx.create(creditRef, { uid: merchantUid, counterpartyUid: uid, type: 'store_sale', amountNxc: totalNxc, direction: 'credit', referenceId: orderId, idempotencyKey: idempotencyKey + ':credit', note: 'مبيعات متجر NOX', createdAt: now });
      } else {
        if (buyerWallet?.exists) balanceAfter = safeWalletAmount(buyerWallet.data()?.balanceNxc);
      }
      const now = FieldValue.serverTimestamp();
      const createdAt = new Date().toISOString();
      const order = {
        buyerUid: uid, buyerName: String(buyerData.displayName || '').slice(0, 80),
        buyerUsername: String(buyerData.username || '').slice(0, 40),
        merchantUid, merchantStoreName: String(prod.merchantStoreName || merchant.data()?.storeName || '').slice(0, 100),
        productId, productTitle: String(prod.title || '').slice(0, 140),
        productImageUrl: String(prod.imageUrl || '').slice(0, 500), quantity,
        unitPriceNxc: unitPrice, totalNxc, recipientName, shippingPhone,
        shippingAddress, shippingCity, paymentMethod, ...(gpsLat !== undefined ? { gpsLat, gpsLng } : {}),
        status: 'pending', trackingNote: paymentMethod === 'cash' ? 'الدفع كاش عند الاستلام' : 'تم الدفع بعملة نوكس (NXC)',
        createdAt: now, updatedAt: now,
      };
      const productSales = safeWalletAmount(prod.salesCount || 0) + quantity;
      const merchantSales = safeWalletAmount(merchant.data()?.salesCount || 0) + quantity;
      if (![productSales, merchantSales].every(Number.isSafeInteger)) {
        throw new HttpsError('failed-precondition', 'عداد المبيعات تجاوز الحد الآمن.');
      }
      tx.update(productRef, { stock: stock - quantity, salesCount: productSales, updatedAt: now });
      tx.update(merchantRef, { salesCount: merchantSales, updatedAt: now });
      tx.create(orderRef, order);
      tx.create(opRef, { uid, type: 'store_purchase', orderId, productId, quantity, totalNxc: paymentMethod === 'nxc' ? totalNxc : 0, createdAt: now });
      return { status: 'created', duplicate: false, orderId, balanceNxc: balanceAfter, order: {
        id: orderId, ...order, createdAt, updatedAt: createdAt,
      } };
    });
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
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    rejectLegacyFirestoreWalletWrite();
    const today = new Date();
    const todayKey = today.toISOString().slice(0, 10);
    const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const stateRef = firestore.collection('reward_state').doc(uid);
    const walletRef = firestore.collection('wallets').doc(uid);
    const profileRef = firestore.collection('users_public').doc(uid);
    const claimId = 'checkin_' + operationDocId(uid, todayKey);
    const claimRef = firestore.collection('reward_claims').doc(claimId);
    const ledgerRef = firestore.collection('wallet_transactions').doc('daily_checkin_' + operationDocId(uid, todayKey));
    return firestore.runTransaction(async (tx) => {
      const [state, wallet, profile, claim] = await Promise.all([
        tx.get(stateRef), tx.get(walletRef), tx.get(profileRef), tx.get(claimRef),
      ]);
      if (!wallet.exists || !profile.exists) throw new HttpsError('failed-precondition', 'المحفظة أو الملف الشخصي غير مهيأ.');
      if (profile.data()?.isBanned === true) throw new HttpsError('permission-denied', 'الحساب موقوف ولا يمكنه المطالبة بالمكافآت.');
      const previous = state.exists ? state.data()! : {};
      if (claim.exists) {
        const existingWallet = wallet.data()!;
        const existingProfile = profile.data()!;
        const currentStreak = safeWalletAmount(previous.streakCount || claim.data()?.streakDay || 1);
        const currentXp = safeWalletAmount(existingProfile.xp || 0);
        return {
          ok: true, category: 'checkin', claimKey: 'checkin_' + todayKey,
          amountNxc: 50, xpAwarded: 25, streakDay: Math.min(30, currentStreak),
          note: 'هدية التطبيق اليومية · 50 عملة نوكس',
          balanceNxc: safeWalletAmount(existingWallet.balanceNxc),
          xp: currentXp, level: safeWalletAmount(existingProfile.level || 1),
          snapshot: { todayKey, streakCount: currentStreak, checkedInToday: true, questProgress: {}, claimedQuestIds: [], freeWheelUsedToday: false, arcadeWinsToday: 0 },
        };
      }
      if (previous.lastCheckinDateKey === todayKey) throw new HttpsError('failed-precondition', 'حالة مكافأة اليوم غير متطابقة؛ يلزم فحص السجل.');
      const streakCount = previous.lastCheckinDateKey === yesterday ? safeWalletAmount(previous.streakCount || 0) + 1 : 1;
      if (!Number.isSafeInteger(streakCount)) throw new HttpsError('failed-precondition', 'عداد الاستمرارية تجاوز الحد الآمن.');
      const amountNxc = 50;
      const xpAwarded = 25;
      const walletData = wallet.data()!;
      const balance = safeWalletAmount(walletData.balanceNxc);
      const earned = safeWalletAmount(walletData.totalEarnedNxc);
      const profileData = profile.data()!;
      const xp = safeWalletAmount(profileData.xp || 0);
      const nextXp = xp + xpAwarded;
      if (!Number.isSafeInteger(balance + amountNxc) || !Number.isSafeInteger(earned + amountNxc) || !Number.isSafeInteger(nextXp)) {
        throw new HttpsError('failed-precondition', 'تجاوزت المكافأة الحد الآمن للرصيد.');
      }
      const now = FieldValue.serverTimestamp();
      const nextLevel = Math.max(safeWalletAmount(profileData.level || 1), levelFromXp(nextXp));
      tx.update(walletRef, { balanceNxc: balance + amountNxc, totalEarnedNxc: earned + amountNxc, updatedAt: now });
      tx.update(profileRef, { xp: nextXp, level: nextLevel, updatedAt: now });
      tx.create(claimRef, { uid, category: 'checkin', claimKey: 'checkin_' + todayKey, amountNxc, xpAwarded, streakDay: Math.min(30, streakCount), note: 'هدية التطبيق اليومية · 50 عملة نوكس', createdAt: now });
      tx.create(ledgerRef, { uid, type: 'game_reward', amountNxc, direction: 'credit', referenceId: claimId, idempotencyKey: 'daily_checkin:' + operationDocId(uid, todayKey), note: 'هدية التطبيق اليومية · 50 عملة نوكس', createdAt: now });
      tx.set(stateRef, { uid, lastCheckinDateKey: todayKey, streakCount, updatedAt: now }, { merge: true });
      return {
        ok: true, category: 'checkin', claimKey: 'checkin_' + todayKey,
        amountNxc, xpAwarded, streakDay: Math.min(30, streakCount),
        note: 'هدية التطبيق اليومية · 50 عملة نوكس',
        balanceNxc: balance + amountNxc, xp: nextXp, level: nextLevel,
        snapshot: { todayKey, streakCount, checkedInToday: true, questProgress: {}, claimedQuestIds: [], freeWheelUsedToday: false, arcadeWinsToday: 0 },
      };
    });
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
