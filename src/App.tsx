import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  Home,
  Film,
  Zap,
  MessageSquare,
  Wallet,
  User,
  ShieldAlert,
  Bell,
  LogOut,
  Search,
  X,
  Feather,
  Sun,
  Moon,
  UserPlus,
  UserCheck,
  Send,
  AtSign,
  CheckCircle2,
  AlertCircle,
  BadgeCheck,
  Gift,
  Globe,
  ShoppingBag,
  Download,
} from 'lucide-react';
import {
  auth,
  ensureFirestoreOnline,
  firebaseLogOut,
  isFirestoreOfflineError,
  testFirestoreConnection,
} from './lib/firebase';
import {
  NOX_ASSETS,
  type NoxDailyRewardsSnapshot,
  type NoxGender,
  type NoxModuleKey,
  type NoxSessionUser,
  type NoxWallet,
  type NoxWalletTx,
  type NoxGiftItem,
  type NoxPackage,
  type NoxSystemSettings,
  type NoxUserPublic,
  type NoxNotification,
} from './types/nox';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  syncFirebaseUserToFirestore,
  ensureAdminDefaultsSeeded,
  ensureStoreFlagshipSeeded,
  fetchMyWallet,
  fetchMyTransactions,
  fetchGiftCatalog,
  fetchNxcPackages,
  fetchSystemSettings,
  fetchPublicUsers,
  fetchMyNotifications,
  fetchDailyRewardsState,
  markNotificationRead,
  searchUsersUnified,
  sendFriendRequest,
  followUser,
  completeFirebaseOnboarding,
  checkNoxIdAvailabilityFirebase,
  calculateAgeFromBirthDate,
  isValidNoxIdFormat,
  normalizeNoxId,
  type RewardClaimOutcome,
} from './services/noxData';
import { I18nProvider, useI18n } from './lib/i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { FeedModules } from './components/FeedModules';
import { VideosModule } from './components/VideosModule';
import { ChatModule } from './components/ChatModule';
import { KissModule } from './components/KissModule';
import { StoreModule } from './components/StoreModule';
import { WalletModule, ProfileModule } from './components/WalletAndProfileModules';
import { AdminModule } from './components/AdminModule';
import { DailyMissionsWidget } from './components/DailyMissionsWidget';
import { LanguageSelectorModal } from './components/LanguageSelectorModal';
import { MemberProfileModal } from './components/MemberProfileModal';
import { AvatarWithFrame, NoxLevelBadge, NoxVipBadge, NoxLevelVerificationBadge } from './components/kiss/noxVisuals';

const DEFAULT_GIFTS: NoxGiftItem[] = [
  { id: 'sl_rose', name: 'وردة نوكس', iconKey: 'rose', priceNxc: 1, xpValue: 5, active: true, updatedAt: '' },
  { id: 'sl_heart', name: 'قلب ناري', iconKey: 'heart', priceNxc: 5, xpValue: 10, active: true, updatedAt: '' },
  { id: 'gift_bolt', name: 'شرارة البرق', iconKey: 'zap', priceNxc: 10, xpValue: 15, active: true, updatedAt: '' },
  { id: 'sl_kiss', name: 'قبلة لايف', iconKey: 'kiss', priceNxc: 25, xpValue: 40, active: true, updatedAt: '' },
  { id: 'gift_crown', name: 'تاج نوكس', iconKey: 'crown', priceNxc: 50, xpValue: 75, active: true, updatedAt: '' },
  { id: 'gift_rocket', name: 'صاروخ البث', iconKey: 'rocket', priceNxc: 150, xpValue: 220, active: true, updatedAt: '' },
  { id: 'gift_diamond', name: 'ماسة القمة', iconKey: 'diamond', priceNxc: 500, xpValue: 750, active: true, updatedAt: '' },
  { id: 'sl_car', name: 'سيارة سباق VIP', iconKey: 'car', priceNxc: 1000, xpValue: 1500, active: true, updatedAt: '' },
  { id: 'sl_yacht', name: 'يخت السهرة', iconKey: 'yacht', priceNxc: 2500, xpValue: 3500, active: true, updatedAt: '' },
  { id: 'sl_plane', name: 'طائرة خاصة', iconKey: 'plane', priceNxc: 5000, xpValue: 7500, active: true, updatedAt: '' },
];

const DEFAULT_PACKAGES: NoxPackage[] = [
  { id: 'pkg_starter', title: 'باقة البداية', amountNxc: 100, bonusNxc: 10, priceEgp: 50, active: true, updatedAt: '' },
  { id: 'pkg_pro', title: 'باقة المبدعين', amountNxc: 500, bonusNxc: 75, priceEgp: 220, active: true, updatedAt: '' },
];

const DEFAULT_SETTINGS: NoxSystemSettings = {
  id: 'global',
  orangeCashNumber: '01200000000',
  orangeCashInstructions:
    'قم بتحويل قيمة الباقة إلى رقم Orange Cash المعتمد ثم أدخل رقم هاتفك والرقم المرجعي للتحويل.',
  liveEnabled: true,
  gamesMaxRooms: 100,
  gamesMaxPlayersPerRoom: 10,
  updatedAt: '',
};

const VALID_MODULES: NoxModuleKey[] = [
  'home',
  'videos',
  'posts',
  'store',
  'chat',
  'live',
  'kiss',
  'wallet',
  'profile',
  'admin',
];

function resolveModuleFromLocation(): NoxModuleKey {
  if (typeof window === 'undefined') return 'home';
  const params = new URLSearchParams(window.location.search);
  const queryMod = params.get('module')?.toLowerCase() as NoxModuleKey | undefined;
  if (queryMod && VALID_MODULES.includes(queryMod)) return queryMod;

  const seg = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase() as
    | NoxModuleKey
    | undefined;
  if (seg && VALID_MODULES.includes(seg)) return seg;
  return 'home';
}

