import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  runTransaction,
  writeBatch,
  increment,
  onSnapshot,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  db,
  ensureFirestoreOnline,
  handleFirestoreError,
  isFirestoreOfflineError,
  isFirestorePermissionError,
  OperationType,
} from '../lib/firebase';
import {
  NOX_ASSETS,
  type NoxGender,
  type NoxFriendRequest,
  type NoxSessionUser,
  type NoxUserPublic,
  type NoxUserPrivate,
  type NoxPost,
  type NoxComment,
  type NoxVideo,
  type NoxStory,
  type NoxConversation,
  type NoxMessage,
  type NoxLiveSession,
  type NoxLiveComment,
  type NoxLiveGuest,
  type NoxWallet,
  type NoxWalletTx,
  type NoxGiftItem,
  type NoxPackage,
  type NoxRechargeRequest,
  type NoxNotification,
  type NoxReport,
  type NoxAuditLog,
  type NoxSystemSettings,
  type KissFrameStyle,
  type NoxPayoutRequest,
  type NoxDailyQuestSpec,
  type NoxDailyRewardsSnapshot,
  type NoxQuestId,
  type NoxRewardCategory,
} from '../types/nox';
import {
  BASE_FREE_FRAMES,
  DIAMOND_PER_NXC,
  EGP_PER_100_DIAMONDS,
  MIN_PAYOUT_DIAMONDS,
  calculateLevelFromProgressXp,
  getFrameSpec,
  getVipSpec,
} from '../lib/noxProgression';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export const ADMIN_BOOTSTRAP_EMAIL = 'mhmn330025@gmail.com';
export const NOX_ID_REGEX = /^[a-z0-9_-]{3,24}$/;
export const NOX_ID_COOLDOWN_DAYS = 30;

export function normalizeNoxId(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function isValidNoxIdFormat(raw: string): boolean {
  return NOX_ID_REGEX.test(normalizeNoxId(raw));
}

export function normalizePhoneClient(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('00')) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith('0') && cleaned.length === 11) return `+2${cleaned}`;
  if (!cleaned.startsWith('+')) return `+${cleaned}`;
  return cleaned;
}

export async function hashPhoneSha256(rawPhone: string): Promise<string> {
  const normalized = normalizePhoneClient(rawPhone);
  if (!normalized) return '';
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function calculateAgeFromBirthDate(birthDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [yStr, mStr, dStr] = birthDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const dob = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(dob.getTime()) ||
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month - 1 ||
    dob.getUTCDate() !== day
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const mDiff = now.getUTCMonth() + 1 - month;
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  if (age < 0 || age > 120) return null;
  return age;
}

export function calculateLevelFromXp(xp: number): number {
  return Math.max(1, Math.floor(xp / 100) + 1);
}

// ---------------------------------------------------------------------------
// Media Upload Helper & Client Auth Header Resolver
// ---------------------------------------------------------------------------
export async function getClientAuthToken(sessionToken?: string): Promise<string | undefined> {
  if (sessionToken) return sessionToken;
  try {
    return await auth.currentUser?.getIdToken();
  } catch {
    return undefined;
  }
}

export async function uploadMediaFile(
  file: File,
  ownerUid: string,
  authToken?: string,
): Promise<string> {
  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.readAsDataURL(file);
  });

  const token = await getClientAuthToken(authToken);
  const res = await fetch('/api/v1/media/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type,
      dataBase64,
      ownerUid,
    }),
  });
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload.error || 'فشل رفع الملف.');
  }
  return payload.url as string;
}

// ---------------------------------------------------------------------------
// Unified User & Wallet Bootstrap (Firestore)
// ---------------------------------------------------------------------------
export interface SyncedFirebaseAccount {
  profile: NoxUserPublic;
  privateSettings: NoxUserPrivate | null;
  walletFallback?: NoxWallet | null;
  isAdmin: boolean;
  needsOnboarding: boolean;
  offlineFallback?: boolean;
}

export async function syncFirebaseUserToFirestore(
  fbUser: FirebaseUser,
): Promise<SyncedFirebaseAccount> {
  const uid = fbUser.uid;
  const userPublicRef = doc(db, 'users_public', uid);
  const userPrivateRef = doc(db, 'users_private', uid);
  const walletRef = doc(db, 'wallets', uid);

  let isAdmin = fbUser.email === ADMIN_BOOTSTRAP_EMAIL && fbUser.emailVerified;
  if (!isAdmin) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists() && adminSnap.data().active === true) {
        isAdmin = true;
      }
    } catch {
      // Non-admins cannot list admins, single get on own UID is safe
    }
  }

  let snap: DocumentSnapshot<DocumentData> | null = null;
  let clientOffline = false;
  try {
    snap = await getDoc(userPublicRef);
  } catch (err) {
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.GET, `users_public/${uid}`);
    }
    if (isFirestoreOfflineError(err)) {
      await ensureFirestoreOnline();
      await new Promise((r) => setTimeout(r, 700));
      try {
        snap = await getDoc(userPublicRef);
      } catch (retryErr) {
        if (isFirestorePermissionError(retryErr)) {
          handleFirestoreError(retryErr, OperationType.GET, `users_public/${uid}`);
        }
        if (isFirestoreOfflineError(retryErr)) {
          clientOffline = true;
        } else {
          handleFirestoreError(retryErr, OperationType.GET, `users_public/${uid}`);
        }
      }
    } else {
      handleFirestoreError(err, OperationType.GET, `users_public/${uid}`);
    }
  }

  if (clientOffline || !snap) {
    try {
      const token = await fbUser.getIdToken();
      const resp = await fetch('/api/v1/firebase/profile-fallback', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const fallback = (await resp.json()) as {
          found?: boolean;
          isAdmin?: boolean;
          needsOnboarding?: boolean;
          profile?: NoxUserPublic;
          privateSettings?: NoxUserPrivate | null;
          wallet?: NoxWallet | null;
        };
        if (fallback.found && fallback.profile) {
          return {
            isAdmin: Boolean(fallback.isAdmin ?? isAdmin),
            needsOnboarding: Boolean(fallback.needsOnboarding),
            privateSettings: fallback.privateSettings ?? null,
            walletFallback: fallback.wallet ?? null,
            profile: fallback.profile,
            offlineFallback: true,
          };
        }
      }
    } catch {
      // fall through to offline error below
    }
    const offlineErr = new Error('CLOUD_FIRESTORE_OFFLINE');
    (offlineErr as Error & { isOffline?: boolean }).isOffline = true;
    throw offlineErr;
  }

  if (!snap.exists()) {
    const baseName = fbUser.displayName || fbUser.email?.split('@')[0] || 'مستخدم نوكس';
    const rawUsername = (fbUser.email?.split('@')[0] || `nox_${uid.slice(0, 6)}`)
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 24);
    const username = rawUsername.length >= 3 ? rawUsername : `nox_${uid.slice(0, 6)}`;

    // Note: Do NOT randomly assign noxId; user must choose their own unique noxId in onboarding.
    const newProfile = {
      uid,
      username,
      displayName: baseName.slice(0, 80),
      bio: 'عضو في منصة NOX – نوكس ⚡',
      avatarUrl: fbUser.photoURL || NOX_ASSETS.emblem,
      coverUrl: NOX_ASSETS.cover,
      level: 1,
      xp: 0,
      activeFrame: 'royal_gold',
      ownedFrames: [],
      vipTier: 0,
      supporterXp: 0,
      charmXp: 0,
      verified: false,
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      giftsReceivedCount: 0,
      giftsSentCount: 0,
      isBanned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(userPublicRef, newProfile);
      await setDoc(userPrivateRef, {
        uid,
        email: fbUser.email || '',
        phone: fbUser.phoneNumber || '',
        allowPhoneSearch: false,
        showGender: false,
        privacyComments: 'everyone',
        privacyMessages: 'everyone',
        privacyGifts: 'public',
        notifyFollow: true,
        notifyGift: true,
        notifyLive: true,
        notifyRecharge: true,
        updatedAt: serverTimestamp(),
      });
      await setDoc(walletRef, {
        uid,
        balanceNxc: 100,
        totalEarnedNxc: 100,
        totalSpentNxc: 0,
        earningsDiamonds: 0,
        withdrawnNxc: 0,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'wallet_transactions'), {
        uid,
        type: 'welcome_bonus',
        amountNxc: 100,
        direction: 'credit',
        idempotencyKey: `welcome_${uid}`,
        note: 'مكافأة ترحيبية عند إنشاء الحساب الموحد',
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users_public/${uid}`);
    }

    const [freshPub, freshPriv] = await Promise.all([getDoc(userPublicRef), getDoc(userPrivateRef)]);
    const d = freshPub.data()!;
    const pData = freshPriv.exists() ? freshPriv.data() : null;
    const privSettings: NoxUserPrivate | null = pData
      ? {
          ...(pData as Omit<NoxUserPrivate, 'updatedAt' | 'noxIdLastChangedAt'>),
          noxIdLastChangedAt: pData.noxIdLastChangedAt ? toIso(pData.noxIdLastChangedAt) : undefined,
          updatedAt: toIso(pData.updatedAt),
        }
      : null;

    return {
      isAdmin,
      needsOnboarding: true,
      privateSettings: privSettings,
      profile: {
        ...(d as Omit<NoxUserPublic, 'createdAt' | 'updatedAt'>),
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      },
    };
  }

  const d = snap.data();
  let privSettings: NoxUserPrivate | null = null;
  try {
    const privSnap = await getDoc(userPrivateRef);
    if (privSnap.exists()) {
      const pd = privSnap.data();
      privSettings = {
        ...(pd as Omit<NoxUserPrivate, 'updatedAt' | 'noxIdLastChangedAt'>),
        noxIdLastChangedAt: pd.noxIdLastChangedAt ? toIso(pd.noxIdLastChangedAt) : undefined,
        updatedAt: toIso(pd.updatedAt),
      };
    }
  } catch {
    // non-fatal
  }

  const profile: NoxUserPublic = {
    ...(d as Omit<NoxUserPublic, 'createdAt' | 'updatedAt' | 'vipExpiresAt'>),
    vipExpiresAt: d.vipExpiresAt ? toIso(d.vipExpiresAt) : undefined,
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
  const needsOnboarding = !profile.noxId || !privSettings?.birthDate || !privSettings?.gender;

  return {
    isAdmin,
    needsOnboarding,
    privateSettings: privSettings,
    profile,
  };
}

export async function ensureAdminDefaultsSeeded(isAdmin: boolean, adminUid: string): Promise<void> {
  if (!isAdmin) return;
  try {
    const settingsRef = doc(db, 'system_settings', 'global');
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      await setDoc(settingsRef, {
        orangeCashNumber: '01200000000',
        orangeCashInstructions:
          'قم بتحويل قيمة الباقة إلى رقم Orange Cash الموضح، ثم أدخل رقم الهاتف المحوّل منه والرقم المرجعي للعملية لإتمام المراجعة.',
        liveEnabled: true,
        gamesMaxRooms: 100,
        gamesMaxPlayersPerRoom: 10,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    }
    const giftsSnap = await getDocs(query(collection(db, 'gift_catalog'), limit(5)));
    if (giftsSnap.empty) {
      const defaults = [
        { id: 'gift_bolt', name: 'شرارة البرق', iconKey: 'zap', priceNxc: 10, xpValue: 15, effectStyle: 'gold_spark', active: true },
        { id: 'gift_crown', name: 'تاج نوكس', iconKey: 'crown', priceNxc: 50, xpValue: 75, effectStyle: 'royal_burst', active: true },
        { id: 'gift_rocket', name: 'صاروخ البث', iconKey: 'rocket', priceNxc: 150, xpValue: 220, effectStyle: 'meteor_flare', active: true },
        { id: 'gift_diamond', name: 'ماسة القمة', iconKey: 'gem', priceNxc: 500, xpValue: 750, effectStyle: 'prism_nova', active: true },
      ];
      for (const item of defaults) {
        await setDoc(doc(db, 'gift_catalog', item.id), {
          name: item.name,
          iconKey: item.iconKey,
          priceNxc: item.priceNxc,
          xpValue: item.xpValue,
          effectStyle: item.effectStyle,
          active: item.active,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const pkgSnap = await getDocs(query(collection(db, 'nxc_packages'), limit(5)));
    if (pkgSnap.empty) {
      const pkgs = [
        { id: 'pkg_starter', title: 'باقة البداية', amountNxc: 100, bonusNxc: 10, priceEgp: 50, active: true },
        { id: 'pkg_pro', title: 'باقة المبدعين', amountNxc: 500, bonusNxc: 75, priceEgp: 220, active: true },
        { id: 'pkg_vip', title: 'باقة القمة', amountNxc: 1500, bonusNxc: 300, priceEgp: 600, active: true },
      ];
      for (const p of pkgs) {
        await setDoc(doc(db, 'nxc_packages', p.id), {
          title: p.title,
          amountNxc: p.amountNxc,
          bonusNxc: p.bonusNxc,
          priceEgp: p.priceEgp,
          active: p.active,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    console.warn('Admin default seeding skipped:', err);
  }
}

// ---------------------------------------------------------------------------
// Profiles, Follows, Blocks & Privacy
// ---------------------------------------------------------------------------
export async function fetchPublicUsers(maxCount = 40): Promise<NoxUserPublic[]> {
  try {
    const q = query(collection(db, 'users_public'), where('isBanned', '==', false), limit(maxCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        ...(data as Omit<NoxUserPublic, 'createdAt' | 'updatedAt'>),
        uid: d.id,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users_public');
  }
}

export async function fetchAllUsersForAdmin(): Promise<NoxUserPublic[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users_public'), limit(100)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        ...(data as Omit<NoxUserPublic, 'createdAt' | 'updatedAt'>),
        uid: d.id,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users_public');
  }
}

export async function updateMyProfile(
  uid: string,
  updates: Partial<Pick<NoxUserPublic, 'displayName' | 'username' | 'bio' | 'avatarUrl' | 'coverUrl'>>,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users_public', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users_public/${uid}`);
  }
}

