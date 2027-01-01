import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Dices,
  Flame,
  RotateCw,
  Sparkles,
  Timer,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  NoxDailyRewardsSnapshot,
  NoxSessionUser,
} from '../../types/nox';
import {
  playLuckyWheelReward,
  playRoyalDiceRoll,
  submitTriviaDuelScore,
  type RewardClaimOutcome,
} from '../../services/noxData';
import {
  playDiceRollSound,
  playJackpotChime,
  playQuestClaimSound,
  playTriviaCorrectSound,
  playTriviaWrongSound,
  playWheelTickSound,
} from '../../lib/noxSound';

export type ArcadeGameTab = 'wheel' | 'trivia' | 'dice';

interface NoxArcadeGamesProps {
  activeGame: ArcadeGameTab;
  session: NoxSessionUser;
  walletBalanceNxc: number;
  rewardsSnapshot: NoxDailyRewardsSnapshot;
  onRewardApplied: (outcome: RewardClaimOutcome) => void;
}

const WHEEL_SEGMENTS = [
  { label: '5 NXC', color: '#312E81', text: '#FDE68A' },
  { label: '10 NXC', color: '#831843', text: '#FBCFE8' },
  { label: '15 NXC', color: '#0F766E', text: '#CCFBF1' },
  { label: '25 NXC', color: '#B45309', text: '#FEF3C7' },
  { label: '50 NXC', color: '#BE123C', text: '#FEF08A' },
  { label: '+40 XP', color: '#1E293B', text: '#93C5FD' },
  { label: '35 NXC', color: '#6D28D9', text: '#FDE047' },
  { label: '20 NXC', color: '#047857', text: '#ECFDF5' },
];

interface TriviaQ {
  prompt: string;
  options: string[];
  correctIndex: number;
}

const TRIVIA_POOL: TriviaQ[] = [
  {
    prompt: 'ما هي العملة الموحدة داخل محفظة منصة NOX – نوكس؟',
    options: ['NXC', 'EGP Coin', 'Star Token', 'NOX Gold'],
    correctIndex: 0,
  },
  {
    prompt: 'كم عدد اللاعبين الأقصى في غرفة دوران الزجاجة الواحدة؟',
    options: ['6 لاعبين', '8 لاعبين', '10 لاعبين', '12 لاعباً'],
    correctIndex: 2,
  },
  {
    prompt: 'أي كوكب يُعرف بالكوكب الأحمر في مجموعتنا الشمسية؟',
    options: ['الزهرة', 'المريخ', 'المشتري', 'عطارد'],
    correctIndex: 1,
  },
  {
    prompt: 'ما أطول نهر في العالم؟',
    options: ['نهر الأمازون', 'نهر النيل', 'نهر المسيسيبي', 'نهر الفرات'],
    correctIndex: 1,
  },
  {
    prompt: 'في أي رياضة يُستخدم مصطلح "هاتريك" عند تسجيل 3 أهداف؟',
    options: ['كرة السلة', 'التنس', 'كرة القدم', 'السباحة'],
    correctIndex: 2,
  },
  {
    prompt: 'ما هو العنصر الكيميائي الذي رمزه الذري Au؟',
    options: ['الفضة', 'النحاس', 'الذهب', 'البلاتين'],
    correctIndex: 2,
  },
  {
    prompt: 'كم عدد أضلاع الشكل السداسي الهندسي؟',
    options: ['5 أضلاع', '6 أضلاع', '7 أضلاع', '8 أضلاع'],
    correctIndex: 1,
  },
  {
    prompt: 'أي مدينة مصرية تلقب بعروس البحر المتوسط؟',
    options: ['بورسعيد', 'الإسكندرية', 'شرم الشيخ', 'الغردقة'],
    correctIndex: 1,
  },
  {
    prompt: 'ما عدد أيام السنة الكبيسة؟',
    options: ['364 يوماً', '365 يوماً', '366 يوماً', '360 يوماً'],
    correctIndex: 2,
  },
  {
    prompt: 'ما هو الغاز الأكثر وفرة في الغلاف الجوي للأرض؟',
    options: ['الأكسجين', 'النيتروجين', 'ثاني أكسيد الكربون', 'الهيليوم'],
    correctIndex: 1,
  },
  {
    prompt: 'أي قارة تُعرف بأنها القارة السمراء؟',
    options: ['آسيا', 'أمريكا الجنوبية', 'أفريقيا', 'أستراليا'],
    correctIndex: 2,
  },
  {
    prompt: 'ما الجهاز الذي يقيس سرعة الرياح؟',
    options: ['البارومتر', 'الأنيمومتر', 'الترمومتر', 'الهيجرومتر'],
    correctIndex: 1,
  },
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeWedge(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return [
    'M',
    cx,
    cy,
    'L',
    start.x,
    start.y,
    'A',
    r,
    r,
    0,
    largeArcFlag,
    0,
    end.x,
    end.y,
    'Z',
  ].join(' ');
}

function DiceFace({ value, rolling }: { value: number; rolling: boolean }) {
  const pipMap: Record<number, number[]> = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };
  const pips = pipMap[value] || pipMap[1];

  return (
    <div
      className={`w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-gradient-to-br from-slate-100 to-slate-300 border-2 border-amber-400/70 shadow-[0_10px_28px_rgba(0,0,0,0.55)] p-3 grid grid-cols-3 grid-rows-3 gap-1.5 transition-transform duration-300 ${
        rolling ? 'animate-spin' : ''
      }`}
    >
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          className={`w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full m-auto ${
            pips.includes(idx)
              ? value === 6 || value === 1
                ? 'bg-[#E1306C]'
                : 'bg-slate-900'
              : 'bg-transparent'
          }`}
        />
      ))}
    </div>
  );
}