function FloatingBottleLauncher({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="لعبة دوران الزجاجة"
      title="افتح لعبة دوران الزجاجة"
      className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-40 group flex flex-col items-center gap-1 select-none cursor-pointer focus:outline-none"
    >
      <span className="relative w-14 h-14 rounded-2xl ring-nox-gradient shadow-[0_8px_24px_rgba(225,48,108,0.32)] group-hover:scale-105 group-hover:-translate-y-0.5 active:scale-95 transition-all duration-200">
        <span className="w-full h-full rounded-[14px] bg-[var(--nox-surface)] flex items-center justify-center relative overflow-hidden">
          <svg
            viewBox="0 0 40 40"
            className="w-9 h-9 relative -rotate-12 group-hover:rotate-12 transition-transform duration-300"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="noxAppBottleEmerald" x1="12" y1="6" x2="28" y2="34" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#34D399" />
                <stop offset="50%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#047857" />
              </linearGradient>
              <linearGradient id="noxAppBottleHeart" x1="22" y1="8" x2="34" y2="19" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E1306C" />
                <stop offset="100%" stopColor="#F56040" />
              </linearGradient>
            </defs>
            {/* Bottle Cap */}
            <rect x="14.5" y="4.5" width="7" height="3.2" rx="1.4" fill="#047857" />
            {/* Sleek Emerald Bottle */}
            <path
              d="M15 8H21L21.8 12.2C23.7 14.3 25 17.1 25 20.5V30.5C25 32.7 23.4 34 21 34H15C12.6 34 11 32.7 11 30.5V20.5C11 17.1 12.3 14.3 14.2 12.2L15 8Z"
              fill="url(#noxAppBottleEmerald)"
            />
            {/* Gloss Highlight */}
            <path
              d="M14.5 16.5C13.6 18.2 13.4 20.5 13.4 29"
              stroke="#FFFFFF"
              strokeOpacity="0.65"
              strokeWidth="2"
              strokeLinecap="round"
            />
            {/* Signature NOX Heart Seal */}
            <path
              d="M28.5 17.5C28.5 17.5 23 14.2 23 10.7C23 8.8 24.5 7.5 26.2 7.5C27.2 7.5 28.1 8.1 28.5 8.9C28.9 8.1 29.8 7.5 30.8 7.5C32.5 7.5 34 8.8 34 10.7C34 14.2 28.5 17.5 28.5 17.5Z"
              fill="url(#noxAppBottleHeart)"
              stroke="var(--nox-surface)"
              strokeWidth="1.5"
            />
          </svg>
        </span>
      </span>
      <span className="px-2 py-0.5 rounded-lg bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[10px] font-bold text-[var(--nox-text)] shadow-sm whitespace-nowrap">
        NOX KISS
      </span>
    </button>
  );
}