export async function fetchMyPrivateSettings(uid: string): Promise<NoxUserPrivate | null> {
  try {
    const snap = await getDoc(doc(db, 'users_private', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      ...(d as Omit<NoxUserPrivate, 'updatedAt' | 'noxIdLastChangedAt'>),
      noxIdLastChangedAt: d.noxIdLastChangedAt ? toIso(d.noxIdLastChangedAt) : undefined,
      updatedAt: toIso(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users_private/${uid}`);
  }
}

export async function checkNoxIdAvailabilityFirebase(
  rawNoxId: string,
): Promise<{ valid: boolean; available: boolean; normalized: string; reason?: string }> {
  const normalized = normalizeNoxId(rawNoxId);
  if (!isValidNoxIdFormat(normalized)) {
    return {
      valid: false,
      available: false,
      normalized,
      reason: 'يجب أن يتكون NOX ID من 3 إلى 24 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_ / -) فقط.',
    };
  }
  try {
    const snap = await getDoc(doc(db, 'nox_ids', normalized));
    if (snap.exists()) {
      return {
        valid: true,
        available: false,
        normalized,
        reason: 'معرف NOX ID مستخدم بالفعل، يرجى اختيار معرف آخر.',
      };
    }
    return { valid: true, available: true, normalized };
  } catch {
    return { valid: true, available: true, normalized };
  }
}

export async function syncPhoneSearchIndex(uid: string, rawPhone: string, enabled: boolean): Promise<void> {
  const hash = await hashPhoneSha256(rawPhone);
  if (!hash) return;
  try {
    if (enabled) {
      await setDoc(doc(db, 'phone_search_index', hash), {
        uid,
        enabled: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      const ref = doc(db, 'phone_search_index', hash);
      await setDoc(ref, {
        uid,
        enabled: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Phone search index sync skipped:', err);
  }
}

export async function completeFirebaseOnboarding(
  uid: string,
  input: {
    displayName: string;
    username: string;
    noxId: string;
    phone?: string;
    birthDate: string;
    gender: NoxGender;
    allowPhoneSearch: boolean;
    showGender: boolean;
  },
): Promise<{ noxId: string; calculatedAge: number }> {
  const cleanNoxId = normalizeNoxId(input.noxId);
  if (!isValidNoxIdFormat(cleanNoxId)) {
    throw new Error('صيغة معرف NOX ID غير صالحة (3 إلى 24 حرفاً إنجليزياً أو أرقاماً أو _ أو -).');
  }
  const age = calculateAgeFromBirthDate(input.birthDate);
  if (age === null || age < 13) {
    throw new Error('يجب أن يكون العمر 13 عاماً على الأقل بناءً على تاريخ الميلاد.');
  }

  const normalizedPhone = input.phone ? normalizePhoneClient(input.phone) : '';
  const cleanUsername =
    input.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 32) || `nox_${uid.slice(0, 6)}`;

  try {
    await runTransaction(db, async (tx) => {
      const claimRef = doc(db, 'nox_ids', cleanNoxId);
      const claimSnap = await tx.get(claimRef);
      if (claimSnap.exists() && claimSnap.data().uid !== uid) {
        throw new Error('معرف NOX ID مستخدم بالفعل من حساب آخر.');
      }

      if (!claimSnap.exists()) {
        tx.set(claimRef, {
          uid,
          noxId: cleanNoxId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const publicPatch: Record<string, unknown> = {
        noxId: cleanNoxId,
        displayName: input.displayName.trim().slice(0, 80),
        username: cleanUsername,
        showGender: input.showGender,
        isAdult: age >= 18,
        updatedAt: serverTimestamp(),
      };
      if (input.showGender) {
        publicPatch.gender = input.gender;
      } else {
        publicPatch.gender = deleteField();
      }
      tx.update(doc(db, 'users_public', uid), publicPatch);

      const privatePatch: Record<string, unknown> = {
        noxId: cleanNoxId,
        birthDate: input.birthDate,
        calculatedAge: age,
        gender: input.gender,
        allowPhoneSearch: input.allowPhoneSearch,
        showGender: input.showGender,
        updatedAt: serverTimestamp(),
      };
      if (normalizedPhone) privatePatch.phone = normalizedPhone;
      tx.update(doc(db, 'users_private', uid), privatePatch);
    });

    if (normalizedPhone) {
      await syncPhoneSearchIndex(uid, normalizedPhone, input.allowPhoneSearch);
    }
    return { noxId: cleanNoxId, calculatedAge: age };
  } catch (err) {
    if (err instanceof Error && (err.message.includes('NOX ID') || err.message.includes('العمر'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `nox_ids/${cleanNoxId}`);
  }
}

export async function changeNoxIdFirebase(
  uid: string,
  oldNoxId: string | undefined,
  newNoxIdRaw: string,
  lastChangedAt?: string,
): Promise<string> {
  const nextNoxId = normalizeNoxId(newNoxIdRaw);
  if (!isValidNoxIdFormat(nextNoxId)) {
    throw new Error('صيغة معرف NOX ID غير صالحة (3 إلى 24 حرفاً إنجليزياً أو أرقاماً أو _ أو -).');
  }
  if (oldNoxId && normalizeNoxId(oldNoxId) === nextNoxId) {
    return nextNoxId;
  }
  if (lastChangedAt) {
    const cooldownMs = NOX_ID_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
    const elapsed = Date.now() - new Date(lastChangedAt).getTime();
    if (elapsed < cooldownMs) {
      const daysLeft = Math.max(1, Math.ceil((cooldownMs - elapsed) / (24 * 60 * 60 * 1000)));
      throw new Error(`يمكن تغيير معرف NOX ID مرة واحدة كل 30 يوماً. متبقي ${daysLeft} يوم.`);
    }
  }

  try {
    await runTransaction(db, async (tx) => {
      const nextClaimRef = doc(db, 'nox_ids', nextNoxId);
      const nextSnap = await tx.get(nextClaimRef);
      if (nextSnap.exists() && nextSnap.data().uid !== uid) {
        throw new Error('معرف NOX ID مستخدم بالفعل من حساب آخر.');
      }
      if (oldNoxId) {
        const oldClean = normalizeNoxId(oldNoxId);
        if (oldClean && oldClean !== nextNoxId) {
          tx.delete(doc(db, 'nox_ids', oldClean));
        }
      }
      tx.set(nextClaimRef, {
        uid,
        noxId: nextNoxId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(doc(db, 'users_public', uid), {
        noxId: nextNoxId,
        updatedAt: serverTimestamp(),
      });
      tx.update(doc(db, 'users_private', uid), {
        noxId: nextNoxId,
        noxIdLastChangedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return nextNoxId;
  } catch (err) {
    if (err instanceof Error && (err.message.includes('مستخدم') || err.message.includes('30 يوماً') || err.message.includes('صيغة'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `nox_ids/${nextNoxId}`);
  }
}

export async function updateMyPrivacy(
  uid: string,
  updates: Partial<
    Pick<
      NoxUserPrivate,
      'privacyComments' | 'privacyMessages' | 'privacyGifts' | 'phone' | 'allowPhoneSearch' | 'showGender'
    >
  >,
  genderForPublic?: NoxGender,
): Promise<void> {
  try {
    const cleanPriv: Record<string, unknown> = { ...updates, updatedAt: serverTimestamp() };
    if (typeof updates.phone === 'string') {
      cleanPriv.phone = updates.phone.trim() ? normalizePhoneClient(updates.phone) : '';
    }
    await updateDoc(doc(db, 'users_private', uid), cleanPriv);

    if (typeof updates.showGender === 'boolean') {
      const pubPatch: Record<string, unknown> = {
        showGender: updates.showGender,
        updatedAt: serverTimestamp(),
      };
      if (updates.showGender && genderForPublic) {
        pubPatch.gender = genderForPublic;
      } else {
        pubPatch.gender = deleteField();
      }
      await updateDoc(doc(db, 'users_public', uid), pubPatch);
    }

    if (typeof updates.allowPhoneSearch === 'boolean' && typeof cleanPriv.phone === 'string' && cleanPriv.phone) {
      await syncPhoneSearchIndex(uid, cleanPriv.phone, updates.allowPhoneSearch);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users_private/${uid}`);
  }
}

export async function searchUsersUnified(
  session: NoxSessionUser,
  rawQuery: string,
): Promise<{ exactNoxIdMatch: NoxUserPublic | null; results: NoxUserPublic[] }> {
  const qText = rawQuery.trim();
  if (!qText) return { exactNoxIdMatch: null, results: [] };

  if (session.authMode === 'local_api') {
    const res = await fetch(`/api/v1/users/search?q=${encodeURIComponent(qText)}`);
    const payload = await res.json();
    if (!res.ok) return { exactNoxIdMatch: null, results: [] };
    return {
      exactNoxIdMatch: payload.exactNoxIdMatch || null,
      results: Array.isArray(payload.results) ? payload.results : [],
    };
  }

  // Firebase Mode:
  const resultsMap = new Map<string, NoxUserPublic>();
  let exactNoxIdMatch: NoxUserPublic | null = null;
  const cleanNox = normalizeNoxId(qText);

  // 1) Exact NOX ID lookup via /nox_ids/{noxId} -> /users_public/{uid}
  if (isValidNoxIdFormat(cleanNox)) {
    try {
      const claimSnap = await getDoc(doc(db, 'nox_ids', cleanNox));
      if (claimSnap.exists()) {
        const targetUid = String(claimSnap.data().uid || '');
        if (targetUid) {
          const userSnap = await getDoc(doc(db, 'users_public', targetUid));
          if (userSnap.exists() && userSnap.data().isBanned !== true) {
            const d = userSnap.data();
            exactNoxIdMatch = {
              ...(d as Omit<NoxUserPublic, 'createdAt' | 'updatedAt'>),
              uid: userSnap.id,
              createdAt: toIso(d.createdAt),
              updatedAt: toIso(d.updatedAt),
            };
            resultsMap.set(exactNoxIdMatch.uid, exactNoxIdMatch);
          }
        }
      }
    } catch {
      // Ignore miss
    }
  }

  // 2) Opted-in Phone Lookup via hashed index (Zero PII stored/exposed)
  const looksLikePhone = /^[+0-9][0-9\s\-()]{6,}$/.test(qText);
  if (looksLikePhone) {
    try {
      const hash = await hashPhoneSha256(qText);
      if (hash) {
        const phoneIdx = await getDoc(doc(db, 'phone_search_index', hash));
        if (phoneIdx.exists() && phoneIdx.data().enabled === true) {
          const targetUid = String(phoneIdx.data().uid || '');
          if (targetUid && !resultsMap.has(targetUid)) {
            const userSnap = await getDoc(doc(db, 'users_public', targetUid));
            if (userSnap.exists() && userSnap.data().isBanned !== true) {
              const d = userSnap.data();
              resultsMap.set(userSnap.id, {
                ...(d as Omit<NoxUserPublic, 'createdAt' | 'updatedAt'>),
                uid: userSnap.id,
                createdAt: toIso(d.createdAt),
                updatedAt: toIso(d.updatedAt),
              });
            }
          }
        }
      }
    } catch {
      // Permission denied on non-enabled or non-existent phone hash is expected privacy behavior
    }
  }

  // 3) Name / Username / Partial NOX ID filter across public profiles (never reads users_private!)
  try {
    const lower = qText.toLowerCase();
    const publicUsers = await fetchPublicUsers(60);
    for (const u of publicUsers) {
      if (resultsMap.has(u.uid)) continue;
      const matchNox = u.noxId ? u.noxId.toLowerCase().includes(cleanNox) : false;
      const matchName = u.displayName.toLowerCase().includes(lower);
      const matchUser = u.username.toLowerCase().includes(lower.replace(/^@+/, ''));
      if (matchNox || matchName || matchUser) {
        resultsMap.set(u.uid, u);
      }
    }
  } catch {
    // non-fatal
  }

  return {
    exactNoxIdMatch,
    results: Array.from(resultsMap.values()).slice(0, 25),
  };
}

export async function fetchMyFriendRequests(
  session: NoxSessionUser,
): Promise<{ incoming: NoxFriendRequest[]; outgoing: NoxFriendRequest[] }> {
  if (session.authMode === 'local_api') {
    const res = await fetch('/api/v1/friends/requests', {
      headers: { Authorization: `Bearer ${session.token || ''}` },
    });
    if (!res.ok) return { incoming: [], outgoing: [] };
    const payload = await res.json();
    return {
      incoming: Array.isArray(payload.incoming) ? payload.incoming : [],
      outgoing: Array.isArray(payload.outgoing) ? payload.outgoing : [],
    };
  }

  try {
    const [inSnap, outSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'friend_requests'),
          where('targetUid', '==', session.uid),
          orderBy('createdAt', 'desc'),
          limit(30),
        ),
      ),
      getDocs(
        query(
          collection(db, 'friend_requests'),
          where('senderUid', '==', session.uid),
          orderBy('createdAt', 'desc'),
          limit(30),
        ),
      ),
    ]);
    const mapSnap = (docs: typeof inSnap.docs): NoxFriendRequest[] =>
      docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ...(data as Omit<NoxFriendRequest, 'id' | 'createdAt' | 'updatedAt'>),
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        };
      });
    return { incoming: mapSnap(inSnap.docs), outgoing: mapSnap(outSnap.docs) };
  } catch {
    return { incoming: [], outgoing: [] };
  }
}

