import { createHash } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const app = getApps().length === 0 ? initializeApp() : getApps()[0];
// Must match firebase-applet-config.json; the app uses a named Firestore database.
const firestore = getFirestore(app, 'ai-studio-e45d3248-ce58-4bc6-b3d5-ec1990111d39');
const WELCOME_BONUS_NXC = 100;

export const ensureWelcomeWallet = onCall(
  { region: 'us-central1', maxInstances: 10 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    }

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
        if (grant?.uid !== uid || grant?.amountNxc !== WELCOME_BONUS_NXC || grant?.ledgerId !== ledgerId) {
          throw new HttpsError('failed-precondition', 'سجل منحة الترحيب غير متطابق ويحتاج مراجعة.');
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

async function requireWalletAdmin(uid: string, token: { admin?: unknown }): Promise<void> {
  if (token.admin === true) return;
  const adminDoc = await firestore.collection('admins').doc(uid).get();
  if (!adminDoc.exists) throw new HttpsError('permission-denied', 'غير مصرح بمراجعة العمليات المالية.');
}

export const submitOrangeCashRecharge = onCall(
  { region: 'us-central1', maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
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

    const suffix = createHash('sha256').update(uid + ':' + transferReference).digest('hex').slice(0, 40);
    const reqRef = firestore.collection('recharge_requests').doc('rc_' + suffix);
    return firestore.runTransaction(async (transaction) => {
      const existing = await transaction.get(reqRef);
      if (existing.exists) {
        const prior = existing.data()!;
        if (prior.uid !== uid || prior.amountNxc !== amountNxc || prior.amountEgp !== amountEgp) {
          throw new HttpsError('already-exists', 'مرجع التحويل مستخدم في طلب آخر.');
        }
        return { requestId: reqRef.id, status: prior.status, duplicate: true };
      }
      transaction.create(reqRef, {
        uid, username, amountNxc, amountEgp, senderPhone, transferReference,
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
