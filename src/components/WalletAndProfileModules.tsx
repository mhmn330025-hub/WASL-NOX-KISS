import { useState, useEffect, type FormEvent } from 'react';
import {
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  Smartphone,
  Clock,
  CheckCircle2,
  XCircle,
  Shield,
  Camera,
  KeyRound,
  LogOut,
  BadgeCheck,
  Copy,
  Share2,
  AtSign,
  UserCheck,
  UserPlus,
  Check,
  AlertCircle,
  Crown,
  Diamond,
  Sparkles,
  Trophy,
  Flame,
  Heart,
  Banknote,
  Lock,
  Globe,
  Download,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import {
  NOX_ASSETS,
  type KissFrameStyle,
  type NoxSessionUser,
  type NoxWallet,
  type NoxWalletTx,
  type NoxPackage,
  type NoxGiftItem,
  type NoxRechargeRequest,
  type NoxPayoutRequest,
  type NoxSystemSettings,
  type NoxFriendRequest,
  type NoxUserPublic,
} from '../types/nox';
import {
  submitOrangeCashRechargeRequest,
  fetchRechargeRequests,
  submitCreatorPayoutRequest,
  fetchPayoutRequests,
  equipAvatarFrame,
  purchaseAvatarFrameAtomic,
  upgradeVipTierAtomic,
  fetchLeaderboardUsers,
  updateMyProfile,
  fetchMyPrivateSettings,
  updateMyPrivacy,
  uploadMediaFile,
  changeNoxIdFirebase,
  checkNoxIdAvailabilityFirebase,
  fetchMyFriendRequests,
  respondFriendRequest,
  isValidNoxIdFormat,
  normalizeNoxId,
} from '../services/noxData';
import {
  FRAMES_CATALOG,
  VIP_TIERS,
  MIN_PAYOUT_DIAMONDS,
  EGP_PER_100_DIAMONDS,
  calculateEgpFromDiamonds,
  getCharmStats,
  getFrameSpec,
  getLevelTierMeta,
  getVipSpec,
  getWealthStats,
  getXpProgress,
  isFrameUnlockedForUser,
} from '../lib/noxProgression';
import { AvatarWithFrame, NoxLevelBadge, NoxLevelVerificationBadge, NoxVipBadge } from './kiss/noxVisuals';

interface WalletModuleProps {
  session: NoxSessionUser;
  wallet: NoxWallet | null;
  transactions: NoxWalletTx[];
  packages: NoxPackage[];
  gifts: NoxGiftItem[];
  systemSettings: NoxSystemSettings;
  onRefreshWallet: () => void;
  onSessionPatched?: (updater: (prev: NoxSessionUser) => NoxSessionUser) => void;
}

export function WalletModule({
  session,
  wallet,
  transactions,
  packages,
  gifts,
  systemSettings,
  onRefreshWallet,
  onSessionPatched,
}: WalletModuleProps) {
  const [walletTab, setWalletTab] = useState<'recharge' | 'earnings' | 'vip'>('recharge');
  const [selectedPkg, setSelectedPkg] = useState<NoxPackage | null>(packages[0] || null);
  const [amountNxc, setAmountNxc] = useState(packages[0]?.amountNxc || 100);
  const [amountEgp, setAmountEgp] = useState(packages[0]?.priceEgp || 50);
  const [senderPhone, setSenderPhone] = useState('');
  const [transferRef, setTransferRef] = useState('');
  const [requests, setRequests] = useState<NoxRechargeRequest[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Creator Earnings & Cashout State
  const [payouts, setPayouts] = useState<NoxPayoutRequest[]>([]);
  const [payoutDiamonds, setPayoutDiamonds] = useState(MIN_PAYOUT_DIAMONDS);
  const [payoutMethod, setPayoutMethod] = useState<NoxPayoutRequest['method']>('orange_cash');
  const [payoutDest, setPayoutDest] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);

  // VIP & Leaderboard State
  const [upgradingVip, setUpgradingVip] = useState<number | null>(null);
  const [leaderboard, setLeaderboard] = useState<NoxUserPublic[]>([]);
  const [leaderMode, setLeaderMode] = useState<'supporters' | 'creators'>('supporters');

  const [banner, setBanner] = useState<string | null>(null);

  const loadWalletAuxiliary = async () => {
    try {
      const [reqList, payList, lbUsers] = await Promise.all([
        session.authMode === 'firebase' ? fetchRechargeRequests(session.uid, false) : Promise.resolve([]),
        fetchPayoutRequests(session.uid, false, session.token),
        fetchLeaderboardUsers(session),
      ]);
      if (session.authMode === 'firebase') setRequests(reqList);
      setPayouts(payList);
      setLeaderboard(lbUsers);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadWalletAuxiliary();
  }, [session.uid, session.authMode]);

  useEffect(() => {
    if (packages.length > 0 && !selectedPkg) {
      setSelectedPkg(packages[0]);
      setAmountNxc(packages[0].amountNxc + packages[0].bonusNxc);
      setAmountEgp(packages[0].priceEgp);
    }
  }, [packages]);

  const handleSelectPackage = (pkg: NoxPackage) => {
    setSelectedPkg(pkg);
    setAmountNxc(pkg.amountNxc + pkg.bonusNxc);
    setAmountEgp(pkg.priceEgp);
  };

  const handleSubmitRecharge = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBanner(null);
    try {
      if (session.authMode === 'firebase') {
        await submitOrangeCashRechargeRequest({
          user: session.profile,
          amountNxc,
          amountEgp,
          senderPhone,
          transferReference: transferRef,
        });
        await loadWalletAuxiliary();
      } else {
        setRequests((prev) => [
          {
            id: `req_${Date.now()}`,
            uid: session.uid,
            username: session.profile.username,
            amountNxc,
            amountEgp,
            senderPhone,
            transferReference: transferRef,
            status: 'pending',
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
      setSenderPhone('');
      setTransferRef('');
      setBanner('تم إرسال طلب الشحن بنجاح. لن يُضاف الرصيد إلا بعد مراجعة واعتماد الإدارة للتحويل.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر إرسال طلب الشحن.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPayout = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingPayout(true);
    setBanner(null);
    try {
      await submitCreatorPayoutRequest({
        session,
        diamondsRequested: payoutDiamonds,
        method: payoutMethod,
        destination: payoutDest,
      });
      setPayoutDest('');
      setBanner('تم إرسال طلب سحب الأرباح بنجاح وجارٍ مراجعته من الإدارة المالية.');
      await loadWalletAuxiliary();
      onRefreshWallet();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر إرسال طلب السحب.');
    } finally {
      setSubmittingPayout(false);
    }
  };

  const handleUpgradeVip = async (tier: number) => {
    setUpgradingVip(tier);
    setBanner(null);
    try {
      const res = await upgradeVipTierAtomic(session, tier);
      onSessionPatched?.((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          vipTier: res.vipTier,
          ownedFrames: res.ownedFrames,
          activeFrame: res.activeFrame,
        },
      }));
      setBanner(`مبروك! تمت ترقية حسابك إلى VIP ${tier} وتفعيل الإطار الحصري بنجاح.`);
      onRefreshWallet();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر ترقية VIP.');
    } finally {
      setUpgradingVip(null);
    }
  };

  const currentBalance = wallet?.balanceNxc;
  const currentDiamonds = wallet?.earningsDiamonds ?? 0;
  const estimatedEgp = calculateEgpFromDiamonds(currentDiamonds);
  const payoutProgressPct = Math.min(100, Math.round((currentDiamonds / MIN_PAYOUT_DIAMONDS) * 100));
  const wealth = getWealthStats(session.profile);
  const currentVip = getVipSpec(session.profile.vipTier);

  const sortedLeaderboard = [...leaderboard].sort((a, b) => {
    if (leaderMode === 'supporters') {
      const sa = (a.supporterXp || 0) + (a.giftsSentCount || 0) * 25;
      const sb = (b.supporterXp || 0) + (b.giftsSentCount || 0) * 25;
      return sb - sa;
    }
    const ca = (a.charmXp || 0) + (a.giftsReceivedCount || 0) * 30;
    const cb = (b.charmXp || 0) + (b.giftsReceivedCount || 0) * 30;
    return cb - ca;
  });

  return (
    <div className="space-y-6">
      {/* Unified Sugo-Style Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[var(--nox-surface)] border border-[#E1306C]/35 rounded-3xl p-5 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--nox-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-[#E1306C]" />
              رصيد NXC الموحد
            </span>
            {currentVip ? <NoxVipBadge vipTier={currentVip.tier} /> : null}
          </div>
          <div className="text-3xl font-bold font-mono-num text-nox-gradient">
            {currentBalance === undefined ? '—' : currentBalance.toLocaleString()} NXC
          </div>
          <div className="text-[11px] text-[var(--nox-muted)]">
            جاهز للهدايا، البث المباشر، ترقية VIP، وفتح الإطارات الفاخرة
          </div>
        </div>

        <div className="bg-[var(--nox-surface)] border border-sky-500/35 rounded-3xl p-5 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--nox-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Diamond className="w-4 h-4 text-sky-400" />
              أرباح الماسات القابلة للسحب
            </span>
            <span className="font-mono-num font-bold text-emerald-500">≈ {estimatedEgp} EGP</span>
          </div>
          <div className="text-3xl font-bold font-mono-num text-sky-500 dark:text-sky-300">
            {currentDiamonds.toLocaleString()} 💎
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--nox-muted)]">
              كل {MIN_PAYOUT_DIAMONDS} 💎 = {calculateEgpFromDiamonds(MIN_PAYOUT_DIAMONDS)} ج.م
            </span>
            <button
              type="button"
              onClick={() => setWalletTab('earnings')}
              className="text-[11px] font-bold text-sky-500 hover:underline cursor-pointer"
            >
              سحب الأرباح ←
            </button>
          </div>
        </div>

        <div className="bg-[var(--nox-surface)] border border-amber-500/35 rounded-3xl p-5 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--nox-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-amber-400" />
              مستوى الثراء والدعم
            </span>
            <NoxLevelBadge level={wealth.level} showTier />
          </div>
          <div className="text-2xl font-bold font-mono-num text-[var(--nox-text)]">
            -{(wallet?.totalSpentNxc ?? 0).toLocaleString()} NXC
          </div>
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-[var(--nox-bg)] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-500 via-pink-500 to-purple-500 rounded-full transition-all"
                style={{ width: `${wealth.progressPct}%` }}
              />
            </div>
            <div className="text-[10px] text-[var(--nox-muted)] font-mono-num">
              متبقي {wealth.remainingXp} XP للوصول إلى مستوى الثراء {wealth.level + 1}
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'recharge', label: 'الشحن والمحفظة', icon: Smartphone },
          { id: 'earnings', label: 'الأرباح والسحب (المبدعين)', icon: Banknote },
          { id: 'vip', label: 'ترقية VIP ولوحة الداعمين', icon: Crown },
        ].map((item) => {
          const Icon = item.icon;
          const active = walletTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setWalletTab(item.id as typeof walletTab)}
              className={`min-h-[42px] px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-all ${
                active
                  ? 'bg-nox-gradient text-white shadow-sm'
                  : 'bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {banner && (
        <div className="p-4 rounded-2xl bg-[#E1306C]/10 border border-[#E1306C]/30 text-xs text-[var(--nox-text)]">
          {banner}
        </div>
      )}

      {/* TAB 1: Manual Orange Cash Recharge + Ledger */}
      {walletTab === 'recharge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-[var(--nox-text)] flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#F56040]" />
                الشحن اليدوي عبر Orange Cash
              </h2>
              <p className="text-xs text-[var(--nox-muted)] mt-1">
                الأسعار والباقات ورقم التحويل تُدار ديناميكياً من لوحة الإدارة.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--nox-bg)] border border-amber-500/35 space-y-2">
              <div className="text-xs text-[var(--nox-muted)]">رقم Orange Cash المعتمد للتحويل:</div>
              <div className="text-xl font-bold font-mono-num text-amber-500 tracking-wider">
                {systemSettings.orangeCashNumber}
              </div>
              <p className="text-xs text-[var(--nox-text)]/85 leading-relaxed">
                {systemSettings.orangeCashInstructions}
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--nox-text)]">اختر باقة NXC:</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {packages.map((pkg) => (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => handleSelectPackage(pkg)}
                    className={`p-3 rounded-2xl border text-right transition-colors cursor-pointer ${
                      selectedPkg?.id === pkg.id
                        ? 'bg-[#E1306C]/10 border-[#E1306C]'
                        : 'bg-[var(--nox-bg)] border-[var(--nox-border)] hover:border-[#E1306C]/60'
                    }`}
                  >
                    <div className="text-xs font-bold text-[var(--nox-text)]">{pkg.title}</div>
                    <div className="text-sm font-mono-num text-[#E1306C] mt-1">
                      {pkg.amountNxc + pkg.bonusNxc} NXC
                    </div>
                    <div className="text-[11px] text-[var(--nox-muted)] font-mono-num">{pkg.priceEgp} EGP</div>
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmitRecharge} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--nox-muted)] mb-1">كمية NXC المطلوبة</label>
                  <input
                    type="number"
                    min={10}
                    required
                    value={amountNxc}
                    onChange={(e) => setAmountNxc(Number(e.target.value))}
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--nox-muted)] mb-1">المبلغ المحوّل (ج.م)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={amountEgp}
                    onChange={(e) => setAmountEgp(Number(e.target.value))}
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">رقم الهاتف المحوّل منه</label>
                <input
                  type="text"
                  required
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="012XXXXXXXX"
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">رقم مرجع التحويل / إثبات العملية</label>
                <input
                  type="text"
                  required
                  value={transferRef}
                  onChange={(e) => setTransferRef(e.target.value)}
                  placeholder="مثال: OC-984210"
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-xs cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'جارٍ الإرسال...' : 'إرسال طلب الشحن للمراجعة'}
              </button>
            </form>
          </section>

          <section className="lg:col-span-6 space-y-5">
            <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[var(--nox-text)]">طلبات الشحن اليدوي ({requests.length})</h2>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {requests.length === 0 ? (
                  <p className="text-xs text-[var(--nox-muted)]">لا توجد طلبات شحن سابقة.</p>
                ) : (
                  requests.map((r) => (
                    <div
                      key={r.id}
                      className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-[var(--nox-text)] font-mono-num">
                          {r.amountNxc} NXC · {r.amountEgp} EGP
                        </div>
                        <div className="text-[11px] text-[var(--nox-muted)]">مرجع: {r.transferReference}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {r.status === 'pending' && (
                          <span className="text-amber-500 inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" /> قيد المراجعة
                          </span>
                        )}
                        {r.status === 'approved' && (
                          <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> معتمد
                          </span>
                        )}
                        {r.status === 'rejected' && (
                          <span className="text-red-500 inline-flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5" /> مرفوض
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[var(--nox-text)]">سجل المعاملات المالية ({transactions.length})</h2>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {transactions.length === 0 ? (
                  <p className="text-xs text-[var(--nox-muted)]">تظهر هنا جميع حركات الإضافة والخصم والهدايا.</p>
                ) : (
                  transactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {tx.direction === 'credit' ? (
                          <ArrowDownLeft className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 text-[#F56040] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-[var(--nox-text)] font-medium truncate">
                            {tx.note ||
                              (tx.type === 'store_purchase'
                                ? 'مشتريات متجر نوكس'
                                : tx.type === 'store_sale'
                                  ? 'مبيعات متجر نوكس'
                                  : tx.type)}
                          </div>
                          <div className="text-[11px] text-[var(--nox-muted)]">
                            {new Date(tx.createdAt).toLocaleString()}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono-num font-bold shrink-0 ${
                          tx.direction === 'credit' ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#E1306C]'
                        }`}
                      >
                        {tx.direction === 'credit' ? '+' : '-'}
                        {tx.amountNxc} NXC
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[var(--nox-text)]">كتالوج الهدايا المعتمد ({gifts.length})</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {gifts.map((g) => (
                  <div key={g.id} className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-xs space-y-1">
                    <div className="font-semibold text-[var(--nox-text)]">{g.name}</div>
                    <div className="font-mono-num text-[#E1306C]">{g.priceNxc} NXC</div>
                    <div className="text-[10px] text-[var(--nox-muted)]">+{g.xpValue} XP</div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Sugo-Style Creator Earnings & Cashout Center */}
      {walletTab === 'earnings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 bg-[var(--nox-surface)] border border-sky-500/30 rounded-3xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--nox-text)] flex items-center gap-2">
                  <Diamond className="w-5 h-5 text-sky-400" />
                  مركز أرباح المبدع والسحب النقدي
                </h2>
                <p className="text-xs text-[var(--nox-muted)] mt-1">
                  كل هدية تستلمها في البث أو المحادثات أو الغرف تحوّل تلقائياً إلى ماسات قابلة للسحب.
                </p>
              </div>
              <span className="text-xs font-mono-num font-bold text-sky-500">
                100 💎 = {EGP_PER_100_DIAMONDS} EGP
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--nox-muted)]">رصيدك الحالي من الماسات:</span>
                <span className="font-bold font-mono-num text-sky-400 text-base">
                  {currentDiamonds.toLocaleString()} 💎 (≈ {estimatedEgp} ج.م)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--nox-surface)] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-sky-400 via-cyan-400 to-emerald-400 rounded-full transition-all"
                  style={{ width: `${payoutProgressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--nox-muted)] font-mono-num">
                <span>الحد الأدنى للسحب: {MIN_PAYOUT_DIAMONDS} 💎</span>
                <span>إجمالي المسحوب سابقاً: {wallet?.withdrawnNxc ?? 0} NXC</span>
              </div>
            </div>

            <form onSubmit={handleSubmitPayout} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--nox-muted)] mb-1">عدد الماسات للسحب</label>
                  <input
                    type="number"
                    min={MIN_PAYOUT_DIAMONDS}
                    step={50}
                    required
                    value={payoutDiamonds}
                    onChange={(e) => setPayoutDiamonds(Number(e.target.value))}
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-sky-400 rounded-2xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--nox-muted)] mb-1">القيمة الصافية المستحقة</label>
                  <div className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs font-mono-num font-bold text-emerald-500">
                    {calculateEgpFromDiamonds(payoutDiamonds)} EGP
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">وسيلة الاستلام</label>
                <select
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value as NoxPayoutRequest['method'])}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="orange_cash">أورانج كاش (Orange Cash)</option>
                  <option value="vodafone_cash">فودافون كاش (Vodafone Cash)</option>
                  <option value="instapay">إنستاباي (InstaPay)</option>
                  <option value="bank">تحويل بنكي (IBAN / حساب)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">رقم المحفظة أو عنوان InstaPay / الحساب</label>
                <input
                  type="text"
                  required
                  value={payoutDest}
                  onChange={(e) => setPayoutDest(e.target.value)}
                  placeholder="مثال: 012XXXXXXXX أو name@instapay"
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-sky-400 rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submittingPayout || currentDiamonds < MIN_PAYOUT_DIAMONDS}
                className="w-full py-3 rounded-full bg-gradient-to-r from-sky-500 to-emerald-500 hover:opacity-95 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {submittingPayout
                  ? 'جارٍ إرسال الطلب...'
                  : currentDiamonds < MIN_PAYOUT_DIAMONDS
                  ? `يلزم ${MIN_PAYOUT_DIAMONDS} 💎 على الأقل للسحب`
                  : `تقديم طلب سحب ${calculateEgpFromDiamonds(payoutDiamonds)} ج.م`}
              </button>
            </form>
          </section>

          <section className="lg:col-span-6 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-4">
            <h2 className="text-sm font-bold text-[var(--nox-text)]">سجل طلبات سحب الأرباح ({payouts.length})</h2>
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {payouts.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-center text-xs text-[var(--nox-muted)] space-y-1">
                  <div>لم تقم بأي طلبات سحب أرباح بعد.</div>
                  <div>استقبل هدايا في البث المباشر أو الغرف لزيادة رصيد الماسات 💎.</div>
                </div>
              ) : (
                payouts.map((p) => (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-[var(--nox-text)] font-mono-num">
                        {p.diamondsRequested.toLocaleString()} 💎 · {p.amountEgp} EGP
                      </div>
                      <div className="text-[11px] text-[var(--nox-muted)] truncate">
                        {p.method} · {p.destination}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold shrink-0 ${
                        p.status === 'paid'
                          ? 'text-emerald-500'
                          : p.status === 'approved'
                          ? 'text-sky-500'
                          : p.status === 'rejected'
                          ? 'text-red-500'
                          : 'text-amber-500'
                      }`}
                    >
                      {p.status === 'pending'
                        ? 'قيد المراجعة'
                        : p.status === 'approved'
                        ? 'تمت الموافقة'
                        : p.status === 'paid'
                        ? 'تم التحويل ✓'
                        : 'مرفوض (أُعيدت الماسات)'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Sugo-Style VIP Upgrades & Support Ranking */}
      {walletTab === 'vip' && (
        <div className="space-y-6">
          <section className="bg-[var(--nox-surface)] border border-amber-500/35 rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--nox-text)] flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-400" />
                  باقات ترقية الحساب VIP (نظام سوجو)
                </h2>
                <p className="text-xs text-[var(--nox-muted)] mt-1">
                  ترقية فورية تمنحك شارة VIP متحركة، مضاعف XP، وأطر دخول حصرية داخل المنصة والغرف.
                </p>
              </div>
              {currentVip ? (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[var(--nox-muted)]">رتبتك الحالية:</span>
                  <NoxVipBadge vipTier={currentVip.tier} />
                  <span className="font-bold text-[var(--nox-text)]">{currentVip.name}</span>
                </div>
              ) : (
                <span className="text-xs text-[var(--nox-muted)]">حساب عادي (اختر باقة للترقية)</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {VIP_TIERS.map((vip) => {
                const isCurrent = (session.profile.vipTier || 0) >= vip.tier;
                const unlockedFrame = vip.unlockedFrameId ? getFrameSpec(vip.unlockedFrameId) : null;
                return (
                  <div
                    key={vip.tier}
                    className={`rounded-3xl p-4 bg-[var(--nox-bg)] border-2 flex flex-col justify-between gap-3 ${
                      session.profile.vipTier === vip.tier ? 'border-amber-400 shadow-md' : vip.borderColor
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <NoxVipBadge vipTier={vip.tier} />
                        <span className="text-xs font-mono-num font-bold text-[#E1306C]">
                          {vip.priceNxc.toLocaleString()} NXC
                        </span>
                      </div>
                      <div>
                        <div className="text-sm font-bold text-[var(--nox-text)]">{vip.name}</div>
                        <div className="text-[11px] text-[var(--nox-muted)]">
                          صالح {vip.durationDays} يوماً · XP x{vip.xpMultiplier}
                        </div>
                      </div>
                      {unlockedFrame && (
                        <div className="flex items-center gap-2 p-2 rounded-2xl bg-[var(--nox-surface)] border border-[var(--nox-border)]">
                          <AvatarWithFrame
                            src={session.profile.avatarUrl}
                            name={session.profile.displayName}
                            level={session.profile.level}
                            size="xs"
                            isOnline={false}
                          />
                          <div className="text-[11px] text-[var(--nox-text)] truncate">
                            إطار: {unlockedFrame.name}
                          </div>
                        </div>
                      )}
                      <ul className="space-y-1 text-[11px] text-[var(--nox-muted)]">
                        {vip.perks.map((perk) => (
                          <li key={perk} className="flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                            <span>{perk}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={isCurrent || upgradingVip === vip.tier}
                      onClick={() => handleUpgradeVip(vip.tier)}
                      className={`w-full py-2.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-55 ${
                        isCurrent
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'bg-nox-gradient text-white hover:opacity-95'
                      }`}
                    >
                      {isCurrent
                        ? 'مُفعّل بحسابك ✓'
                        : upgradingVip === vip.tier
                        ? 'جارٍ الترقية...'
                        : `ترقية الآن (${vip.priceNxc} NXC)`}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Top Supporters & Top Creators Leaderboard */}
          <section className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[var(--nox-text)] flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                لوحة شرف الدعم والمبدعين
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLeaderMode('supporters')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                    leaderMode === 'supporters'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[var(--nox-muted)]'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  كبار الداعمين
                </button>
                <button
                  type="button"
                  onClick={() => setLeaderMode('creators')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                    leaderMode === 'creators'
                      ? 'bg-[#E1306C] text-white'
                      : 'bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[var(--nox-muted)]'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5" />
                  أشهر المضيفين
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sortedLeaderboard.slice(0, 12).map((u, idx) => {
                const wStats = getWealthStats(u);
                const cStats = getCharmStats(u);
                return (
                  <div
                    key={u.uid}
                    className="p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono-num font-black shrink-0 ${
                          idx === 0
                            ? 'bg-amber-400 text-slate-950'
                            : idx === 1
                            ? 'bg-slate-300 text-slate-950'
                            : idx === 2
                            ? 'bg-amber-700 text-white'
                            : 'bg-[var(--nox-surface)] text-[var(--nox-muted)]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <AvatarWithFrame
                        src={u.avatarUrl}
                        name={u.displayName}
                        level={u.level}
                        size="sm"
                        isOnline={false}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-[var(--nox-text)] truncate">{u.displayName}</span>
                          <NoxLevelVerificationBadge level={leaderMode === 'supporters' ? wStats.level : cStats.level} size="xs" />
                          <NoxVipBadge vipTier={u.vipTier} />
                        </div>
                        <div className="text-[11px] text-[var(--nox-muted)] flex items-center gap-2 mt-0.5">
                          <span>@{u.username}</span>
                          <NoxLevelBadge level={leaderMode === 'supporters' ? wStats.level : cStats.level} />
                        </div>
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <div className="text-xs font-mono-num font-bold text-[#E1306C]">
                        {leaderMode === 'supporters'
                          ? `${(u.giftsSentCount || 0).toLocaleString()} هدية`
                          : `${(u.giftsReceivedCount || 0).toLocaleString()} 🎁`}
                      </div>
                      <div className="text-[10px] text-[var(--nox-muted)] font-mono-num">
                        {leaderMode === 'supporters' ? wStats.tierName : cStats.tierName}
                      </div>
                    </div>
                  </div>
                );
              })}
              {sortedLeaderboard.length === 0 && (
                <p className="text-xs text-[var(--nox-muted)] py-4 col-span-2 text-center">
                  لا توجد بيانات ترتيب متاحة حالياً.
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

interface ProfileModuleProps {
  session: NoxSessionUser;
  onProfileUpdated: () => void;
  onSessionPatched?: (updater: (prev: NoxSessionUser) => NoxSessionUser) => void;
  onLogoutAllLocal: () => void;
  onOpenLanguagePicker?: () => void;
}

export function ProfileModule({
  session,
  onProfileUpdated,
  onSessionPatched,
  onLogoutAllLocal,
  onOpenLanguagePicker,
}: ProfileModuleProps) {
  const { language } = useI18n();
  const [profileTab, setProfileTab] = useState<'badges' | 'social' | 'security'>('badges');
  const [displayName, setDisplayName] = useState(session.profile.displayName);
  const [username, setUsername] = useState(session.profile.username);
  const [bio, setBio] = useState(session.profile.bio || '');
  const [phoneInput, setPhoneInput] = useState(session.phone || '');
  const [allowPhoneSearch, setAllowPhoneSearch] = useState(Boolean(session.allowPhoneSearch));
  const [showGender, setShowGender] = useState(Boolean(session.showGender));
  const [privacyComments, setPrivacyComments] = useState<'everyone' | 'friends' | 'nobody'>('everyone');
  const [privacyMessages, setPrivacyMessages] = useState<'everyone' | 'friends' | 'nobody'>('everyone');
  const [privacyGifts, setPrivacyGifts] = useState<'public' | 'private'>('public');

  const [busyFrameId, setBusyFrameId] = useState<KissFrameStyle | null>(null);

  // NOX ID Copy / Share / Controlled Change
  const [copiedNoxId, setCopiedNoxId] = useState(false);
  const [newNoxIdInput, setNewNoxIdInput] = useState(session.profile.noxId || '');
  const [noxIdStatus, setNoxIdStatus] = useState<{ checking: boolean; available?: boolean; reason?: string }>({
    checking: false,
  });
  const [changingNoxId, setChangingNoxId] = useState(false);

  // Friend Requests
  const [incomingRequests, setIncomingRequests] = useState<NoxFriendRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<NoxFriendRequest[]>([]);

  const [saving, setSaving] = useState(false);
  const [downloadingProjectZip, setDownloadingProjectZip] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [sessionsList, setSessionsList] = useState<
    { id: string; userAgent: string; ip: string; createdAt: string; current: boolean }[]
  >([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const loadFriendRequests = async () => {
    const res = await fetchMyFriendRequests(session);
    setIncomingRequests(res.incoming);
    setOutgoingRequests(res.outgoing);
  };

  useEffect(() => {
    setDisplayName(session.profile.displayName);
    setUsername(session.profile.username);
    setBio(session.profile.bio || '');
    setNewNoxIdInput(session.profile.noxId || '');
    if (session.phone) setPhoneInput(session.phone);
    if (typeof session.allowPhoneSearch === 'boolean') setAllowPhoneSearch(session.allowPhoneSearch);
    if (typeof session.showGender === 'boolean') setShowGender(session.showGender);
  }, [session.uid, session.profile.noxId, session.profile.displayName, session.profile.username]);

  useEffect(() => {
    loadFriendRequests();
    if (session.authMode === 'firebase') {
      fetchMyPrivateSettings(session.uid).then((priv) => {
        if (priv) {
          setPrivacyComments(priv.privacyComments);
          setPrivacyMessages(priv.privacyMessages);
          setPrivacyGifts(priv.privacyGifts);
          if (priv.phone) setPhoneInput(priv.phone);
          setAllowPhoneSearch(Boolean(priv.allowPhoneSearch));
          setShowGender(Boolean(priv.showGender));
        }
      });
    } else if (session.token) {
      fetch('/api/v1/auth/sessions', {
        headers: { Authorization: `Bearer ${session.token}` },
      })
        .then((r) => r.json())
        .then((d) => setSessionsList(d.sessions || []))
        .catch(() => {});
    }
  }, [session.uid]);

  useEffect(() => {
    const clean = normalizeNoxId(newNoxIdInput);
    if (!clean || clean === session.profile.noxId) {
      setNoxIdStatus({ checking: false });
      return;
    }
    if (!isValidNoxIdFormat(clean)) {
      setNoxIdStatus({
        checking: false,
        available: false,
        reason: '3–24 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_ / -) فقط.',
      });
      return;
    }
    setNoxIdStatus({ checking: true });
    const timer = setTimeout(async () => {
      if (session.authMode === 'firebase') {
        const res = await checkNoxIdAvailabilityFirebase(clean);
        setNoxIdStatus({ checking: false, available: res.available, reason: res.reason });
      } else {
        const r = await fetch(`/api/v1/nox-id/check?noxId=${encodeURIComponent(clean)}`);
        const d = await r.json();
        setNoxIdStatus({ checking: false, available: d.available, reason: d.reason });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [newNoxIdInput, session.profile.noxId, session.authMode]);

  const handleEquipOrBuyFrame = async (frameId: KissFrameStyle) => {
    const spec = getFrameSpec(frameId);
    const unlocked = isFrameUnlockedForUser(spec, session.profile);
    setBusyFrameId(frameId);
    setBanner(null);
    try {
      if (unlocked) {
        await equipAvatarFrame(session, frameId);
        onSessionPatched?.((prev) => ({
          ...prev,
          profile: { ...prev.profile, activeFrame: frameId },
        }));
        setBanner(`تم تفعيل إطار "${spec.name}" على ملفك الشخصي بنجاح.`);
      } else {
        const res = await purchaseAvatarFrameAtomic(session, frameId);
        onSessionPatched?.((prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            ownedFrames: res.ownedFrames,
            activeFrame: res.activeFrame,
          },
        }));
        onProfileUpdated();
        setBanner(`تم شراء وتفعيل إطار "${spec.name}" بنجاح!`);
      }
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر تغيير الإطار.');
    } finally {
      setBusyFrameId(null);
    }
  };

  const handleCopyNoxId = async () => {
    const idStr = session.profile.noxId;
    if (!idStr) return;
    try {
      await navigator.clipboard.writeText(idStr);
      setCopiedNoxId(true);
      setTimeout(() => setCopiedNoxId(false), 1800);
    } catch {
      setBanner(`معرف NOX ID الخاص بك: ${idStr}`);
    }
  };

  const handleShareNoxId = async () => {
    const idStr = session.profile.noxId;
    if (!idStr) return;
    const shareText = `تواصل معي على منصة NOX – نوكس ⚡ عبر معرف NOX ID الخاص بي: ${idStr}`;
    const shareUrl = `${window.location.origin}/?nox=${encodeURIComponent(idStr)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'NOX – نوكس ⚡', text: shareText, url: shareUrl });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
      setBanner('تم نسخ رابط مشاركة معرف NOX ID إلى الحافظة!');
    } catch {
      setBanner(shareText);
    }
  };

  const handleChangeNoxId = async (e: FormEvent) => {
    e.preventDefault();
    setChangingNoxId(true);
    setBanner(null);
    try {
      const cleanNext = normalizeNoxId(newNoxIdInput);
      if (!isValidNoxIdFormat(cleanNext)) {
        throw new Error('صيغة معرف NOX ID غير صالحة (3 إلى 24 حرفاً إنجليزياً أو أرقاماً أو _ أو -).');
      }
      if (session.authMode === 'firebase') {
        const updatedId = await changeNoxIdFirebase(
          session.uid,
          session.profile.noxId,
          cleanNext,
          session.noxIdLastChangedAt,
        );
        onSessionPatched?.((prev) => ({
          ...prev,
          noxIdLastChangedAt: new Date().toISOString(),
          profile: { ...prev.profile, noxId: updatedId },
        }));
        onProfileUpdated();
      } else {
        const res = await fetch('/api/v1/auth/nox-id', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token || ''}`,
          },
          body: JSON.stringify({ noxId: cleanNext }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر تغيير المعرف.');
        onSessionPatched?.((prev) => ({
          ...prev,
          noxIdLastChangedAt: data.user.noxIdLastChangedAt || new Date().toISOString(),
          profile: { ...prev.profile, noxId: data.user.noxId },
        }));
      }
      setBanner('تم تحديث معرف NOX ID الخاص بك بنجاح.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر تغيير NOX ID.');
    } finally {
      setChangingNoxId(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      if (session.authMode === 'firebase') {
        await updateMyProfile(session.uid, { displayName, username, bio });
        await updateMyPrivacy(
          session.uid,
          {
            privacyComments,
            privacyMessages,
            privacyGifts,
            phone: phoneInput,
            allowPhoneSearch,
            showGender,
          },
          session.gender,
        );
        onSessionPatched?.((prev) => ({
          ...prev,
          phone: phoneInput,
          allowPhoneSearch,
          showGender,
          profile: {
            ...prev.profile,
            displayName,
            username,
            bio,
            showGender,
            ...(showGender && prev.gender ? { gender: prev.gender } : { gender: undefined }),
          },
        }));
        onProfileUpdated();
      } else {
        const [profRes, privRes] = await Promise.all([
          fetch('/api/v1/auth/profile', {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.token || ''}`,
            },
            body: JSON.stringify({ displayName, username, bio }),
          }),
          fetch('/api/v1/auth/privacy', {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.token || ''}`,
            },
            body: JSON.stringify({ allowPhoneSearch, showGender, phone: phoneInput }),
          }),
        ]);
        const profData = await profRes.json();
        const privData = await privRes.json();
        if (!profRes.ok) throw new Error(profData.error);
        if (!privRes.ok) throw new Error(privData.error);
        const latest = privData.user;
        onSessionPatched?.((prev) => ({
          ...prev,
          phone: latest.phone,
          allowPhoneSearch: Boolean(latest.allowPhoneSearch),
          showGender: Boolean(latest.showGender),
          profile: {
            ...prev.profile,
            displayName: latest.displayName,
            username: latest.username,
            bio: latest.bio,
            showGender: Boolean(latest.showGender),
            gender: latest.showGender ? latest.gender : undefined,
          },
        }));
      }
      setBanner('تم حفظ بيانات الملف الشخصي وإعدادات الخصوصية والبحث.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (file: File | null, target: 'avatarUrl' | 'coverUrl') => {
    if (!file) return;
    try {
      const url = await uploadMediaFile(file, session.uid, session.token);
      if (session.authMode === 'firebase') {
        await updateMyProfile(session.uid, { [target]: url });
        onSessionPatched?.((prev) => ({
          ...prev,
          profile: { ...prev.profile, [target]: url },
        }));
        onProfileUpdated();
      } else {
        await fetch('/api/v1/auth/profile', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token || ''}`,
          },
          body: JSON.stringify({ [target]: url }),
        });
        onSessionPatched?.((prev) => ({
          ...prev,
          profile: { ...prev.profile, [target]: url },
        }));
      }
      setBanner('تم تحديث الصورة بنجاح.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
    }
  };

  const handleRespondFriend = async (req: NoxFriendRequest, decision: 'accepted' | 'rejected') => {
    try {
      await respondFriendRequest(session, req, decision);
      setIncomingRequests((prev) => prev.map((r) => (r.id === req.id ? { ...r, status: decision } : r)));
      if (decision === 'accepted') {
        onSessionPatched?.((prev) => ({
          ...prev,
          profile: { ...prev.profile, friendsCount: (prev.profile.friendsCount || 0) + 1 },
        }));
        onProfileUpdated();
      }
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر تحديث الطلب.');
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!session.token) return;
    try {
      const res = await fetch('/api/v1/auth/password/change', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setCurrentPassword('');
      setNewPassword('');
      setBanner('تم تغيير كلمة المرور وإلغاء جميع الجلسات السابقة.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور.');
    }
  };

  const generalProgress = getXpProgress(session.profile.xp);
  const wealthStats = getWealthStats(session.profile);
  const charmStats = getCharmStats(session.profile);
  const activeFrameSpec = getFrameSpec(session.profile.activeFrame);
  const currentVip = getVipSpec(session.profile.vipTier);

  return (
    <div className="space-y-6">
      {/* Cover & Avatar Header with Active Sugo-Style Frame & VIP Badges */}
      <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl overflow-hidden shadow-sm">
        <div className="relative h-48 bg-[var(--nox-surface-elevated)]">
          <img
            src={session.profile.coverUrl || NOX_ASSETS.cover}
            alt="صورة الغلاف"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = NOX_ASSETS.cover;
            }}
            className="w-full h-full object-cover"
          />
          <label className="absolute top-4 left-4 px-3.5 py-1.5 rounded-full bg-black/65 border border-white/20 text-xs text-white inline-flex items-center gap-1.5 cursor-pointer">
            <Camera className="w-3.5 h-3.5" />
            تغيير الغلاف
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleImageUpload(e.target.files?.[0] || null, 'coverUrl')}
            />
          </label>
        </div>

        <div className="px-6 pb-6 -mt-12 relative space-y-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="relative">
                <AvatarWithFrame
                  src={session.profile.avatarUrl}
                  name={session.profile.displayName}
                  level={session.profile.level}
                  size="xl"
                  isOnline
                  gender={session.gender || 'male'}
                />
                <label className="absolute -bottom-1 -left-1 w-8 h-8 rounded-full bg-nox-gradient text-white flex items-center justify-center cursor-pointer border-2 border-[var(--nox-surface)]">
                  <Camera className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e.target.files?.[0] || null, 'avatarUrl')}
                  />
                </label>
              </div>

              <div className="pt-14 md:pt-0 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl font-bold text-[var(--nox-text)]">{session.profile.displayName}</h1>
                  <NoxLevelVerificationBadge level={Math.max(session.profile.level, generalProgress.level)} size="md" />
                  <NoxVipBadge vipTier={session.profile.vipTier} />
                  <NoxLevelBadge level={Math.max(session.profile.level, generalProgress.level)} showTier />
                  {session.showGender && session.gender && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E1306C]/10 text-[#E1306C]">
                      {session.gender === 'male' ? 'ذكر' : 'أنثى'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-[var(--nox-muted)]">
                  @{session.profile.username} · شارة التوثيق: <span className="text-[var(--nox-text)] font-semibold">{getLevelTierMeta(Math.max(session.profile.level, generalProgress.level)).tierName}</span>
                  {currentVip ? ` · ${currentVip.name}` : ''}
                </div>

                {session.profile.noxId && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--nox-bg)] border border-[#E1306C]/40 text-xs font-mono-num font-bold text-[var(--nox-text)]">
                      <AtSign className="w-3.5 h-3.5 text-[#E1306C]" />
                      NOX ID: {session.profile.noxId}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyNoxId}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--nox-surface-elevated)] hover:border-[#E1306C] border border-[var(--nox-border)] text-[11px] font-semibold text-[var(--nox-text)] cursor-pointer"
                    >
                      {copiedNoxId ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      {copiedNoxId ? 'تم النسخ' : 'نسخ'}
                    </button>
                    <button
                      type="button"
                      onClick={handleShareNoxId}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--nox-surface-elevated)] hover:border-[#E1306C] border border-[var(--nox-border)] text-[11px] font-semibold text-[var(--nox-text)] cursor-pointer"
                    >
                      <Share2 className="w-3 h-3" />
                      مشاركة
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-5 text-xs">
              <div>
                <span className="font-bold font-mono-num text-[var(--nox-text)]">{session.profile.friendsCount || 0}</span>
                <span className="text-[var(--nox-muted)] mr-1">صديق</span>
              </div>
              <div>
                <span className="font-bold font-mono-num text-[var(--nox-text)]">{session.profile.followersCount}</span>
                <span className="text-[var(--nox-muted)] mr-1">متابِع</span>
              </div>
              <div>
                <span className="font-bold font-mono-num text-[var(--nox-text)]">{session.profile.followingCount}</span>
                <span className="text-[var(--nox-muted)] mr-1">يتابِع</span>
              </div>
              <div>
                <span className="font-bold font-mono-num text-[#E1306C]">{session.profile.giftsReceivedCount}</span>
                <span className="text-[var(--nox-muted)] mr-1">هدية</span>
              </div>
            </div>
          </div>

          {/* Dual Wealth + Charm Level Progress Bars */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[var(--nox-border)]">
            <div className="p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-amber-500/30 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--nox-text)] inline-flex items-center gap-1.5">
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  مستوى الثراء والدعم
                </span>
                <span className="font-mono-num font-bold text-amber-500">
                  Lv.{wealthStats.level} · {wealthStats.tierName}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--nox-surface)] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 via-orange-500 to-pink-500 rounded-full transition-all"
                  style={{ width: `${wealthStats.progressPct}%` }}
                />
              </div>
              <div className="text-[10px] text-[var(--nox-muted)] font-mono-num">
                {wealthStats.xp} XP · متبقي {wealthStats.remainingXp} XP للمستوى التالي
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-[#E1306C]/30 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--nox-text)] inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#E1306C]" />
                  مستوى الشهرة والجاذبية
                </span>
                <span className="font-mono-num font-bold text-[#E1306C]">
                  Lv.{charmStats.level} · {charmStats.tierName}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--nox-surface)] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-fuchsia-500 via-[#E1306C] to-sky-400 rounded-full transition-all"
                  style={{ width: `${charmStats.progressPct}%` }}
                />
              </div>
              <div className="text-[10px] text-[var(--nox-muted)] font-mono-num">
                {charmStats.xp} XP · متبقي {charmStats.remainingXp} XP للمستوى التالي
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated Project ZIP Download Card Inside Personal Profile */}
      <section className="rounded-3xl bg-[var(--nox-surface)] border border-emerald-500/35 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 shadow-sm">
        <div className="space-y-1 min-w-0">
          <div className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
            <Download className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>تنزيل ملف مشروع NOX الكامل</span>
          </div>
          <p className="text-xs text-[var(--nox-muted)] font-mono-num">
            nox-platform-complete.zip · 15.50 MB · 83 ملفاً
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={downloadingProjectZip}
            onClick={async () => {
              setDownloadingProjectZip(true);
              try {
                const res = await fetch('/api/v1/export/nox-project.zip');
                if (!res.ok) throw new Error('تعذر تحميل ملف المشروع حالياً.');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'nox-platform-complete.zip';
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 5000);
                setBanner('تم بدء تنزيل ملف المشروع الكامل (nox-platform-complete.zip).');
              } catch {
                const a = document.createElement('a');
                a.href = '/downloads/nox-platform-complete.zip';
                a.download = 'nox-platform-complete.zip';
                document.body.appendChild(a);
                a.click();
                a.remove();
                setBanner('تم فتح رابط التنزيل المباشر لملف المشروع.');
              } finally {
                setDownloadingProjectZip(false);
              }
            }}
            className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 shadow-sm whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>{downloadingProjectZip ? 'جاري تجهيز التنزيل...' : 'تنزيل الملف الآن (ZIP)'}</span>
          </button>
          <a
            href="/downloads/nox-platform-complete.zip"
            download="nox-platform-complete.zip"
            className="min-h-[42px] px-3.5 rounded-xl bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--nox-text)] inline-flex items-center justify-center whitespace-nowrap"
          >
            رابط مباشر
          </a>
        </div>
      </section>

      {/* Profile Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'badges', label: 'شارات التوثيق والمستويات', icon: Sparkles },
          { id: 'social', label: 'الأصدقاء وتعديل الملف', icon: UserPlus },
          { id: 'security', label: 'الخصوصية وأمان الحساب', icon: Shield },
        ].map((item) => {
          const Icon = item.icon;
          const active = profileTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setProfileTab(item.id as typeof profileTab)}
              className={`min-h-[42px] px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-nox-gradient text-white shadow-sm'
                  : 'bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {banner && (
        <div className="p-3.5 rounded-2xl bg-[#E1306C]/10 border border-[#E1306C]/30 text-xs text-[var(--nox-text)]">
          {banner}
        </div>
      )}

      {/* PROFILE TAB 1: Facebook-Style Level Verification Badges & Tiers */}
      {profileTab === 'badges' && (
        <div className="space-y-6">
          <section className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[var(--nox-text)] flex items-center gap-2">
                  <BadgeCheck className="w-5 h-5 text-[#0095F6]" />
                  شارات التوثيق ومستويات التميز (مثل فيسبوك)
                </h2>
                <p className="text-xs text-[var(--nox-muted)] mt-1">
                  تظهر شارة التوثيق المميزة بجانب اسمك مباشرة (وليس على الصورة) في الملف الشخصي، الشريط، المحادثات وغرف البث بحسب مستواك الحالي.
                </p>
              </div>
              <span className="text-xs font-bold text-[#E1306C] inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                مستواك الحالي: <NoxLevelVerificationBadge level={session.profile.level} size="sm" /> Lv.{session.profile.level} ({generalProgress.tierName})
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {[
                { minLv: 1, name: 'برونزي 🌱', desc: 'شارة أساسية للمبتدئين' },
                { minLv: 7, name: 'فضي 🛡️', desc: 'شارة موثقة للأعضاء النشطين' },
                { minLv: 15, name: 'ذهبي ✨', desc: 'شارة ذهبية للمبدعين' },
                { minLv: 25, name: 'ماسي 💎', desc: 'شارة ماسية للنخبة (أزرق فيسبوك)' },
                { minLv: 40, name: 'إمبراطوري 👑', desc: 'شارة إمبراطورية ياقوتية' },
                { minLv: 60, name: 'أسطوري ⚡', desc: 'شارة نيون سماوية للمشاهير' },
              ].map((tierMeta) => {
                const unlocked = session.profile.level >= tierMeta.minLv;
                return (
                  <div
                    key={tierMeta.minLv}
                    className={`rounded-3xl p-4 bg-[var(--nox-bg)] border-2 flex items-center justify-between gap-3 ${
                      unlocked ? 'border-[#0095F6]/40 shadow-sm' : 'border-[var(--nox-border)] opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <NoxLevelVerificationBadge level={tierMeta.minLv} size="lg" />
                      <div>
                        <div className="text-xs font-bold text-[var(--nox-text)] flex items-center gap-1">
                          <span>{tierMeta.name}</span>
                          <NoxLevelVerificationBadge level={tierMeta.minLv} size="xs" />
                        </div>
                        <div className="text-[10px] text-[var(--nox-muted)]">مستوى {tierMeta.minLv}+ · {tierMeta.desc}</div>
                      </div>
                    </div>
                    <span className={`px-2 py-1 rounded-full text-[10px] font-bold ${unlocked ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-[var(--nox-surface-elevated)] text-[var(--nox-muted)]'}`}>
                      {unlocked ? 'متاحة ✓' : 'مغلقة'}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* PROFILE TAB 2: Friend Requests + Edit Profile + NOX ID */}
      {profileTab === 'social' && (
        <div className="space-y-6">
          <section className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#E1306C]" />
                طلبات الصداقة ({incomingRequests.filter((r) => r.status === 'pending').length} واردة)
              </h2>
              <span className="text-[11px] text-[var(--nox-muted)]">
                نظام الصداقة مستقل عن المتابعة والمراسلة المباشرة
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--nox-muted)]">الطلبات الواردة</div>
                {incomingRequests.length === 0 ? (
                  <p className="text-xs text-[var(--nox-muted)] p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                    لا توجد طلبات صداقة واردة حالياً.
                  </p>
                ) : (
                  incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[var(--nox-text)] truncate">{req.senderName}</div>
                        <div className="text-[11px] text-[var(--nox-muted)] font-mono-num">
                          {req.senderNoxId ? `NOX ID: ${req.senderNoxId}` : `@${req.senderUsername}`}
                        </div>
                      </div>
                      {req.status === 'pending' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRespondFriend(req, 'accepted')}
                            className="px-3 py-1.5 rounded-full bg-nox-gradient text-white font-bold cursor-pointer"
                          >
                            قبول
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRespondFriend(req, 'rejected')}
                            className="px-3 py-1.5 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] text-[var(--nox-muted)] cursor-pointer"
                          >
                            رفض
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-500">
                          {req.status === 'accepted' ? 'تم القبول ✓' : 'مرفوض'}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--nox-muted)]">الطلبات المرسلة</div>
                {outgoingRequests.length === 0 ? (
                  <p className="text-xs text-[var(--nox-muted)] p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                    لم ترسل طلبات صداقة بعد.
                  </p>
                ) : (
                  outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[var(--nox-text)] truncate">{req.targetName}</div>
                        <div className="text-[11px] text-[var(--nox-muted)]">@{req.targetUsername}</div>
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--nox-muted)]">
                        {req.status === 'pending' ? 'بانتظار الرد' : req.status === 'accepted' ? 'أصدقاء ✓' : 'تم الرفض'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveProfile}
              className="lg:col-span-7 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-4"
            >
              <h2 className="text-sm font-bold text-[var(--nox-text)]">تعديل بيانات الملف الشخصي</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--nox-muted)] mb-1">الاسم الشخصي</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--nox-muted)] mb-1">اسم المستخدم (@)</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    dir="ltr"
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none text-left"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">النبذة التعريفية</label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none resize-none"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-xs cursor-pointer"
              >
                {saving ? 'جارٍ الحفظ...' : 'حفظ البيانات'}
              </button>
            </form>

            <form
              onSubmit={handleChangeNoxId}
              className="lg:col-span-5 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-3"
            >
              <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
                <AtSign className="w-4 h-4 text-[#E1306C]" />
                تغيير المعرف الشخصي NOX ID
              </h2>
              <p className="text-[11px] text-[var(--nox-muted)] leading-relaxed">
                يُسمح بتغيير NOX ID مرة واحدة كل 30 يوماً بشرط عدم استخدام المعرف الجديد من أي حساب آخر.
              </p>
              <input
                type="text"
                value={newNoxIdInput}
                onChange={(e) => setNewNoxIdInput(e.target.value.toLowerCase())}
                placeholder="new_nox_id"
                dir="ltr"
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3.5 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none text-left"
              />
              {newNoxIdInput && normalizeNoxId(newNoxIdInput) !== session.profile.noxId && (
                <div className="text-[11px]">
                  {noxIdStatus.checking && <span className="text-[var(--nox-muted)]">جارٍ التحقق...</span>}
                  {!noxIdStatus.checking && noxIdStatus.available && (
                    <span className="text-emerald-500 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> المعرف متاح للتبديل
                    </span>
                  )}
                  {!noxIdStatus.checking && noxIdStatus.available === false && (
                    <span className="text-red-500 inline-flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" /> {noxIdStatus.reason || 'غير متاح'}
                    </span>
                  )}
                </div>
              )}
              <button
                type="submit"
                disabled={changingNoxId || normalizeNoxId(newNoxIdInput) === session.profile.noxId}
                className="w-full py-2.5 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] hover:border-[#E1306C] text-xs font-bold text-[var(--nox-text)] cursor-pointer disabled:opacity-50"
              >
                {changingNoxId ? 'جارٍ التحديث...' : 'تحديث NOX ID'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PROFILE TAB 3: Privacy & Account Security */}
      {profileTab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-7 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-4"
          >
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#E1306C]" />
              إعدادات الخصوصية والبحث
            </h2>

            <div className="p-4 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-3">
              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">
                  رقم الهاتف الشخصي (سري تماماً — لا يظهر في البحث أو للعامة)
                </label>
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="01001234567"
                  dir="ltr"
                  className="w-full bg-[var(--nox-surface)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none text-left"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[var(--nox-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPhoneSearch}
                  onChange={(e) => setAllowPhoneSearch(e.target.checked)}
                  className="mt-0.5 accent-[#E1306C]"
                />
                <span>
                  السماح بالبحث عني باستخدام رقم الهاتف (تظهر بطاقة حسابي فقط بدون كشف رقم الهاتف)
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-[var(--nox-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showGender}
                  onChange={(e) => setShowGender(e.target.checked)}
                  className="mt-0.5 accent-[#E1306C]"
                />
                <span>إظهار النوع في الملف الشخصي العام (إخفاؤه يحافظ على خصوصيتك)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">من يعلّق على منشوراتي</label>
                <select
                  value={privacyComments}
                  onChange={(e) => setPrivacyComments(e.target.value as 'everyone' | 'friends' | 'nobody')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="everyone">الجميع</option>
                  <option value="friends">الأصدقاء فقط</option>
                  <option value="nobody">لا أحد</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">من يراسلني</label>
                <select
                  value={privacyMessages}
                  onChange={(e) => setPrivacyMessages(e.target.value as 'everyone' | 'friends' | 'nobody')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="everyone">الجميع</option>
                  <option value="friends">الأصدقاء فقط</option>
                  <option value="nobody">لا أحد</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[var(--nox-muted)] mb-1">ظهور الهدايا المستلمة</label>
                <select
                  value={privacyGifts}
                  onChange={(e) => setPrivacyGifts(e.target.value as 'public' | 'private')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="public">ظاهرة للجميع</option>
                  <option value="private">مخفية</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-xs cursor-pointer"
            >
              {saving ? 'جارٍ الحفظ...' : 'حفظ الخصوصية'}
            </button>
          </form>

          <div className="lg:col-span-5 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-6 space-y-4">
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0095F6]" />
              بيانات الحساب الخاصة والأمان
            </h2>
            <div className="p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-xs space-y-1.5">
              <div>
                <span className="text-[var(--nox-muted)]">المعرف الثابت (UID): </span>
                <span className="font-mono-num text-[var(--nox-text)] break-all">{session.uid}</span>
              </div>
              {session.calculatedAge !== undefined && (
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="text-[var(--nox-muted)]">العمر المحسوب تلقائياً: </span>
                  <span className="text-[var(--nox-text)] font-bold font-mono-num">
                    {session.calculatedAge} عاماً
                  </span>
                </div>
              )}
              {session.gender && (
                <div>
                  <span className="text-[var(--nox-muted)]">النوع المسجل (مرئي لك فقط): </span>
                  <span className="text-[var(--nox-text)] font-semibold">
                    {session.gender === 'male' ? 'ذكر' : 'أنثى'}
                  </span>
                </div>
              )}
              {session.email && (
                <div>
                  <span className="text-[var(--nox-muted)]">البريد الإلكتروني (سري): </span>
                  <span className="text-[var(--nox-text)]">{session.email}</span>
                </div>
              )}
              {phoneInput && (
                <div>
                  <span className="text-[var(--nox-muted)]">الهاتف (سري): </span>
                  <span className="text-[var(--nox-text)] font-mono-num">{phoneInput}</span>
                </div>
              )}
            </div>

            {onOpenLanguagePicker && (
              <div className="p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-[var(--nox-text)] flex items-center gap-1.5">
                    <Globe className="w-4 h-4 text-[#0095F6]" />
                    لغة التطبيق (جميع لغات العالم)
                  </div>
                  <div className="text-[11px] text-[var(--nox-muted)]">
                    الحالية: {language.nativeName} ({language.name} · {language.dir.toUpperCase()})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenLanguagePicker}
                  className="px-3.5 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer shrink-0"
                >
                  تغيير اللغة
                </button>
              </div>
            )}

            {session.authMode === 'local_api' && (
              <>
                <form onSubmit={handlePasswordChange} className="space-y-2.5 pt-2 border-t border-[var(--nox-border)]">
                  <div className="text-xs font-semibold text-[var(--nox-text)]">تغيير كلمة المرور</div>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="كلمة المرور الحالية"
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="كلمة المرور الجديدة (8+ أحرف)"
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] hover:border-[#E1306C] text-xs font-semibold text-[var(--nox-text)] cursor-pointer"
                  >
                    تحديث كلمة المرور
                  </button>
                </form>

                <div className="space-y-2 pt-2 border-t border-[var(--nox-border)]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--nox-text)]">الجلسات النشطة ({sessionsList.length})</span>
                    <button
                      type="button"
                      onClick={onLogoutAllLocal}
                      className="text-xs text-red-500 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      إنهاء كل الجلسات
                    </button>
                  </div>
                  {sessionsList.map((s) => (
                    <div key={s.id} className="p-2.5 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[11px] text-[var(--nox-text)]">
                      <div className="truncate">{s.userAgent}</div>
                      <div className="text-[var(--nox-muted)] font-mono-num">
                        {s.ip} {s.current ? '· الجلسة الحالية' : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