export async function sendFriendRequest(
  session: NoxSessionUser,
  target: NoxUserPublic,
): Promise<void> {
  if (target.uid === session.uid) throw new Error('لا يمكنك إرسال طلب صداقة لنفسك.');
  if (session.authMode === 'local_api') {
    const res = await fetch('/api/v1/friends/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token || ''}`,
      },
      body: JSON.stringify({
        targetUid: target.uid,
        targetName: target.displayName,
        targetUsername: target.username,
      }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || 'تعذر إرسال طلب الصداقة.');
    return;
  }

  const reqId = [session.uid, target.uid].sort().join('_');
  try {
    const reqRef = doc(db, 'friend_requests', reqId);
    const existing = await getDoc(reqRef);
    if (existing.exists() && existing.data().status !== 'rejected') {
      throw new Error(
        existing.data().status === 'accepted' ? 'أنتما أصدقاء بالفعل.' : 'طلب الصداقة قيد الانتظار بالفعل.',
      );
    }
    const payload: Record<string, unknown> = {
      senderUid: session.uid,
      senderName: session.profile.displayName,
      senderUsername: session.profile.username,
      targetUid: target.uid,
      targetName: target.displayName,
      targetUsername: target.username,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (session.profile.noxId) payload.senderNoxId = session.profile.noxId;
    if (session.profile.avatarUrl) payload.senderAvatar = session.profile.avatarUrl;
    await setDoc(reqRef, payload);

    await addDoc(collection(db, 'notifications'), {
      recipientUid: target.uid,
      actorUid: session.uid,
      actorName: session.profile.displayName,
      type: 'friend_request',
      title: 'طلب صداقة جديد',
      body: `أرسل لك ${session.profile.displayName} طلب صداقة.`,
      targetModule: 'profile',
      targetId: session.uid,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('أصدقاء') || err.message.includes('الانتظار'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `friend_requests/${reqId}`);
  }
}

export async function respondFriendRequest(
  session: NoxSessionUser,
  request: NoxFriendRequest,
  decision: 'accepted' | 'rejected',
): Promise<void> {
  if (session.authMode === 'local_api') {
    const res = await fetch(`/api/v1/friends/requests/${encodeURIComponent(request.id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token || ''}`,
      },
      body: JSON.stringify({ status: decision }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || 'تعذر تحديث طلب الصداقة.');
    return;
  }

  try {
    await updateDoc(doc(db, 'friend_requests', request.id), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
    if (decision === 'accepted') {
      await Promise.all([
        updateDoc(doc(db, 'users_public', session.uid), {
          friendsCount: increment(1),
          updatedAt: serverTimestamp(),
        }),
        updateDoc(doc(db, 'users_public', request.senderUid), {
          friendsCount: increment(1),
          updatedAt: serverTimestamp(),
        }),
        addDoc(collection(db, 'notifications'), {
          recipientUid: request.senderUid,
          actorUid: session.uid,
          actorName: session.profile.displayName,
          type: 'friend_accept',
          title: 'تم قبول طلب الصداقة',
          body: `قبل ${session.profile.displayName} طلب صداقتك الآن.`,
          targetModule: 'profile',
          targetId: session.uid,
          read: false,
          createdAt: serverTimestamp(),
        }),
      ]);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `friend_requests/${request.id}`);
  }
}

export async function followUser(follower: NoxUserPublic, targetUid: string, localToken?: string): Promise<void> {
  if (localToken) {
    await fetch('/api/v1/follows', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localToken}`,
      },
      body: JSON.stringify({ targetUid }),
    });
    return;
  }
  const followId = `${follower.uid}_${targetUid}`;
  try {
    await setDoc(doc(db, 'follows', followId), {
      followerUid: follower.uid,
      targetUid,
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users_public', targetUid), {
      followersCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users_public', follower.uid), {
      followingCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'notifications'), {
      recipientUid: targetUid,
      actorUid: follower.uid,
      actorName: follower.displayName,
      type: 'follow',
      title: 'متابع جديد',
      body: `بدأ ${follower.displayName} بمتابعتك الآن.`,
      targetModule: 'profile',
      targetId: follower.uid,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function blockUser(blockerUid: string, blockedUid: string): Promise<void> {
  const blockId = `${blockerUid}_${blockedUid}`;
  try {
    await setDoc(doc(db, 'blocks', blockId), {
      blockerUid,
      blockedUid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `blocks/${blockId}`);
  }
}

// ---------------------------------------------------------------------------
// Posts (NOX HOME & NOX POSTS)
// ---------------------------------------------------------------------------
const postsFeedCache = new Map<string, NoxPost[]>();

export function getCachedPostsFeed(moduleFilter?: 'home' | 'posts'): NoxPost[] | null {
  return postsFeedCache.get(moduleFilter || 'all') || null;
}

export async function fetchPostsFeed(moduleFilter?: 'home' | 'posts'): Promise<NoxPost[]> {
  try {
    const q = query(
      collection(db, 'posts'),
      where('visibility', 'in', ['public', 'friends']),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxPost, 'id' | 'createdAt' | 'updatedAt'>),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
    const filtered = moduleFilter ? items.filter((p) => p.module === moduleFilter) : items;
    postsFeedCache.set(moduleFilter || 'all', filtered);
    return filtered;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'posts');
  }
}

export async function createPost(
  author: NoxUserPublic,
  input: {
    module: 'home' | 'posts';
    content: string;
    mediaUrl?: string;
    mediaType: 'none' | 'image' | 'video';
    visibility: 'public' | 'friends' | 'private';
    hashtags?: string[];
    quotePost?: NoxPost | null;
    pollQuestion?: string;
    pollOptions?: string[];
  },
): Promise<string> {
  try {
    const cleanPollQuestion = input.pollQuestion?.trim().slice(0, 180) || '';
    const cleanPollOptions = Array.isArray(input.pollOptions)
      ? input.pollOptions.map((o) => o.trim().slice(0, 80)).filter(Boolean).slice(0, 4)
      : [];
    const hasPoll = Boolean(cleanPollQuestion && cleanPollOptions.length >= 2);

    const payload: Record<string, unknown> = {
      authorUid: author.uid,
      authorUsername: author.username,
      authorName: author.displayName,
      authorAvatar: author.avatarUrl || NOX_ASSETS.emblem,
      authorVerified: author.verified,
      module: input.module,
      content: input.content.trim().slice(0, 2000),
      mediaType: input.mediaType,
      visibility: input.visibility,
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.mediaUrl) payload.mediaUrl = input.mediaUrl;
    if (input.hashtags && input.hashtags.length > 0) payload.hashtags = input.hashtags.slice(0, 10);
    if (input.quotePost) {
      payload.quotePostId = input.quotePost.id;
      payload.quoteAuthorName = input.quotePost.authorName;
      payload.quoteContent = input.quotePost.content.slice(0, 300);
    }
    if (hasPoll) {
      payload.pollQuestion = cleanPollQuestion;
      payload.pollOptions = cleanPollOptions;
      payload.pollCounts = cleanPollOptions.map(() => 0);
    }
    const ref = await addDoc(collection(db, 'posts'), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'posts');
  }
}

export async function fetchMyPostPollVote(postId: string, uid: string): Promise<number | null> {
  const localKey = `nox_poll_vote_${uid}_${postId}`;
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'poll_votes', uid));
    if (snap.exists()) {
      const idx = Number(snap.data().optionIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx <= 3) return idx;
    }
  } catch {
    // Fallback to localStorage cache if offline
  }
  try {
    const cached = localStorage.getItem(localKey);
    if (cached !== null) {
      const idx = Number(cached);
      if (Number.isInteger(idx) && idx >= 0 && idx <= 3) return idx;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export async function votePostPollAtomic(
  postId: string,
  optionIndex: number,
  userUid: string,
): Promise<number[]> {
  const safeIdx = Math.max(0, Math.min(3, Math.round(optionIndex)));
  const localKey = `nox_poll_vote_${userUid}_${postId}`;

  const nextCounts = await runTransaction(db, async (tx) => {
    const postRef = doc(db, 'posts', postId);
    const voteRef = doc(db, 'posts', postId, 'poll_votes', userUid);
    const [postSnap, voteSnap] = await Promise.all([tx.get(postRef), tx.get(voteRef)]);
    if (!postSnap.exists()) throw new Error('المنشور غير موجود.');
    const data = postSnap.data();
    const options = Array.isArray(data.pollOptions) ? data.pollOptions : [];
    const existingCounts = Array.isArray(data.pollCounts)
      ? data.pollCounts.map((n: unknown) => Math.max(0, Math.round(Number(n) || 0)))
      : options.map(() => 0);

    if (voteSnap.exists()) {
      return existingCounts;
    }
    if (safeIdx >= options.length) {
      throw new Error('خيار التصويت غير صالح.');
    }

    const updatedCounts = [...existingCounts];
    while (updatedCounts.length < options.length) updatedCounts.push(0);
    updatedCounts[safeIdx] = (updatedCounts[safeIdx] || 0) + 1;

    tx.set(voteRef, {
      userId: userUid,
      optionIndex: safeIdx,
      createdAt: serverTimestamp(),
    });
    tx.update(postRef, {
      pollCounts: updatedCounts,
      updatedAt: serverTimestamp(),
    });
    return updatedCounts;
  });

  try {
    localStorage.setItem(localKey, String(safeIdx));
  } catch {
    // ignore
  }
  return nextCounts;
}

export async function reactToPost(post: NoxPost, user: NoxUserPublic, type: 'like' | 'love' | 'bolt'): Promise<void> {
  const reactRef = doc(db, 'posts', post.id, 'reactions', user.uid);
  try {
    const existing = await getDoc(reactRef);
    if (!existing.exists()) {
      await setDoc(reactRef, { userId: user.uid, type, createdAt: serverTimestamp() });
      await updateDoc(doc(db, 'posts', post.id), {
        likesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      if (post.authorUid !== user.uid) {
        await addDoc(collection(db, 'notifications'), {
          recipientUid: post.authorUid,
          actorUid: user.uid,
          actorName: user.displayName,
          type: 'like',
          title: 'تفاعل جديد على منشورك',
          body: `تفاعل ${user.displayName} مع منشورك.`,
          targetModule: post.module,
          targetId: post.id,
          read: false,
          createdAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(reactRef, { userId: user.uid, type, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/reactions/${user.uid}`);
  }
}

export async function fetchPostComments(postId: string): Promise<NoxComment[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(50)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        authorUid: String(data.authorUid),
        authorName: String(data.authorName),
        authorUsername: String(data.authorUsername),
        content: String(data.content),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `posts/${postId}/comments`);
  }
}

export async function addPostComment(post: NoxPost, user: NoxUserPublic, content: string): Promise<void> {
  try {
    await addDoc(collection(db, 'posts', post.id, 'comments'), {
      authorUid: user.uid,
      authorName: user.displayName,
      authorUsername: user.username,
      content: content.trim().slice(0, 1000),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'posts', post.id), {
      commentsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `posts/${post.id}/comments`);
  }
}

export async function repostPost(postId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      sharesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function deletePost(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
  }
}

// ---------------------------------------------------------------------------
// Videos (NOX VIDEOS)
// ---------------------------------------------------------------------------
export async function fetchVideosFeed(): Promise<NoxVideo[]> {
  try {
    const q = query(
      collection(db, 'videos'),
      where('visibility', 'in', ['public', 'friends']),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxVideo, 'id' | 'createdAt'>),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'videos');
  }
}

export async function createVideo(
  author: NoxUserPublic,
  input: {
    title: string;
    description: string;
    posterUrl: string;
    videoUrl?: string;
    soundTitle?: string;
    hashtags?: string[];
    visibility: 'public' | 'friends' | 'private';
    durationSec?: number;
    isPaid?: boolean;
    priceNxc?: number;
  },
): Promise<string> {
  try {
    const cleanPrice = input.isPaid ? Math.max(1, Math.min(100000, Math.round(input.priceNxc || 0))) : 0;
    const isPaid = Boolean(input.isPaid && cleanPrice >= 1);
    const payload: Record<string, unknown> = {
      authorUid: author.uid,
      authorUsername: author.username,
      authorName: author.displayName,
      authorAvatar: author.avatarUrl || NOX_ASSETS.emblem,
      title: input.title.trim().slice(0, 160),
      description: input.description.trim().slice(0, 1000),
      posterUrl: input.posterUrl,
      soundTitle: input.soundTitle || 'الصوت الأصلي — NOX Studio',
      visibility: input.visibility,
      durationSec: input.durationSec || 30,
      isPaid,
      priceNxc: cleanPrice,
      unlocksCount: 0,
      likesCount: 0,
      commentsCount: 0,
      viewsCount: 0,
      createdAt: serverTimestamp(),
    };
    if (input.videoUrl) payload.videoUrl = input.videoUrl;
    if (input.hashtags && input.hashtags.length > 0) payload.hashtags = input.hashtags.slice(0, 10);
    const ref = await addDoc(collection(db, 'videos'), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'videos');
  }
}

export async function fetchMyUnlockedVideoIds(uid: string): Promise<Set<string>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'video_unlocks'), where('userId', '==', uid), limit(100)),
    );
    const ids = new Set<string>();
    snap.docs.forEach((d) => {
      const vid = d.data().videoId;
      if (typeof vid === 'string' && vid) ids.add(vid);
    });
    return ids;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'video_unlocks');
  }
}

