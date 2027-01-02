import { useState } from 'react';
import { ArrowLeft, Camera, CameraOff, Coins, Flag, Mic, MicOff, RefreshCw, ShieldCheck, SkipForward, Video, VideoOff } from 'lucide-react';
import type { NoxGender, NoxSessionUser } from '../types/nox';
import { getClientAuthToken } from '../services/noxData';

type Props = { session: NoxSessionUser; walletBalanceNxc?: number; onRefreshWallet: () => void; onExit: () => void };

export function RandomVideoModule({ session, walletBalanceNxc = 0, onRefreshWallet, onExit }: Props) {
  const RANDOM_VIDEO_ENABLED = false;
  const [preference, setPreference] = useState<NoxGender>('female');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('اختار تفضيلك ثم ابدأ البحث عن مكالمة عشوائية.');
  const [cameraReady, setCameraReady] = useState(false);
  const [micReady, setMicReady] = useState(false);

  const startSearch = async () => {
    if (!RANDOM_VIDEO_ENABLED) { setNotice('خدمة الفيديو العشوائي غير مفعّلة بعد. لم يتم خصم أي NXC.'); return; }
    if (busy) return;
    if (walletBalanceNxc < 50) { setNotice('رصيدك أقل من 50 NXC. اشحن محفظتك ثم حاول مرة أخرى.'); return; }
    setBusy(true);
    setNotice('جارٍ التحقق من الدفع وتجهيز المطابقة...');
    try {
      const token = await getClientAuthToken();
      const response = await fetch('/api/v1/random-video/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ preference, requestId: crypto.randomUUID() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'خدمة المطابقة غير جاهزة حالياً.');
      setNotice('تم قبول البحث. جارٍ العثور على الطرف الآخر...');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'تعذر بدء البحث.');
      onRefreshWallet();
    } finally { setBusy(false); }
  };

  return <div data-session-uid={session.uid} className="min-h-[100dvh] bg-[#080812] text-white p-4 sm:p-6" dir="rtl">
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-center justify-between gap-3">
        <button onClick={onExit} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-sm text-white/75 hover:bg-white/5"><ArrowLeft size={17}/> رجوع</button>
        <div className="text-center"><div className="text-xs tracking-[.3em] text-fuchsia-300">WASL NOX</div><h1 className="text-xl font-black sm:text-2xl">NOX RANDOM VIDEO</h1></div>
        <div className="flex items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm"><Coins size={16} className="text-amber-300"/><b>{walletBalanceNxc}</b><span className="text-white/60">NXC</span></div>
      </header>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="relative flex min-h-[340px] flex-col items-center justify-center overflow-hidden rounded-3xl border border-fuchsia-400/20 bg-[radial-gradient(ellipse_at_top,#40204e,#151321_55%,#090910)] p-6 text-center">
          <div className="mb-4 grid h-24 w-24 place-items-center rounded-full border border-fuchsia-300/30 bg-fuchsia-400/10"><Video size={42} className="text-fuchsia-200"/></div>
          <h2 className="text-lg font-bold">مكالمة فيديو عشوائية</h2>
          <p className="mt-2 max-w-sm text-sm leading-7 text-white/60">اتعرف على أشخاص جدد بمكالمة فردية. الكاميرا والميكروفون يحتاجان إذنك قبل التشغيل.</p>
          <div className="mt-6 flex gap-3">
            <button onClick={() => setCameraReady(v=>!v)} className="rounded-xl border border-white/15 p-3" aria-label="تبديل الكاميرا">{cameraReady ? <Camera size={20}/> : <CameraOff size={20}/>}</button>
            <button onClick={() => setMicReady(v=>!v)} className="rounded-xl border border-white/15 p-3" aria-label="تبديل الميكروفون">{micReady ? <Mic size={20}/> : <MicOff size={20}/>}</button>
          </div>
          <p className="mt-3 text-xs text-white/40">معاينة عناصر التحكم فقط — لم يتم فتح الكاميرا أو الميكروفون.</p>
        </section>
        <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[.04] p-5">
          <div><div className="text-sm font-bold">هتكلم مين؟</div><p className="mt-1 text-xs text-white/50">التكلفة المخططة 50 NXC لكل بحث، لكن الخدمة متوقفة حتى اكتمال الربط الآمن.</p></div>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={()=>setPreference('female')} className={`rounded-2xl border p-4 text-center transition ${preference==='female'?'border-pink-400 bg-pink-500/15':'border-white/10 bg-black/20'}`}><div className="text-2xl">👩</div><b className="mt-2 block">بنت</b></button>
            <button onClick={()=>setPreference('male')} className={`rounded-2xl border p-4 text-center transition ${preference==='male'?'border-sky-400 bg-sky-500/15':'border-white/10 bg-black/20'}`}><div className="text-2xl">👨</div><b className="mt-2 block">ولد</b></button>
          </div>
          <div className="rounded-2xl border border-amber-300/20 bg-amber-300/5 p-3 text-sm"><div className="flex items-center justify-between"><span className="text-white/60">التكلفة المخططة</span><b className="text-amber-200">50 NXC / ضغطة</b></div><div className="mt-1 flex items-center justify-between"><span className="text-white/60">الرصيد الحالي</span><b>{walletBalanceNxc} NXC</b></div></div>
          <button disabled={!RANDOM_VIDEO_ENABLED || busy} onClick={startSearch} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-fuchsia-600 to-pink-500 font-bold shadow-lg shadow-fuchsia-900/30 disabled:opacity-50"><RefreshCw size={18} className={busy?'animate-spin':''}/> البحث غير متاح حالياً — لن يتم الخصم</button>
          <div className="min-h-16 rounded-2xl border border-white/10 bg-black/20 p-3 text-sm leading-6 text-white/70" role="status">{notice}</div>
          <div className="flex flex-wrap gap-2 text-xs text-white/50"><span className="inline-flex items-center gap-1"><ShieldCheck size={14}/> إبلاغ وحظر</span><span className="inline-flex items-center gap-1"><SkipForward size={14}/> التالي</span><span className="inline-flex items-center gap-1"><Flag size={14}/> إنهاء المكالمة</span></div>
        </section>
      </div>
      <p className="text-center text-xs leading-6 text-white/40">لا تشارك معلوماتك الخاصة. يمكنك إنهاء أي تواصل غير مريح فوراً.</p>
    </div>
  </div>;
}
