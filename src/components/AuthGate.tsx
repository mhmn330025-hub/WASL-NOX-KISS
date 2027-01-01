import { useState, useEffect, type FormEvent } from 'react';
import {
  Zap,
  Phone,
  Mail,
  Lock,
  User,
  ShieldCheck,
  ArrowLeft,
  KeyRound,
  AtSign,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Sun,
  Moon,
} from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import { NOX_ASSETS, type NoxGender, type NoxSessionUser } from '../types/nox';
import { calculateAgeFromBirthDate, isValidNoxIdFormat, normalizeNoxId } from '../services/noxData';

interface AuthGateProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLocalAuthenticated: (session: NoxSessionUser) => void;
}

const ARABIC_MONTHS = [
  { value: 1, label: 'يناير (1)' },
  { value: 2, label: 'فبراير (2)' },
  { value: 3, label: 'مارس (3)' },
  { value: 4, label: 'أبريل (4)' },
  { value: 5, label: 'مايو (5)' },
  { value: 6, label: 'يونيو (6)' },
  { value: 7, label: 'يوليو (7)' },
  { value: 8, label: 'أغسطس (8)' },
  { value: 9, label: 'سبتمبر (9)' },
  { value: 10, label: 'أكتوبر (10)' },
  { value: 11, label: 'نوفمبر (11)' },
  { value: 12, label: 'ديسمبر (12)' },
];

