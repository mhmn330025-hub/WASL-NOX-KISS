import { useState, useEffect, type FormEvent } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Users,
  Gift,
  Package,
  Settings,
  FileText,
  BadgeCheck,
  Ban,
  RadioTower,
  Plus,
  BarChart3,
  Sparkles,
  Trash2,
  Download,
  Banknote,
  Crown,
  Store,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { BACKGROUND_PRESETS, NoxLevelBadge, NoxVipBadge, NoxLevelVerificationBadge } from './kiss/noxVisuals';
import type {
  AgoraPoolProject,
  AgoraSessionRoute,
  NoxKissRoom,
  NoxSessionUser,
  NoxUserPublic,
  NoxRechargeRequest,
  NoxPayoutRequest,
  NoxGiftItem,
  NoxPackage,
  NoxSystemSettings,
  NoxReport,
  NoxAuditLog,
  NoxStoreCategory,
  NoxStoreMerchant,
} from '../types/nox';
import {
  fetchAllUsersForAdmin,
  fetchRechargeRequests,
  approveRechargeRequestAtomic,
  rejectRechargeRequest,
  fetchPayoutRequests,
  reviewPayoutRequestAtomic,
  adminSetUserVipTier,
  adminToggleUserStatus,
  adminUpsertGift,
  adminUpsertPackage,
  adminSaveSystemSettings,
  fetchReportsForAdmin,
  resolveReportAdmin,
  fetchAuditLogsForAdmin,
  fetchStoreMerchants,
  adminUpsertStoreMerchant,
  adminToggleStoreMerchantActive,
  adminRemoveStoreMerchant,
} from '../services/noxData';

interface AdminModuleProps {
  session: NoxSessionUser;
  gifts: NoxGiftItem[];
  packages: NoxPackage[];
  systemSettings: NoxSystemSettings;
  onRefreshCatalogs: () => void;
  onRefreshWallet: () => void;
}