export async function unlockPaidVideoAtomic(params: {
  buyer: NoxUserPublic;
  video: NoxVideo;
}): Promise<void> {
  const { buyer, video } = params;
  const priceNxc = Math.max(1, Math.min(100000, Math.round(video.priceNxc || 0)));
  if (buyer.uid === video.authorUid) return;

  const idempotencyKey = `video_unlock_${video.id}_${buyer.uid}`;
  const token = await getClientAuthToken();
  const idemRes = await fetch('/api/v1/wallet/idempotency-check', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ idempotencyKey }),
  });
  if (!idemRes.ok) {
    throw new Error('تم تنفيذ طلب فتح هذا الفيديو مسبقاً.');
  }

  let creatorCredited = false;
  try {
    await runTransaction(db, async (tx) => {
      const unlockRef = doc(db, 'video_unlocks', `${video.id}_${buyer.uid}`);
      const existingUnlock = await tx.get(unlockRef);
      if (existingUnlock.exists()) {
        return;
      }

      const buyerWalletRef = doc(db, 'wallets', buyer.uid);
      const buyerPubRef = doc(db, 'users_public', buyer.uid);
      const videoRef = doc(db, 'videos', video.id);
      const creatorWalletRef = doc(db, 'wallets', video.authorUid);
      const creatorPubRef = doc(db, 'users_public', video.authorUid);

      const buyerSnap = await tx.get(buyerWalletRef);
      const buyerPubSnap = await tx.get(buyerPubRef);
      const videoSnap = await tx.get(videoRef);
      const creatorWalletSnap = await tx.get(creatorWalletRef);
      const creatorPubSnap = await tx.get(creatorPubRef);

      if (!videoSnap.exists()) throw new Error('الفيديو غير موجود.');
      const actualPrice = Math.max(
        1,
        Math.round(Number(videoSnap.data().priceNxc || priceNxc)),
      );
      if (!buyerSnap.exists()) throw new Error('محفظتك غير مهيأة بعد.');
      const currentBalance = Number(buyerSnap.data().balanceNxc);
      const currentSpent = Number(buyerSnap.data().totalSpentNxc);
      if (currentBalance < actualPrice) {
        throw new Error(`رصيد NXC غير كافٍ (المطلوب ${actualPrice} NXC).`);
      }

      tx.update(buyerWalletRef, {
        balanceNxc: currentBalance - actualPrice,
        totalSpentNxc: currentSpent + actualPrice,
        updatedAt: serverTimestamp(),
      });

      if (buyerPubSnap.exists()) {
        const bp = buyerPubSnap.data();
        const gainedXp = Math.max(1, Math.round(actualPrice * 0.5));
        const nextXp = Number(bp.xp || 0) + gainedXp;
        tx.update(buyerPubRef, {
          supporterXp: Number(bp.supporterXp || 0) + actualPrice,
          xp: nextXp,
          level: Math.max(Number(bp.level || 1), calculateLevelFromProgressXp(nextXp)),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(unlockRef, {
        userId: buyer.uid,
        videoId: video.id,
        authorUid: video.authorUid,
        amountNxc: actualPrice,
        createdAt: serverTimestamp(),
      });

      tx.update(videoRef, {
        unlocksCount: increment(1),
      });

      tx.set(doc(collection(db, 'wallet_transactions')), {
        uid: buyer.uid,
        counterpartyUid: video.authorUid,
        type: 'video_unlock',
        amountNxc: actualPrice,
        direction: 'debit',
        referenceId: video.id,
        idempotencyKey,
        note: `فتح ريلز مدفوع: ${video.title.slice(0, 80)}`,
        createdAt: serverTimestamp(),
      });

      if (creatorWalletSnap.exists()) {
        creatorCredited = true;
        const cBal = Number(creatorWalletSnap.data().balanceNxc);
        const cEarned = Number(creatorWalletSnap.data().totalEarnedNxc);
        const cDiamonds = Number(creatorWalletSnap.data().earningsDiamonds || 0);
        tx.update(creatorWalletRef, {
          balanceNxc: cBal + actualPrice,
          totalEarnedNxc: cEarned + actualPrice,
          earningsDiamonds: cDiamonds + actualPrice * DIAMOND_PER_NXC,
          updatedAt: serverTimestamp(),
        });

        if (creatorPubSnap.exists()) {
          const cp = creatorPubSnap.data();
          const gainedRecXp = Math.max(1, Math.round(actualPrice * 0.6));
          const nextRecXp = Number(cp.xp || 0) + gainedRecXp;
          tx.update(creatorPubRef, {
            charmXp: Number(cp.charmXp || 0) + actualPrice * 2,
            xp: nextRecXp,
            level: Math.max(Number(cp.level || 1), calculateLevelFromProgressXp(nextRecXp)),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(doc(collection(db, 'wallet_transactions')), {
          uid: video.authorUid,
          counterpartyUid: buyer.uid,
          type: 'video_earning',
          amountNxc: actualPrice,
          direction: 'credit',
          referenceId: video.id,
          idempotencyKey: `${idempotencyKey}_cr`,
          note: `أرباح فتح ريلز مدفوع من ${buyer.displayName}`,
          createdAt: serverTimestamp(),
        });
      }
    });

    if (creatorCredited) {
      await addDoc(collection(db, 'notifications'), {
        recipientUid: video.authorUid,
        actorUid: buyer.uid,
        actorName: buyer.displayName,
        type: 'gift',
        title: `تم شراء ريلز مدفوع (+${priceNxc} NXC)`,
        body: `قام ${buyer.displayName} بفتح "${video.title.slice(0, 60)}" مقابل ${priceNxc} NXC.`,
        targetModule: 'videos',
        targetId: video.id,
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('رصيد') || err.message.includes('غير موجود') || err.message.includes('مسبقاً'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `video_unlocks/${video.id}_${buyer.uid}`);
  }
}

export async function likeVideo(video: NoxVideo, user: NoxUserPublic): Promise<void> {
  const likeRef = doc(db, 'videos', video.id, 'likes', user.uid);
  try {
    const snap = await getDoc(likeRef);
    if (!snap.exists()) {
      await setDoc(likeRef, { userId: user.uid, createdAt: serverTimestamp() });
      await updateDoc(doc(db, 'videos', video.id), { likesCount: increment(1) });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `videos/${video.id}/likes/${user.uid}`);
  }
}

export async function fetchVideoComments(videoId: string): Promise<NoxComment[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'videos', videoId, 'comments'), orderBy('createdAt', 'asc'), limit(50)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        authorUid: String(data.authorUid),
        authorName: String(data.authorName),
        authorUsername: String(data.authorUsername),
        content: String(data.content),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `videos/${videoId}/comments`);
  }
}

export async function addVideoComment(videoId: string, user: NoxUserPublic, content: string): Promise<void> {
  try {
    await addDoc(collection(db, 'videos', videoId, 'comments'), {
      authorUid: user.uid,
      authorName: user.displayName,
      authorUsername: user.username,
      content: content.trim().slice(0, 1000),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'videos', videoId), {
      commentsCount: increment(1),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `videos/${videoId}/comments`);
  }
}

// ---------------------------------------------------------------------------
// Daily Stories / Statuses (24h)
// ---------------------------------------------------------------------------
export async function fetchActiveStories(): Promise<NoxStory[]> {
  try {
    const q = query(
      collection(db, 'stories'),
      where('visibility', 'in', ['public', 'friends']),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    const now = Date.now();
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ...(data as Omit<NoxStory, 'id' | 'createdAt' | 'expiresAt'>),
          createdAt: toIso(data.createdAt),
          expiresAt: toIso(data.expiresAt),
        };
      })
      .filter((s) => new Date(s.expiresAt).getTime() > now);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'stories');
  }
}

export async function createStory(
  author: NoxUserPublic,
  input: {
    kind: 'text' | 'image' | 'video';
    text?: string;
    bgStyle?: NoxStory['bgStyle'];
    mediaUrl?: string;
    visibility: 'public' | 'friends';
  },
): Promise<string> {
  try {
    const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const payload: Record<string, unknown> = {
      authorUid: author.uid,
      authorUsername: author.username,
      authorName: author.displayName,
      authorAvatar: author.avatarUrl || NOX_ASSETS.emblem,
      authorVerified: author.verified,
      kind: input.kind,
      visibility: input.visibility,
      viewsCount: 0,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(expiresAtDate),
    };
    if (input.text?.trim()) payload.text = input.text.trim().slice(0, 600);
    if (input.bgStyle) payload.bgStyle = input.bgStyle;
    if (input.mediaUrl?.trim()) payload.mediaUrl = input.mediaUrl.trim().slice(0, 500);
    const ref = await addDoc(collection(db, 'stories'), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'stories');
  }
}

export async function markStoryViewed(storyId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'stories', storyId), {
      viewsCount: increment(1),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stories/${storyId}`);
  }
}

export async function deleteStory(storyId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'stories', storyId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stories/${storyId}`);
  }
}

// ---------------------------------------------------------------------------
// Chat (NOX CHAT)
// ---------------------------------------------------------------------------
const conversationsCache = new Map<string, NoxConversation[]>();
const conversationMessagesCache = new Map<string, NoxMessage[]>();

export function getCachedConversations(uid: string): NoxConversation[] | null {
  return conversationsCache.get(uid) || null;
}

export function getCachedConversationMessages(convId: string): NoxMessage[] | null {
  return conversationMessagesCache.get(convId) || null;
}

function mapConversationDoc(id: string, data: Record<string, unknown>): NoxConversation {
  return {
    id,
    type: (data.type === 'group' ? 'group' : 'direct') as NoxConversation['type'],
    title: String(data.title || 'محادثة NOX'),
    createdBy: String(data.createdBy || ''),
    lastMessage: data.lastMessage ? String(data.lastMessage) : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function fetchMyConversations(uid: string): Promise<NoxConversation[]> {
  try {
    const mapDocs = (docs: Awaited<ReturnType<typeof getDocs>>['docs']): NoxConversation[] =>
      docs.map((d) => mapConversationDoc(d.id, d.data() as Record<string, unknown>));

    const createdSnap = await getDocs(
      query(
        collection(db, 'conversations'),
        where('createdBy', '==', uid),
        orderBy('updatedAt', 'desc'),
        limit(30),
      ),
    );
    const byId = new Map<string, NoxConversation>();
    for (const c of mapDocs(createdSnap.docs)) {
      byId.set(c.id, c);
    }

    try {
      const partSnap = await getDocs(
        query(
          collection(db, 'conversations'),
          where('participantUids', 'array-contains', uid),
          limit(30),
        ),
      );
      for (const c of mapDocs(partSnap.docs)) {
        if (!byId.has(c.id)) byId.set(c.id, c);
      }
    } catch {
      // Fallback safely if participantUids query has no matching docs or permissions on legacy docs
    }

    const sorted = Array.from(byId.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    conversationsCache.set(uid, sorted);
    return sorted;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversations');
  }
}

export function subscribeMyConversations(
  uid: string,
  onUpdate: (items: NoxConversation[]) => void,
): Unsubscribe {
  const createdMap = new Map<string, NoxConversation>();
  const participantMap = new Map<string, NoxConversation>();

  const emit = () => {
    const merged = new Map<string, NoxConversation>(createdMap);
    for (const [id, conv] of participantMap.entries()) {
      if (!merged.has(id)) merged.set(id, conv);
    }
    const sorted = Array.from(merged.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    conversationsCache.set(uid, sorted);
    onUpdate(sorted);
  };

  const unsubCreated = onSnapshot(
    query(
      collection(db, 'conversations'),
      where('createdBy', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    ),
    (snap) => {
      createdMap.clear();
      snap.docs.forEach((d) => {
        createdMap.set(d.id, mapConversationDoc(d.id, d.data() as Record<string, unknown>));
      });
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'conversations');
      } catch (wrapped) {
        console.error(wrapped);
      }
    },
  );

  const unsubParticipant = onSnapshot(
    query(
      collection(db, 'conversations'),
      where('participantUids', 'array-contains', uid),
      limit(30),
    ),
    (snap) => {
      participantMap.clear();
      snap.docs.forEach((d) => {
        participantMap.set(d.id, mapConversationDoc(d.id, d.data() as Record<string, unknown>));
      });
      emit();
    },
    () => {
      // Safe fallback for legacy conversations lacking participantUids
    },
  );

  return () => {
    unsubCreated();
    unsubParticipant();
  };
}

export async function createConversation(
  creator: NoxUserPublic,
  title: string,
  type: 'direct' | 'group',
  partner?: NoxUserPublic | null,
): Promise<NoxConversation> {
  try {
    const batch = writeBatch(db);
    const convRef = doc(collection(db, 'conversations'));
    const participantUids =
      partner && partner.uid !== creator.uid ? [creator.uid, partner.uid] : [creator.uid];
    const cleanTitle = (title.trim() || 'محادثة NOX').slice(0, 120);
    const safeCreatorName = (creator.displayName || creator.username || 'مستخدم NOX').trim().slice(0, 80);
    const safeCreatorUsername = (creator.username || `nox_${creator.uid.slice(0, 6)}`).trim().slice(0, 40);

    batch.set(convRef, {
      type,
      title: cleanTitle,
      createdBy: creator.uid,
      participantUids,
      lastMessage: 'تم إنشاء المحادثة',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'conversations', convRef.id, 'members', creator.uid), {
      userId: creator.uid,
      displayName: safeCreatorName,
      username: safeCreatorUsername,
      role: 'owner',
      muted: false,
      joinedAt: serverTimestamp(),
    });

    if (partner && partner.uid !== creator.uid) {
      const safePartnerName = (partner.displayName || partner.username || 'عضو NOX').trim().slice(0, 80);
      const safePartnerUsername = (partner.username || `nox_${partner.uid.slice(0, 6)}`).trim().slice(0, 40);
      batch.set(doc(db, 'conversations', convRef.id, 'members', partner.uid), {
        userId: partner.uid,
        displayName: safePartnerName,
        username: safePartnerUsername,
        role: 'member',
        muted: false,
        joinedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      id: convRef.id,
      type,
      title: cleanTitle,
      createdBy: creator.uid,
      lastMessage: 'تم إنشاء المحادثة',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'conversations');
  }
}

export async function fetchConversationMessages(convId: string): Promise<NoxMessage[]> {
  try {
    const q = query(
      collection(db, 'conversations', convId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(80),
    );
    const snap = await getDocs(q);
    const items: NoxMessage[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        senderUid: String(data.senderUid),
        senderName: String(data.senderName),
        kind: data.kind,
        content: String(data.content),
        attachmentUrl: data.attachmentUrl ? String(data.attachmentUrl) : undefined,
        replyToId: data.replyToId ? String(data.replyToId) : undefined,
        viewOnce: typeof data.viewOnce === 'boolean' ? data.viewOnce : undefined,
        viewedOnceBy: data.viewedOnceBy ? String(data.viewedOnceBy) : undefined,
        viewedOnceAt: data.viewedOnceAt ? toIso(data.viewedOnceAt) : undefined,
        editedAt: data.editedAt ? toIso(data.editedAt) : undefined,
        createdAt: toIso(data.createdAt),
      };
    });
    conversationMessagesCache.set(convId, items);
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `conversations/${convId}/messages`);
  }
}

export function subscribeConversationMessages(
  convId: string,
  onUpdate: (items: NoxMessage[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'conversations', convId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(80),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: NoxMessage[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          senderUid: String(data.senderUid),
          senderName: String(data.senderName),
          kind: data.kind,
          content: String(data.content),
          attachmentUrl: data.attachmentUrl ? String(data.attachmentUrl) : undefined,
          replyToId: data.replyToId ? String(data.replyToId) : undefined,
          viewOnce: typeof data.viewOnce === 'boolean' ? data.viewOnce : undefined,
          viewedOnceBy: data.viewedOnceBy ? String(data.viewedOnceBy) : undefined,
          viewedOnceAt: data.viewedOnceAt ? toIso(data.viewedOnceAt) : undefined,
          editedAt: data.editedAt ? toIso(data.editedAt) : undefined,
          createdAt: toIso(data.createdAt),
        };
      });
      conversationMessagesCache.set(convId, items);
      onUpdate(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `conversations/${convId}/messages`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    },
  );
}

export async function sendChatMessage(
  convId: string,
  sender: NoxUserPublic,
  input: { kind: NoxMessage['kind']; content: string; attachmentUrl?: string; viewOnce?: boolean },
): Promise<NoxMessage> {
  try {
    const safeSenderName = (sender.displayName || sender.username || 'مستخدم NOX').trim().slice(0, 80);
    const safeContent = (input.content.trim() || '...').slice(0, 2000);
    const msgPayload: Record<string, unknown> = {
      senderUid: sender.uid,
      senderName: safeSenderName,
      kind: input.kind,
      content: safeContent,
      createdAt: serverTimestamp(),
    };
    if (input.attachmentUrl) msgPayload.attachmentUrl = input.attachmentUrl;
    if (input.viewOnce) msgPayload.viewOnce = true;

    const ref = await addDoc(collection(db, 'conversations', convId, 'messages'), msgPayload);
    await updateDoc(doc(db, 'conversations', convId), {
      lastMessage: (input.viewOnce ? '1️⃣ وسائط للعرض مرة واحدة' : safeContent).slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    return {
      id: ref.id,
      senderUid: sender.uid,
      senderName: safeSenderName,
      kind: input.kind,
      content: safeContent,
      attachmentUrl: input.attachmentUrl,
      viewOnce: input.viewOnce ? true : undefined,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${convId}/messages`);
  }
}

export async function editChatMessage(
  convId: string,
  messageId: string,
  nextContent: string,
): Promise<void> {
  const safeContent = nextContent.trim().slice(0, 2000);
  if (!safeContent) return;
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', messageId), {
      content: safeContent,
      editedAt: serverTimestamp(),
    });
    const cached = conversationMessagesCache.get(convId);
    if (cached) {
      const editedIso = new Date().toISOString();
      conversationMessagesCache.set(
        convId,
        cached.map((m) => (m.id === messageId ? { ...m, content: safeContent, editedAt: editedIso } : m)),
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${convId}/messages/${messageId}`);
  }
}

export async function markChatMessageViewedOnce(
  convId: string,
  messageId: string,
  viewerUid: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', messageId), {
      viewedOnceBy: viewerUid,
      viewedOnceAt: serverTimestamp(),
    });
    const cached = conversationMessagesCache.get(convId);
    if (cached) {
      const viewedIso = new Date().toISOString();
      conversationMessagesCache.set(
        convId,
        cached.map((m) =>
          m.id === messageId ? { ...m, viewedOnceBy: viewerUid, viewedOnceAt: viewedIso } : m,
        ),
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${convId}/messages/${messageId}`);
  }
}

export async function translateChatText(
  text: string,
  targetLang: string,
  sessionToken?: string,
): Promise<string> {
  const token = await getClientAuthToken(sessionToken);
  const res = await fetch('/api/v1/ai/translate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ text, targetLang }),
  });
  const data = (await res.json().catch(() => ({}))) as { translatedText?: string; error?: string };
  if (!res.ok || !data.translatedText) {
    throw new Error(data.error || 'تعذر إتمام الترجمة الفورية.');
  }
  return data.translatedText;
}

// ---------------------------------------------------------------------------
// Live Streaming (NOX LIVE)
// ---------------------------------------------------------------------------
export async function fetchLiveSessions(): Promise<NoxLiveSession[]> {
  try {
    const q = query(
      collection(db, 'live_sessions'),
      where('status', '==', 'live'),
      orderBy('createdAt', 'desc'),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxLiveSession, 'id' | 'createdAt'>),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'live_sessions');
  }
}

export async function startLiveSession(
  host: NoxUserPublic,
  title: string,
  mode: 'solo' | 'group',
  options?: {
    category?: 'chat' | 'music' | 'games' | 'vip';
    lockType?: 'open' | 'pin' | 'ticket';
    isLocked?: boolean;
    ticketPriceNxc?: number;
    maxSeats?: number;
  },
): Promise<NoxLiveSession> {
  const channelName = `nox_live_${host.uid.slice(0, 8)}_${Date.now().toString(36)}`;
  const category = options?.category || 'chat';
  const lockType = options?.lockType || 'open';
  const isLocked = Boolean(options?.isLocked && lockType !== 'open');
  const ticketPriceNxc = lockType === 'ticket' ? Math.max(0, Math.round(options?.ticketPriceNxc || 0)) : 0;
  const maxSeats = mode === 'group' ? Math.min(8, Math.max(2, options?.maxSeats || 6)) : 1;

  try {
    const ref = await addDoc(collection(db, 'live_sessions'), {
      hostUid: host.uid,
      hostName: host.displayName,
      hostUsername: host.username,
      ...(host.avatarUrl ? { hostAvatar: host.avatarUrl.slice(0, 500) } : {}),
      hostLevel: host.level || 1,
      title: title.trim().slice(0, 160),
      mode,
      category,
      status: 'live',
      channelName,
      coverUrl: host.avatarUrl || NOX_ASSETS.liveStage,
      lockType,
      isLocked,
      ticketPriceNxc,
      likesCount: 0,
      maxSeats,
      pkEnabled: false,
      pkHostScore: 0,
      pkOpponentScore: 0,
      viewerCount: 1,
      totalGiftsNxc: 0,
      createdAt: serverTimestamp(),
    });
    return {
      id: ref.id,
      hostUid: host.uid,
      hostName: host.displayName,
      hostUsername: host.username,
      hostAvatar: host.avatarUrl,
      hostLevel: host.level || 1,
      title: title.trim(),
      mode,
      category,
      status: 'live',
      channelName,
      coverUrl: host.avatarUrl || NOX_ASSETS.liveStage,
      lockType,
      isLocked,
      ticketPriceNxc,
      likesCount: 0,
      maxSeats,
      pkEnabled: false,
      pkHostScore: 0,
      pkOpponentScore: 0,
      viewerCount: 1,
      totalGiftsNxc: 0,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'live_sessions');
  }
}

export async function updateLiveSessionSettings(
  sessionId: string,
  updates: Partial<{
    title: string;
    lockType: 'open' | 'pin' | 'ticket';
    isLocked: boolean;
    ticketPriceNxc: number;
    pkEnabled: boolean;
    pkHostScore: number;
    pkOpponentScore: number;
    likesCount: number;
  }>,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'live_sessions', sessionId), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `live_sessions/${sessionId}`);
  }
}

export async function endLiveSession(sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'live_sessions', sessionId), {
      status: 'ended',
      endedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `live_sessions/${sessionId}`);
  }
}

export async function fetchLiveComments(sessionId: string): Promise<NoxLiveComment[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'live_sessions', sessionId, 'comments'), orderBy('createdAt', 'asc'), limit(60)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        authorUid: String(data.authorUid),
        authorName: String(data.authorName),
        content: String(data.content),
        kind: data.kind,
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `live_sessions/${sessionId}/comments`);
  }
}

export async function addLiveComment(
  sessionId: string,
  author: NoxUserPublic,
  content: string,
  kind: 'chat' | 'gift' | 'system' = 'chat',
): Promise<void> {
  try {
    await addDoc(collection(db, 'live_sessions', sessionId, 'comments'), {
      authorUid: author.uid,
      authorName: author.displayName,
      content: content.trim().slice(0, 500),
      kind,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `live_sessions/${sessionId}/comments`);
  }
}

export async function fetchLiveGuests(sessionId: string): Promise<NoxLiveGuest[]> {
  try {
    const snap = await getDocs(query(collection(db, 'live_sessions', sessionId, 'guests'), limit(20)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid),
        displayName: String(data.displayName),
        status: data.status,
        micOn: Boolean(data.micOn),
        camOn: Boolean(data.camOn),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `live_sessions/${sessionId}/guests`);
  }
}

export async function updateLiveGuestSeat(
  sessionId: string,
  guestUid: string,
  displayName: string,
  status: NoxLiveGuest['status'],
  micOn = true,
  camOn = true,
): Promise<void> {
  try {
    await setDoc(doc(db, 'live_sessions', sessionId, 'guests', guestUid), {
      uid: guestUid,
      displayName,
      status,
      micOn,
      camOn,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `live_sessions/${sessionId}/guests/${guestUid}`);
  }
}

// ---------------------------------------------------------------------------
// Wallet, Gifts, Packages & Orange Cash Recharge (Firestore Atomic)
// ---------------------------------------------------------------------------
export async function fetchMyWallet(uid: string): Promise<NoxWallet | null> {
  try {
    const snap = await getDoc(doc(db, 'wallets', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: d.uid,
      balanceNxc: Number(d.balanceNxc),
      totalEarnedNxc: Number(d.totalEarnedNxc),
      totalSpentNxc: Number(d.totalSpentNxc),
      earningsDiamonds: Number(d.earningsDiamonds || 0),
      withdrawnNxc: Number(d.withdrawnNxc || 0),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `wallets/${uid}`);
  }
}

export async function fetchMyTransactions(uid: string): Promise<NoxWalletTx[]> {
  try {
    const q = query(
      collection(db, 'wallet_transactions'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxWalletTx, 'id' | 'createdAt'>),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'wallet_transactions');
  }
}

export async function fetchGiftCatalog(includeInactive = false): Promise<NoxGiftItem[]> {
  try {
    const q = includeInactive
      ? query(collection(db, 'gift_catalog'), limit(50))
      : query(collection(db, 'gift_catalog'), where('active', '==', true), limit(50));
    const snap = await getDocs(q);
    if (snap.empty) {
      return [
        { id: 'gift_bolt', name: 'شرارة البرق', iconKey: 'zap', priceNxc: 10, xpValue: 15, effectStyle: 'gold_spark', active: true, updatedAt: new Date().toISOString() },
        { id: 'gift_crown', name: 'تاج نوكس', iconKey: 'crown', priceNxc: 50, xpValue: 75, effectStyle: 'royal_burst', active: true, updatedAt: new Date().toISOString() },
        { id: 'gift_rocket', name: 'صاروخ البث', iconKey: 'rocket', priceNxc: 150, xpValue: 220, effectStyle: 'meteor_flare', active: true, updatedAt: new Date().toISOString() },
      ];
    }
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxGiftItem, 'id' | 'updatedAt'>),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'gift_catalog');
  }
}

export async function fetchNxcPackages(includeInactive = false): Promise<NoxPackage[]> {
  try {
    const q = includeInactive
      ? query(collection(db, 'nxc_packages'), limit(30))
      : query(collection(db, 'nxc_packages'), where('active', '==', true), limit(30));
    const snap = await getDocs(q);
    if (snap.empty) {
      return [
        { id: 'pkg_starter', title: 'باقة البداية', amountNxc: 100, bonusNxc: 10, priceEgp: 50, active: true, updatedAt: new Date().toISOString() },
        { id: 'pkg_pro', title: 'باقة المبدعين', amountNxc: 500, bonusNxc: 75, priceEgp: 220, active: true, updatedAt: new Date().toISOString() },
      ];
    }
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxPackage, 'id' | 'updatedAt'>),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'nxc_packages');
  }
}

export async function fetchSystemSettings(): Promise<NoxSystemSettings> {
  try {
    const snap = await getDoc(doc(db, 'system_settings', 'global'));
    if (!snap.exists()) {
      return {
        id: 'global',
        orangeCashNumber: '01200000000',
        orangeCashInstructions:
          'قم بالتحويل إلى رقم Orange Cash المعتمد ثم أدخل قيمة الشحن والرقم المرجعي للعملية لإرسال الطلب للمراجعة الإدارية.',
        liveEnabled: true,
        gamesMaxRooms: 100,
        gamesMaxPlayersPerRoom: 10,
        updatedAt: new Date().toISOString(),
      };
    }
    const d = snap.data();
    return {
      id: snap.id,
      ...(d as Omit<NoxSystemSettings, 'id' | 'updatedAt'>),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'system_settings/global');
  }
}

export async function sendGiftAtomic(params: {
  sender: NoxUserPublic;
  recipientUid: string;
  recipientName: string;
  gift: NoxGiftItem;
  contextLabel: string;
  liveSessionId?: string;
  authMode?: 'firebase' | 'local_api';
  token?: string;
}): Promise<void> {
  const { sender, recipientUid, recipientName, gift, contextLabel, liveSessionId, authMode, token: passedToken } = params;
  const idempotencyKey = `gift_${sender.uid}_${recipientUid}_${gift.id}_${Date.now()}`;

  if (authMode === 'local_api') {
    const res = await fetch('/api/v1/wallet/gift', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${passedToken || ''}`,
      },
      body: JSON.stringify({
        recipientUid,
        recipientName,
        giftId: gift.id,
        giftName: gift.name,
        amountNxc: gift.priceNxc,
        contextLabel,
        idempotencyKey,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'تعذر إرسال الهدية.');
    }
    return;
  }

  // Verify idempotency on server before committing atomic Firestore transaction
  const token = await getClientAuthToken(passedToken);
  const idemRes = await fetch('/api/v1/wallet/idempotency-check', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ idempotencyKey }),
  });
  if (!idemRes.ok) {
    throw new Error('تم منع تكرار عملية الإرسال.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const senderWalletRef = doc(db, 'wallets', sender.uid);
      const senderPubRef = doc(db, 'users_public', sender.uid);
      const recWalletRef = doc(db, 'wallets', recipientUid);
      const recPubRef = doc(db, 'users_public', recipientUid);

      const senderSnap = await tx.get(senderWalletRef);
      const senderPubSnap = await tx.get(senderPubRef);
      const recSnap = recipientUid !== sender.uid ? await tx.get(recWalletRef) : null;
      const recPubSnap = recipientUid !== sender.uid ? await tx.get(recPubRef) : null;

      if (!senderSnap.exists()) throw new Error('محفظتك غير مهيأة بعد.');
      const currentBalance = Number(senderSnap.data().balanceNxc);
      const currentSpent = Number(senderSnap.data().totalSpentNxc);
      if (currentBalance < gift.priceNxc) {
        throw new Error('رصيد NXC غير كافٍ لإرسال هذه الهدية.');
      }

      tx.update(senderWalletRef, {
        balanceNxc: currentBalance - gift.priceNxc,
        totalSpentNxc: currentSpent + gift.priceNxc,
        updatedAt: serverTimestamp(),
      });

      if (senderPubSnap.exists()) {
        const sp = senderPubSnap.data();
        const vipSpec = getVipSpec(Number(sp.vipTier || 0));
        const mult = vipSpec?.xpMultiplier || 1;
        const gainedXp = Math.max(1, Math.round((gift.xpValue || gift.priceNxc) * mult));
        const nextXp = Number(sp.xp || 0) + gainedXp;
        const nextSupporterXp = Number(sp.supporterXp || 0) + gift.priceNxc * 2;
        tx.update(senderPubRef, {
          giftsSentCount: Number(sp.giftsSentCount || 0) + 1,
          supporterXp: nextSupporterXp,
          xp: nextXp,
          level: Math.max(Number(sp.level || 1), calculateLevelFromProgressXp(nextXp)),
          updatedAt: serverTimestamp(),
        });
      }

      const txDebitRef = doc(collection(db, 'wallet_transactions'));
      tx.set(txDebitRef, {
        uid: sender.uid,
        counterpartyUid: recipientUid,
        type: 'gift_send',
        amountNxc: gift.priceNxc,
        direction: 'debit',
        referenceId: liveSessionId || recipientUid,
        idempotencyKey,
        note: `إرسال هدية ${gift.name} إلى ${recipientName} (${contextLabel})`,
        createdAt: serverTimestamp(),
      });

      if (recipientUid !== sender.uid && recSnap?.exists()) {
        const recBal = Number(recSnap.data().balanceNxc);
        const recEarned = Number(recSnap.data().totalEarnedNxc);
        const recDiamonds = Number(recSnap.data().earningsDiamonds || 0);
        tx.update(recWalletRef, {
          balanceNxc: recBal + gift.priceNxc,
          totalEarnedNxc: recEarned + gift.priceNxc,
          earningsDiamonds: recDiamonds + gift.priceNxc * DIAMOND_PER_NXC,
          updatedAt: serverTimestamp(),
        });

        if (recPubSnap?.exists()) {
          const rp = recPubSnap.data();
          const gainedRecXp = Math.max(1, Math.round((gift.xpValue || gift.priceNxc) * 0.8));
          const nextRecXp = Number(rp.xp || 0) + gainedRecXp;
          const nextCharmXp = Number(rp.charmXp || 0) + gift.priceNxc * 3;
          tx.update(recPubRef, {
            giftsReceivedCount: Number(rp.giftsReceivedCount || 0) + 1,
            charmXp: nextCharmXp,
            xp: nextRecXp,
            level: Math.max(Number(rp.level || 1), calculateLevelFromProgressXp(nextRecXp)),
            updatedAt: serverTimestamp(),
          });
        }

        const txCreditRef = doc(collection(db, 'wallet_transactions'));
        tx.set(txCreditRef, {
          uid: recipientUid,
          counterpartyUid: sender.uid,
          type: 'gift_receive',
          amountNxc: gift.priceNxc,
          direction: 'credit',
          referenceId: liveSessionId || sender.uid,
          idempotencyKey: `${idempotencyKey}_cr`,
          note: `استلام هدية ${gift.name} من ${sender.displayName}`,
          createdAt: serverTimestamp(),
        });
      }

      if (liveSessionId) {
        const liveRef = doc(db, 'live_sessions', liveSessionId);
        tx.update(liveRef, {
          totalGiftsNxc: increment(gift.priceNxc),
        });
      }
    });

    if (recipientUid !== sender.uid) {
      await addDoc(collection(db, 'notifications'), {
        recipientUid,
        actorUid: sender.uid,
        actorName: sender.displayName,
        type: 'gift',
        title: `وصلتك هدية ${gift.name}`,
        body: `أرسل لك ${sender.displayName} هدية بقيمة ${gift.priceNxc} NXC.`,
        targetModule: liveSessionId ? 'live' : 'wallet',
        targetId: liveSessionId || sender.uid,
        read: false,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('رصيد') || err.message.includes('تكرار'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'wallets/gift_transaction');
  }
}

export async function submitOrangeCashRechargeRequest(params: {
  user: NoxUserPublic;
  amountNxc: number;
  amountEgp: number;
  senderPhone: string;
  transferReference: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'recharge_requests'), {
      uid: params.user.uid,
      username: params.user.username,
      amountNxc: Math.round(params.amountNxc),
      amountEgp: Math.round(params.amountEgp),
      senderPhone: params.senderPhone.trim(),
      transferReference: params.transferReference.trim(),
      status: 'pending',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'recharge_requests');
  }
}

export async function fetchRechargeRequests(uid: string, isAdmin: boolean): Promise<NoxRechargeRequest[]> {
  try {
    const q = isAdmin
      ? query(collection(db, 'recharge_requests'), orderBy('createdAt', 'desc'), limit(50))
      : query(
          collection(db, 'recharge_requests'),
          where('uid', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(30),
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxRechargeRequest, 'id' | 'createdAt' | 'reviewedAt'>),
        createdAt: toIso(data.createdAt),
        reviewedAt: data.reviewedAt ? toIso(data.reviewedAt) : undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'recharge_requests');
  }
}

export async function approveRechargeRequestAtomic(
  reqItem: NoxRechargeRequest,
  adminUid: string,
  adminEmail: string,
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const reqRef = doc(db, 'recharge_requests', reqItem.id);
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) throw new Error('الطلب غير موجود.');
      if (reqSnap.data().status !== 'pending') {
        throw new Error('تمت مراجعة هذا الطلب مسبقاً ولا يمكن اعتماده مرتين.');
      }

      const walletRef = doc(db, 'wallets', reqItem.uid);
      const walletSnap = await tx.get(walletRef);
      if (!walletSnap.exists()) throw new Error('محفظة المستخدم غير موجودة.');

      const curBal = Number(walletSnap.data().balanceNxc);
      const curEarned = Number(walletSnap.data().totalEarnedNxc);

      tx.update(reqRef, {
        status: 'approved',
        reviewedBy: adminUid,
        reviewNote: 'تم التحقق من التحويل وإضافة الرصيد',
        reviewedAt: serverTimestamp(),
      });

      tx.update(walletRef, {
        balanceNxc: curBal + reqItem.amountNxc,
        totalEarnedNxc: curEarned + reqItem.amountNxc,
        updatedAt: serverTimestamp(),
      });

      const txRef = doc(collection(db, 'wallet_transactions'));
      tx.set(txRef, {
        uid: reqItem.uid,
        counterpartyUid: adminUid,
        type: 'recharge',
        amountNxc: reqItem.amountNxc,
        direction: 'credit',
        referenceId: reqItem.id,
        idempotencyKey: `recharge_approve_${reqItem.id}`,
        note: `شحن يدوي Orange Cash (مرجع: ${reqItem.transferReference})`,
        createdAt: serverTimestamp(),
      });

      const auditRef = doc(collection(db, 'admin_audit_logs'));
      tx.set(auditRef, {
        adminUid,
        adminEmail,
        action: 'APPROVE_RECHARGE',
        targetType: 'recharge_requests',
        targetId: reqItem.id,
        details: `اعتماد شحن ${reqItem.amountNxc} NXC للمستخدم @${reqItem.username}`,
        createdAt: serverTimestamp(),
      });
    });

    await addDoc(collection(db, 'notifications'), {
      recipientUid: reqItem.uid,
      actorUid: adminUid,
      actorName: 'إدارة NOX المالية',
      type: 'recharge',
      title: 'تمت الموافقة على طلب الشحن',
      body: `تمت إضافة ${reqItem.amountNxc} NXC إلى محفظتك عبر Orange Cash.`,
      targetModule: 'wallet',
      targetId: reqItem.id,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('مسبقاً')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `recharge_requests/${reqItem.id}`);
  }
}