export function AuthGate({ theme, onToggleTheme, onLocalAuthenticated }: AuthGateProps) {
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');

  // Login fields
  const [loginIdentifier, setLoginIdentifier] = useState('');

  // Full Registration fields per NOX ID & Demographics spec
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [noxId, setNoxId] = useState('');
  const [noxIdStatus, setNoxIdStatus] = useState<{
    checking: boolean;
    valid?: boolean;
    available?: boolean;
    reason?: string;
  }>({ checking: false });
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const currentYear = new Date().getFullYear();
  const [birthDay, setBirthDay] = useState('15');
  const [birthMonth, setBirthMonth] = useState('6');
  const [birthYear, setBirthYear] = useState(String(currentYear - 22));
  const [gender, setGender] = useState<NoxGender | ''>('');
  const [allowPhoneSearch, setAllowPhoneSearch] = useState(false);
  const [showGender, setShowGender] = useState(false);

  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);

  const birthDateIso = `${birthYear}-${String(birthMonth).padStart(2, '0')}-${String(birthDay).padStart(2, '0')}`;
  const previewAge = calculateAgeFromBirthDate(birthDateIso);

  useEffect(() => {
    if (authTab !== 'register') return;
    const trimmed = normalizeNoxId(noxId);
    if (!trimmed) {
      setNoxIdStatus({ checking: false });
      return;
    }
    if (!isValidNoxIdFormat(trimmed)) {
      setNoxIdStatus({
        checking: false,
        valid: false,
        available: false,
        reason: '3–24 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_ / -) فقط.',
      });
      return;
    }
    setNoxIdStatus({ checking: true });
    const timer = setTimeout(() => {
      fetch(`/api/v1/nox-id/check?noxId=${encodeURIComponent(trimmed)}`)
        .then((r) => r.json())
        .then((d) => {
          setNoxIdStatus({
            checking: false,
            valid: d.valid,
            available: d.available,
            reason: d.reason,
          });
        })
        .catch(() => setNoxIdStatus({ checking: false }));
    }, 280);
    return () => clearTimeout(timer);
  }, [noxId, authTab]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleLocalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (authTab === 'register') {
      if (!isValidNoxIdFormat(noxId)) {
        setError('يرجى اختيار معرف NOX ID صالح (3 إلى 24 حرفاً إنجليزياً أو أرقاماً أو _ أو -).');
        return;
      }
      if (!gender) {
        setError('يرجى اختيار النوع (ذكر أو أنثى) لإتمام التسجيل.');
        return;
      }
      if (previewAge === null || previewAge < 13) {
        setError('يجب أن يكون العمر 13 عاماً على الأقل بناءً على تاريخ الميلاد.');
        return;
      }
      if (!phone.trim() && !email.trim()) {
        setError('يرجى إدخال رقم الهاتف أو البريد الإلكتروني.');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = authTab === 'register' ? '/api/v1/auth/register' : '/api/v1/auth/login';
      const body =
        authTab === 'register'
          ? {
              displayName,
              username,
              noxId: normalizeNoxId(noxId),
              phone: phone.trim(),
              email: email.trim(),
              password,
              birthDate: birthDateIso,
              gender,
              allowPhoneSearch,
              showGender,
              acceptedTerms,
            }
          : {
              identifier: loginIdentifier,
              password,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذر إتمام العملية.');
      }

      const u = data.user;
      onLocalAuthenticated({
        authMode: 'local_api',
        token: data.token,
        uid: u.uid,
        email: u.email,
        phone: u.phone,
        gender: u.gender,
        calculatedAge: u.calculatedAge,
        birthDate: u.birthDate,
        allowPhoneSearch: Boolean(u.allowPhoneSearch),
        showGender: Boolean(u.showGender),
        noxIdLastChangedAt: u.noxIdLastChangedAt || undefined,
        needsOnboarding: false,
        isAdmin: u.role !== 'user',
        profile: {
          uid: u.uid,
          noxId: u.noxId,
          username: u.username,
          displayName: u.displayName,
          bio: u.bio || 'عضو في منصة NOX ⚡',
          avatarUrl: u.avatarUrl || NOX_ASSETS.emblem,
          coverUrl: u.coverUrl || NOX_ASSETS.cover,
          level: u.level || 1,
          xp: u.xp || 0,
          verified: Boolean(u.verified),
          showGender: Boolean(u.showGender),
          ...(u.showGender ? { gender: u.gender } : {}),
          isAdult: Boolean(u.isAdult),
          followersCount: u.followersCount || 0,
          followingCount: u.followingCount || 0,
          friendsCount: u.friendsCount || 0,
          giftsReceivedCount: u.giftsReceivedCount || 0,
          giftsSentCount: u.giftsSentCount || 0,
          isBanned: false,
          createdAt: u.createdAt,
          updatedAt: u.updatedAt || u.createdAt,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء المصادقة.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecovery = async (e: FormEvent) => {
    e.preventDefault();
    setRecoveryMessage(null);
    try {
      const res = await fetch('/api/v1/auth/password/recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: recoveryInput }),
      });
      const data = await res.json();
      setRecoveryMessage(data.message || 'تم تسجيل طلب الاستعادة للمراجعة.');
    } catch {
      setRecoveryMessage('تعذر إرسال الطلب حالياً.');
    }
  };

  const yearOptions = Array.from({ length: 90 }, (_, idx) => currentYear - 13 - idx);
  const dayOptions = Array.from({ length: 31 }, (_, idx) => idx + 1);

  return (
    <div className="min-h-screen bg-[var(--nox-bg)] text-[var(--nox-text)] flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-[var(--nox-border)] bg-[var(--nox-bg)]/90 backdrop-blur-md px-6 lg:px-12 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <div className="ring-nox-gradient rounded-full">
            <img
              src={NOX_ASSETS.emblem}
              alt="شعار NOX"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover bg-[var(--nox-bg)]"
            />
          </div>
          <span className="font-display text-xl font-bold tracking-tight text-[var(--nox-text)]">
            NOX – نوكس ⚡
          </span>
        </div>

        <div className="hidden md:flex items-center gap-5 text-sm text-[var(--nox-muted)]">
          <span>الحالات والمنشورات</span>
          <span aria-hidden="true">·</span>
          <span>الفيديوهات والدردشة</span>
          <span aria-hidden="true">·</span>
          <span>الغرف والمحفظة</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[38px] min-w-[38px] rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] flex items-center justify-center text-[var(--nox-text)] hover:border-[#E1306C] cursor-pointer"
            title={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs sm:text-sm shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            دخول موحد عبر Google
          </button>
        </div>
      </header>

      {/* Main Split Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-12 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Editorial Showcase */}
        <section className="lg:col-span-5 space-y-6 lg:sticky lg:top-24">
          <p className="text-sm font-bold text-nox-gradient">
            هوية موحدة · محفظة NXC واحدة · تجربة Instagram و WhatsApp و SUGO و X
          </p>
          <h1 className="text-3xl lg:text-5xl font-bold leading-tight text-[var(--nox-text)] text-balance">
            اختر معرف NOX ID الخاص بك وتواصل بلا حدود.
          </h1>
          <p className="text-sm sm:text-base text-[var(--nox-muted)] leading-relaxed">
            أنشئ حسابك بالمعرف الخاص بك، واستمتع بالمنشورات والحالات اليومية والفيديوهات القصيرة والدردشة الصوتية والمرئية والغرف التفاعلية بخصوصية كاملة.
          </p>

          <div className="relative rounded-3xl overflow-hidden border border-[var(--nox-border)] aspect-[16/10] shadow-lg">
            <img
              src={NOX_ASSETS.cover}
              alt="منصة NOX"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex items-end p-6">
              <div className="grid grid-cols-3 gap-4 w-full text-sm">
                <div>
                  <div className="font-mono-num text-xl font-bold text-amber-400">NOX ID</div>
                  <div className="text-white/85 text-xs">معرّف باختيارك</div>
                </div>
                <div>
                  <div className="font-mono-num text-xl font-bold text-[#F56040]">100</div>
                  <div className="text-white/85 text-xs">غرفة تفاعلية</div>
                </div>
                <div>
                  <div className="font-mono-num text-xl font-bold text-white">0 PII</div>
                  <div className="text-white/85 text-xs">خصوصية تامة</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Auth Card */}
        <section className="lg:col-span-7">
          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 sm:p-7 space-y-5 shadow-sm">
            {/* Cloud Sign In */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full py-3 px-5 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-sm flex items-center justify-center gap-2.5 transition-opacity cursor-pointer disabled:opacity-60 shadow-sm"
              >
                <Zap className="w-4 h-4" />
                الدخول السحابي الموحد عبر Google (حفظ دائم)
              </button>
              <p className="text-xs text-[var(--nox-muted)] text-center">
                عند الدخول عبر Google ستقوم باختيار معرف NOX ID وتحديد تاريخ الميلاد والنوع لإكمال هويتك.
              </p>
            </div>

            <div className="flex items-center gap-4">
              <div className="h-px flex-1 bg-[var(--nox-border)]" />
              <span className="text-xs text-[var(--nox-muted)]">أو حساب NOX المباشر</span>
              <div className="h-px flex-1 bg-[var(--nox-border)]" />
            </div>

            {/* Segmented Mode Selector */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--nox-surface-elevated)] rounded-full border border-[var(--nox-border)]">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  setError(null);
                }}
                className={`py-2 px-4 rounded-full text-sm font-medium transition-all cursor-pointer ${
                  authTab === 'register'
                    ? 'bg-[var(--nox-bg)] text-[var(--nox-text)] font-bold shadow-sm'
                    : 'text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                }`}
              >
                إنشاء حساب جديد
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setError(null);
                }}
                className={`py-2 px-4 rounded-full text-sm font-medium transition-all cursor-pointer ${
                  authTab === 'login'
                    ? 'bg-[var(--nox-bg)] text-[var(--nox-text)] font-bold shadow-sm'
                    : 'text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                }`}
              >
                تسجيل الدخول
              </button>
            </div>

            <form onSubmit={handleLocalSubmit} className="space-y-4">
              {authTab === 'login' ? (
                <div>
                  <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1.5">
                    رقم الهاتف أو البريد الإلكتروني أو NOX ID
                  </label>
                  <input
                    type="text"
                    required
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="مثال: ahmed_nox أو 01001234567 أو name@example.com"
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-4 py-2.5 text-sm text-[var(--nox-text)] outline-none"
                  />
                </div>
              ) : (
                <>
                  {/* Name + Username */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">
                        الاسم الشخصي
                      </label>
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="أحمد محمد"
                        className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3.5 py-2.5 text-sm text-[var(--nox-text)] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">
                        اسم المستخدم (@)
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-[var(--nox-muted)] absolute right-3 top-3" />
                        <input
                          type="text"
                          required
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="ahmed_nox"
                          dir="ltr"
                          className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl pr-9 pl-3 py-2.5 text-sm text-[var(--nox-text)] outline-none text-left"
                        />
                      </div>
                    </div>
                  </div>

                  {/* User-chosen Unique NOX ID */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[var(--nox-text)]">
                        المعرف الشخصي NOX ID (باختيارك — فريد لكل حساب)
                      </label>
                      {noxId && (
                        <span className="text-[11px] font-mono-num">
                          {noxIdStatus.checking && <span className="text-[var(--nox-muted)]">جارٍ الفحص...</span>}
                          {!noxIdStatus.checking && noxIdStatus.available && (
                            <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> متاح للاستخدام
                            </span>
                          )}
                          {!noxIdStatus.checking && noxIdStatus.available === false && (
                            <span className="text-red-500 inline-flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5" /> {noxIdStatus.reason || 'غير متاح'}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <AtSign className="w-4 h-4 text-[#E1306C] absolute right-3 top-3" />
                      <input
                        type="text"
                        required
                        value={noxId}
                        onChange={(e) => setNoxId(e.target.value.toLowerCase())}
                        placeholder="ahmed_2026"
                        dir="ltr"
                        className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl pr-9 pl-3 py-2.5 text-sm font-mono-num text-[var(--nox-text)] outline-none text-left"
                      />
                    </div>
                  </div>

                  {/* Phone + Email */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">
                        رقم الهاتف
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-[var(--nox-muted)] absolute right-3 top-3" />
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="01001234567"
                          dir="ltr"
                          className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl pr-9 pl-3 py-2.5 text-sm text-[var(--nox-text)] outline-none text-left"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">
                        البريد الإلكتروني
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[var(--nox-muted)] absolute right-3 top-3" />
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          dir="ltr"
                          className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl pr-9 pl-3 py-2.5 text-sm text-[var(--nox-text)] outline-none text-left"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Birth Date (Day / Month / Year) + Live Age */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[var(--nox-text)] inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#E1306C]" />
                        تاريخ الميلاد (اليوم / الشهر / السنة)
                      </label>
                      {previewAge !== null && (
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                            previewAge < 13
                              ? 'bg-red-500/15 text-red-500'
                              : previewAge < 18
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          العمر المحسوب: {previewAge} عاماً {previewAge < 18 ? '(حماية القاصرين مفعلة)' : ''}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={birthDay}
                        onChange={(e) => setBirthDay(e.target.value)}
                        className="bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2.5 text-xs text-[var(--nox-text)] outline-none"
                      >
                        {dayOptions.map((d) => (
                          <option key={d} value={d}>
                            اليوم {d}
                          </option>
                        ))}
                      </select>
                      <select
                        value={birthMonth}
                        onChange={(e) => setBirthMonth(e.target.value)}
                        className="bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2.5 text-xs text-[var(--nox-text)] outline-none"
                      >
                        {ARABIC_MONTHS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={birthYear}
                        onChange={(e) => setBirthYear(e.target.value)}
                        className="bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-3 py-2.5 text-xs text-[var(--nox-text)] outline-none font-mono-num"
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Gender Selector (male / female) */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[var(--nox-text)]">
                      النوع (يُستخدم لتخصيص الاقتراحات والإحصائيات، ولا يظهر للعامة افتراضياً)
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setGender('male')}
                        className={`py-2.5 px-4 rounded-2xl border text-xs font-bold transition-all cursor-pointer ${
                          gender === 'male'
                            ? 'border-[#0095F6] bg-[#0095F6]/10 text-[#0095F6]'
                            : 'border-[var(--nox-border)] bg-[var(--nox-bg)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                        }`}
                      >
                        ذكر
                      </button>
                      <button
                        type="button"
                        onClick={() => setGender('female')}
                        className={`py-2.5 px-4 rounded-2xl border text-xs font-bold transition-all cursor-pointer ${
                          gender === 'female'
                            ? 'border-[#E1306C] bg-[#E1306C]/10 text-[#E1306C]'
                            : 'border-[var(--nox-border)] bg-[var(--nox-bg)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                        }`}
                      >
                        أنثى
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Password */}
              <div>
                <label className="block text-xs font-semibold text-[var(--nox-text)] mb-1">
                  كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--nox-muted)] absolute right-3 top-3" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="8 أحرف على الأقل"
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl pr-9 pl-4 py-2.5 text-sm text-[var(--nox-text)] outline-none"
                  />
                </div>
              </div>

              {authTab === 'register' && (
                <div className="space-y-2 p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-xs text-[var(--nox-muted)]">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowPhoneSearch}
                      onChange={(e) => setAllowPhoneSearch(e.target.checked)}
                      className="mt-0.5 accent-[#E1306C]"
                    />
                    <span>السماح لمن يعرف رقم هاتفي بالعثور على حسابي (لن يظهر رقم الهاتف لأي مستخدم)</span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showGender}
                      onChange={(e) => setShowGender(e.target.checked)}
                      className="mt-0.5 accent-[#E1306C]"
                    />
                    <span>إظهار النوع في الملف الشخصي العام (اختياري)</span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 accent-[#E1306C]"
                    />
                    <span>أوافق على شروط الاستخدام وسياسة الخصوصية لمنصة NOX – نوكس ⚡</span>
                  </label>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-sm flex items-center justify-center gap-2 transition-opacity cursor-pointer disabled:opacity-60 shadow-sm"
              >
                <ShieldCheck className="w-4 h-4" />
                {authTab === 'register' ? 'إنشاء الحساب وتفعيله فوراً' : 'دخول إلى الحساب'}
                <ArrowLeft className="w-4 h-4" />
              </button>
            </form>

            {authTab === 'login' && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setShowRecovery(!showRecovery)}
                  className="text-xs text-[var(--nox-muted)] hover:text-[#E1306C] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  نسيت كلمة المرور؟ استعادة آمنة
                </button>
              </div>
            )}

            {showRecovery && (
              <form
                onSubmit={handleRecovery}
                className="p-4 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-3"
              >
                <p className="text-xs text-[var(--nox-muted)]">
                  أدخل البريد أو رقم الهاتف لرفع طلب استعادة للمراجعة الأمنية (لا يكشف النظام حالة التسجيل).
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={recoveryInput}
                    onChange={(e) => setRecoveryInput(e.target.value)}
                    placeholder="البريد أو الهاتف"
                    className="flex-1 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-full px-3.5 py-2 text-xs text-[var(--nox-text)] outline-none"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-full bg-nox-gradient text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    إرسال
                  </button>
                </div>
                {recoveryMessage && <p className="text-xs text-[#E1306C]">{recoveryMessage}</p>}
              </form>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
