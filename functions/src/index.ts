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