export async function rejectRechargeRequest(
  reqItem: NoxRechargeRequest,
  adminUid: string,
  adminEmail: string,
  note: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'recharge_requests', reqItem.id), {
      status: 'rejected',
      reviewedBy: adminUid,
      reviewNote: note || 'تعذر مطابقة رقم المرجع',
      reviewedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'admin_audit_logs'), {
      adminUid,
      adminEmail,
      action: 'REJECT_RECHARGE',
      targetType: 'recharge_requests',
      targetId: reqItem.id,
      details: `رفض طلب شحن @${reqItem.username}: ${note}`,
      createdAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'notifications'), {
      recipientUid: reqItem.uid,
      actorUid: adminUid,
      actorName: 'إدارة NOX المالية',
      type: 'recharge',
      title: 'تم رفض طلب الشحن',
      body: note || 'يرجى التحقق من رقم المرجع وإعادة الإرسال.',
      targetModule: 'wallet',
      targetId: reqItem.id,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `recharge_requests/${reqItem.id}`);
  }
}

// ---------------------------------------------------------------------------
// Notifications & Moderation Reports
// ---------------------------------------------------------------------------
export async function fetchMyNotifications(uid: string): Promise<NoxNotification[]> {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxNotification, 'id' | 'createdAt'>),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function submitReport(
  reporterUid: string,
  targetType: NoxReport['targetType'],
  targetId: string,
  reason: string,
): Promise<void> {
  try {
    await addDoc(collection(db, 'moderation_reports'), {
      reporterUid,
      targetType,
      targetId,
      reason: reason.trim().slice(0, 500),
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'moderation_reports');
  }
}

// ---------------------------------------------------------------------------
// Admin Operations (RBAC Protected in firestore.rules)
// ---------------------------------------------------------------------------
export async function adminSaveSystemSettings(
  adminUid: string,
  adminEmail: string,
  settings: Omit<NoxSystemSettings, 'id' | 'updatedAt' | 'updatedBy'>,
): Promise<void> {
  try {
    await setDoc(doc(db, 'system_settings', 'global'), {
      ...settings,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'admin_audit_logs'), {
      adminUid,
      adminEmail,
      action: 'UPDATE_SYSTEM_SETTINGS',
      targetType: 'system_settings',
      targetId: 'global',
      details: `تحديث رقم Orange Cash إلى ${settings.orangeCashNumber}`,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'system_settings/global');
  }
}

export async function adminUpsertGift(
  adminUid: string,
  adminEmail: string,
  gift: Omit<NoxGiftItem, 'updatedAt'>,
): Promise<void> {
  try {
    await setDoc(doc(db, 'gift_catalog', gift.id), {
      name: gift.name,
      iconKey: gift.iconKey,
      priceNxc: Number(gift.priceNxc),
      xpValue: Number(gift.xpValue),
      effectStyle: gift.effectStyle || 'gold_spark',
      active: gift.active,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'admin_audit_logs'), {
      adminUid,
      adminEmail,
      action: 'UPSERT_GIFT',
      targetType: 'gift_catalog',
      targetId: gift.id,
      details: `تحديث الهدية ${gift.name} بسعر ${gift.priceNxc} NXC`,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `gift_catalog/${gift.id}`);
  }
}

export async function adminUpsertPackage(
  adminUid: string,
  adminEmail: string,
  pkg: Omit<NoxPackage, 'updatedAt'>,
): Promise<void> {
  try {
    await setDoc(doc(db, 'nxc_packages', pkg.id), {
      title: pkg.title,
      amountNxc: Number(pkg.amountNxc),
      bonusNxc: Number(pkg.bonusNxc),
      priceEgp: Number(pkg.priceEgp),
      active: pkg.active,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'admin_audit_logs'), {
      adminUid,
      adminEmail,
      action: 'UPSERT_PACKAGE',
      targetType: 'nxc_packages',
      targetId: pkg.id,
      details: `تحديث الباقة ${pkg.title} (${pkg.amountNxc} NXC / ${pkg.priceEgp} EGP)`,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `nxc_packages/${pkg.id}`);
  }
}

export async function adminToggleUserStatus(
  adminUid: string,
  adminEmail: string,
  targetUser: NoxUserPublic,
  field: 'verified' | 'isBanned',
): Promise<void> {
  const nextVal = !targetUser[field];
  try {
    await updateDoc(doc(db, 'users_public', targetUser.uid), {
      [field]: nextVal,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'admin_audit_logs'), {
      adminUid,
      adminEmail,
      action: field === 'verified' ? 'TOGGLE_VERIFY_USER' : 'TOGGLE_BAN_USER',
      targetType: 'users_public',
      targetId: targetUser.uid,
      details: `${field}=${String(nextVal)} للمستخدم @${targetUser.username}`,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users_public/${targetUser.uid}`);
  }
}

export async function fetchReportsForAdmin(): Promise<NoxReport[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'moderation_reports'), orderBy('createdAt', 'desc'), limit(50)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxReport, 'id' | 'createdAt'>),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'moderation_reports');
  }
}

export async function resolveReportAdmin(
  reportId: string,
  status: 'resolved' | 'dismissed',
  adminUid: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'moderation_reports', reportId), {
      status,
      resolvedBy: adminUid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `moderation_reports/${reportId}`);
  }
}

export async function fetchAuditLogsForAdmin(): Promise<NoxAuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'admin_audit_logs'), orderBy('createdAt', 'desc'), limit(50)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxAuditLog, 'id' | 'createdAt'>),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_audit_logs');
  }
}

// ---------------------------------------------------------------------------
// Sugo-Style Upgrades: Frames, VIP Ranks, Creator Payouts & Leaderboards
// ---------------------------------------------------------------------------
export async function equipAvatarFrame(
  session: NoxSessionUser,
  frameId: KissFrameStyle,
): Promise<KissFrameStyle> {
  if (session.authMode === 'local_api') {
    const res = await fetch('/api/v1/auth/frame', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token || ''}`,
      },
      body: JSON.stringify({ frameId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر تفعيل الإطار.');
    return frameId;
  }

  try {
    await updateDoc(doc(db, 'users_public', session.uid), {
      activeFrame: frameId,
      updatedAt: serverTimestamp(),
    });
    return frameId;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users_public/${session.uid}`);
  }
}

export async function purchaseAvatarFrameAtomic(
  session: NoxSessionUser,
  frameId: KissFrameStyle,
): Promise<{ ownedFrames: KissFrameStyle[]; activeFrame: KissFrameStyle }> {
  const frame = getFrameSpec(frameId);
  if (BASE_FREE_FRAMES.includes(frameId) || frame.priceNxc <= 0) {
    await equipAvatarFrame(session, frameId);
    const prevOwned = session.profile.ownedFrames || [];
    return { ownedFrames: prevOwned, activeFrame: frameId };
  }

  if (session.authMode === 'local_api') {
    const res = await fetch('/api/v1/wallet/purchase-frame', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token || ''}`,
      },
      body: JSON.stringify({ frameId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر شراء الإطار.');
    return {
      ownedFrames: data.ownedFrames || [frameId],
      activeFrame: data.activeFrame || frameId,
    };
  }

  try {
    let nextOwned: KissFrameStyle[] = [];
    await runTransaction(db, async (tx) => {
      const walletRef = doc(db, 'wallets', session.uid);
      const userRef = doc(db, 'users_public', session.uid);
      const [wSnap, uSnap] = await Promise.all([tx.get(walletRef), tx.get(userRef)]);
      if (!wSnap.exists() || !uSnap.exists()) throw new Error('الحساب غير مهيأ بالكامل.');

      const curBal = Number(wSnap.data().balanceNxc || 0);
      const curSpent = Number(wSnap.data().totalSpentNxc || 0);
      if (curBal < frame.priceNxc) {
        throw new Error(`رصيد NXC غير كافٍ. تحتاج ${frame.priceNxc} NXC لشراء إطار ${frame.name}.`);
      }

      const uData = uSnap.data();
      const existingOwned = Array.isArray(uData.ownedFrames) ? (uData.ownedFrames as KissFrameStyle[]) : [];
      nextOwned = existingOwned.includes(frameId) ? existingOwned : [...existingOwned, frameId].slice(0, 20);
      const nextXp = Number(uData.xp || 0) + Math.round(frame.priceNxc * 0.5);
      const nextSupporterXp = Number(uData.supporterXp || 0) + frame.priceNxc;

      tx.update(walletRef, {
        balanceNxc: curBal - frame.priceNxc,
        totalSpentNxc: curSpent + frame.priceNxc,
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        ownedFrames: nextOwned,
        activeFrame: frameId,
        supporterXp: nextSupporterXp,
        xp: nextXp,
        level: Math.max(Number(uData.level || 1), calculateLevelFromProgressXp(nextXp)),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(collection(db, 'wallet_transactions')), {
        uid: session.uid,
        type: 'frame_purchase',
        amountNxc: frame.priceNxc,
        direction: 'debit',
        referenceId: frameId,
        idempotencyKey: `frame_${session.uid}_${frameId}_${Date.now()}`,
        note: `شراء وتفعيل إطار ${frame.name}`,
        createdAt: serverTimestamp(),
      });
    });

    return { ownedFrames: nextOwned, activeFrame: frameId };
  } catch (err) {
    if (err instanceof Error && err.message.includes('رصيد')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `users_public/${session.uid}`);
  }
}

export async function upgradeVipTierAtomic(
  session: NoxSessionUser,
  targetTier: number,
): Promise<{ vipTier: number; ownedFrames: KissFrameStyle[]; activeFrame: KissFrameStyle }> {
  const spec = getVipSpec(targetTier);
  if (!spec) throw new Error('باقة VIP غير صالحة.');

  if (session.authMode === 'local_api') {
    const res = await fetch('/api/v1/wallet/upgrade-vip', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token || ''}`,
      },
      body: JSON.stringify({ targetTier }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر ترقية VIP.');
    return {
      vipTier: Number(data.vipTier || targetTier),
      ownedFrames: data.ownedFrames || [],
      activeFrame: data.activeFrame || session.profile.activeFrame || 'royal_gold',
    };
  }

  try {
    let resultOwned: KissFrameStyle[] = [];
    let resultFrame: KissFrameStyle = session.profile.activeFrame || 'royal_gold';

    await runTransaction(db, async (tx) => {
      const walletRef = doc(db, 'wallets', session.uid);
      const userRef = doc(db, 'users_public', session.uid);
      const [wSnap, uSnap] = await Promise.all([tx.get(walletRef), tx.get(userRef)]);
      if (!wSnap.exists() || !uSnap.exists()) throw new Error('المحفظة أو الملف الشخصي غير مهيأ.');

      const curBal = Number(wSnap.data().balanceNxc || 0);
      const curSpent = Number(wSnap.data().totalSpentNxc || 0);
      if (curBal < spec.priceNxc) {
        throw new Error(`رصيد NXC غير كافٍ. تحتاج ${spec.priceNxc} NXC للترقية إلى ${spec.name}.`);
      }

      const uData = uSnap.data();
      const existingOwned = Array.isArray(uData.ownedFrames) ? (uData.ownedFrames as KissFrameStyle[]) : [];
      resultOwned =
        spec.unlockedFrameId && !existingOwned.includes(spec.unlockedFrameId)
          ? [...existingOwned, spec.unlockedFrameId].slice(0, 20)
          : existingOwned;
      resultFrame = spec.unlockedFrameId || (uData.activeFrame as KissFrameStyle) || 'royal_gold';

      const expiresAt = Timestamp.fromDate(new Date(Date.now() + spec.durationDays * 86_400_000));
      const nextXp = Number(uData.xp || 0) + Math.round(spec.priceNxc * 0.6);
      const nextSupporterXp = Number(uData.supporterXp || 0) + spec.priceNxc;

      tx.update(walletRef, {
        balanceNxc: curBal - spec.priceNxc,
        totalSpentNxc: curSpent + spec.priceNxc,
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        vipTier: Math.max(Number(uData.vipTier || 0), targetTier),
        vipExpiresAt: expiresAt,
        ownedFrames: resultOwned,
        activeFrame: resultFrame,
        supporterXp: nextSupporterXp,
        xp: nextXp,
        level: Math.max(Number(uData.level || 1), calculateLevelFromProgressXp(nextXp)),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(collection(db, 'wallet_transactions')), {
        uid: session.uid,
        type: 'vip_upgrade',
        amountNxc: spec.priceNxc,
        direction: 'debit',
        referenceId: `vip_${targetTier}`,
        idempotencyKey: `vip_${session.uid}_${targetTier}_${Date.now()}`,
        note: `ترقية الحساب إلى VIP ${targetTier} (${spec.name})`,
        createdAt: serverTimestamp(),
      });
    });

    return { vipTier: targetTier, ownedFrames: resultOwned, activeFrame: resultFrame };
  } catch (err) {
    if (err instanceof Error && err.message.includes('رصيد')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `users_public/${session.uid}`);
  }
}

export async function submitCreatorPayoutRequest(params: {
  session: NoxSessionUser;
  diamondsRequested: number;
  method: NoxPayoutRequest['method'];
  destination: string;
}): Promise<void> {
  const { session, diamondsRequested, method, destination } = params;
  const cleanDiamonds = Math.round(diamondsRequested);
  if (!Number.isFinite(cleanDiamonds) || cleanDiamonds < MIN_PAYOUT_DIAMONDS) {
    throw new Error(`الحد الأدنى لسحب أرباح المبدعين هو ${MIN_PAYOUT_DIAMONDS} ماسة.`);
  }
  const cleanDest = destination.trim();
  if (cleanDest.length < 4) {
    throw new Error('يرجى إدخال رقم المحفظة أو الحساب البنكي بشكل صحيح.');
  }

  const amountNxc = Math.max(1, Math.round(cleanDiamonds / DIAMOND_PER_NXC));
  const amountEgp = Math.round((cleanDiamonds / 100) * EGP_PER_100_DIAMONDS * 100) / 100;

  if (session.authMode === 'local_api') {
    const res = await fetch('/api/v1/wallet/payout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token || ''}`,
      },
      body: JSON.stringify({ diamondsRequested: cleanDiamonds, method, destination: cleanDest }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر إرسال طلب السحب.');
    return;
  }

  try {
    await runTransaction(db, async (tx) => {
      const walletRef = doc(db, 'wallets', session.uid);
      const wSnap = await tx.get(walletRef);
      if (!wSnap.exists()) throw new Error('المحفظة غير موجودة.');

      const curDiamonds = Number(wSnap.data().earningsDiamonds || 0);
      const curWithdrawn = Number(wSnap.data().withdrawnNxc || 0);
      if (curDiamonds < cleanDiamonds) {
        throw new Error(`رصيد الماسات غير كافٍ. المتاح للسحب حالياً ${curDiamonds} 💎.`);
      }

      tx.update(walletRef, {
        earningsDiamonds: curDiamonds - cleanDiamonds,
        withdrawnNxc: curWithdrawn + amountNxc,
        updatedAt: serverTimestamp(),
      });

      const payoutRef = doc(collection(db, 'payout_requests'));
      tx.set(payoutRef, {
        uid: session.uid,
        username: session.profile.username,
        displayName: session.profile.displayName,
        diamondsRequested: cleanDiamonds,
        amountNxc,
        amountEgp,
        method,
        destination: cleanDest.slice(0, 140),
        status: 'pending',
        createdAt: serverTimestamp(),
      });

      tx.set(doc(collection(db, 'wallet_transactions')), {
        uid: session.uid,
        type: 'creator_payout',
        amountNxc,
        direction: 'debit',
        referenceId: payoutRef.id,
        idempotencyKey: `payout_${session.uid}_${Date.now()}`,
        note: `طلب سحب أرباح ${cleanDiamonds} 💎 (${amountEgp} EGP) عبر ${method}`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('كافٍ') || err.message.includes('الأدنى'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'payout_requests');
  }
}

export async function fetchPayoutRequests(
  uid: string,
  isAdmin: boolean,
  token?: string,
): Promise<NoxPayoutRequest[]> {
  if (token) {
    try {
      const res = await fetch('/api/v1/wallet/payouts', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        return data.payouts || [];
      }
    } catch {
      return [];
    }
  }
  try {
    const q = isAdmin
      ? query(collection(db, 'payout_requests'), orderBy('createdAt', 'desc'), limit(50))
      : query(
          collection(db, 'payout_requests'),
          where('uid', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(30),
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...(data as Omit<NoxPayoutRequest, 'id' | 'createdAt' | 'reviewedAt'>),
        createdAt: toIso(data.createdAt),
        reviewedAt: data.reviewedAt ? toIso(data.reviewedAt) : undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payout_requests');
  }
}

export async function reviewPayoutRequestAtomic(
  reqItem: NoxPayoutRequest,
  nextStatus: 'approved' | 'paid' | 'rejected',
  adminUid: string,
  adminEmail: string,
  note: string,
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const reqRef = doc(db, 'payout_requests', reqItem.id);
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) throw new Error('طلب السحب غير موجود.');
      const currentStatus = reqSnap.data().status;
      if (currentStatus === 'paid' || currentStatus === 'rejected') {
        throw new Error('تم إغلاق طلب السحب مسبقاً.');
      }

      if (nextStatus === 'rejected') {
        const walletRef = doc(db, 'wallets', reqItem.uid);
        const wSnap = await tx.get(walletRef);
        if (wSnap.exists()) {
          tx.update(walletRef, {
            earningsDiamonds: Number(wSnap.data().earningsDiamonds || 0) + reqItem.diamondsRequested,
            withdrawnNxc: Math.max(0, Number(wSnap.data().withdrawnNxc || 0) - reqItem.amountNxc),
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.update(reqRef, {
        status: nextStatus,
        reviewedBy: adminUid,
        reviewNote: note || (nextStatus === 'rejected' ? 'مرفوض' : 'تمت المراجعة المالية'),
        reviewedAt: serverTimestamp(),
      });

      tx.set(doc(collection(db, 'admin_audit_logs')), {
        adminUid,
        adminEmail,
        action: `PAYOUT_${nextStatus.toUpperCase()}`,
        targetType: 'payout_requests',
        targetId: reqItem.id,
        details: `${nextStatus}: ${reqItem.diamondsRequested} 💎 (${reqItem.amountEgp} EGP) لـ @${reqItem.username}`,
        createdAt: serverTimestamp(),
      });
    });

    await addDoc(collection(db, 'notifications'), {
      recipientUid: reqItem.uid,
      actorUid: adminUid,
      actorName: 'إدارة أرباح NOX',
      type: 'admin',
      title:
        nextStatus === 'paid'
          ? 'تم تحويل أرباحك بنجاح'
          : nextStatus === 'approved'
          ? 'تمت الموافقة على طلب السحب'
          : 'تم رفض طلب السحب وإرجاع الماسات',
      body: `طلب سحب ${reqItem.diamondsRequested} 💎 (${reqItem.amountEgp} EGP).`,
      targetModule: 'wallet',
      targetId: reqItem.id,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('مسبقاً')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `payout_requests/${reqItem.id}`);
  }
}

export async function adminSetUserVipTier(
  adminUid: string,
  adminEmail: string,
  targetUser: NoxUserPublic,
  vipTier: number,
): Promise<void> {
  const safeTier = Math.max(0, Math.min(7, Math.round(vipTier)));
  const spec = getVipSpec(safeTier);
  const existingOwned = Array.isArray(targetUser.ownedFrames) ? targetUser.ownedFrames : [];
  const nextOwned =
    spec?.unlockedFrameId && !existingOwned.includes(spec.unlockedFrameId)
      ? [...existingOwned, spec.unlockedFrameId].slice(0, 20)
      : existingOwned;

  try {
    await updateDoc(doc(db, 'users_public', targetUser.uid), {
      vipTier: safeTier,
      ownedFrames: nextOwned,
      ...(spec?.unlockedFrameId ? { activeFrame: spec.unlockedFrameId } : {}),
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'admin_audit_logs'), {
      adminUid,
      adminEmail,
      action: 'ADMIN_SET_VIP',
      targetType: 'users_public',
      targetId: targetUser.uid,
      details: `تعيين VIP ${safeTier} للمستخدم @${targetUser.username}`,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users_public/${targetUser.uid}`);
  }
}

export async function fetchLeaderboardUsers(session: NoxSessionUser): Promise<NoxUserPublic[]> {
  if (session.authMode === 'local_api') {
    try {
      const res = await fetch('/api/v1/leaderboard');
      if (res.ok) {
        const data = await res.json();
        return data.users || [];
      }
    } catch {
      return [session.profile];
    }
  }
  return fetchPublicUsers(50);
}

// ---------------------------------------------------------------------------
// Daily App Gift (50 NXC Daily) & Arcade Mini-Games Rewards
// ---------------------------------------------------------------------------
export const DAILY_APP_GIFT_NXC = 50;
export const DAILY_STREAK_REWARDS = [50, 50, 50, 50, 50, 50, 50];

export const DAILY_QUESTS_CATALOG: NoxDailyQuestSpec[] = [];

function emptyDailyRewardsSnapshot(): NoxDailyRewardsSnapshot {
  const d = new Date();
  const todayKey = `${d.getUTCFullYear()}_${String(d.getUTCMonth() + 1).padStart(2, '0')}_${String(d.getUTCDate()).padStart(2, '0')}`;
  return {
    todayKey,
    streakCount: 0,
    checkedInToday: false,
    questProgress: {},
    claimedQuestIds: [],
    freeWheelUsedToday: false,
    arcadeWinsToday: 0,
  };
}

export async function fetchDailyRewardsState(session: NoxSessionUser): Promise<NoxDailyRewardsSnapshot> {
  try {
    const token = await getClientAuthToken(session.token);
    if (!token) return emptyDailyRewardsSnapshot();
    const res = await fetch('/api/v1/rewards/state', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return emptyDailyRewardsSnapshot();
    const data = await res.json();
    return data.snapshot || emptyDailyRewardsSnapshot();
  } catch {
    return emptyDailyRewardsSnapshot();
  }
}

export async function recordQuestProgressEvent(
  _session: NoxSessionUser,
  _questId: NoxQuestId,
  _amount = 1,
): Promise<NoxDailyRewardsSnapshot | null> {
  return null;
}

async function syncFirebaseRewardToFirestore(
  session: NoxSessionUser,
  params: {
    category: NoxRewardCategory;
    claimKey: string;
    amountNxc: number;
    xpAwarded: number;
    streakDay?: number;
    note?: string;
  },
): Promise<{ balanceNxc?: number; xp?: number; level?: number }> {
  if (session.authMode !== 'firebase') return {};
  const safeClaimId = `${session.uid}_${params.claimKey}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  const clampedNxc = Math.max(0, Math.min(100, Math.round(params.amountNxc)));
  const clampedXp = Math.max(0, Math.min(250, Math.round(params.xpAwarded)));

  try {
    return await runTransaction(db, async (tx) => {
      const claimRef = doc(db, 'reward_claims', safeClaimId);
      const userRef = doc(db, 'users_public', session.uid);
      const walletRef = doc(db, 'wallets', session.uid);

      const [claimSnap, userSnap, walletSnap] = await Promise.all([
        tx.get(claimRef),
        tx.get(userRef),
        clampedNxc > 0 ? tx.get(walletRef) : Promise.resolve(null),
      ]);

      if (claimSnap.exists()) {
        return {
          balanceNxc: walletSnap && walletSnap.exists() ? Number(walletSnap.data().balanceNxc || 0) : undefined,
          xp: userSnap.exists() ? Number(userSnap.data().xp || 0) : undefined,
          level: userSnap.exists() ? Number(userSnap.data().level || 1) : undefined,
        };
      }

      const existingXp = userSnap.exists() ? Number(userSnap.data().xp || 0) : session.profile.xp || 0;
      const existingLevel = userSnap.exists() ? Number(userSnap.data().level || 1) : session.profile.level || 1;
      const nextXp = existingXp + clampedXp;
      const nextLevel = Math.min(
        existingLevel + 2,
        Math.max(existingLevel, calculateLevelFromXp(nextXp)),
      );

      tx.set(claimRef, {
        uid: session.uid,
        category: params.category,
        claimKey: params.claimKey,
        amountNxc: clampedNxc,
        xpAwarded: clampedXp,
        ...(params.streakDay ? { streakDay: params.streakDay } : {}),
        ...(params.note ? { note: params.note.slice(0, 160) } : {}),
        createdAt: serverTimestamp(),
      });

      if (userSnap.exists()) {
        tx.update(userRef, {
          xp: nextXp,
          level: nextLevel,
          updatedAt: serverTimestamp(),
        });
      }

      let nextBalance: number | undefined;
      if (clampedNxc > 0 && walletSnap && walletSnap.exists()) {
        const curBalance = Number(walletSnap.data().balanceNxc || 0);
        const curEarned = Number(walletSnap.data().totalEarnedNxc || 0);
        nextBalance = curBalance + clampedNxc;
        tx.update(walletRef, {
          balanceNxc: nextBalance,
          totalEarnedNxc: curEarned + clampedNxc,
          lastRewardClaimId: safeClaimId,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(collection(db, 'wallet_transactions')), {
          uid: session.uid,
          type: 'game_reward',
          amountNxc: clampedNxc,
          direction: 'credit',
          referenceId: safeClaimId,
          idempotencyKey: safeClaimId,
          note: (params.note || 'هدية التطبيق اليومية · 50 عملة نوكس').slice(0, 200),
          createdAt: serverTimestamp(),
        });
      }

      return {
        balanceNxc: nextBalance,
        xp: nextXp,
        level: nextLevel,
      };
    });
  } catch {
    return {
      xp: (session.profile.xp || 0) + clampedXp,
      level: Math.max(session.profile.level || 1, calculateLevelFromXp((session.profile.xp || 0) + clampedXp)),
    };
  }
}

export interface RewardClaimOutcome {
  ok: boolean;
  category: NoxRewardCategory;
  claimKey: string;
  amountNxc: number;
  xpAwarded: number;
  streakDay?: number;
  note?: string;
  snapshot: NoxDailyRewardsSnapshot;
  balanceNxc?: number;
  xp?: number;
  level?: number;
  segmentIndex?: number;
  segmentLabel?: string;
  isFreeSpin?: boolean;
  practiceXpOnly?: boolean;
  passed?: boolean;
  score?: number;
  d1?: number;
  d2?: number;
  total?: number;
  won?: boolean;
  choice?: 'under7' | 'lucky7' | 'over7';
}

async function callRewardClaimApi(
  session: NoxSessionUser,
  body: Record<string, unknown>,
): Promise<RewardClaimOutcome> {
  const token = await getClientAuthToken(session.token);
  if (!token) {
    throw new Error('يرجى تسجيل الدخول للمطالبة بالمكافآت.');
  }
  const res = await fetch('/api/v1/rewards/claim', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as RewardClaimOutcome & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'تعذر معالجة المكافأة الآن.');
  }

  if (session.authMode === 'firebase') {
    const synced = await syncFirebaseRewardToFirestore(session, {
      category: data.category,
      claimKey: data.claimKey,
      amountNxc: data.amountNxc,
      xpAwarded: data.xpAwarded,
      streakDay: data.streakDay,
      note: data.note,
    });
    return {
      ...data,
      ...(synced.balanceNxc !== undefined ? { balanceNxc: synced.balanceNxc } : {}),
      ...(synced.xp !== undefined ? { xp: synced.xp } : {}),
      ...(synced.level !== undefined ? { level: synced.level } : {}),
    };
  }
  return data;
}

export async function claimDailyCheckInReward(session: NoxSessionUser): Promise<RewardClaimOutcome> {
  return callRewardClaimApi(session, { category: 'checkin' });
}

export async function claimQuestReward(
  session: NoxSessionUser,
  questId: NoxQuestId,
): Promise<RewardClaimOutcome> {
  return callRewardClaimApi(session, { category: 'quest', questId });
}

export async function playLuckyWheelReward(
  session: NoxSessionUser,
  paidSpin = false,
): Promise<RewardClaimOutcome> {
  return callRewardClaimApi(session, { category: 'wheel', paidSpin });
}

export async function submitTriviaDuelScore(
  session: NoxSessionUser,
  score: number,
): Promise<RewardClaimOutcome> {
  return callRewardClaimApi(session, { category: 'trivia', score });
}

export async function playRoyalDiceRoll(
  session: NoxSessionUser,
  choice: 'under7' | 'lucky7' | 'over7',
  stakeNxc = 0,
): Promise<RewardClaimOutcome> {
  return callRewardClaimApi(session, { category: 'dice', choice, stakeNxc });
}

// ---------------------------------------------------------------------------
// NOX Store (Amazon-style Marketplace in NXC Coin, Admin-Approved Merchants)
// ---------------------------------------------------------------------------
import type {
  NoxStoreCategory,
  NoxStoreMerchant,
  NoxStoreOrder,
  NoxStoreOrderStatus,
  NoxStoreProduct,
} from '../types/nox';

const DEFAULT_FLAGSHIP_MERCHANT: NoxStoreMerchant = {
  uid: 'nox_official_store',
  storeName: 'متجر نوكس الرسمي · NOX Flagship',
  ownerDisplayName: 'إدارة نوكس',
  ownerUsername: 'nox_market',
  category: 'electronics',
  description: 'المتجر المعتمد لإلكترونيات الفئة الرائدة والإكسسوارات الحصرية بعملة نوكس.',
  logoUrl: NOX_ASSETS.emblem,
  verified: true,
  active: true,
  addedByUid: 'system_admin',
  salesCount: 42,
  rating: 4.9,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const DEFAULT_SEEDED_PRODUCTS: NoxStoreProduct[] = [
  {
    id: 'prod_nox_headphones',
    merchantUid: 'nox_official_store',
    merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
    merchantVerified: true,
    title: 'سماعة رأس لاسلكية برو بعزل ضوضاء ذهبية — NOX Studio ANC',
    description: 'صوت محيطي فائق النقاء، بطارية تدوم 48 ساعة، لمسات معدنية ذهبية وتصميم مريح للأذن.',
    category: 'electronics',
    priceNxc: 450,
    originalPriceNxc: 580,
    stock: 25,
    imageUrl: NOX_ASSETS.storeHeadphones,
    shippingType: 'physical',
    shippingDays: 2,
    ratingAvg: 4.9,
    reviewsCount: 38,
    salesCount: 19,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_nox_smartwatch',
    merchantUid: 'nox_official_store',
    merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
    merchantVerified: true,
    title: 'ساعة ذكية تيتانيوم المقاومة للماء مع زجاج ياقوتي — NOX Titan',
    description: 'تتبع دقيق للنبض والرياضة، شاشة AMOLED ساطعة وإطار من التيتانيوم المصقول.',
    category: 'electronics',
    priceNxc: 680,
    originalPriceNxc: 820,
    stock: 18,
    imageUrl: NOX_ASSETS.storeSmartwatch,
    shippingType: 'physical',
    shippingDays: 2,
    ratingAvg: 4.8,
    reviewsCount: 24,
    salesCount: 14,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_nox_fragrance',
    merchantUid: 'nox_official_store',
    merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
    merchantVerified: true,
    title: 'عطر العنبر والعود الملكي الفاخر 100 مل — Lumin Amber',
    description: 'تركيبة شرقية دافئة من العنبر المدخن والخشب النادر بثبات يدوم طوال اليوم.',
    category: 'beauty',
    priceNxc: 320,
    originalPriceNxc: 400,
    stock: 30,
    imageUrl: NOX_ASSETS.storeFragrance,
    shippingType: 'physical',
    shippingDays: 3,
    ratingAvg: 4.9,
    reviewsCount: 52,
    salesCount: 31,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'prod_nox_sneaker',
    merchantUid: 'nox_official_store',
    merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
    merchantVerified: true,
    title: 'حذاء رياضي جلد طبيعي إصدار محدود — NOX Urban Low',
    description: 'تصميم عصري مريح من الجلد الطبيعي الفاخر مناسب للإطلالات اليومية الراقية.',
    category: 'fashion',
    priceNxc: 520,
    originalPriceNxc: 650,
    stock: 14,
    imageUrl: NOX_ASSETS.storeSneaker,
    shippingType: 'physical',
    shippingDays: 3,
    ratingAvg: 4.7,
    reviewsCount: 19,
    salesCount: 11,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export async function ensureStoreFlagshipSeeded(session: NoxSessionUser): Promise<void> {
  if (session.authMode !== 'firebase' || !session.isAdmin) return;
  try {
    const existing = await getDocs(query(collection(db, 'store_products'), limit(1)));
    if (!existing.empty) return;
    await setDoc(doc(db, 'store_merchants', session.uid), {
      uid: session.uid,
      storeName: 'متجر نوكس الرسمي · NOX Flagship',
      ownerDisplayName: session.profile.displayName,
      ownerUsername: session.profile.username,
      category: 'electronics',
      description: 'المتجر الرسمي المعتمد لإدارة NOX – نوكس ⚡',
      logoUrl: NOX_ASSETS.emblem,
      verified: true,
      active: true,
      addedByUid: session.uid,
      salesCount: 0,
      rating: 5,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const item of DEFAULT_SEEDED_PRODUCTS) {
      await setDoc(doc(db, 'store_products', item.id), {
        merchantUid: session.uid,
        merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
        merchantVerified: true,
        title: item.title,
        description: item.description,
        category: item.category,
        priceNxc: item.priceNxc,
        originalPriceNxc: item.originalPriceNxc || 0,
        stock: item.stock,
        imageUrl: item.imageUrl,
        shippingType: item.shippingType,
        shippingDays: item.shippingDays,
        ratingAvg: item.ratingAvg,
        reviewsCount: item.reviewsCount,
        salesCount: 0,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // ignore if offline
  }
}

export async function fetchStoreMerchants(session: NoxSessionUser): Promise<NoxStoreMerchant[]> {
  if (session.authMode === 'local_api') {
    const headers: Record<string, string> = {};
    if (session.token) headers.Authorization = `Bearer ${session.token}`;
    const res = await fetch('/api/v1/store/merchants', { headers });
    if (!res.ok) return [DEFAULT_FLAGSHIP_MERCHANT];
    const data = await res.json();
    return Array.isArray(data.merchants) ? data.merchants : [DEFAULT_FLAGSHIP_MERCHANT];
  }

  try {
    const q = session.isAdmin
      ? query(collection(db, 'store_merchants'), limit(100))
      : query(collection(db, 'store_merchants'), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: d.id,
        storeName: String(data.storeName || 'متجر نوكس'),
        ownerDisplayName: data.ownerDisplayName ? String(data.ownerDisplayName) : undefined,
        ownerUsername: data.ownerUsername ? String(data.ownerUsername) : undefined,
        category: (data.category || 'electronics') as NoxStoreCategory,
        description: data.description ? String(data.description) : undefined,
        logoUrl: data.logoUrl ? String(data.logoUrl) : undefined,
        verified: Boolean(data.verified),
        active: Boolean(data.active),
        addedByUid: String(data.addedByUid || ''),
        salesCount: Number(data.salesCount || 0),
        rating: Number(data.rating || 5),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch {
    return [DEFAULT_FLAGSHIP_MERCHANT];
  }
}

export async function adminUpsertStoreMerchant(
  session: NoxSessionUser,
  input: {
    uid: string;
    storeName: string;
    ownerDisplayName?: string;
    ownerUsername?: string;
    category: NoxStoreCategory;
    description?: string;
    logoUrl?: string;
    verified?: boolean;
    active?: boolean;
  },
): Promise<NoxStoreMerchant> {
  if (!session.isAdmin) {
    throw new Error('إضافة وإدارة التجار مسموحة لمدير التطبيق فقط.');
  }
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    const res = await fetch('/api/v1/store/merchants', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر حفظ بيانات التاجر.');
    return data.merchant;
  }

  const ref = doc(db, 'store_merchants', input.uid.trim());
  const existing = await getDoc(ref);
  const payload = {
    uid: input.uid.trim(),
    storeName: input.storeName.trim().slice(0, 80),
    ...(input.ownerDisplayName ? { ownerDisplayName: input.ownerDisplayName.slice(0, 80) } : {}),
    ...(input.ownerUsername ? { ownerUsername: input.ownerUsername.slice(0, 40) } : {}),
    category: input.category,
    ...(input.description ? { description: input.description.trim().slice(0, 400) } : {}),
    ...(input.logoUrl ? { logoUrl: input.logoUrl.trim().slice(0, 500) } : {}),
    verified: input.verified ?? true,
    active: input.active ?? true,
    addedByUid: session.uid,
    salesCount: existing.exists() ? Number(existing.data().salesCount || 0) : 0,
    rating: existing.exists() ? Number(existing.data().rating || 5) : 5,
    createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, payload, { merge: false });
  await addDoc(collection(db, 'admin_audit_logs'), {
    adminUid: session.uid,
    adminEmail: session.email || 'admin@nox',
    action: 'store_merchant_upsert',
    targetType: 'user',
    targetId: input.uid,
    details: `تعيين التاجر: ${input.storeName}`,
    createdAt: serverTimestamp(),
  });
  return {
    ...payload,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function adminToggleStoreMerchantActive(
  session: NoxSessionUser,
  merchantUid: string,
  nextActive: boolean,
): Promise<void> {
  if (!session.isAdmin) throw new Error('صلاحية الإدارة مطلوبة.');
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    const res = await fetch(`/api/v1/store/merchants/${merchantUid}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ active: nextActive }),
    });
    if (!res.ok) throw new Error('تعذر تحديث حالة التاجر.');
    return;
  }
  await updateDoc(doc(db, 'store_merchants', merchantUid), {
    active: nextActive,
    updatedAt: serverTimestamp(),
  });
}

export async function adminRemoveStoreMerchant(
  session: NoxSessionUser,
  merchantUid: string,
): Promise<void> {
  if (!session.isAdmin) throw new Error('صلاحية الإدارة مطلوبة.');
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    const res = await fetch(`/api/v1/store/merchants/${merchantUid}`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('تعذر إزالة التاجر.');
    return;
  }
  await deleteDoc(doc(db, 'store_merchants', merchantUid));
}

export async function fetchStoreProducts(
  session: NoxSessionUser,
  includeInactive = false,
): Promise<NoxStoreProduct[]> {
  if (session.authMode === 'local_api') {
    const res = await fetch(`/api/v1/store/products${includeInactive ? '?includeInactive=1' : ''}`);
    if (!res.ok) return DEFAULT_SEEDED_PRODUCTS;
    const data = await res.json();
    return Array.isArray(data.products) && data.products.length > 0 ? data.products : DEFAULT_SEEDED_PRODUCTS;
  }
  try {
    const q = session.isAdmin
      ? query(collection(db, 'store_products'), limit(100))
      : query(collection(db, 'store_products'), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) {
      return DEFAULT_SEEDED_PRODUCTS;
    }
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        merchantUid: String(data.merchantUid || ''),
        merchantStoreName: String(data.merchantStoreName || 'متجر نوكس'),
        merchantVerified: Boolean(data.merchantVerified),
        title: String(data.title || ''),
        description: String(data.description || ''),
        category: (data.category || 'electronics') as NoxStoreCategory,
        priceNxc: Number(data.priceNxc || 1),
        originalPriceNxc: data.originalPriceNxc ? Number(data.originalPriceNxc) : undefined,
        stock: Number(data.stock || 0),
        imageUrl: String(data.imageUrl || NOX_ASSETS.storeHeadphones),
        shippingType: data.shippingType === 'digital' ? 'digital' : 'physical',
        shippingDays: Number(data.shippingDays || 0),
        ratingAvg: Number(data.ratingAvg || 5),
        reviewsCount: Number(data.reviewsCount || 0),
        salesCount: Number(data.salesCount || 0),
        active: Boolean(data.active),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch {
    return DEFAULT_SEEDED_PRODUCTS;
  }
}

export async function createStoreProduct(
  session: NoxSessionUser,
  input: {
    merchantUid?: string;
    merchantStoreName?: string;
    title: string;
    description: string;
    category: NoxStoreCategory;
    priceNxc: number;
    originalPriceNxc?: number;
    stock: number;
    imageUrl: string;
    shippingType: 'physical' | 'digital';
    shippingDays: number;
  },
): Promise<NoxStoreProduct> {
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    const res = await fetch('/api/v1/store/products', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر نشر المنتج.');
    return data.product;
  }

  const targetMerchantUid = session.isAdmin && input.merchantUid ? input.merchantUid : session.uid;
  const merchantSnap = await getDoc(doc(db, 'store_merchants', targetMerchantUid));
  const storeName = merchantSnap.exists()
    ? String(merchantSnap.data().storeName)
    : input.merchantStoreName || session.profile.displayName || 'متجر نوكس';
  const ref = doc(collection(db, 'store_products'));
  const cleanOriginal =
    input.originalPriceNxc && input.originalPriceNxc > input.priceNxc
      ? Math.round(input.originalPriceNxc)
      : undefined;
  const payload = {
    merchantUid: targetMerchantUid,
    merchantStoreName: storeName.slice(0, 80),
    merchantVerified: merchantSnap.exists() ? Boolean(merchantSnap.data().verified) : true,
    title: input.title.trim().slice(0, 140),
    description: input.description.trim().slice(0, 1200),
    category: input.category,
    priceNxc: Math.max(1, Math.round(input.priceNxc)),
    ...(cleanOriginal ? { originalPriceNxc: cleanOriginal } : {}),
    stock: Math.max(0, Math.round(input.stock)),
    imageUrl: input.imageUrl.trim().slice(0, 500),
    shippingType: input.shippingType,
    shippingDays: input.shippingType === 'digital' ? 0 : Math.max(1, Math.round(input.shippingDays || 3)),
    ratingAvg: 5,
    reviewsCount: 0,
    salesCount: 0,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, payload);
  return {
    id: ref.id,
    ...payload,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteStoreProduct(session: NoxSessionUser, productId: string): Promise<void> {
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    const res = await fetch(`/api/v1/store/products/${productId}`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('تعذر حذف المنتج.');
    return;
  }
  await deleteDoc(doc(db, 'store_products', productId));
}

export async function purchaseStoreProductAtomic(
  session: NoxSessionUser,
  input: {
    product: NoxStoreProduct;
    quantity: number;
    recipientName: string;
    shippingPhone: string;
    shippingAddress: string;
    shippingCity: string;
    paymentMethod?: 'nxc' | 'cash';
    gpsLat?: number;
    gpsLng?: number;
  },
): Promise<{ order: NoxStoreOrder; balanceNxc?: number }> {
  const quantity = Math.max(1, Math.min(50, Math.round(input.quantity)));
  const paymentMethod = input.paymentMethod === 'cash' ? 'cash' : 'nxc';
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    const res = await fetch('/api/v1/store/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        productId: input.product.id,
        quantity,
        recipientName: input.recipientName,
        shippingPhone: input.shippingPhone,
        shippingAddress: input.shippingAddress,
        shippingCity: input.shippingCity,
        paymentMethod,
        ...(input.gpsLat !== undefined ? { gpsLat: input.gpsLat } : {}),
        ...(input.gpsLng !== undefined ? { gpsLng: input.gpsLng } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر إتمام عملية الشراء.');
    return { order: data.order, balanceNxc: data.balanceNxc };
  }

  return runTransaction(db, async (tx) => {
    const productRef = doc(db, 'store_products', input.product.id);
    const buyerWalletRef = doc(db, 'wallets', session.uid);
    const merchantUid = input.product.merchantUid;
    const merchantWalletRef = doc(db, 'wallets', merchantUid);
    const merchantRef = doc(db, 'store_merchants', merchantUid);

    const [productSnap, buyerWalletSnap, merchantWalletSnap, merchantSnap] = await Promise.all([
      tx.get(productRef),
      tx.get(buyerWalletRef),
      merchantUid !== session.uid ? tx.get(merchantWalletRef) : Promise.resolve(null),
      tx.get(merchantRef),
    ]);

    if (!productSnap.exists()) {
      throw new Error('المنتج غير متوفر بعد الآن.');
    }
    const prodData = productSnap.data();
    const curStock = Number(prodData.stock || 0);
    if (curStock < quantity) {
      throw new Error(`الكمية المتوفرة حالياً ${curStock} فقط.`);
    }
    const unitPrice = Number(prodData.priceNxc || input.product.priceNxc);
    const totalNxc = unitPrice * quantity;
    let nextBuyerBal = session.profile.xp || 100;

    if (paymentMethod === 'nxc') {
      if (!buyerWalletSnap.exists()) {
        throw new Error('لم يتم تهيئة محفظتك بعد.');
      }
      const buyerBal = Number(buyerWalletSnap.data().balanceNxc || 0);
      if (buyerBal < totalNxc) {
        throw new Error(`رصيدك الحالي (${buyerBal} NXC) غير كافٍ — المطلوب ${totalNxc} NXC.`);
      }
      nextBuyerBal = buyerBal - totalNxc;
      tx.update(buyerWalletRef, {
        balanceNxc: nextBuyerBal,
        totalSpentNxc: Number(buyerWalletSnap.data().totalSpentNxc || 0) + totalNxc,
        updatedAt: serverTimestamp(),
      });

      if (merchantUid !== session.uid && merchantWalletSnap && merchantWalletSnap.exists()) {
        tx.update(merchantWalletRef, {
          balanceNxc: Number(merchantWalletSnap.data().balanceNxc || 0) + totalNxc,
          totalEarnedNxc: Number(merchantWalletSnap.data().totalEarnedNxc || 0) + totalNxc,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      if (buyerWalletSnap.exists()) {
        nextBuyerBal = Number(buyerWalletSnap.data().balanceNxc || 0);
      }
    }

    tx.update(productRef, {
      stock: curStock - quantity,
      salesCount: Number(prodData.salesCount || 0) + quantity,
      updatedAt: serverTimestamp(),
    });

    if (merchantSnap.exists()) {
      tx.update(merchantRef, {
        salesCount: Number(merchantSnap.data().salesCount || 0) + quantity,
        updatedAt: serverTimestamp(),
      });
    }

    const orderRef = doc(collection(db, 'store_orders'));
    const orderPayload = {
      buyerUid: session.uid,
      buyerName: session.profile.displayName,
      buyerUsername: session.profile.username,
      merchantUid,
      merchantStoreName: String(prodData.merchantStoreName || input.product.merchantStoreName),
      productId: input.product.id,
      productTitle: String(prodData.title || input.product.title).slice(0, 140),
      productImageUrl: String(prodData.imageUrl || input.product.imageUrl).slice(0, 500),
      quantity,
      unitPriceNxc: unitPrice,
      totalNxc,
      recipientName: input.recipientName.trim().slice(0, 80),
      shippingPhone: input.shippingPhone.trim().slice(0, 30),
      shippingAddress: input.shippingAddress.trim().slice(0, 300),
      shippingCity: input.shippingCity.trim().slice(0, 80),
      paymentMethod: paymentMethod as ('nxc' | 'cash'),
      ...(input.gpsLat !== undefined ? { gpsLat: input.gpsLat } : {}),
      ...(input.gpsLng !== undefined ? { gpsLng: input.gpsLng } : {}),
      status: 'pending' as NoxStoreOrderStatus,
      trackingNote: paymentMethod === 'cash' ? 'الدفع كاش عند الاستلام (Cash on Delivery)' : 'تم تأكيد الطلب والدفع بعملة نوكس (NXC)',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    tx.set(orderRef, orderPayload);

    if (paymentMethod === 'nxc') {
      tx.set(doc(collection(db, 'wallet_transactions')), {
        uid: session.uid,
        counterpartyUid: merchantUid,
        type: 'store_purchase',
        amountNxc: totalNxc,
        direction: 'debit',
        referenceId: orderRef.id,
        idempotencyKey: `store_buy_${session.uid}_${orderRef.id}`,
        note: `شراء من متجر نوكس: ${input.product.title} ×${quantity}`.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      if (merchantUid !== session.uid) {
        tx.set(doc(collection(db, 'wallet_transactions')), {
          uid: merchantUid,
          counterpartyUid: session.uid,
          type: 'store_sale',
          amountNxc: totalNxc,
          direction: 'credit',
          referenceId: orderRef.id,
          idempotencyKey: `store_sell_${merchantUid}_${orderRef.id}`,
          note: `مبيعات متجر نوكس: ${input.product.title} ×${quantity}`.slice(0, 200),
          createdAt: serverTimestamp(),
        });
      }
    }

    return {
      order: {
        id: orderRef.id,
        ...orderPayload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      balanceNxc: nextBuyerBal,
    };
  });
}

export async function fetchMyStoreOrders(session: NoxSessionUser): Promise<NoxStoreOrder[]> {
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    if (!token) return [];
    const res = await fetch('/api/v1/store/orders', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.orders) ? data.orders : [];
  }

  try {
    const [buyerSnap, merchantSnap] = await Promise.all([
      getDocs(query(collection(db, 'store_orders'), where('buyerUid', '==', session.uid), limit(50))),
      getDocs(query(collection(db, 'store_orders'), where('merchantUid', '==', session.uid), limit(50))),
    ]);
    const map = new Map<string, NoxStoreOrder>();
    for (const d of [...buyerSnap.docs, ...merchantSnap.docs]) {
      const data = d.data();
      map.set(d.id, {
        id: d.id,
        buyerUid: String(data.buyerUid || ''),
        buyerName: String(data.buyerName || ''),
        buyerUsername: data.buyerUsername ? String(data.buyerUsername) : undefined,
        merchantUid: String(data.merchantUid || ''),
        merchantStoreName: String(data.merchantStoreName || ''),
        productId: String(data.productId || ''),
        productTitle: String(data.productTitle || ''),
        productImageUrl: data.productImageUrl ? String(data.productImageUrl) : undefined,
        quantity: Number(data.quantity || 1),
        unitPriceNxc: Number(data.unitPriceNxc || 0),
        totalNxc: Number(data.totalNxc || 0),
        recipientName: String(data.recipientName || ''),
        shippingPhone: String(data.shippingPhone || ''),
        shippingAddress: String(data.shippingAddress || ''),
        shippingCity: String(data.shippingCity || ''),
        status: (data.status || 'pending') as NoxStoreOrderStatus,
        trackingNote: data.trackingNote ? String(data.trackingNote) : undefined,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      });
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  } catch {
    return [];
  }
}

export async function updateStoreOrderStatus(
  session: NoxSessionUser,
  orderId: string,
  status: NoxStoreOrderStatus,
  trackingNote?: string,
): Promise<void> {
  if (session.authMode === 'local_api') {
    const token = await getClientAuthToken(session.token);
    const res = await fetch(`/api/v1/store/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ status, trackingNote }),
    });
    if (!res.ok) throw new Error('تعذر تحديث حالة الطلب.');
    return;
  }
  await updateDoc(doc(db, 'store_orders', orderId), {
    status,
    ...(trackingNote ? { trackingNote: trackingNote.trim().slice(0, 240) } : {}),
    updatedAt: serverTimestamp(),
  });
}