export function AdminModule({
  session,
  gifts,
  packages,
  systemSettings,
  onRefreshCatalogs,
  onRefreshWallet,
}: AdminModuleProps) {
  const [tab, setTab] = useState<'recharges' | 'payouts' | 'merchants' | 'rooms' | 'agora' | 'users' | 'pricing' | 'settings' | 'reports' | 'audit'>('recharges');
  const [users, setUsers] = useState<NoxUserPublic[]>([]);
  const [merchants, setMerchants] = useState<NoxStoreMerchant[]>([]);
  const [merchantTargetUid, setMerchantTargetUid] = useState('');
  const [merchantStoreName, setMerchantStoreName] = useState('');
  const [merchantCategory, setMerchantCategory] = useState<NoxStoreCategory>('electronics');
  const [merchantDesc, setMerchantDesc] = useState('');
  const [savingMerchant, setSavingMerchant] = useState(false);
  const [recharges, setRecharges] = useState<NoxRechargeRequest[]>([]);
  const [payouts, setPayouts] = useState<NoxPayoutRequest[]>([]);
  const [reports, setReports] = useState<NoxReport[]>([]);
  const [auditLogs, setAuditLogs] = useState<NoxAuditLog[]>([]);
  const [kissRooms, setKissRooms] = useState<NoxKissRoom[]>([]);
  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [newRoomVisibility, setNewRoomVisibility] = useState<NoxKissRoom['visibility']>('public');
  const [newRoomPreset, setNewRoomPreset] = useState('party_carnival');
  const [newRoomMaxPlayers, setNewRoomMaxPlayers] = useState(10);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [agoraProjects, setAgoraProjects] = useState<AgoraPoolProject[]>([]);
  const [agoraSessions, setAgoraSessions] = useState<AgoraSessionRoute[]>([]);
  const [demographics, setDemographics] = useState<{
    totalUsers: number;
    maleCount: number;
    femaleCount: number;
    ageGroups: Record<string, number>;
  } | null>(null);
  const [newAgName, setNewAgName] = useState('');
  const [newAgAppId, setNewAgAppId] = useState('');
  const [newAgCert, setNewAgCert] = useState('');
  const [newAgWeight, setNewAgWeight] = useState(5);
  const [banner, setBanner] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const handleDownloadProjectZip = async () => {
    setDownloadingZip(true);
    try {
      const res = await fetch('/api/v1/export/nox-project.zip');
      if (!res.ok) throw new Error('تعذر تحميل حزمة المشروع');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nox-platform-complete.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setBanner('تم بدء تنزيل ملف المشروع الكامل (nox-platform-complete.zip)');
    } catch (err) {
      setBanner((err as Error).message || 'فشل تنزيل ملف المشروع');
    } finally {
      setDownloadingZip(false);
    }
  };

  // Settings form state
  const [orangeNumber, setOrangeNumber] = useState(systemSettings.orangeCashNumber);
  const [orangeInstructions, setOrangeInstructions] = useState(systemSettings.orangeCashInstructions || '');
  const [liveEnabled, setLiveEnabled] = useState(systemSettings.liveEnabled);
  const [maxRooms, setMaxRooms] = useState(systemSettings.gamesMaxRooms);
  const [maxPlayers, setMaxPlayers] = useState(systemSettings.gamesMaxPlayersPerRoom);

  // New/Edit Gift form
  const [giftId, setGiftId] = useState('');
  const [giftName, setGiftName] = useState('');
  const [giftPrice, setGiftPrice] = useState(25);
  const [giftXp, setGiftXp] = useState(40);

  // New/Edit Package form
  const [pkgId, setPkgId] = useState('');
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgAmount, setPkgAmount] = useState(250);
  const [pkgBonus, setPkgBonus] = useState(25);
  const [pkgPriceEgp, setPkgPriceEgp] = useState(110);

  const getAdminAuthHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session.token) {
      headers.Authorization = `Bearer ${session.token}`;
      return headers;
    }
    const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    return headers;
  };

  const loadKissRooms = async () => {
    try {
      const res = await fetch('/api/v1/kiss/rooms');
      const data = await res.json();
      setKissRooms(data.rooms || []);
    } catch {
      // ignore
    }
  };

  const loadAgoraGateway = async () => {
    try {
      const headers = await getAdminAuthHeaders();
      const [pRes, sRes, dRes] = await Promise.all([
        fetch('/api/v1/agora/projects', { headers }),
        fetch('/api/v1/agora/sessions', { headers }),
        fetch('/api/v1/stats/demographics'),
      ]);
      const pData = pRes.ok ? await pRes.json() : { projects: [] };
      const sData = sRes.ok ? await sRes.json() : { sessions: [] };
      const dData = dRes.ok ? await dRes.json() : null;
      setAgoraProjects(pData.projects || []);
      setAgoraSessions(sData.sessions || []);
      if (dData) setDemographics(dData);
    } catch {
      // ignore
    }
  };

  const loadAdminData = async () => {
    await Promise.all([loadAgoraGateway(), loadKissRooms()]);
    if (!session.isAdmin) return;
    if (session.authMode !== 'firebase') {
      try {
        const [payList, mList] = await Promise.all([
          fetchPayoutRequests(session.uid, true, session.token),
          fetchStoreMerchants(session),
        ]);
        setPayouts(payList);
        setMerchants(mList);
      } catch {
        // ignore
      }
      return;
    }
    try {
      const [uList, rList, payList, repList, audList, mList] = await Promise.all([
        fetchAllUsersForAdmin(),
        fetchRechargeRequests(session.uid, true),
        fetchPayoutRequests(session.uid, true),
        fetchReportsForAdmin(),
        fetchAuditLogsForAdmin(),
        fetchStoreMerchants(session),
      ]);
      setUsers(uList);
      setRecharges(rList);
      setPayouts(payList);
      setReports(repList);
      setAuditLogs(audList);
      setMerchants(mList);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadAdminData();
  }, [session.uid, session.isAdmin]);

  if (!session.isAdmin) {
    return (
      <div className="bg-[var(--nox-surface)] border border-red-500/35 rounded-2xl p-10 text-center space-y-3 shadow-sm">
        <ShieldAlert className="w-10 h-10 text-red-500 mx-auto" />
        <h1 className="text-lg font-bold text-[var(--nox-text)]">صلاحية إدارية مطلوبة</h1>
        <p className="text-xs text-[var(--nox-muted)] max-w-md mx-auto">
          لوحة NOX ADMIN معزولة بصلاحيات RBAC. يجب تسجيل الدخول بحساب إداري معتمد للوصول إلى الإدارة المالية والمراقبة.
        </p>
      </div>
    );
  }

  const handleApproveRecharge = async (reqItem: NoxRechargeRequest) => {
    try {
      await approveRechargeRequestAtomic(reqItem, session.uid, session.email || 'admin@nox');
      setBanner(`تم اعتماد طلب الشحن (${reqItem.amountNxc} NXC) لحساب @${reqItem.username}.`);
      await loadAdminData();
      onRefreshWallet();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر اعتماد الطلب.');
    }
  };

  const handleRejectRecharge = async (reqItem: NoxRechargeRequest) => {
    try {
      await rejectRechargeRequest(reqItem, session.uid, session.email || 'admin@nox', 'بيانات التحويل غير مطابقة');
      setBanner(`تم رفض طلب الشحن لحساب @${reqItem.username}.`);
      await loadAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر رفض الطلب.');
    }
  };

  const handleReviewPayout = async (
    reqItem: NoxPayoutRequest,
    nextStatus: 'approved' | 'paid' | 'rejected',
  ) => {
    if (session.authMode !== 'firebase') {
      setBanner('مراجعة وتعديل حالات السحب متاح في وضع قاعدة البيانات السحابية.');
      return;
    }
    try {
      await reviewPayoutRequestAtomic(
        reqItem,
        nextStatus,
        session.uid,
        session.email || 'admin@nox',
        nextStatus === 'paid'
          ? 'تم تحويل أرباح المبدع بنجاح'
          : nextStatus === 'approved'
          ? 'معتمد وجارٍ التحويل المالي'
          : 'بيانات الاستلام غير مطابقة — تم إرجاع الماسات',
      );
      setBanner(
        nextStatus === 'paid'
          ? `تم تأكيد تحويل ${reqItem.amountEgp} EGP لحساب @${reqItem.username}.`
          : nextStatus === 'approved'
          ? `تم اعتماد طلب سحب @${reqItem.username}.`
          : `تم رفض طلب سحب @${reqItem.username} وإرجاع ${reqItem.diamondsRequested} 💎 إلى محفظته.`,
      );
      await loadAdminData();
      onRefreshWallet();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر معالجة طلب السحب.');
    }
  };

  const handleSaveGift = async (e: FormEvent) => {
    e.preventDefault();
    const id = giftId.trim() || `gift_${Date.now()}`;
    await adminUpsertGift(session.uid, session.email || 'admin@nox', {
      id,
      name: giftName.trim(),
      iconKey: 'zap',
      priceNxc: giftPrice,
      xpValue: giftXp,
      effectStyle: 'gold_spark',
      active: true,
    });
    setGiftId('');
    setGiftName('');
    setBanner('تم حفظ الهدية وتحديث الأسعار في قاعدة البيانات.');
    onRefreshCatalogs();
    loadAdminData();
  };

  const handleSavePkg = async (e: FormEvent) => {
    e.preventDefault();
    const id = pkgId.trim() || `pkg_${Date.now()}`;
    await adminUpsertPackage(session.uid, session.email || 'admin@nox', {
      id,
      title: pkgTitle.trim(),
      amountNxc: pkgAmount,
      bonusNxc: pkgBonus,
      priceEgp: pkgPriceEgp,
      active: true,
    });
    setPkgId('');
    setPkgTitle('');
    setBanner('تم حفظ باقة NXC بنجاح.');
    onRefreshCatalogs();
    loadAdminData();
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    const paymentNumber = orangeNumber.trim();
    if (paymentNumber && !/^[0-9+()\s-]{8,20}$/.test(paymentNumber)) {
      setBanner('رقم فودافون كاش غير صالح. أدخل رقمًا صحيحًا أو اتركه فارغًا لإيقاف الشحن مؤقتًا.');
      return;
    }
    try {
      await adminSaveSystemSettings(session.uid, session.email || 'admin@nox', {
        orangeCashNumber: paymentNumber,
        orangeCashInstructions: orangeInstructions.trim(),
        liveEnabled,
        gamesMaxRooms: Number(maxRooms),
        gamesMaxPlayersPerRoom: Number(maxPlayers),
      });
      setBanner(paymentNumber ? 'تم تحديث رقم فودافون كاش في Supabase وإعدادات المنصة.' : 'تم حفظ الإعدادات وإيقاف استقبال طلبات الشحن من Supabase.');
      onRefreshCatalogs();
      await loadAdminData();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر حفظ إعدادات Vodafone Cash.');
    }
  };

  const pendingRecharges = recharges.filter((r) => r.status === 'pending').length;
  const pendingPayouts = payouts.filter((p) => p.status === 'pending' || p.status === 'approved').length;
  const openReports = reports.filter((r) => r.status === 'open').length;

  // Non-PII aggregated public user summary for Firebase mode
  const fbTotalPublic = users.length;
  const fbAdultsCount = users.filter((u) => u.isAdult !== false).length;
  const fbMinorsCount = users.filter((u) => u.isAdult === false).length;
  const fbVisibleMale = users.filter((u) => u.showGender && u.gender === 'male').length;
  const fbVisibleFemale = users.filter((u) => u.showGender && u.gender === 'female').length;

  return (
    <div className="space-y-6">
      {/* Admin Distinct Header */}
      <div className="bg-[var(--nox-surface)] border border-[#E1306C]/35 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[var(--nox-text)] flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[#E1306C]" />
            NOX ADMIN · لوحة التحكم والإدارة المالية
          </h1>
          <p className="text-xs text-[var(--nox-muted)] mt-1">
            تحكم مركزي بالصلاحيات، مراجعة شحن Orange Cash، سحوبات أرباح المبدعين، رتب VIP، وسجل التدقيق.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadProjectZip}
              disabled={downloadingZip}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingZip ? 'جاري تجهيز التنزيل...' : 'تنزيل مشروع NOX كاملاً (ZIP · 15.5 MB)'}
            </button>
            <a
              href="/downloads/nox-platform-complete.zip"
              download="nox-platform-complete.zip"
              className="px-3 py-2 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-xs font-semibold text-[var(--nox-text)] hover:border-emerald-500/50 inline-flex items-center gap-1.5"
            >
              رابط تنزيل مباشر
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'recharges', label: `الشحن والتسويات (${pendingRecharges})`, icon: CheckCircle2 },
            { id: 'payouts', label: `سحب الأرباح (${pendingPayouts})`, icon: Banknote },
            { id: 'merchants', label: `تجار المتجر (${merchants.length})`, icon: Store },
            { id: 'rooms', label: `غرف الزجاجة (${kissRooms.length})`, icon: Sparkles },
            { id: 'agora', label: `إدارة Agora (${agoraProjects.length})`, icon: RadioTower },
            { id: 'users', label: `المستخدمون والـ VIP (${users.length || demographics?.totalUsers || 0})`, icon: Users },
            { id: 'pricing', label: 'الأسعار والهدايا', icon: Gift },
            { id: 'settings', label: 'Orange Cash والإعدادات', icon: Settings },
            { id: 'reports', label: `البلاغات (${openReports})`, icon: ShieldAlert },
            { id: 'audit', label: 'سجل التدقيق', icon: FileText },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`px-3.5 py-2 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-nox-gradient text-white font-bold shadow-sm'
                    : 'bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Aggregated Non-PII Platform Demographics & Age Analytics Card */}
      <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#E1306C]" />
            إحصائيات الفئات العمرية والنوع (مجمّعة وسرية دون أي بيانات شخصية)
          </h2>
          <span className="text-[11px] text-[var(--nox-muted)]">
            {session.authMode === 'local_api' ? 'إحصاءات السيرفر المحلي' : 'ملخص الملفات العامة + السيرفر'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
            <div className="text-[11px] text-[var(--nox-muted)]">إجمالي الحسابات</div>
            <div className="text-base font-bold font-mono-num text-[var(--nox-text)] mt-0.5">
              {session.authMode === 'local_api' ? demographics?.totalUsers ?? 0 : fbTotalPublic}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
            <div className="text-[11px] text-[var(--nox-muted)]">ذكور (مجمّع)</div>
            <div className="text-base font-bold font-mono-num text-[#0095F6] mt-0.5">
              {session.authMode === 'local_api' ? demographics?.maleCount ?? 0 : fbVisibleMale}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
            <div className="text-[11px] text-[var(--nox-muted)]">إناث (مجمّع)</div>
            <div className="text-base font-bold font-mono-num text-[#E1306C] mt-0.5">
              {session.authMode === 'local_api' ? demographics?.femaleCount ?? 0 : fbVisibleFemale}
            </div>
          </div>
          {session.authMode === 'local_api' ? (
            <>
              <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                <div className="text-[11px] text-[var(--nox-muted)]">الفئة 13-17</div>
                <div className="text-base font-bold font-mono-num text-amber-600 dark:text-amber-400 mt-0.5">
                  {demographics?.ageGroups?.['13-17'] ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                <div className="text-[11px] text-[var(--nox-muted)]">الفئة 18-24</div>
                <div className="text-base font-bold font-mono-num text-[var(--nox-text)] mt-0.5">
                  {demographics?.ageGroups?.['18-24'] ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                <div className="text-[11px] text-[var(--nox-muted)]">الفئة 25-34</div>
                <div className="text-base font-bold font-mono-num text-[var(--nox-text)] mt-0.5">
                  {demographics?.ageGroups?.['25-34'] ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                <div className="text-[11px] text-[var(--nox-muted)]">الفئة 35+</div>
                <div className="text-base font-bold font-mono-num text-[var(--nox-text)] mt-0.5">
                  {demographics?.ageGroups?.['35+'] ?? 0}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] col-span-2">
                <div className="text-[11px] text-[var(--nox-muted)]">الحسابات البالغة (18+)</div>
                <div className="text-base font-bold font-mono-num text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {fbAdultsCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] col-span-2">
                <div className="text-[11px] text-[var(--nox-muted)]">حسابات دون 18 عاماً (محمية)</div>
                <div className="text-base font-bold font-mono-num text-amber-600 dark:text-amber-400 mt-0.5">
                  {fbMinorsCount}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
          {banner}
        </div>
      )}

      {/* Tab 1: Orange Cash Recharge Approvals & Host Settlement Status */}
      {tab === 'recharges' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[var(--nox-surface)] border border-amber-500/35 text-xs text-[var(--nox-text)] flex flex-wrap items-center justify-between gap-2 shadow-sm">
            <div>
              <span className="font-bold text-amber-600 dark:text-amber-400">تسويات المضيفين (20% كل 48 ساعة): </span>
              <span>التسوية التلقائية موقوفة مؤقتاً بانتظار اعتماد المالك لأساس الاحتساب (إجمالي الهدايا أم صافي العائد).</span>
            </div>
          </div>

          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-4 shadow-sm">
            <h2 className="text-sm font-bold text-[var(--nox-text)]">طلبات شحن Orange Cash اليدوية</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-[var(--nox-border)] text-[var(--nox-muted)]">
                  <tr>
                    <th className="py-3 px-3">المستخدم</th>
                    <th className="py-3 px-3">الهاتف المحوّل</th>
                    <th className="py-3 px-3">المرجع</th>
                    <th className="py-3 px-3">الكمية / المبلغ</th>
                    <th className="py-3 px-3">الحالة</th>
                    <th className="py-3 px-3">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nox-border)]">
                  {recharges.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-3 text-[var(--nox-text)] font-semibold">@{r.username}</td>
                      <td className="py-3 px-3 font-mono-num text-[var(--nox-text)]">{r.senderPhone}</td>
                      <td className="py-3 px-3 font-mono-num text-amber-600 dark:text-amber-300">{r.transferReference}</td>
                      <td className="py-3 px-3 font-mono-num text-[var(--nox-text)]">
                        {r.amountNxc} NXC / {r.amountEgp} EGP
                      </td>
                      <td className="py-3 px-3 text-[var(--nox-text)]">
                        {r.status === 'pending' ? 'قيد الانتظار' : r.status === 'approved' ? 'معتمد' : 'مرفوض'}
                      </td>
                      <td className="py-3 px-3">
                        {r.status === 'pending' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleApproveRecharge(r)}
                              className="px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer whitespace-nowrap font-semibold"
                            >
                              اعتماد وإضافة
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectRecharge(r)}
                              className="px-3 py-1.5 rounded-full bg-red-500/15 text-red-700 dark:text-red-300 hover:bg-red-500/25 cursor-pointer whitespace-nowrap font-semibold"
                            >
                              رفض
                            </button>
                          </div>
                        ) : (
                          <span className="text-[var(--nox-muted)]">مغلق</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {recharges.length === 0 && (
                <p className="text-xs text-[var(--nox-muted)] py-6 text-center">لا توجد طلبات شحن مسجلة.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 1.2: Admin-Only Bottle Spin Room Creation & Management */}
      {tab === 'rooms' && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newRoomTitle.trim()) return;
              setCreatingRoom(true);
              setBanner(null);
              try {
                const headers = await getAdminAuthHeaders();
                const res = await fetch('/api/v1/kiss/rooms', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    title: newRoomTitle.trim(),
                    gameType: 'bottle_spin',
                    visibility: newRoomVisibility,
                    backgroundPreset: newRoomPreset,
                    maxPlayers: Math.max(2, Math.min(10, Number(newRoomMaxPlayers) || 10)),
                    hostUid: session.uid,
                    hostName: session.profile.displayName,
                  }),
                });
                const data = await res.json();
                if (!res.ok) {
                  setBanner(data.error || 'تعذر إنشاء الغرفة.');
                } else {
                  setNewRoomTitle('');
                  setBanner(`تم إنشاء غرفة "${data.room?.title}" بنجاح وتعميم الزجاجة عليها.`);
                  await loadKissRooms();
                }
              } catch {
                setBanner('تعذر الاتصال بالسيرفر لإنشاء الغرفة.');
              } finally {
                setCreatingRoom(false);
              }
            }}
            className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm"
          >
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#E1306C]" />
              إنشاء غرفة دوران الزجاجة (حصري للمدير)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                type="text"
                required
                value={newRoomTitle}
                onChange={(e) => setNewRoomTitle(e.target.value)}
                placeholder="اسم الغرفة الجديدة"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
              <select
                value={newRoomVisibility}
                onChange={(e) => setNewRoomVisibility(e.target.value as NoxKissRoom['visibility'])}
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              >
                <option value="public">عامة للجميع</option>
                <option value="invite">برمز دعوة</option>
                <option value="private">خاصة</option>
              </select>
              <select
                value={newRoomPreset}
                onChange={(e) => setNewRoomPreset(e.target.value)}
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              >
                {BACKGROUND_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nameAr}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={2}
                max={10}
                value={newRoomMaxPlayers}
                onChange={(e) => setNewRoomMaxPlayers(Number(e.target.value))}
                placeholder="عدد المقاعد (2-10)"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={creatingRoom}
              className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              {creatingRoom ? 'جارٍ الإنشاء...' : 'إنشاء غرفة دوران الزجاجة'}
            </button>
          </form>

          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-[var(--nox-text)]">الغرف النشطة ({kissRooms.length})</h3>
            <div className="space-y-2">
              {kissRooms.map((room) => (
                <div
                  key={room.id}
                  className="p-3.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-[var(--nox-text)]">{room.title}</div>
                    <div className="text-[11px] text-[var(--nox-muted)] font-mono-num">
                      دوران الزجاجة · {room.playerCount}/{room.maxPlayers} لاعب ·{' '}
                      {room.visibility === 'public' ? 'عامة' : room.visibility === 'invite' ? `بدعوة (${room.inviteCode || '-'})` : 'خاصة'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const headers = await getAdminAuthHeaders();
                      const res = await fetch(`/api/v1/kiss/rooms/${room.id}`, {
                        method: 'DELETE',
                        headers,
                      });
                      if (res.ok) {
                        setBanner(`تم إغلاق وحذف غرفة "${room.title}".`);
                        await loadKissRooms();
                      } else {
                        const data = await res.json().catch(() => ({}));
                        setBanner(data.error || 'تعذر حذف الغرفة.');
                      }
                    }}
                    className="px-3 py-1.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-300 hover:bg-red-500/25 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    إغلاق الغرفة
                  </button>
                </div>
              ))}
              {kissRooms.length === 0 && (
                <p className="text-xs text-[var(--nox-muted)] text-center py-6">لا توجد غرف حالياً.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 1.5: Central Agora Project Pool & Load Balancer */}
      {tab === 'agora' && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newAgName.trim() || !newAgAppId.trim()) return;
              const headers = await getAdminAuthHeaders();
              const res = await fetch('/api/v1/agora/projects', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  name: newAgName.trim(),
                  appId: newAgAppId.trim(),
                  appCertificate: newAgCert.trim(),
                  weight: newAgWeight,
                }),
              });
              if (res.ok) {
                setNewAgName('');
                setNewAgAppId('');
                setNewAgCert('');
                setBanner('تمت إضافة مشروع Agora جديد إلى التجمع المركزي (الشهادة محفوظة في السيرفر فقط).');
                loadAgoraGateway();
              }
            }}
            className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm"
          >
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <RadioTower className="w-4 h-4 text-[#0095F6]" />
              إضافة مشروع Agora إلى Agora Project Pool ({agoraProjects.length} مشاريع حالياً)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                type="text"
                required
                value={newAgName}
                onChange={(e) => setNewAgName(e.target.value)}
                placeholder="اسم المشروع (مثلاً Pool #11)"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
              <input
                type="text"
                required
                value={newAgAppId}
                onChange={(e) => setNewAgAppId(e.target.value)}
                placeholder="Agora App ID"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
              />
              <input
                type="password"
                value={newAgCert}
                onChange={(e) => setNewAgCert(e.target.value)}
                placeholder="App Certificate (سري بالسيرفر)"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
              />
              <input
                type="number"
                min={1}
                max={100}
                value={newAgWeight}
                onChange={(e) => setNewAgWeight(Number(e.target.value))}
                placeholder="وزن التوزيع"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة مشروع للتجمع
            </button>
          </form>

          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-[var(--nox-text)]">توزيع الأحمال وحالة مشاريع Agora</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-[var(--nox-border)] text-[var(--nox-muted)]">
                  <tr>
                    <th className="py-2.5 px-2">المشروع</th>
                    <th className="py-2.5 px-2">المنطقة</th>
                    <th className="py-2.5 px-2">الجلسات / الحد</th>
                    <th className="py-2.5 px-2">الرموز المصدرة</th>
                    <th className="py-2.5 px-2">الوزن</th>
                    <th className="py-2.5 px-2">الحالة والتحكم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nox-border)]">
                  {agoraProjects.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-2">
                        <div className="font-semibold text-[var(--nox-text)]">{p.name}</div>
                        <div className="text-[10px] font-mono-num text-[var(--nox-muted)]">
                          {p.appId} · {p.hasCertificate ? 'شهادة موثقة' : 'مزامنة افتراضية'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono-num text-[var(--nox-text)]">{p.region}</td>
                      <td className="py-2.5 px-2 font-mono-num text-amber-600 dark:text-amber-300">
                        {p.activeSessions}/{p.maxConcurrent}
                      </td>
                      <td className="py-2.5 px-2 font-mono-num text-[var(--nox-text)]">{p.totalTokensIssued}</td>
                      <td className="py-2.5 px-2 font-mono-num text-[var(--nox-text)]">{p.weight}</td>
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const headers = await getAdminAuthHeaders();
                              await fetch(`/api/v1/agora/projects/${p.id}`, {
                                method: 'PATCH',
                                headers,
                                body: JSON.stringify({ active: !p.active }),
                              });
                              loadAgoraGateway();
                            }}
                            className={`px-2.5 py-1 rounded-full cursor-pointer ${
                              p.active
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-[var(--nox-surface-elevated)] text-[var(--nox-muted)]'
                            }`}
                          >
                            {p.active ? 'مفعل' : 'معطل'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const headers = await getAdminAuthHeaders();
                              await fetch(`/api/v1/agora/projects/${p.id}`, {
                                method: 'PATCH',
                                headers,
                                body: JSON.stringify({ healthy: !p.healthy }),
                              });
                              loadAgoraGateway();
                            }}
                            className={`px-2.5 py-1 rounded-full cursor-pointer ${
                              p.healthy
                                ? 'bg-[#0095F6]/15 text-[#0095F6]'
                                : 'bg-red-500/15 text-red-600 dark:text-red-300'
                            }`}
                          >
                            {p.healthy ? 'سليم' : 'متعطل'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-[var(--nox-text)]">الجلسات النشطة وتوجيه القنوات ({agoraSessions.length})</h3>
            {agoraSessions.length === 0 ? (
              <p className="text-xs text-[var(--nox-muted)]">لا توجد قنوات بث أو مكالمات نشطة حالياً.</p>
            ) : (
              <div className="space-y-2">
                {agoraSessions.map((s) => (
                  <div key={s.sessionId} className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-[var(--nox-text)]">{s.channelName}</span>
                      <span className="text-[var(--nox-muted)] mr-2">({s.module})</span>
                    </div>
                    <div className="text-amber-600 dark:text-amber-300 font-mono-num">
                      {s.projectName} · {s.participantsCount} مشارك
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 1.2: Creator Payout Requests (Diamonds -> EGP) */}
      {tab === 'payouts' && (
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
                <Banknote className="w-4 h-4 text-emerald-500" />
                طلبات سحب أرباح المبدعين والمضيفين ({payouts.length})
              </h2>
              <p className="text-[11px] text-[var(--nox-muted)] mt-0.5">
                مراجعة طلبات تحويل الماسات (100 💎 = 5 EGP) عبر Orange / Vodafone Cash أو InstaPay، مع إرجاع الرصيد تلقائياً عند الرفض.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {payouts.map((reqItem) => (
              <div
                key={reqItem.id}
                className="p-3.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="font-bold text-[var(--nox-text)] flex items-center gap-2">
                    <span>{reqItem.displayName}</span>
                    <span className="text-[var(--nox-muted)] font-mono-num">@{reqItem.username}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        reqItem.status === 'paid'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : reqItem.status === 'approved'
                          ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                          : reqItem.status === 'rejected'
                          ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                          : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                      }`}
                    >
                      {reqItem.status === 'paid'
                        ? 'تم التحويل'
                        : reqItem.status === 'approved'
                        ? 'معتمد'
                        : reqItem.status === 'rejected'
                        ? 'مرفوض (مُسترد)'
                        : 'قيد المراجعة'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--nox-muted)] font-mono-num">
                    {reqItem.diamondsRequested.toLocaleString()} 💎 · {reqItem.amountEgp} EGP · الوسيلة: {reqItem.method} · الوجهة: {reqItem.destination}
                  </div>
                </div>

                {(reqItem.status === 'pending' || reqItem.status === 'approved') && (
                  <div className="flex flex-wrap items-center gap-2">
                    {reqItem.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleReviewPayout(reqItem, 'approved')}
                        className="px-3 py-1.5 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-300 font-semibold cursor-pointer hover:bg-sky-500/25"
                      >
                        اعتماد مبدئي
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReviewPayout(reqItem, 'paid')}
                      className="px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold cursor-pointer hover:bg-emerald-500/25"
                    >
                      تأكيد التحويل
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewPayout(reqItem, 'rejected')}
                      className="px-3 py-1.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-300 font-semibold cursor-pointer hover:bg-red-500/25"
                    >
                      رفض وإرجاع الماسات
                    </button>
                  </div>
                )}
              </div>
            ))}
            {payouts.length === 0 && (
              <p className="text-xs text-[var(--nox-muted)] text-center py-6">لا توجد طلبات سحب أرباح حالياً.</p>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Users Management (Zero PII: never renders email/phone/birthDate) */}
      {tab === 'users' && (
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-4 shadow-sm">
          <h2 className="text-sm font-bold text-[var(--nox-text)]">إدارة الحسابات ورتب VIP والتوثيق والحظر</h2>
          <div className="space-y-2.5">
            {users.map((u) => (
              <div
                key={u.uid}
                className="p-3.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="font-bold text-[var(--nox-text)] flex flex-wrap items-center gap-1.5">
                    <span>{u.displayName}</span>
                    <NoxLevelVerificationBadge level={u.level} size="xs" />
                    <NoxVipBadge vipTier={u.vipTier} />
                    <NoxLevelBadge level={u.level} />
                    {u.isAdult !== undefined && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        u.isAdult
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}>
                        {u.isAdult ? '18+' : '<18'}
                      </span>
                    )}
                  </div>
                  <div className="text-[var(--nox-muted)] font-mono-num">
                    {u.noxId ? `ID: ${u.noxId} · ` : ''}@{u.username} · دعم {u.supporterXp || 0} · جاذبية {u.charmXp || 0} · {u.isBanned ? 'محظور' : 'نشط'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-full px-2.5 py-1 text-[11px]">
                    <Crown className="w-3 h-3 text-amber-500" />
                    <select
                      aria-label={`رتبة VIP للحساب ${u.displayName}`}
                      value={u.vipTier ?? 0}
                      onChange={async (e) => {
                        const nextTier = Number(e.target.value);
                        await adminSetUserVipTier(session.uid, session.email || 'admin@nox', u, nextTier);
                        setBanner(`تم تحديث رتبة VIP لـ @${u.username} إلى VIP ${nextTier}.`);
                        loadAdminData();
                      }}
                      className="bg-transparent text-[var(--nox-text)] font-mono-num outline-none cursor-pointer"
                    >
                      <option value={0}>عادي (0)</option>
                      {[1, 2, 3, 4, 5, 6, 7].map((t) => (
                        <option key={t} value={t}>
                          VIP {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminToggleUserStatus(session.uid, session.email || 'admin', u, 'verified');
                      loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-full bg-[#0095F6]/15 text-[#0095F6] cursor-pointer inline-flex items-center gap-1 font-semibold"
                  >
                    <BadgeCheck className="w-3.5 h-3.5" />
                    {u.verified ? 'إلغاء التوثيق' : 'منح توثيق'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminToggleUserStatus(session.uid, session.email || 'admin', u, 'isBanned');
                      loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-300 cursor-pointer inline-flex items-center gap-1 font-semibold"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    {u.isBanned ? 'فك الحظر' : 'حظر الحساب'}
                  </button>
                </div>
              </div>
            ))}
            {users.length === 0 && (
              <p className="text-xs text-[var(--nox-muted)] text-center py-6">
                يتم عرض قائمة الحسابات التفصيلية عند الاتصال بقاعدة بيانات Firebase.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Tab: Store Merchants Management (Admin-Only Exclusive Control) */}
      {tab === 'merchants' && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!merchantTargetUid.trim() || !merchantStoreName.trim() || savingMerchant) return;
              setSavingMerchant(true);
              try {
                const matchedUser = users.find((u) => u.uid === merchantTargetUid.trim());
                await adminUpsertStoreMerchant(session, {
                  uid: merchantTargetUid.trim(),
                  storeName: merchantStoreName.trim(),
                  ownerDisplayName: matchedUser?.displayName,
                  ownerUsername: matchedUser?.username,
                  category: merchantCategory,
                  description: merchantDesc.trim() || undefined,
                  verified: true,
                  active: true,
                });
                setMerchantTargetUid('');
                setMerchantStoreName('');
                setMerchantDesc('');
                setBanner('تمت إضافة واعتماد التاجر في متجر نوكس الرسمي بنجاح 🛍️');
                await loadAdminData();
              } catch (err) {
                setBanner(err instanceof Error ? err.message : 'تعذر إضافة التاجر.');
              } finally {
                setSavingMerchant(false);
              }
            }}
            className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm"
          >
            <div>
              <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
                <Store className="w-4 h-4 text-[#E1306C]" />
                إضافة واعتماد تاجر جديد في متجر NOX Market (حصرياً للمدير)
              </h2>
              <p className="text-[11px] text-[var(--nox-muted)] mt-0.5">
                فقط التجار المعتمدون منك هنا يمكنهم عرض وبيع المنتجات واستلام المدفوعات بعملة نوكس (NXC).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {users.length > 0 ? (
                <select
                  value={merchantTargetUid}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setMerchantTargetUid(uid);
                    const picked = users.find((u) => u.uid === uid);
                    if (picked && !merchantStoreName) {
                      setMerchantStoreName(`متجر ${picked.displayName}`);
                    }
                  }}
                  className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="">اختر حساب عضو لتحويله إلى تاجر...</option>
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={merchantTargetUid}
                  onChange={(e) => setMerchantTargetUid(e.target.value)}
                  placeholder="معرف المستخدم (UID)"
                  className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
                />
              )}

              <input
                type="text"
                required
                value={merchantStoreName}
                onChange={(e) => setMerchantStoreName(e.target.value)}
                placeholder="اسم المتجر التجاري"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />

              <select
                value={merchantCategory}
                onChange={(e) => setMerchantCategory(e.target.value as NoxStoreCategory)}
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              >
                <option value="electronics">إلكترونيات</option>
                <option value="fashion">أزياء</option>
                <option value="home">المنزل</option>
                <option value="beauty">جمال وعطور</option>
                <option value="gaming">ألعاب</option>
                <option value="digital">منتجات رقمية</option>
                <option value="other">أخرى</option>
              </select>

              <input
                type="text"
                value={merchantDesc}
                onChange={(e) => setMerchantDesc(e.target.value)}
                placeholder="وصف قصير للتاجر (اختياري)"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
            </div>

            {users.length > 0 && (
              <div className="flex items-center gap-2 text-[11px] text-[var(--nox-muted)]">
                <span>أو أدخل UID مباشرة:</span>
                <input
                  type="text"
                  value={merchantTargetUid}
                  onChange={(e) => setMerchantTargetUid(e.target.value)}
                  placeholder="User UID"
                  className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-2.5 py-1 text-[11px] font-mono-num text-[var(--nox-text)] outline-none w-56"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={savingMerchant}
              className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              {savingMerchant ? 'جارٍ الحفظ...' : 'إضافة واعتماد التاجر'}
            </button>
          </form>

          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-[var(--nox-text)]">
              التجار المعتمدون في المتجر ({merchants.length})
            </h3>
            <div className="space-y-2.5">
              {merchants.map((m) => (
                <div
                  key={m.uid}
                  className="p-3.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-[var(--nox-text)] flex items-center gap-1.5">
                      <span>{m.storeName}</span>
                      {m.verified && <BadgeCheck className="w-4 h-4 text-[#0095F6]" />}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          m.active
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {m.active ? 'نشط' : 'موقوف'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--nox-muted)] font-mono-num">
                      UID: {m.uid} {m.ownerUsername ? `· @${m.ownerUsername}` : ''} · المبيعات: {m.salesCount} · التقييم: {m.rating} ★
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminToggleStoreMerchantActive(session, m.uid, !m.active);
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)] font-semibold cursor-pointer"
                    >
                      {m.active ? 'إيقاف مؤقت' : 'تفعيل'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminRemoveStoreMerchant(session, m.uid);
                        setBanner(`تمت إزالة التاجر "${m.storeName}".`);
                        await loadAdminData();
                      }}
                      className="px-3 py-1.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      إزالة
                    </button>
                  </div>
                </div>
              ))}
              {merchants.length === 0 && (
                <p className="text-xs text-[var(--nox-muted)] text-center py-6">
                  لا يوجد تجار مضافون بعد — أضف أول تاجر من النموذج أعلاه.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Dynamic Gift & Package Pricing */}
      {tab === 'pricing' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveGift} className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#E1306C]" />
              إدارة الهدايا وأسعارها
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={giftId}
                onChange={(e) => setGiftId(e.target.value)}
                placeholder="معرف الهدية (اختياري للتحديث)"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
              <input
                type="text"
                required
                value={giftName}
                onChange={(e) => setGiftName(e.target.value)}
                placeholder="اسم الهدية"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
              <input
                type="number"
                required
                min={1}
                value={giftPrice}
                onChange={(e) => setGiftPrice(Number(e.target.value))}
                placeholder="السعر NXC"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
              />
              <input
                type="number"
                required
                min={0}
                value={giftXp}
                onChange={(e) => setGiftXp(Number(e.target.value))}
                placeholder="نقاط XP"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
              />
            </div>
            <button type="submit" className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer">
              حفظ الهدية
            </button>
            <div className="pt-3 border-t border-[var(--nox-border)] space-y-1.5">
              {gifts.map((g) => (
                <div key={g.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                  <span className="text-[var(--nox-text)]">{g.name} ({g.id})</span>
                  <span className="font-mono-num text-amber-600 dark:text-amber-400">{g.priceNxc} NXC</span>
                </div>
              ))}
            </div>
          </form>

          <form onSubmit={handleSavePkg} className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <Package className="w-4 h-4 text-[#E1306C]" />
              إدارة باقات NXC
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={pkgId}
                onChange={(e) => setPkgId(e.target.value)}
                placeholder="معرف الباقة (اختياري)"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
              <input
                type="text"
                required
                value={pkgTitle}
                onChange={(e) => setPkgTitle(e.target.value)}
                placeholder="اسم الباقة"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
              <input
                type="number"
                required
                min={1}
                value={pkgAmount}
                onChange={(e) => setPkgAmount(Number(e.target.value))}
                placeholder="كمية NXC"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
              />
              <input
                type="number"
                required
                min={1}
                value={pkgPriceEgp}
                onChange={(e) => setPkgPriceEgp(Number(e.target.value))}
                placeholder="السعر بالجنيه"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
              />
            </div>
            <button type="submit" className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer">
              حفظ الباقة
            </button>
            <div className="pt-3 border-t border-[var(--nox-border)] space-y-1.5">
              {packages.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                  <span className="text-[var(--nox-text)]">{p.title}</span>
                  <span className="font-mono-num text-amber-600 dark:text-amber-400">{p.amountNxc}+{p.bonusNxc} NXC · {p.priceEgp} EGP</span>
                </div>
              ))}
            </div>
          </form>
        </div>
      )}

      {/* Tab 4: Orange Cash & Platform Settings */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-6 space-y-4 max-w-2xl shadow-sm">
          <h2 className="text-sm font-bold text-[var(--nox-text)]">إعدادات فودافون كاش والبث وغرف الزجاجة</h2>
          <div>
            <label className="block text-xs text-[var(--nox-muted)] mb-1">رقم Vodafone Cash للتحويلات (اتركه فارغًا لإيقاف الشحن)</label>
            <input
              type="text"
              value={orangeNumber}
              onChange={(e) => setOrangeNumber(e.target.value)}
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3.5 py-2.5 text-sm font-mono-num text-[var(--nox-text)] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--nox-muted)] mb-1">تعليمات الشحن للمستخدمين</label>
            <textarea
              rows={3}
              value={orangeInstructions}
              onChange={(e) => setOrangeInstructions(e.target.value)}
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--nox-text)] outline-none resize-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--nox-muted)] mb-1">الحد الأقصى لغرف NOX KISS</label>
              <input
                type="number"
                value={maxRooms}
                onChange={(e) => setMaxRooms(Number(e.target.value))}
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--nox-muted)] mb-1">اللاعبين لكل غرفة</label>
              <input
                type="number"
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] font-mono-num outline-none"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--nox-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={liveEnabled}
              onChange={(e) => setLiveEnabled(e.target.checked)}
              className="accent-[#E1306C]"
            />
            تفعيل خدمة البث المباشر NOX LIVE
          </label>
          <button type="submit" className="px-5 py-2.5 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer">
            حفظ الإعدادات
          </button>
        </form>
      )}

      {/* Tab 5: Reports */}
      {tab === 'reports' && (
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
          <h2 className="text-sm font-bold text-[var(--nox-text)]">بلاغات المحتوى والحسابات</h2>
          {reports.map((rep) => (
            <div
              key={rep.id}
              className="p-3.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div>
                <div className="text-[var(--nox-text)] font-semibold">{rep.reason}</div>
                <div className="text-[var(--nox-muted)]">
                  {rep.targetType} · {rep.targetId} · {rep.status}
                </div>
              </div>
              {rep.status === 'open' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await resolveReportAdmin(rep.id, 'resolved', session.uid);
                      loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-pointer font-semibold"
                  >
                    معالجة
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await resolveReportAdmin(rep.id, 'dismissed', session.uid);
                      loadAdminData();
                    }}
                    className="px-3 py-1.5 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] text-[var(--nox-text)] cursor-pointer"
                  >
                    تجاهل
                  </button>
                </div>
              )}
            </div>
          ))}
          {reports.length === 0 && <p className="text-xs text-[var(--nox-muted)]">لا توجد بلاغات حالياً.</p>}
        </div>
      )}

      {/* Tab 6: Audit Logs */}
      {tab === 'audit' && (
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 space-y-3 shadow-sm">
          <h2 className="text-sm font-bold text-[var(--nox-text)]">سجل التدقيق الإداري غير القابل للتعديل</h2>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {auditLogs.map((log) => (
              <div key={log.id} className="p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-xs space-y-1">
                <div className="flex items-center justify-between text-amber-600 dark:text-amber-300 font-mono-num">
                  <span>{log.action}</span>
                  <span>{new Date(log.createdAt).toLocaleString('ar-EG')}</span>
                </div>
                <div className="text-[var(--nox-text)] opacity-90">{log.details}</div>
              </div>
            ))}
            {auditLogs.length === 0 && <p className="text-xs text-[var(--nox-muted)]">لا توجد عمليات مسجلة بعد.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
