import { useEffect, useState, type FC } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Gift,
  Laugh,
  Shuffle,
  Sparkles,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import { NOX_ASSETS } from '../../types/nox';
import { NoxLevelVerificationBadge } from './noxVisuals';

export const NOX_PK_PENALTY_PRESETS = [
  'غناء مقطع رومانسي أو شعبي بصوت أوبرالي أمام الغرفة لمدة 15 ثانية 🎤🎭',
  'تقليد صوت حيوان تختاره الغرفة لمدة 10 ثوانٍ بجدية 😂🦁',
  'كتابة مدح شعري مضحك ومبالغ فيه للفائز في الدردشة العامة فوراً ✍️💘',
  'العد العكسي من 10 إلى 1 بأسرع صوت مذيع حماسي دون تلعثم 🎬⚡',
  'إعلان في الشات: "أنا اليوم تحت أمر فريق الفائز وبكل روح رياضية!" 👑😜',
  'تأليف نكتة سريعة تضحك الغرفة أو إهداء وردة شكر للفائز 🌹🤣',
  'عمل 3 إيموجيات رقص وتفاعل متتالية أو تشغيل الكاميرا بابتسامة عريضة 💃🔥',
] as const;

export interface NoxPkContenderView {
  uid: string;
  name: string;
  avatar?: string;
  level?: number;
  score: number;
}

export interface NoxPkArenaProps {
  status: 'idle' | 'active' | 'resolved';
  red: NoxPkContenderView;
  blue: NoxPkContenderView;
  endsAt: string | null;
  winnerSide: 'red' | 'blue' | 'draw' | null;
  penaltyText: string | null;
  penaltyCompleted: boolean;
  selfUid: string;
  canControl: boolean;
  compact?: boolean;
  onSupportSide?: (side: 'red' | 'blue') => void;
  onEndEarly?: () => void;
  onMarkPenaltyDone?: () => void;
  onStartNewPk?: () => void;
  onDismiss?: () => void;
}