export function NoxArcadeGames({
  activeGame,
  session,
  walletBalanceNxc,
  rewardsSnapshot,
  onRewardApplied,
}: NoxArcadeGamesProps) {
  // ---------------- WHEEL STATE ----------------
  const [wheelAngle, setWheelAngle] = useState(0);
  const [wheelSpinning, setWheelSpinning] = useState(false);
  const [wheelResult, setWheelResult] = useState<RewardClaimOutcome | null>(null);
  const [wheelError, setWheelError] = useState<string | null>(null);
  const wheelRafRef = useRef<number | null>(null);
  const wheelAngleRef = useRef(0);

  // ---------------- TRIVIA STATE ----------------
  const [triviaQuestions, setTriviaQuestions] = useState<TriviaQ[]>([]);
  const [triviaIdx, setTriviaIdx] = useState(0);
  const [triviaScore, setTriviaScore] = useState(0);
  const [triviaTimeLeft, setTriviaTimeLeft] = useState(12);
  const [triviaSelected, setTriviaSelected] = useState<number | null>(null);
  const [triviaPhase, setTriviaPhase] = useState<'ready' | 'playing' | 'summary'>('ready');
  const [triviaOutcome, setTriviaOutcome] = useState<RewardClaimOutcome | null>(null);
  const [triviaBusy, setTriviaBusy] = useState(false);

  // ---------------- DICE STATE ----------------
  const [diceChoice, setDiceChoice] = useState<'under7' | 'lucky7' | 'over7'>('over7');
  const [diceStake, setDiceStake] = useState<number>(session.authMode === 'local_api' ? 10 : 0);
  const [diceValues, setDiceValues] = useState<[number, number]>([4, 5]);
  const [diceRolling, setDiceRolling] = useState(false);
  const [diceStreak, setDiceStreak] = useState(0);
  const [diceOutcome, setDiceOutcome] = useState<RewardClaimOutcome | null>(null);
  const [diceError, setDiceError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (wheelRafRef.current) cancelAnimationFrame(wheelRafRef.current);
    };
  }, []);

  // Trivia countdown timer
  useEffect(() => {
    if (activeGame !== 'trivia' || triviaPhase !== 'playing' || triviaSelected !== null) return;
    if (triviaTimeLeft <= 0) {
      handleSelectTriviaOption(-1);
      return;
    }
    const timer = window.setTimeout(() => setTriviaTimeLeft((t) => t - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [activeGame, triviaPhase, triviaTimeLeft, triviaSelected]);

  // ---------------- WHEEL LOGIC ----------------
  const handleSpinWheel = async (paidSpin = false) => {
    if (wheelSpinning) return;
    setWheelError(null);
    setWheelResult(null);
    setWheelSpinning(true);

    try {
      const outcome = await playLuckyWheelReward(session, paidSpin);
      const segIdx = outcome.segmentIndex ?? 0;
      const segArc = 360 / WHEEL_SEGMENTS.length;
      const segCenter = segIdx * segArc + segArc / 2;
      const targetNormalized = (360 - segCenter + 360) % 360;
      const startAngle = wheelAngleRef.current;
      const baseTurns = Math.ceil((startAngle + 1) / 360) * 360 + 5 * 360;
      const endAngle = baseTurns + targetNormalized;
      const durationMs = 4200;
      const startTime = performance.now();
      let lastTickIdx = -1;

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - t, 3.3);
        const current = startAngle + (endAngle - startAngle) * eased;
        wheelAngleRef.current = current;
        setWheelAngle(current);

        const tickIdx = Math.floor((current % 360) / segArc);
        if (tickIdx !== lastTickIdx && t < 0.96) {
          lastTickIdx = tickIdx;
          playWheelTickSound();
        }

        if (t < 1) {
          wheelRafRef.current = requestAnimationFrame(step);
        } else {
          setWheelSpinning(false);
          setWheelResult(outcome);
          onRewardApplied(outcome);
          if (outcome.amountNxc >= 25) playJackpotChime();
          else playQuestClaimSound();
        }
      };

      wheelRafRef.current = requestAnimationFrame(step);
    } catch (err) {
      setWheelSpinning(false);
      setWheelError(err instanceof Error ? err.message : 'تعذر تشغيل عجلة الحظ.');
    }
  };

  // ---------------- TRIVIA LOGIC ----------------
  const handleStartTrivia = () => {
    const shuffled = [...TRIVIA_POOL].sort(() => Math.random() - 0.5).slice(0, 5);
    setTriviaQuestions(shuffled);
    setTriviaIdx(0);
    setTriviaScore(0);
    setTriviaSelected(null);
    setTriviaTimeLeft(12);
    setTriviaOutcome(null);
    setTriviaPhase('playing');
  };

  const handleSelectTriviaOption = (optIdx: number) => {
    if (triviaPhase !== 'playing' || triviaSelected !== null) return;
    const currentQ = triviaQuestions[triviaIdx];
    if (!currentQ) return;
    setTriviaSelected(optIdx);
    const isCorrect = optIdx === currentQ.correctIndex;
    const nextScore = isCorrect ? triviaScore + 1 : triviaScore;
    if (isCorrect) {
      setTriviaScore(nextScore);
      playTriviaCorrectSound();
    } else {
      playTriviaWrongSound();
    }

    window.setTimeout(async () => {
      if (triviaIdx + 1 < triviaQuestions.length) {
        setTriviaIdx((i) => i + 1);
        setTriviaSelected(null);
        setTriviaTimeLeft(12);
      } else {
        setTriviaPhase('summary');
        setTriviaBusy(true);
        try {
          const outcome = await submitTriviaDuelScore(session, nextScore);
          setTriviaOutcome(outcome);
          onRewardApplied(outcome);
          if (outcome.amountNxc >= 25) playJackpotChime();
          else if (outcome.passed) playQuestClaimSound();
        } catch {
          // ignore non-fatal network error
        } finally {
          setTriviaBusy(false);
        }
      }
    }, 950);
  };

  // ---------------- DICE LOGIC ----------------
  const handleRollDice = async () => {
    if (diceRolling) return;
    setDiceError(null);
    setDiceOutcome(null);
    setDiceRolling(true);
    playDiceRollSound();

    try {
      const outcome = await playRoyalDiceRoll(
        session,
        diceChoice,
        session.authMode === 'local_api' ? diceStake : 0,
      );
      window.setTimeout(() => {
        setDiceValues([outcome.d1 || 1, outcome.d2 || 1]);
        setDiceRolling(false);
        setDiceOutcome(outcome);
        setDiceStreak((s) => (outcome.won ? s + 1 : 0));
        onRewardApplied(outcome);
        if (outcome.won) {
          if (outcome.amountNxc >= 30) playJackpotChime();
          else playQuestClaimSound();
        } else {
          playTriviaWrongSound();
        }
      }, 650);
    } catch (err) {
      setDiceRolling(false);
      setDiceError(err instanceof Error ? err.message : 'تعذر رمي النرد الآن.');
    }
  };

  if (activeGame === 'wheel') {
    const canPaidLocal = session.authMode === 'local_api';
    const freeLeft = !rewardsSnapshot.freeWheelUsedToday;
    return (
      <div className="rounded-3xl bg-[#0D111E] border border-[#D4AF37]/35 p-5 sm:p-7 shadow-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-400" />
              <span>عجلة حظ نوكس الملكية</span>
            </h3>
            <p className="text-xs text-slate-300 mt-1">
              لفة مجانية مضمونة الجوائز يومياً حتى 50 NXC + نقاط XP لرفع مستواك!
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono-num text-amber-200">
            <span className="inline-flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-amber-400" />
              {walletBalanceNxc.toLocaleString()} NXC
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Interactive SVG Wheel Arena */}
          <div className="lg:col-span-7 flex flex-col items-center justify-center relative py-2">
            {/* Pointer Triangle */}
            <div className="z-20 -mb-3">
              <div className="w-0 h-0 border-l-[12px] border-l-transparent border-r-[12px] border-r-transparent border-t-[22px] border-t-amber-300 drop-shadow-[0_2px_10px_rgba(251,191,36,0.9)]" />
            </div>
            <div className="relative w-72 h-72 sm:w-80 sm:h-80 rounded-full p-2 bg-gradient-to-br from-amber-300 via-rose-500 to-purple-700 shadow-[0_0_50px_rgba(225,48,108,0.35)]">
              <svg
                viewBox="0 0 320 320"
                className="w-full h-full rounded-full bg-[#090C16]"
                style={{ transform: `rotate(${wheelAngle}deg)` }}
              >
                {WHEEL_SEGMENTS.map((seg, idx) => {
                  const arc = 360 / WHEEL_SEGMENTS.length;
                  const start = idx * arc;
                  const end = start + arc;
                  const mid = start + arc / 2;
                  const labelPos = polarToCartesian(160, 160, 102, mid);
                  return (
                    <g key={seg.label}>
                      <path
                        d={describeWedge(160, 160, 156, start, end)}
                        fill={seg.color}
                        stroke="#FDE68A"
                        strokeWidth="1.5"
                      />
                      <text
                        x={labelPos.x}
                        y={labelPos.y}
                        fill={seg.text}
                        fontSize="12"
                        fontWeight="800"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        transform={`rotate(${mid}, ${labelPos.x}, ${labelPos.y})`}
                      >
                        {seg.label}
                      </text>
                    </g>
                  );
                })}
                <circle cx="160" cy="160" r="28" fill="#0B0F1A" stroke="#FBBF24" strokeWidth="4" />
                <text
                  x="160"
                  y="162"
                  fill="#FDE047"
                  fontSize="13"
                  fontWeight="900"
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  NOX ⚡
                </text>
              </svg>
            </div>
          </div>

          {/* Controls & Prize Banner */}
          <div className="lg:col-span-5 space-y-4">
            <div className="p-4 rounded-2xl bg-[#151B2E] border border-white/10 space-y-3">
              <div className="text-xs font-bold text-amber-200">
                {freeLeft ? '🎁 لفتك المجانية اليومية متاحة الآن!' : '✓ تم استخدام اللفة المجانية اليوم'}
              </div>

              <button
                type="button"
                disabled={wheelSpinning}
                onClick={() => handleSpinWheel(canPaidLocal && !freeLeft)}
                className="w-full min-h-[48px] px-5 rounded-2xl nox-gold-cta font-black text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 shadow-xl"
              >
                <RotateCw className={`w-4 h-4 ${wheelSpinning ? 'animate-spin' : ''}`} />
                <span>
                  {wheelSpinning
                    ? 'العجلة تدور...'
                    : freeLeft
                      ? 'أدر العجلة مجاناً الآن 🎡'
                      : canPaidLocal
                        ? 'لفة إضافية (10 NXC) 🎡'
                        : 'لفة تدريب (+XP فوري) ⚡'}
                </span>
              </button>

              {wheelError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 font-semibold">
                  {wheelError}
                </div>
              )}

              {wheelResult && (
                <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-amber-500/15 border border-emerald-400/50 space-y-1.5">
                  <div className="text-sm font-black text-white flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-300" />
                    <span>مبروك! ربحت {wheelResult.segmentLabel}</span>
                  </div>
                  <div className="text-xs text-emerald-200 font-mono-num">
                    {wheelResult.amountNxc > 0 ? `+${wheelResult.amountNxc} NXC · ` : ''}
                    +{wheelResult.xpAwarded} XP تمت إضافتها لحسابك
                  </div>
                </div>
              )}
            </div>

            <div className="text-[11px] text-slate-400 leading-relaxed">
              تُحسب كل جولة ضمن مهمة «بطل صالة الألعاب» اليومية وتضيف نقاط خبرة XP لترقية شارة التوثيق الخاصة بك.
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeGame === 'trivia') {
    const q = triviaQuestions[triviaIdx];
    return (
      <div className="rounded-3xl bg-[#0D111E] border border-cyan-400/30 p-5 sm:p-7 shadow-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <Zap className="w-5 h-5 text-cyan-400" />
              <span>تحدي ذكاء البرق (5 أسئلة)</span>
            </h3>
            <p className="text-xs text-slate-300 mt-1">
              أجب على 3 أسئلة صحيحة على الأقل خلال الوقت المحدد للفوز بـ 15–35 NXC ونقاط XP!
            </p>
          </div>
          <div className="text-xs font-mono-num text-cyan-200">
            انتصارات اليوم المكافأة: {rewardsSnapshot.arcadeWinsToday} / 4
          </div>
        </div>

        {triviaPhase === 'ready' && (
          <div className="py-10 text-center space-y-4 rounded-2xl bg-[#13192B] border border-white/10 p-6">
            <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center mx-auto">
              <Zap className="w-8 h-8 text-cyan-300" />
            </div>
            <div className="space-y-1">
              <h4 className="text-lg font-extrabold text-white">جاهز لاختبار سرعة بديهتك؟</h4>
              <p className="text-xs text-slate-300 max-w-md mx-auto">
                5 أسئلة سريعة · 12 ثانية لكل سؤال · دخول مجاني ومكافآت فورية عند الفوز.
              </p>
            </div>
            <button
              type="button"
              onClick={handleStartTrivia}
              className="min-h-[46px] px-7 rounded-2xl nox-gold-cta font-black text-sm cursor-pointer shadow-lg"
            >
              ابدأ التحدي الآن ⚡
            </button>
          </div>
        )}

        {triviaPhase === 'playing' && q && (
          <div className="space-y-4 rounded-2xl bg-[#13192B] border border-white/10 p-5">
            <div className="flex items-center justify-between gap-2 text-xs font-mono-num">
              <span className="font-bold text-cyan-300">
                السؤال {triviaIdx + 1} / {triviaQuestions.length}
              </span>
              <span className="font-bold text-amber-300">النقاط: {triviaScore}</span>
              <span
                className={`inline-flex items-center gap-1 font-extrabold ${
                  triviaTimeLeft <= 4 ? 'text-rose-400 animate-pulse' : 'text-slate-200'
                }`}
              >
                <Timer className="w-3.5 h-3.5" />
                {triviaTimeLeft}s
              </span>
            </div>

            <div className="h-2 rounded-full bg-black/50 overflow-hidden">
              <div
                className={`h-full transition-all duration-700 ${
                  triviaTimeLeft <= 4 ? 'bg-rose-500' : 'bg-gradient-to-r from-cyan-400 to-fuchsia-500'
                }`}
                style={{ width: `${Math.round((triviaTimeLeft / 12) * 100)}%` }}
              />
            </div>

            <h4 className="text-base sm:text-lg font-extrabold text-white py-2">{q.prompt}</h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {q.options.map((opt, idx) => {
                const answered = triviaSelected !== null;
                const isCorrect = idx === q.correctIndex;
                const isChosen = idx === triviaSelected;
                let cls = 'bg-[#1B233B] border-white/15 hover:border-cyan-400 text-white';
                if (answered) {
                  if (isCorrect) cls = 'bg-emerald-500/25 border-emerald-400 text-emerald-100';
                  else if (isChosen) cls = 'bg-rose-500/25 border-rose-400 text-rose-100';
                  else cls = 'bg-[#151B2E] border-white/10 text-slate-400 opacity-70';
                }
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={answered}
                    onClick={() => handleSelectTriviaOption(idx)}
                    className={`min-h-[48px] px-4 py-3 rounded-xl border text-right text-xs sm:text-sm font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${cls}`}
                  >
                    <span>{opt}</span>
                    {answered && isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                    {answered && isChosen && !isCorrect && (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {triviaPhase === 'summary' && (
          <div className="py-8 text-center space-y-4 rounded-2xl bg-[#13192B] border border-white/10 p-6">
            <Trophy
              className={`w-12 h-12 mx-auto ${
                triviaScore >= 3 ? 'text-amber-300' : 'text-slate-400'
              }`}
            />
            <div className="space-y-1">
              <h4 className="text-xl font-black text-white">
                {triviaScore >= 3 ? 'أداء مذهل! 🎉' : 'حظاً أوفر في الجولة القادمة!'}
              </h4>
              <div className="text-sm font-mono-num text-cyan-200 font-bold">
                النتيجة النهائية: {triviaScore} / {triviaQuestions.length}
              </div>
            </div>

            {triviaBusy ? (
              <div className="text-xs text-slate-300">جارٍ تسجيل المكافأة...</div>
            ) : triviaOutcome ? (
              <div className="inline-block px-4 py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-mono-num font-bold text-emerald-200">
                {triviaOutcome.amountNxc > 0 ? `+${triviaOutcome.amountNxc} NXC · ` : ''}
                +{triviaOutcome.xpAwarded} XP
              </div>
            ) : null}

            <div>
              <button
                type="button"
                onClick={handleStartTrivia}
                className="min-h-[44px] px-6 rounded-2xl nox-gold-cta font-extrabold text-xs cursor-pointer shadow-lg"
              >
                جولة تحدي جديدة ⚡
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------- DICE GAME ----------------
  const isLocalApi = session.authMode === 'local_api';
  return (
    <div className="rounded-3xl bg-[#0D111E] border border-emerald-400/30 p-5 sm:p-7 shadow-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl sm:text-2xl font-black text-white flex items-center gap-2">
            <Dices className="w-5 h-5 text-emerald-400" />
            <span>نرد الملوك — Royal Lucky Dice</span>
          </h3>
          <p className="text-xs text-slate-300 mt-1">
            توقع مجموع النردين واربح مضاعفات فورية تصل إلى 3 أضعاف عند الرقم الذهبي 7!
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono-num">
          <span className="text-amber-300 inline-flex items-center gap-1 font-bold">
            <Flame className="w-4 h-4 text-orange-400" />
            سلسلة: {diceStreak}
          </span>
          <span className="text-emerald-300 font-bold">
            الرصيد: {walletBalanceNxc.toLocaleString()} NXC
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Felt Arena Table */}
        <div className="lg:col-span-6 rounded-3xl bg-gradient-to-br from-[#0B2D24] via-[#0B1E26] to-[#111528] border-2 border-emerald-400/40 p-6 flex flex-col items-center justify-center gap-5 min-h-[250px] shadow-inner">
          <div className="flex items-center gap-5">
            <DiceFace value={diceValues[0]} rolling={diceRolling} />
            <DiceFace value={diceValues[1]} rolling={diceRolling} />
          </div>
          <div className="text-center space-y-1">
            <div className="text-sm font-mono-num font-black text-amber-200">
              {diceRolling
                ? 'جارٍ رمي النردين...'
                : `المجموع الحالي: ${diceValues[0] + diceValues[1]}`}
            </div>
            {diceOutcome && (
              <div
                className={`text-xs font-bold ${
                  diceOutcome.won ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {diceOutcome.won
                  ? `فزت! ${diceOutcome.amountNxc > 0 ? `+${diceOutcome.amountNxc} NXC · ` : ''}+${diceOutcome.xpAwarded} XP`
                  : `لم تصب هذه المرة (+${diceOutcome.xpAwarded} XP خبرة)`}
              </div>
            )}
          </div>
        </div>

        {/* Bet & Prediction Controls */}
        <div className="lg:col-span-6 space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-200">1. اختر توقعك لمجموع النردين:</div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'under7' as const, title: 'أقل من 7', mult: 'x2' },
                { id: 'lucky7' as const, title: 'الذهبي 7', mult: 'x3' },
                { id: 'over7' as const, title: 'أكثر من 7', mult: 'x2' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDiceChoice(opt.id)}
                  className={`min-h-[54px] p-2.5 rounded-2xl border text-center transition-all cursor-pointer ${
                    diceChoice === opt.id
                      ? 'bg-gradient-to-b from-amber-500/25 to-pink-500/15 border-amber-400 text-white shadow'
                      : 'bg-[#151B2E] border-white/15 text-slate-300 hover:border-white/35'
                  }`}
                >
                  <div className="text-xs font-extrabold">{opt.title}</div>
                  <div className="text-[11px] font-mono-num font-black text-amber-300">{opt.mult}</div>
                </button>
              ))}
            </div>
          </div>

          {isLocalApi ? (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-200">2. اختر قيمة اللعب:</div>
              <div className="grid grid-cols-4 gap-2">
                {[0, 5, 10, 20].map((stake) => (
                  <button
                    key={stake}
                    type="button"
                    onClick={() => setDiceStake(stake)}
                    className={`min-h-[40px] rounded-xl border text-xs font-mono-num font-bold cursor-pointer ${
                      diceStake === stake
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                        : 'bg-[#151B2E] border-white/15 text-slate-300'
                    }`}
                  >
                    {stake === 0 ? 'مجاني' : `${stake} NXC`}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs text-emerald-200/90 bg-emerald-500/10 border border-emerald-400/25 rounded-xl px-3 py-2">
              دخول مجاني — اربح حتى 30 NXC على كل رمية رابحة (حتى 4 انتصارات يومياً + XP غير محدود).
            </div>
          )}

          {diceError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
              {diceError}
            </div>
          )}

          <button
            type="button"
            disabled={diceRolling}
            onClick={handleRollDice}
            className="w-full min-h-[48px] rounded-2xl nox-gold-cta font-black text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 shadow-xl"
          >
            <Dices className="w-4 h-4" />
            <span>{diceRolling ? 'النرد يتدحرج...' : 'ارمِ النردين الآن 🎲'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