function NoxShell() {
  const { language, t } = useI18n();
  const [showLangModal, setShowLangModal] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('nox_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<NoxSessionUser | null>(null);
  const [activeModule, setActiveModuleState] = useState<NoxModuleKey>(() =>
    resolveModuleFromLocation(),
  );
  const [wallet, setWallet] = useState<NoxWallet | null>(null);
  const [transactions, setTransactions] = useState<NoxWalletTx[]>([]);
  const [gifts, setGifts] = useState<NoxGiftItem[]>(DEFAULT_GIFTS);
  const [packages, setPackages] = useState<NoxPackage[]>(DEFAULT_PACKAGES);
  const [systemSettings, setSystemSettings] = useState<NoxSystemSettings>(DEFAULT_SETTINGS);
  const [usersDirectory, setUsersDirectory] = useState<NoxUserPublic[]>([]);
  const [notifications, setNotifications] = useState<NoxNotification[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const [showMissionsModal, setShowMissionsModal] = useState(false);
  const [downloadingHeaderZip, setDownloadingHeaderZip] = useState(false);
  const [inspectedMember, setInspectedMember] = useState<NoxUserPublic | null>(null);
  const [rewardsSnapshot, setRewardsSnapshot] = useState<NoxDailyRewardsSnapshot>(() => {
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
  });
  const [chatPartner, setChatPartner] = useState<NoxUserPublic | null>(null);
  const [chatInitialDraft, setChatInitialDraft] = useState<string | null>(null);

  // Unified Search State (NOX ID / Name / Username / Opt-in Phone)
  const [globalSearch, setGlobalSearch] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<NoxUserPublic[]>([]);
  const [exactNoxMatch, setExactNoxMatch] = useState<NoxUserPublic | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [cloudOffline, setCloudOffline] = useState(false);
  const [retryingCloud, setRetryingCloud] = useState(false);
  const [sentFriendIds, setSentFriendIds] = useState<Record<string, boolean>>({});
  const [followedIds, setFollowedIds] = useState<Record<string, boolean>>({});
  const [kissSearchRooms, setKissSearchRooms] = useState<
    { id: string; title: string; playerCount: number; maxPlayers: number }[]
  >([]);

  // Google Onboarding Modal State (when user needs to pick their own NOX ID, birthDate, gender)
  const [obDisplayName, setObDisplayName] = useState('');
  const [obUsername, setObUsername] = useState('');
  const [obNoxId, setObNoxId] = useState('');
  const [obNoxCheck, setObNoxCheck] = useState<{ checking: boolean; available?: boolean; reason?: string }>({
    checking: false,
  });
  const [obPhone, setObPhone] = useState('');
  const [obDay, setObDay] = useState('15');
  const [obMonth, setObMonth] = useState('6');
  const [obYear, setObYear] = useState(String(new Date().getFullYear() - 22));
  const [obGender, setObGender] = useState<NoxGender | ''>('');
  const [obAllowPhoneSearch, setObAllowPhoneSearch] = useState(false);
  const [obShowGender, setObShowGender] = useState(false);
  const [obSaving, setObSaving] = useState(false);
  const [obError, setObError] = useState<string | null>(null);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('nox_theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const lastNonKissModuleRef = useRef<NoxModuleKey>('home');

  const navigateModule = useCallback((next: NoxModuleKey) => {
    setActiveModuleState((prev) => {
      if (prev !== 'kiss' && next === 'kiss') {
        lastNonKissModuleRef.current = prev;
      } else if (next !== 'kiss') {
        lastNonKissModuleRef.current = next;
      }
      return next;
    });
    if (typeof window !== 'undefined') {
      const targetPath = `/${next}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveModuleState(resolveModuleFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Pre-fill global search if ?nox= shared link was opened
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedNox = params.get('nox');
    if (sharedNox) setGlobalSearch(sharedNox);
  }, []);

  useEffect(() => {
    if (!globalSearch.trim() || !session) {
      setKissSearchRooms([]);
      setSearchResults([]);
      setExactNoxMatch(null);
      return;
    }

    fetch('/api/v1/kiss/rooms')
      .then((r) => r.json())
      .then((d) => setKissSearchRooms(d.rooms || []))
      .catch(() => {});

    setSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchUsersUnified(session, globalSearch);
        setExactNoxMatch(res.exactNoxIdMatch);
        setSearchResults(res.results);
      } finally {
        setSearchLoading(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [globalSearch, session]);

  // Live check NOX ID in Onboarding modal
  useEffect(() => {
    if (!session?.needsOnboarding) return;
    const clean = normalizeNoxId(obNoxId);
    if (!clean) {
      setObNoxCheck({ checking: false });
      return;
    }
    if (!isValidNoxIdFormat(clean)) {
      setObNoxCheck({
        checking: false,
        available: false,
        reason: '3–24 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_ / -) فقط.',
      });
      return;
    }
    setObNoxCheck({ checking: true });
    const t = setTimeout(async () => {
      const res = await checkNoxIdAvailabilityFirebase(clean);
      setObNoxCheck({ checking: false, available: res.available, reason: res.reason });
    }, 280);
    return () => clearTimeout(t);
  }, [obNoxId, session?.needsOnboarding]);

  const loadWorkspaceData = useCallback(
    async (
      sess: NoxSessionUser,
      options?: { skipDirectFirestore?: boolean; fallbackWallet?: NoxWallet | null },
    ) => {
      if (options?.fallbackWallet) {
        setWallet(options.fallbackWallet);
      }
      if (sess.authMode !== 'firebase') {
        if (sess.token) {
          try {
            const res = await fetch('/api/v1/wallet/transactions', {
              headers: { Authorization: `Bearer ${sess.token}` },
            });
            if (res.ok) {
              const data = await res.json();
              setWallet({
                uid: sess.uid,
                balanceNxc: typeof data.balanceNxc === 'number' ? data.balanceNxc : 100,
                totalEarnedNxc: typeof data.totalEarnedNxc === 'number' ? data.totalEarnedNxc : 100,
                totalSpentNxc: typeof data.totalSpentNxc === 'number' ? data.totalSpentNxc : 0,
                earningsDiamonds: typeof data.earningsDiamonds === 'number' ? data.earningsDiamonds : 0,
                withdrawnNxc: typeof data.withdrawnNxc === 'number' ? data.withdrawnNxc : 0,
                updatedAt: new Date().toISOString(),
              });
              if (Array.isArray(data.transactions)) {
                setTransactions(data.transactions);
              }
            }
          } catch {
            // fallback below
          }
        }
        setWallet((prev) =>
          prev ?? {
            uid: sess.uid,
            balanceNxc: 100,
            totalEarnedNxc: 100,
            totalSpentNxc: 0,
            updatedAt: new Date().toISOString(),
          },
        );
        void fetchDailyRewardsState(sess).then((snap) => setRewardsSnapshot(snap));
        return;
      }

      if (options?.skipDirectFirestore) {
        setWallet((prev) =>
          options?.fallbackWallet ??
          prev ?? {
            uid: sess.uid,
            balanceNxc: 100,
            totalEarnedNxc: 100,
            totalSpentNxc: 0,
            updatedAt: new Date().toISOString(),
          },
        );
        void fetchDailyRewardsState(sess).then((snap) => setRewardsSnapshot(snap));
        return;
      }

      const settled = await Promise.allSettled([
        fetchMyWallet(sess.uid),
        fetchMyTransactions(sess.uid),
        fetchGiftCatalog(sess.isAdmin),
        fetchNxcPackages(sess.isAdmin),
        fetchSystemSettings(),
        fetchPublicUsers(30),
        fetchMyNotifications(sess.uid),
        fetchDailyRewardsState(sess),
      ]);

      if (settled[0].status === 'fulfilled' && settled[0].value) setWallet(settled[0].value);
      if (settled[1].status === 'fulfilled') setTransactions(settled[1].value);
      if (settled[2].status === 'fulfilled') setGifts(settled[2].value);
      if (settled[3].status === 'fulfilled') setPackages(settled[3].value);
      if (settled[4].status === 'fulfilled') setSystemSettings(settled[4].value);
      if (settled[5].status === 'fulfilled') setUsersDirectory(settled[5].value);
      if (settled[6].status === 'fulfilled') setNotifications(settled[6].value);
      if (settled[7].status === 'fulfilled') setRewardsSnapshot(settled[7].value);
    },
    [],
  );

  const refreshRewardsSnapshot = useCallback(async () => {
    if (!session) return;
    const snap = await fetchDailyRewardsState(session);
    setRewardsSnapshot(snap);
  }, [session]);

  const handleRewardApplied = useCallback(
    (outcome: RewardClaimOutcome) => {
      if (outcome.snapshot) {
        setRewardsSnapshot(outcome.snapshot);
      }
      if (outcome.balanceNxc !== undefined) {
        setWallet((prev) =>
          prev
            ? { ...prev, balanceNxc: outcome.balanceNxc! }
            : {
                uid: session?.uid || '',
                balanceNxc: outcome.balanceNxc!,
                totalEarnedNxc: outcome.balanceNxc!,
                totalSpentNxc: 0,
                updatedAt: new Date().toISOString(),
              },
        );
      } else if (outcome.amountNxc > 0) {
        setWallet((prev) =>
          prev
            ? {
                ...prev,
                balanceNxc: prev.balanceNxc + outcome.amountNxc,
                totalEarnedNxc: prev.totalEarnedNxc + outcome.amountNxc,
              }
            : prev,
        );
      }
      if (outcome.xp !== undefined || outcome.level !== undefined || outcome.xpAwarded > 0) {
        setSession((prev) => {
          if (!prev) return prev;
          const nextXp = outcome.xp ?? (prev.profile.xp || 0) + (outcome.xpAwarded || 0);
          const nextLevel =
            outcome.level ?? Math.max(prev.profile.level || 1, Math.floor(nextXp / 100) + 1);
          return {
            ...prev,
            profile: {
              ...prev.profile,
              xp: nextXp,
              level: nextLevel,
            },
          };
        });
      }
      if (session && outcome.amountNxc > 0) {
        void loadWorkspaceData(session);
      }
    },
    [session, loadWorkspaceData],
  );

  const syncCurrentFirebaseUser = useCallback(
    async (fbUser: FirebaseUser) => {
      try {
        const synced = await syncFirebaseUserToFirestore(fbUser);
        setCloudOffline(Boolean(synced.offlineFallback));
        if (!synced.offlineFallback) {
          await ensureAdminDefaultsSeeded(synced.isAdmin, fbUser.uid);
        }
        const priv = synced.privateSettings;
        const nextSession: NoxSessionUser = {
          authMode: 'firebase',
          uid: fbUser.uid,
          email: fbUser.email,
          phone: priv?.phone || fbUser.phoneNumber,
          gender: priv?.gender,
          calculatedAge: priv?.calculatedAge,
          birthDate: priv?.birthDate,
          allowPhoneSearch: priv?.allowPhoneSearch ?? false,
          showGender: priv?.showGender ?? false,
          noxIdLastChangedAt: priv?.noxIdLastChangedAt,
          needsOnboarding: synced.needsOnboarding,
          isAdmin: synced.isAdmin,
          profile: synced.profile,
        };
        setSession(nextSession);
        if (synced.isAdmin && !synced.offlineFallback) {
          void ensureStoreFlagshipSeeded(nextSession);
        }
        if (synced.needsOnboarding) {
          setObDisplayName(synced.profile.displayName || '');
          setObUsername(synced.profile.username || '');
          setObNoxId(synced.profile.noxId || '');
          setObPhone(priv?.phone || '');
        }
        await loadWorkspaceData(nextSession, {
          skipDirectFirestore: Boolean(synced.offlineFallback),
          fallbackWallet: synced.walletFallback,
        });
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          setCloudOffline(true);
          const fallbackUsername =
            (fbUser.email?.split('@')[0] || `nox_${fbUser.uid.slice(0, 6)}`)
              .toLowerCase()
              .replace(/[^a-z0-9_]/g, '')
              .slice(0, 24) || `nox_${fbUser.uid.slice(0, 6)}`;
          const isBootstrapAdmin =
            fbUser.email === ADMIN_BOOTSTRAP_EMAIL && Boolean(fbUser.emailVerified);
          const fallbackSession: NoxSessionUser = {
            authMode: 'firebase',
            uid: fbUser.uid,
            email: fbUser.email,
            phone: fbUser.phoneNumber,
            allowPhoneSearch: false,
            showGender: false,
            needsOnboarding: false,
            isAdmin: isBootstrapAdmin,
            profile: {
              uid: fbUser.uid,
              username: fallbackUsername,
              displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'عضو نوكس',
              bio: 'عضو في منصة NOX – نوكس ⚡',
              avatarUrl: fbUser.photoURL || NOX_ASSETS.emblem,
              coverUrl: NOX_ASSETS.cover,
              level: 1,
              xp: 0,
              verified: false,
              followersCount: 0,
              followingCount: 0,
              friendsCount: 0,
              giftsReceivedCount: 0,
              giftsSentCount: 0,
              isBanned: false,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          };
          setSession(fallbackSession);
          setWallet((prev) =>
            prev ?? {
              uid: fbUser.uid,
              balanceNxc: 100,
              totalEarnedNxc: 100,
              totalSpentNxc: 0,
              updatedAt: new Date().toISOString(),
            },
          );
          return;
        }
        console.error('Firebase user sync failed:', err);
      }
    },
    [loadWorkspaceData],
  );

  const handleRetryCloudSync = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setRetryingCloud(true);
    try {
      await ensureFirestoreOnline();
      await syncCurrentFirebaseUser(currentUser);
    } finally {
      setRetryingCloud(false);
    }
  }, [syncCurrentFirebaseUser]);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        await syncCurrentFirebaseUser(fbUser);
      } else {
        setCloudOffline(false);
        setSession((prev) => (prev?.authMode === 'local_api' ? prev : null));
      }
      setAuthReady(true);
    });
    const onOnline = () => {
      if (auth.currentUser) {
        void handleRetryCloudSync();
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
    };
  }, [syncCurrentFirebaseUser, handleRetryCloudSync]);

  const handleLocalAuthenticated = (localSess: NoxSessionUser) => {
    setSession(localSess);
    loadWorkspaceData(localSess);
  };

  const handleCompleteOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setObError(null);
    const birthDateIso = `${obYear}-${String(obMonth).padStart(2, '0')}-${String(obDay).padStart(2, '0')}`;
    const age = calculateAgeFromBirthDate(birthDateIso);
    if (!isValidNoxIdFormat(obNoxId)) {
      setObError('يرجى اختيار معرف NOX ID صالح (3 إلى 24 حرفاً إنجليزياً أو أرقاماً أو _ أو -).');
      return;
    }
    if (!obGender) {
      setObError('يرجى تحديد النوع (ذكر أو أنثى).');
      return;
    }
    if (age === null || age < 13) {
      setObError('يجب أن يكون العمر 13 عاماً على الأقل بناءً على تاريخ الميلاد.');
      return;
    }

    setObSaving(true);
    try {
      const result = await completeFirebaseOnboarding(session.uid, {
        displayName: obDisplayName,
        username: obUsername,
        noxId: obNoxId,
        phone: obPhone,
        birthDate: birthDateIso,
        gender: obGender,
        allowPhoneSearch: obAllowPhoneSearch,
        showGender: obShowGender,
      });
      setSession((prev) =>
        prev
          ? {
              ...prev,
              phone: obPhone || prev.phone,
              gender: obGender,
              calculatedAge: result.calculatedAge,
              birthDate: birthDateIso,
              allowPhoneSearch: obAllowPhoneSearch,
              showGender: obShowGender,
              needsOnboarding: false,
              profile: {
                ...prev.profile,
                noxId: result.noxId,
                displayName: obDisplayName.trim(),
                username: obUsername.trim().toLowerCase(),
                showGender: obShowGender,
                gender: obShowGender ? obGender : undefined,
                isAdult: result.calculatedAge >= 18,
              },
            }
          : prev,
      );
      await loadWorkspaceData(session);
    } catch (err) {
      setObError(err instanceof Error ? err.message : 'تعذر حفظ الهوية.');
    } finally {
      setObSaving(false);
    }
  };

  const handleSignOut = async () => {
    if (session?.authMode === 'firebase') {
      await firebaseLogOut();
    } else if (session?.token) {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      }).catch(() => {});
    }
    setSession(null);
    setWallet(null);
    setTransactions([]);
  };

  const handleLogoutAllLocal = async () => {
    if (session?.token) {
      await fetch('/api/v1/auth/logout-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      }).catch(() => {});
    }
    setSession(null);
  };

  const handleSendFriendFromSearch = async (target: NoxUserPublic) => {
    if (!session) return;
    try {
      await sendFriendRequest(session, target);
      setSentFriendIds((prev) => ({ ...prev, [target.uid]: true }));
      setActionToast(`تم إرسال طلب صداقة إلى ${target.displayName}`);
      setTimeout(() => setActionToast(null), 2600);
    } catch (err) {
      setActionToast(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
      setTimeout(() => setActionToast(null), 2600);
    }
  };

  const handleFollowFromSearch = async (target: NoxUserPublic) => {
    if (!session) return;
    try {
      await followUser(session.profile, target.uid, session.token);
      setFollowedIds((prev) => ({ ...prev, [target.uid]: true }));
      setActionToast(`أنت تتابع ${target.displayName} الآن`);
      setTimeout(() => setActionToast(null), 2400);
    } catch {
      setActionToast('تمت المتابعة مسبقاً.');
      setTimeout(() => setActionToast(null), 2000);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[var(--nox-bg)] flex items-center justify-center text-[var(--nox-muted)] text-sm">
        جارٍ تهيئة منصة NOX – نوكس ⚡...
      </div>
    );
  }

  if (!session) {
    return (
      <AuthGate
        theme={theme}
        onToggleTheme={toggleTheme}
        onLocalAuthenticated={handleLocalAuthenticated}
      />
    );
  }

  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const navItems: { key: NoxModuleKey; label: string; icon: typeof Home }[] = [
    { key: 'home', label: t('nav.home'), icon: Home },
    { key: 'videos', label: t('nav.videos'), icon: Film },
    { key: 'posts', label: t('nav.posts'), icon: Zap },
    { key: 'store', label: t('nav.store'), icon: ShoppingBag },
    { key: 'chat', label: t('nav.chat'), icon: MessageSquare },
    { key: 'wallet', label: t('nav.wallet'), icon: Wallet },
    { key: 'profile', label: t('nav.profile'), icon: User },
  ];

  if (session.isAdmin) {
    navItems.push({ key: 'admin', label: t('nav.admin'), icon: ShieldAlert });
  }

  const renderSearchDropdown = () => {
    if (!globalSearch.trim()) return null;
    return (
      <div className="absolute right-0 left-0 mt-2 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-3 shadow-2xl space-y-2 z-50 max-h-96 overflow-y-auto text-xs">
        {searchLoading && (
          <div className="text-center text-[var(--nox-muted)] py-2">جارٍ البحث في NOX...</div>
        )}

        {exactNoxMatch && (
          <div className="text-[10px] font-bold text-[#E1306C] px-1">
            تطابق مباشر عبر المعرف الشخصي NOX ID
          </div>
        )}

        {searchResults.map((u) => {
          const isExact = exactNoxMatch?.uid === u.uid;
          const isMe = u.uid === session.uid;
          return (
            <div
              key={u.uid}
              className={`p-2.5 rounded-2xl border space-y-2 ${
                isExact
                  ? 'bg-[#E1306C]/5 border-[#E1306C]/45'
                  : 'bg-[var(--nox-bg)] border-[var(--nox-border)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setInspectedMember(u);
                    setGlobalSearch('');
                    setMobileSearchOpen(false);
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-right cursor-pointer group"
                >
                  <img
                    src={u.avatarUrl || NOX_ASSETS.emblem}
                    alt={u.displayName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover border border-[var(--nox-border)] group-hover:border-[#E1306C] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-[var(--nox-text)] group-hover:text-[#E1306C] truncate">
                        {u.displayName}
                      </span>
                      <NoxLevelVerificationBadge level={u.level} size="xs" />
                    </div>
                    <div className="text-[11px] text-[var(--nox-muted)] truncate font-mono-num">
                      {u.noxId ? `ID: ${u.noxId}` : ''} · @{u.username}
                      {u.showGender && u.gender ? ` · ${u.gender === 'male' ? 'ذكر' : 'أنثى'}` : ''}
                    </div>
                  </div>
                </button>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--nox-surface-elevated)] text-[var(--nox-muted)] shrink-0">
                  م.{u.level}
                </span>
              </div>

              {!isMe && (
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(sentFriendIds[u.uid])}
                    onClick={() => handleSendFriendFromSearch(u)}
                    className="py-1.5 px-2 rounded-full bg-nox-gradient text-white font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <UserPlus className="w-3 h-3" />
                    {sentFriendIds[u.uid] ? 'تم الطلب' : 'صداقة'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(followedIds[u.uid])}
                    onClick={() => handleFollowFromSearch(u)}
                    className="py-1.5 px-2 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] hover:border-[#0095F6] text-[var(--nox-text)] font-semibold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <UserCheck className="w-3 h-3 text-[#0095F6]" />
                    {followedIds[u.uid] ? 'متابَع' : 'متابعة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChatPartner(u);
                      setGlobalSearch('');
                      setMobileSearchOpen(false);
                      navigateModule('chat');
                    }}
                    className="py-1.5 px-2 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] hover:border-[#E1306C] text-[var(--nox-text)] font-semibold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3 text-[#E1306C]" />
                    مراسلة
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {kissSearchRooms
          .filter((r) => r.title.toLowerCase().includes(globalSearch.toLowerCase()))
          .slice(0, 3)
          .map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setGlobalSearch('');
                setMobileSearchOpen(false);
                navigateModule('kiss');
              }}
              className="w-full text-right p-2.5 rounded-2xl bg-[var(--nox-bg)] hover:border-[#E1306C] border border-[var(--nox-border)] flex items-center justify-between cursor-pointer"
            >
              <span className="text-[var(--nox-text)] font-semibold truncate">{r.title}</span>
              <span className="text-[10px] text-[#E1306C] font-mono-num">
                غرفة {r.playerCount}/{r.maxPlayers}
              </span>
            </button>
          ))}

        {navItems
          .filter((n) => n.label.includes(globalSearch) || n.key.includes(globalSearch.toLowerCase()))
          .map((n) => (
            <button
              key={n.key}
              type="button"
              onClick={() => {
                setGlobalSearch('');
                setMobileSearchOpen(false);
                navigateModule(n.key);
              }}
              className="w-full text-right p-2 rounded-2xl hover:bg-[var(--nox-surface-elevated)] flex items-center justify-between cursor-pointer"
            >
              <span className="text-[var(--nox-text)]">{n.label}</span>
              <span className="text-[10px] text-[var(--nox-muted)]">قسم</span>
            </button>
          ))}

        {!searchLoading && searchResults.length === 0 && (
          <div className="text-[11px] text-[var(--nox-muted)] text-center py-2">
            يمكنك البحث بالمعرف الشخصي NOX ID أو الاسم أو اسم المستخدم أو رقم الهاتف المصرّح به.
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[var(--nox-bg)] text-[var(--nox-text)] flex flex-col pb-20 lg:pb-0">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-14 bg-[var(--nox-bg)]/90 backdrop-blur-md border-b border-[var(--nox-border)] px-4 lg:px-8 flex items-center justify-between gap-3 lg:gap-5">
        <button
          type="button"
          onClick={() => navigateModule('home')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <div className="ring-nox-gradient rounded-full">
            <img
              src={NOX_ASSETS.emblem}
              alt="NOX"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-full object-cover bg-[var(--nox-bg)]"
            />
          </div>
          <span className="font-display text-lg font-bold text-[var(--nox-text)]">{t('brand.name')}</span>
        </button>

        {/* Tablet/Desktop Quick Module Switcher */}
        <nav className="hidden md:flex items-center gap-3 lg:gap-5 overflow-x-auto no-scrollbar min-w-0">
          {navItems.map((item) => {
            const active =
              activeModule === item.key || (item.key === 'videos' && activeModule === 'live');
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigateModule(item.key)}
                className={`text-xs lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 ${
                  active
                    ? 'text-[var(--nox-text)] font-bold border-[#E1306C]'
                    : 'text-[var(--nox-muted)] border-transparent hover:text-[var(--nox-text)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {/* Unified Desktop Search */}
          <div className="relative hidden sm:block w-52 md:w-60 lg:w-72">
            <Search className="w-3.5 h-3.5 text-[var(--nox-muted)] absolute start-3.5 top-2.5" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder={t('header.search')}
              className="w-full bg-[var(--nox-surface)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full ps-9 pe-7 py-1.5 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                className="absolute end-2.5 top-2 text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {renderSearchDropdown()}
          </div>

          <button
            type="button"
            onClick={() => setMobileSearchOpen(!mobileSearchOpen)}
            className="sm:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)] cursor-pointer"
            title="بحث في NOX"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* World Language Selector */}
          <button
            type="button"
            onClick={() => setShowLangModal(true)}
            className="min-h-[36px] px-2.5 flex items-center justify-center gap-1.5 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)] hover:border-[#0095F6] cursor-pointer text-xs font-bold"
            title={t('header.language')}
          >
            <Globe className="w-4 h-4 text-[#0095F6]" />
            <span className="hidden md:inline font-mono-num uppercase">{language.code}</span>
          </button>

          {/* Theme Switcher */}
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)] hover:border-[#E1306C] cursor-pointer"
            title={theme === 'dark' ? t('header.theme_light') : t('header.theme_dark')}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setShowMissionsModal(true)}
            className="min-h-[36px] min-w-[36px] px-2.5 flex items-center justify-center gap-1 rounded-full bg-[var(--nox-surface)] border border-amber-400/40 text-amber-500 hover:bg-amber-500/10 cursor-pointer relative"
            title={t('gift.title')}
          >
            <Gift className="w-4 h-4" />
            <span className="hidden xl:inline text-xs font-bold">{t('header.daily_gift')} · {t('header.daily_gift_badge')}</span>
            {!rewardsSnapshot.checkedInToday && (
              <span className="absolute -top-0.5 -left-0.5 w-2.5 h-2.5 rounded-full bg-[#E1306C] ring-2 ring-[var(--nox-bg)]" />
            )}
          </button>

          <button
            type="button"
            disabled={downloadingHeaderZip}
            onClick={async () => {
              setDownloadingHeaderZip(true);
              try {
                const res = await fetch('/api/v1/export/nox-project.zip');
                if (!res.ok) throw new Error('export_failed');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'nox-platform-complete.zip';
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 5000);
              } catch {
                const a = document.createElement('a');
                a.href = '/downloads/nox-platform-complete.zip';
                a.download = 'nox-platform-complete.zip';
                document.body.appendChild(a);
                a.click();
                a.remove();
              } finally {
                setDownloadingHeaderZip(false);
              }
            }}
            aria-label="تنزيل المشروع ZIP"
            title="تنزيل ملف المشروع الكامل (nox-platform-complete.zip)"
            className="h-9 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shrink-0 transition-colors disabled:opacity-60 shadow-sm whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{downloadingHeaderZip ? 'جاري التحميل...' : 'تنزيل ZIP'}</span>
          </button>

          <button
            type="button"
            onClick={() => navigateModule('wallet')}
            className="px-3 py-1.5 rounded-full bg-[var(--nox-surface)] border border-[#E1306C]/35 text-xs font-mono-num font-bold text-[#E1306C] hover:bg-[#E1306C]/10 cursor-pointer whitespace-nowrap"
          >
            {wallet?.balanceNxc ?? 100} NXC
          </button>

          <button
            type="button"
            onClick={() => navigateModule('profile')}
            aria-label="الملف الشخصي"
            className={`h-9 px-2 sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-full border cursor-pointer shrink-0 transition-all ${
              activeModule === 'profile'
                ? 'bg-nox-gradient text-white border-transparent shadow-md'
                : 'bg-[var(--nox-surface)] border-[#E1306C]/35 text-[var(--nox-text)] hover:border-[#E1306C]'
            }`}
            title="الدخول إلى الملف الشخصي"
          >
            <AvatarWithFrame
              src={session.profile.avatarUrl}
              name={session.profile.displayName}
              level={session.profile.level}
              size="xs"
            />
            <span className="hidden sm:inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap">
              <span className="truncate max-w-[90px]">{session.profile.displayName}</span>
              <NoxLevelVerificationBadge level={session.profile.level} size="xs" />
            </span>
            <NoxVipBadge vipTier={session.profile.vipTier} />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowNotifs(!showNotifs)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)] hover:border-[#E1306C] cursor-pointer relative"
              title={t('header.notifications')}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifs > 0 && (
                <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-nox-gradient text-white text-[10px] font-bold flex items-center justify-center font-mono-num">
                  {unreadNotifs}
                </span>
              )}
            </button>

            {showNotifs && (
              <div className="absolute end-0 mt-2 w-80 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-4 shadow-2xl space-y-2.5 z-50">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--nox-text)] pb-2 border-b border-[var(--nox-border)]">
                  <span>{t('header.notifications')} ({notifications.length})</span>
                  <button
                    type="button"
                    onClick={() => setShowNotifs(false)}
                    className="text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
                  >
                    {t('header.close')}
                  </button>
                </div>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="text-xs text-[var(--nox-muted)] py-4 text-center">لا توجد إشعارات جديدة.</p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={async () => {
                          if (!n.read && session.authMode === 'firebase') {
                            await markNotificationRead(n.id);
                            setNotifications((prev) =>
                              prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)),
                            );
                          }
                          if (n.targetModule && VALID_MODULES.includes(n.targetModule as NoxModuleKey)) {
                            navigateModule(n.targetModule as NoxModuleKey);
                          }
                          setShowNotifs(false);
                        }}
                        className={`w-full text-right p-2.5 rounded-2xl border text-xs space-y-1 cursor-pointer ${
                          n.read
                            ? 'bg-[var(--nox-bg)] border-[var(--nox-border)] text-[var(--nox-muted)]'
                            : 'bg-[#E1306C]/10 border-[#E1306C]/40 text-[var(--nox-text)]'
                        }`}
                      >
                        <div className="font-semibold">{n.title}</div>
                        {n.body && <div className="text-[11px] opacity-85">{n.body}</div>}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-red-500 cursor-pointer"
            title={t('header.sign_out')}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Search Bar Drawer */}
      {mobileSearchOpen && (
        <div className="sm:hidden bg-[var(--nox-surface)] border-b border-[var(--nox-border)] p-3 relative z-30">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--nox-muted)] absolute start-3.5 top-2.5" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder={t('header.search')}
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full ps-10 pe-8 py-2 text-xs text-[var(--nox-text)] outline-none"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                className="absolute end-3 top-2.5 text-[var(--nox-muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            {renderSearchDropdown()}
          </div>
        </div>
      )}

      {cloudOffline && session.authMode === 'firebase' && (
        <div className="bg-amber-500/10 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-center gap-3">
          <span>الاتصال السحابي محدود حالياً — قد تتأخر بعض التحديثات المباشرة.</span>
          <button
            type="button"
            disabled={retryingCloud}
            onClick={handleRetryCloudSync}
            className="px-3 py-1 rounded-full bg-amber-500 text-white font-bold text-[11px] hover:opacity-90 cursor-pointer disabled:opacity-60"
          >
            {retryingCloud ? 'جارٍ المزامنة...' : 'إعادة الاتصال'}
          </button>
        </div>
      )}

      {actionToast && (
        <div className="fixed bottom-20 lg:bottom-6 left-6 z-50 px-4 py-2.5 rounded-full bg-nox-gradient text-white text-xs font-bold shadow-xl">
          {actionToast}
        </div>
      )}

      {/* Main Content Shell */}
      <div
        className={`flex-1 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 ${
          activeModule === 'videos' || activeModule === 'live' || activeModule === 'chat'
            ? 'px-0 py-0 sm:px-4 sm:py-3 lg:px-8'
            : 'px-3 sm:px-4 lg:px-8 py-5'
        }`}
      >
        {/* Desktop Navigation Rail */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-3 sticky top-20 self-start">
          <nav className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-2.5 space-y-1 shadow-sm">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                activeModule === item.key || (item.key === 'videos' && activeModule === 'live');
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigateModule(item.key)}
                  className={`w-full min-h-[44px] flex items-center gap-3.5 px-4 py-2.5 rounded-full text-sm transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--nox-surface-elevated)] text-[var(--nox-text)] font-bold'
                      : 'text-[var(--nox-text)]/80 hover:bg-[var(--nox-surface-elevated)] hover:text-[var(--nox-text)]'
                  }`}
                >
                  <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-[#E1306C]' : 'text-[var(--nox-muted)]'}`} />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}

            <div className="pt-2 px-1">
              <button
                type="button"
                onClick={() => navigateModule('posts')}
                className="w-full py-3 px-4 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-sm flex items-center justify-center gap-2 transition-opacity cursor-pointer whitespace-nowrap shadow-sm"
              >
                <Feather className="w-4 h-4" />
                {t('nav.publish')}
              </button>
            </div>
          </nav>

          {/* Compact Profile Identity Summary */}
          <button
            type="button"
            onClick={() => navigateModule('profile')}
            className="bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-[#E1306C]/60 rounded-3xl p-3.5 flex items-center gap-3 text-right cursor-pointer shadow-sm"
          >
            <AvatarWithFrame
              src={session.profile.avatarUrl}
              name={session.profile.displayName}
              level={session.profile.level}
              size="sm"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-sm font-bold text-[var(--nox-text)] truncate flex items-center gap-1.5">
                <span className="truncate">{session.profile.displayName}</span>
                <NoxLevelVerificationBadge level={session.profile.level} size="xs" />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <NoxVipBadge vipTier={session.profile.vipTier} />
                <NoxLevelBadge level={session.profile.level} />
                <span className="text-[11px] text-[var(--nox-muted)] truncate font-mono-num">
                  {session.profile.noxId ? `ID: ${session.profile.noxId}` : `@${session.profile.username}`}
                </span>
              </div>
            </div>
          </button>
        </aside>

        {/* Active Module Viewport */}
        <main key={activeModule} className="lg:col-span-9 min-w-0 nox-animate-enter">
          {(activeModule === 'home' || activeModule === 'posts') && (
            <FeedModules
              mode={activeModule}
              session={session}
              usersDirectory={usersDirectory}
              gifts={gifts}
              rewardsSnapshot={rewardsSnapshot}
              onRefreshWallet={() => loadWorkspaceData(session)}
              onNavigateModule={navigateModule}
              onOpenUserChat={(u, initialMsg) => {
                setChatPartner(u);
                if (initialMsg) setChatInitialDraft(initialMsg);
                navigateModule('chat');
              }}
              onOpenMissionsModal={() => setShowMissionsModal(true)}
              onRewardApplied={handleRewardApplied}
              onRewardsRefresh={refreshRewardsSnapshot}
              onInspectMember={(member) => setInspectedMember(member)}
            />
          )}

          {(activeModule === 'videos' || activeModule === 'live') && (
            <VideosModule
              session={session}
              gifts={gifts}
              walletBalanceNxc={wallet?.balanceNxc}
              onRefreshWallet={() => loadWorkspaceData(session)}
              onOpenWallet={() => navigateModule('wallet')}
              onRewardsRefresh={refreshRewardsSnapshot}
              initialTab={activeModule === 'live' ? 'live' : 'for_you'}
            />
          )}

          {activeModule === 'store' && (
            <StoreModule
              session={session}
              walletBalanceNxc={wallet?.balanceNxc ?? 100}
              onRefreshWallet={() => loadWorkspaceData(session)}
              onNavigateWallet={() => navigateModule('wallet')}
              onNavigateAdmin={session.isAdmin ? () => navigateModule('admin') : undefined}
            />
          )}

          {activeModule === 'chat' && (
            <ChatModule
              session={session}
              usersDirectory={usersDirectory}
              gifts={gifts}
              initialPartner={chatPartner}
              initialDraft={chatInitialDraft}
              onClearInitialPartner={() => setChatPartner(null)}
              onClearInitialDraft={() => setChatInitialDraft(null)}
              onRefreshWallet={() => loadWorkspaceData(session)}
            />
          )}

          {activeModule === 'wallet' && (
            <WalletModule
              session={session}
              wallet={wallet}
              transactions={transactions}
              packages={packages}
              gifts={gifts}
              systemSettings={systemSettings}
              onRefreshWallet={() => loadWorkspaceData(session)}
              onSessionPatched={(updater) => setSession((prev) => (prev ? updater(prev) : prev))}
            />
          )}

          {activeModule === 'profile' && (
            <ProfileModule
              session={session}
              onProfileUpdated={() => loadWorkspaceData(session)}
              onSessionPatched={(updater) => setSession((prev) => (prev ? updater(prev) : prev))}
              onLogoutAllLocal={handleLogoutAllLocal}
              onOpenLanguagePicker={() => setShowLangModal(true)}
            />
          )}

          {activeModule === 'admin' && (
            <AdminModule
              session={session}
              gifts={gifts}
              packages={packages}
              systemSettings={systemSettings}
              onRefreshCatalogs={() => loadWorkspaceData(session)}
              onRefreshWallet={() => loadWorkspaceData(session)}
            />
          )}
        </main>
      </div>

      {/* Dedicated Fullscreen Viewport for NOX KISS Bottle Game */}
      {activeModule === 'kiss' && (
        <div className="fixed inset-0 z-50 w-screen h-[100dvh] max-h-[100dvh] overflow-hidden bg-[#070210] select-none nox-animate-enter">
          <KissModule
            session={session}
            usersDirectory={usersDirectory}
            gifts={gifts}
            walletBalanceNxc={wallet?.balanceNxc}
            rewardsSnapshot={rewardsSnapshot}
            onRewardApplied={handleRewardApplied}
            onRewardsRefresh={refreshRewardsSnapshot}
            onRefreshWallet={() => loadWorkspaceData(session)}
            onNavigate={(m) => navigateModule(m)}
            onExitFullscreen={() => navigateModule(lastNonKissModuleRef.current || 'home')}
          />
        </div>
      )}

      {activeModule !== 'kiss' && (
        <FloatingBottleLauncher onOpen={() => navigateModule('kiss')} />
      )}

      {/* Mobile Bottom Thumb-Zone Nav */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--nox-bg)]/95 backdrop-blur-md border-t border-[var(--nox-border)] grid grid-cols-5 h-16 px-1">
        {[
          { key: 'home' as NoxModuleKey, label: t('nav.home'), icon: Home },
          { key: 'videos' as NoxModuleKey, label: t('nav.videos'), icon: Film },
          { key: 'store' as NoxModuleKey, label: t('nav.store'), icon: ShoppingBag },
          { key: 'chat' as NoxModuleKey, label: t('nav.chat'), icon: MessageSquare },
          { key: 'profile' as NoxModuleKey, label: t('nav.profile'), icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active =
            activeModule === item.key || (item.key === 'videos' && activeModule === 'live');
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigateModule(item.key)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[10px] cursor-pointer ${
                active ? 'text-[#E1306C] font-bold' : 'text-[var(--nox-muted)]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="whitespace-nowrap truncate max-w-[68px]">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Google Onboarding Modal: Choose custom NOX ID, Birth Date & Gender */}
      {session.needsOnboarding && session.authMode === 'firebase' && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCompleteOnboarding}
            className="w-full max-w-lg bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-[var(--nox-text)]">
                أكمل هويتك في منصة NOX – نوكس ⚡
              </h2>
              <p className="text-xs text-[var(--nox-muted)]">
                اختر معرف NOX ID الخاص بك (لا يُفرض أي معرف عشوائي) وحدد تاريخ الميلاد والنوع لحماية تجربتك.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">الاسم الشخصي</label>
                <input
                  type="text"
                  required
                  value={obDisplayName}
                  onChange={(e) => setObDisplayName(e.target.value)}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">اسم المستخدم (@)</label>
                <input
                  type="text"
                  required
                  value={obUsername}
                  onChange={(e) => setObUsername(e.target.value)}
                  dir="ltr"
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none text-left"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-[var(--nox-text)]">
                  المعرف الشخصي NOX ID (باختيارك)
                </label>
                {obNoxId && (
                  <span className="text-[11px]">
                    {obNoxCheck.checking && <span className="text-[var(--nox-muted)]">جارٍ التحقق...</span>}
                    {!obNoxCheck.checking && obNoxCheck.available && (
                      <span className="text-emerald-500 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> متاح
                      </span>
                    )}
                    {!obNoxCheck.checking && obNoxCheck.available === false && (
                      <span className="text-red-500 inline-flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5" /> {obNoxCheck.reason}
                      </span>
                    )}
                  </span>
                )}
              </div>
              <div className="relative">
                <AtSign className="w-4 h-4 text-[#E1306C] absolute right-3 top-2.5" />
                <input
                  type="text"
                  required
                  value={obNoxId}
                  onChange={(e) => setObNoxId(e.target.value.toLowerCase())}
                  placeholder="my_nox_id"
                  dir="ltr"
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl pr-9 pl-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none text-left"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">
                رقم الهاتف (اختياري — سري لا يظهر لأي شخص)
              </label>
              <input
                type="tel"
                value={obPhone}
                onChange={(e) => setObPhone(e.target.value)}
                placeholder="01001234567"
                dir="ltr"
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none text-left"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">
                تاريخ الميلاد (اليوم / الشهر / السنة)
              </label>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={obDay}
                  onChange={(e) => setObDay(e.target.value)}
                  className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  value={obMonth}
                  onChange={(e) => setObMonth(e.target.value)}
                  className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      شهر {m}
                    </option>
                  ))}
                </select>
                <select
                  value={obYear}
                  onChange={(e) => setObYear(e.target.value)}
                  className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none font-mono-num"
                >
                  {Array.from({ length: 90 }, (_, i) => new Date().getFullYear() - 13 - i).map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1.5">النوع</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setObGender('male')}
                  className={`py-2 rounded-2xl border text-xs font-bold cursor-pointer ${
                    obGender === 'male'
                      ? 'border-[#0095F6] bg-[#0095F6]/10 text-[#0095F6]'
                      : 'border-[var(--nox-border)] bg-[var(--nox-bg)] text-[var(--nox-muted)]'
                  }`}
                >
                  ذكر
                </button>
                <button
                  type="button"
                  onClick={() => setObGender('female')}
                  className={`py-2 rounded-2xl border text-xs font-bold cursor-pointer ${
                    obGender === 'female'
                      ? 'border-[#E1306C] bg-[#E1306C]/10 text-[#E1306C]'
                      : 'border-[var(--nox-border)] bg-[var(--nox-bg)] text-[var(--nox-muted)]'
                  }`}
                >
                  أنثى
                </button>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-[var(--nox-muted)]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={obAllowPhoneSearch}
                  onChange={(e) => setObAllowPhoneSearch(e.target.checked)}
                  className="accent-[#E1306C]"
                />
                <span>السماح بالبحث عني عبر رقم الهاتف (دون كشف الرقم)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={obShowGender}
                  onChange={(e) => setObShowGender(e.target.checked)}
                  className="accent-[#E1306C]"
                />
                <span>إظهار النوع في الملف الشخصي العام</span>
              </label>
            </div>

            {obError && (
              <div className="p-2.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
                {obError}
              </div>
            )}

            <button
              type="submit"
              disabled={obSaving}
              className="w-full py-3 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer disabled:opacity-60"
            >
              {obSaving ? 'جارٍ الحفظ...' : 'حفظ الهوية والبدء في NOX ⚡'}
            </button>
          </form>
        </div>
      )}
      {showMissionsModal && (
        <DailyMissionsWidget
          session={session}
          snapshot={rewardsSnapshot}
          variant="modal"
          onCloseModal={() => setShowMissionsModal(false)}
          onNavigateModule={(m) => {
            setShowMissionsModal(false);
            navigateModule(m);
          }}
          onRewardApplied={handleRewardApplied}
        />
      )}

      {inspectedMember && (
        <MemberProfileModal
          member={inspectedMember}
          session={session}
          gifts={gifts}
          onClose={() => setInspectedMember(null)}
          onOpenChat={(u) => {
            setChatPartner(u);
            navigateModule('chat');
          }}
          onRefreshWallet={() => loadWorkspaceData(session)}
          onGiftSentSuccess={() => {
            void loadWorkspaceData(session);
          }}
        />
      )}

      <LanguageSelectorModal
        open={showLangModal}
        onClose={() => setShowLangModal(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <I18nProvider>
        <NoxShell />
      </I18nProvider>
    </ErrorBoundary>
  );
}