export const NoxPkBattleArena: FC<NoxPkArenaProps> = ({
  status,
  red,
  blue,
  endsAt,
  winnerSide,
  penaltyText,
  penaltyCompleted,
  selfUid,
  canControl,
  compact = false,
  onSupportSide,
  onEndEarly,
  onMarkPenaltyDone,
  onStartNewPk,
  onDismiss,
}) => {
  const [remainingSec, setRemainingSec] = useState<number>(180);

  useEffect(() => {
    if (status !== 'active' || !endsAt) {
      setRemainingSec(0);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 1000));
      setRemainingSec(diff);
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [status, endsAt]);

  if (status === 'idle') return null;

  const totalScore = red.score + blue.score;
  const rawRedPercent = totalScore > 0 ? Math.round((red.score / totalScore) * 100) : 50;
  const clampedRedWidth = totalScore > 0 ? Math.min(92, Math.max(8, (red.score / totalScore) * 100)) : 50;
  const bluePercent = 100 - rawRedPercent;

  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  const isUrgent = status === 'active' && remainingSec <= 15 && remainingSec > 0;

  const redLeading = red.score > blue.score;
  const blueLeading = blue.score > red.score;

  const winnerName =
    winnerSide === 'red' ? red.name : winnerSide === 'blue' ? blue.name : null;
  const loserName =
    winnerSide === 'red' ? blue.name : winnerSide === 'blue' ? red.name : null;

  return (
    <div
      className={`w-full rounded-2xl border backdrop-blur-xl shadow-2xl overflow-hidden transition-all ${
        status === 'resolved'
          ? 'bg-gradient-to-br from-[#1B0D24]/95 via-[#110C1D]/95 to-[#0D1528]/95 border-amber-400/60'
          : 'bg-gradient-to-r from-[#2A0B18]/90 via-[#120D22]/90 to-[#091C36]/90 border-white/20'
      } ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'}`}
    >
      {/* Top Clash Header: Red Contender | Timer VS | Blue Contender */}
      <div className="flex items-center justify-between gap-2">
        {/* RED SIDE */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="relative shrink-0">
            <img
              src={red.avatar || NOX_ASSETS.emblem}
              alt={red.name}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = NOX_ASSETS.emblem;
              }}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border-2 border-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.65)]"
            />
            {(redLeading || winnerSide === 'red') && (
              <span className="absolute -top-2 -end-1 w-4 h-4 rounded-full bg-amber-400 flex items-center justify-center shadow">
                <Crown className="w-2.5 h-2.5 text-slate-950" />
              </span>
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[11px] sm:text-xs font-extrabold text-rose-200 truncate">{red.name}</span>
              {typeof red.level === 'number' && <NoxLevelVerificationBadge level={red.level} size="xs" />}
            </div>
            <div className="text-[11px] font-mono-num font-black text-rose-400 flex items-center gap-1">
              <span>{red.score.toLocaleString()}</span>
              <span className="text-[9px] text-rose-200/80">NXC</span>
            </div>
          </div>
        </div>

        {/* CENTER VS + COUNTDOWN */}
        <div className="shrink-0 flex flex-col items-center gap-0.5 px-1">
          <div
            className={`px-2.5 py-0.5 rounded-full border text-[10px] sm:text-[11px] font-mono-num font-black inline-flex items-center gap-1 whitespace-nowrap shadow ${
              status === 'resolved'
                ? 'bg-amber-400/20 border-amber-300 text-amber-200'
                : isUrgent
                ? 'bg-rose-600/85 border-rose-300 text-white animate-bounce'
                : 'bg-black/65 border-amber-300/50 text-amber-200'
            }`}
          >
            {status === 'resolved' ? (
              <>
                <Trophy className="w-3 h-3 text-amber-300" />
                <span>انتهى التحدي</span>
              </>
            ) : (
              <>
                <Swords className="w-3 h-3 text-rose-300" />
                <span>PK</span>
                <Clock className="w-2.5 h-2.5 text-amber-300" />
                <span>{mm}:{ss}</span>
              </>
            )}
          </div>
        </div>

        {/* BLUE SIDE */}
        <div className="flex items-center justify-end gap-2 min-w-0 flex-1 text-end">
          <div className="min-w-0">
            <div className="flex items-center justify-end gap-1 min-w-0">
              {typeof blue.level === 'number' && <NoxLevelVerificationBadge level={blue.level} size="xs" />}
              <span className="text-[11px] sm:text-xs font-extrabold text-sky-200 truncate">{blue.name}</span>
            </div>
            <div className="text-[11px] font-mono-num font-black text-sky-300 flex items-center justify-end gap-1">
              <span>{blue.score.toLocaleString()}</span>
              <span className="text-[9px] text-sky-200/80">NXC</span>
            </div>
          </div>
          <div className="relative shrink-0">
            <img
              src={blue.avatar || NOX_ASSETS.emblem}
              alt={blue.name}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = NOX_ASSETS.emblem;
              }}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border-2 border-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.65)]"
            />
            {(blueLeading || winnerSide === 'blue') && (
              <span className="absolute -top-2 -start-1 w-4 h-4 rounded-full bg-amber-400 flex items-center justify-center shadow">
                <Crown className="w-2.5 h-2.5 text-slate-950" />
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Animated Red vs Blue Tug-of-War Bar */}
      <div className="relative h-6 rounded-full bg-gradient-to-l from-indigo-600 via-blue-600 to-sky-500 border border-white/25 overflow-hidden shadow-inner flex items-stretch">
        <div
          className="h-full bg-gradient-to-r from-rose-600 via-rose-500 to-pink-500 transition-all duration-500 ease-out relative flex items-center ps-2.5"
          style={{ width: `${clampedRedWidth}%` }}
        >
          <span className="text-[10px] font-mono-num font-black text-white drop-shadow whitespace-nowrap">
            {rawRedPercent}%
          </span>
        </div>

        {/* Glowing Spark Front Divider */}
        <div className="w-1 bg-white shadow-[0_0_14px_3px_rgba(255,255,255,0.95)] shrink-0 z-10" />

        <div className="flex-1 h-full flex items-center justify-end pe-2.5">
          <span className="text-[10px] font-mono-num font-black text-white drop-shadow whitespace-nowrap">
            {bluePercent}%
          </span>
        </div>
      </div>

      {/* Active Controls: Support Red / Support Blue / Penalty Stake */}
      {status === 'active' && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {onSupportSide && (
              <button
                type="button"
                disabled={red.uid === selfUid}
                onClick={() => onSupportSide('red')}
                className="h-8 px-3 rounded-full bg-gradient-to-r from-rose-600 to-pink-600 hover:brightness-110 disabled:opacity-55 text-[11px] font-extrabold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>{red.uid === selfUid ? 'أنت في الأحمر' : 'ادعم الأحمر'}</span>
              </button>
            )}

            {canControl && onEndEarly && (
              <button
                type="button"
                onClick={onEndEarly}
                className="h-8 px-3 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-[10px] font-bold text-amber-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                إنهاء وإعلان النتيجة
              </button>
            )}

            {onSupportSide && (
              <button
                type="button"
                disabled={blue.uid === selfUid}
                onClick={() => onSupportSide('blue')}
                className="h-8 px-3 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 hover:brightness-110 disabled:opacity-55 text-[11px] font-extrabold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>{blue.uid === selfUid ? 'أنت في الأزرق' : 'ادعم الأزرق'}</span>
              </button>
            )}
          </div>

          {penaltyText && (
            <div className="px-2.5 py-1 rounded-xl bg-black/45 border border-amber-300/25 text-[10px] text-amber-100/90 flex items-center gap-1.5">
              <Laugh className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">
                <strong className="text-amber-300">حكم الخاسر:</strong> {penaltyText}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Resolved Verdict + Humorous Penalty Execution */}
      {status === 'resolved' && (
        <div className="rounded-xl bg-black/55 border border-amber-300/40 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              {winnerSide === 'draw' ? (
                <span className="text-amber-200 flex items-center gap-1">
                  <Flame className="w-4 h-4 text-amber-300" />
                  <span>تعادل ناري بين الفريقين!</span>
                </span>
              ) : (
                <span className="text-amber-200 flex items-center gap-1.5 flex-wrap">
                  <Trophy className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>الفائز: {winnerName}</span>
                  <span className="text-white/50">·</span>
                  <span className="text-rose-300">الخاسر: {loserName} 😅</span>
                </span>
              )}
            </div>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer shrink-0"
                title="إغلاق لوحة PK"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {penaltyText && (
            <div className="rounded-lg bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-purple-500/15 border border-amber-300/35 px-3 py-2 text-[11px] text-white flex items-start gap-2">
              <Laugh className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-black text-amber-300">الحكم الفكاهي: </span>
                <span>{penaltyText}</span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {penaltyCompleted ? (
              <div className="h-8 px-3 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-extrabold inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>تم تنفيذ الحكم بروح رياضية 😂</span>
              </div>
            ) : (
              onMarkPenaltyDone && (
                <button
                  type="button"
                  onClick={onMarkPenaltyDone}
                  className="h-8 px-3.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 text-[11px] font-black inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تم تنفيذ الحكم 😂</span>
                </button>
              )
            )}

            {canControl && onStartNewPk && (
              <button
                type="button"
                onClick={onStartNewPk}
                className="h-8 px-3.5 rounded-full bg-nox-gradient text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow"
              >
                <Swords className="w-3.5 h-3.5" />
                <span>جولة PK جديدة</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export interface NoxPkSetupCandidate {
  uid: string;
  name: string;
  avatar?: string;
}

interface NoxPkSetupModalProps {
  open: boolean;
  mode: 'room_players' | 'live_host';
  candidates: NoxPkSetupCandidate[];
  hostCandidate?: NoxPkSetupCandidate;
  defaultDurationSec?: number;
  onLaunch: (payload: {
    redUid: string;
    blueUid: string;
    opponentName: string;
    durationSec: number;
    penaltyText: string;
  }) => void;
  onClose: () => void;
}

export const NoxPkSetupModal: FC<NoxPkSetupModalProps> = ({
  open,
  mode,
  candidates,
  hostCandidate,
  defaultDurationSec = 180,
  onLaunch,
  onClose,
}) => {
  const [redUid, setRedUid] = useState<string>(hostCandidate?.uid || candidates[0]?.uid || '');
  const [blueUid, setBlueUid] = useState<string>(candidates[1]?.uid || '');
  const [customOpponentName, setCustomOpponentName] = useState<string>('فريق الضيوف ⚡');
  const [durationSec, setDurationSec] = useState<number>(defaultDurationSec);
  const [penaltyText, setPenaltyText] = useState<string>(NOX_PK_PENALTY_PRESETS[0]);

  useEffect(() => {
    if (!open) return;
    if (mode === 'live_host' && hostCandidate) {
      setRedUid(hostCandidate.uid);
      const firstGuest = candidates.find((c) => c.uid !== hostCandidate.uid);
      setBlueUid(firstGuest?.uid || '');
      setCustomOpponentName(firstGuest?.name || 'فريق الضيوف ⚡');
    } else {
      const first = candidates[0];
      const second = candidates[1];
      setRedUid(first?.uid || '');
      setBlueUid(second?.uid || '');
    }
    setDurationSec(defaultDurationSec);
  }, [open, mode, hostCandidate?.uid, candidates.length, defaultDurationSec]);

  if (!open) return null;

  const canLaunchRoom = mode === 'room_players' ? Boolean(redUid && blueUid && redUid !== blueUid) : Boolean(customOpponentName.trim());

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#110C1E] border border-white/15 p-5 text-white space-y-4 shadow-2xl nox-animate-enter"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-rose-500 to-sky-500 flex items-center justify-center shadow">
              <Swords className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-white">تجهيز تحدي PK المباشر 1v1</h3>
              <p className="text-[10px] text-slate-400">شريط أحمر ضد أزرق يتحرك مع كل هدية + حكم فكاهي على الخاسر</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contenders Selection */}
        {mode === 'room_players' ? (
          candidates.length < 2 ? (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-3 text-xs text-amber-200 leading-relaxed">
              يتطلب تحدي 1v1 وجود لاعبين مختلفين على الأقل داخل الغرفة. ادعُ صديقاً للمقعد الثاني ثم ابدأ المواجهة!
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-rose-300">الفريق الأحمر 🔴</label>
                <select
                  value={redUid}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRedUid(val);
                    if (val === blueUid) {
                      const alt = candidates.find((c) => c.uid !== val);
                      if (alt) setBlueUid(alt.uid);
                    }
                  }}
                  className="w-full h-10 px-2.5 rounded-xl bg-black/55 border border-rose-500/50 text-xs text-white outline-none"
                >
                  {candidates.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-sky-300">الفريق الأزرق 🔵</label>
                <select
                  value={blueUid}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBlueUid(val);
                    if (val === redUid) {
                      const alt = candidates.find((c) => c.uid !== val);
                      if (alt) setRedUid(alt.uid);
                    }
                  }}
                  className="w-full h-10 px-2.5 rounded-xl bg-black/55 border border-sky-400/50 text-xs text-white outline-none"
                >
                  {candidates.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )
        ) : (
          <div className="space-y-2.5">
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs flex items-center justify-between">
              <span className="text-rose-200 font-bold">الفريق الأحمر (المضيف):</span>
              <span className="font-extrabold text-white">{hostCandidate?.name || 'المضيف'}</span>
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-extrabold text-sky-300">المنافس (الفريق الأزرق 🔵):</label>
              {candidates.length > 0 && (
                <select
                  value={blueUid}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setBlueUid(uid);
                    const matched = candidates.find((c) => c.uid === uid);
                    if (matched) setCustomOpponentName(matched.name);
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-black/55 border border-sky-400/50 text-xs text-white outline-none mb-1.5"
                >
                  <option value="">فريق الضيوف / منافس مخصص</option>
                  {candidates.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                maxLength={50}
                value={customOpponentName}
                onChange={(e) => setCustomOpponentName(e.target.value)}
                placeholder="اسم المنافس في التحدي..."
                className="w-full h-10 px-3 rounded-xl bg-black/55 border border-white/15 focus:border-sky-400 text-xs text-white outline-none"
              />
            </div>
          </div>
        )}

        {/* Duration Selector */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-bold text-slate-300">مدة جولة التحدي:</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { sec: 60, label: 'دقيقة واحدة' },
              { sec: 180, label: '3 دقائق ⚡' },
              { sec: 300, label: '5 دقائق' },
            ].map((d) => (
              <button
                key={d.sec}
                type="button"
                onClick={() => setDurationSec(d.sec)}
                className={`h-9 rounded-xl border text-xs font-extrabold cursor-pointer transition-all ${
                  durationSec === d.sec
                    ? 'bg-nox-gradient border-amber-300 text-white shadow'
                    : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        {/* Humorous Penalty Picker */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
              <Laugh className="w-3.5 h-3.5" />
              <span>الحكم الفكاهي على الخاسر:</span>
            </label>
            <button
              type="button"
              onClick={() => {
                const pick =
                  NOX_PK_PENALTY_PRESETS[Math.floor(Math.random() * NOX_PK_PENALTY_PRESETS.length)];
                setPenaltyText(pick);
              }}
              className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-bold text-amber-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Shuffle className="w-3 h-3" />
              <span>تغيير عشوائي</span>
            </button>
          </div>
          <textarea
            rows={2}
            maxLength={160}
            value={penaltyText}
            onChange={(e) => setPenaltyText(e.target.value)}
            className="w-full rounded-xl bg-black/55 border border-amber-400/35 focus:border-amber-300 p-2.5 text-xs text-white outline-none resize-none"
          />
        </div>

        <button
          type="button"
          disabled={!canLaunchRoom}
          onClick={() => {
            onLaunch({
              redUid,
              blueUid,
              opponentName: customOpponentName.trim() || 'فريق الضيوف ⚡',
              durationSec,
              penaltyText: penaltyText.trim() || NOX_PK_PENALTY_PRESETS[0],
            });
            onClose();
          }}
          className="w-full h-11 rounded-2xl bg-gradient-to-r from-rose-600 via-purple-600 to-sky-500 hover:brightness-110 disabled:opacity-45 text-xs font-black text-white inline-flex items-center justify-center gap-2 cursor-pointer shadow-xl"
        >
          <Swords className="w-4 h-4" />
          <span>ابدأ تحدي الـ PK الآن!</span>
        </button>
      </div>
    </div>
  );
};
