import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Coins,
  Crown,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Shuffle,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  NOX_ASSETS,
  type NoxDailyRewardsSnapshot,
  type NoxGiftItem,
  type NoxKissRoom,
  type NoxKissWhisperMessage,
  type NoxModuleKey,
  type NoxSessionUser,
  type NoxUserPublic,
} from '../types/nox';
import type { RewardClaimOutcome } from '../services/noxData';
import { NoxRoomStage } from './kiss/NoxRoomStage';
import { NoxArcadeGames } from './kiss/NoxArcadeGames';
import {
  BACKGROUND_PRESETS,
  getNoxBackgroundStyle,
  type NoxGiftBurstEvent,
} from './kiss/noxVisuals';

interface KissModuleProps {
  session: NoxSessionUser;
  usersDirectory?: NoxUserPublic[];
  gifts?: NoxGiftItem[];
  walletBalanceNxc?: number;
  rewardsSnapshot?: NoxDailyRewardsSnapshot;
  onRewardApplied?: (outcome: RewardClaimOutcome) => void;
  onRewardsRefresh?: () => void;
  onRefreshWallet?: () => void;
  onNavigate?: (module: NoxModuleKey) => void;
  onExitFullscreen?: () => void;
}

export function KissModule({
  session,
  usersDirectory = [],
  gifts = [],
  walletBalanceNxc,
  rewardsSnapshot,
  onRewardApplied,
  onRewardsRefresh,
  onRefreshWallet,
  onNavigate,
  onExitFullscreen,
}: KissModuleProps) {
  const isRegisteredMinor = session.calculatedAge !== undefined && session.calculatedAge < 18;
  const isRegisteredAdult = session.calculatedAge !== undefined && session.calculatedAge >= 18;

  const fallbackSnapshot: NoxDailyRewardsSnapshot = rewardsSnapshot || {
    todayKey: 'today',
    streakCount: 0,
    checkedInToday: false,
    questProgress: {},
    claimedQuestIds: [],
    freeWheelUsedToday: false,
    arcadeWinsToday: 0,
  };

  const [lobbyTab, setLobbyTab] = useState<'rooms' | 'wheel' | 'trivia' | 'dice'>('rooms');
  const [rooms, setRooms] = useState<NoxKissRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<NoxKissRoom | null>(null);
  const [maxRooms, setMaxRooms] = useState(100);
  const [searchQ, setSearchQ] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');

  const [playerGender, setPlayerGender] = useState<'male' | 'female'>(session.gender || 'male');
  const [hiddenIdentity, setHiddenIdentity] = useState(false);
  const [ageConfirmed18, setAgeConfirmed18] = useState(isRegisteredAdult);
  const [pendingJoinRoomId, setPendingJoinRoomId] = useState<string | null>(null);

  // Admin-Only Create Room Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newVisibility, setNewVisibility] = useState<NoxKissRoom['visibility']>('public');
  const [newPreset, setNewPreset] = useState('party_carnival');

  // Real-Time Stage Events & Media State
  const [whispers, setWhispers] = useState<NoxKissWhisperMessage[]>([]);
  const [unreadDmCount, setUnreadDmCount] = useState(0);
  const [activeGiftBurst, setActiveGiftBurst] = useState<NoxGiftBurstEvent | null>(null);
  const [liveCardEmote, setLiveCardEmote] = useState<{ userId: string; emote: string; seq: number } | null>(null);
  const [spinResolvedSignal, setSpinResolvedSignal] = useState<{
    outcome: 'kiss' | 'pass';
    actorUid: string;
    targetUid: string;
    seq: number;
  } | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingWsJoinRef = useRef<string | null>(null);

  useEffect(() => {
    if (session.gender) setPlayerGender(session.gender);
  }, [session.gender]);

  useEffect(() => {
    if (isRegisteredMinor) {
      setAgeConfirmed18(false);
    } else if (isRegisteredAdult) {
      setAgeConfirmed18(true);
    }
  }, [isRegisteredMinor, isRegisteredAdult]);

  const loadRooms = async () => {
    try {
      const res = await fetch('/api/v1/kiss/rooms');
      const data = await res.json();
      setRooms(data.rooms || []);
      if (data.maxRooms) setMaxRooms(data.maxRooms);
    } catch {
      // ignore transient network failure
    }
  };

  useEffect(() => {
    loadRooms();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'auth:identify',
          uid: session.uid,
          displayName: session.profile.displayName,
          username: session.profile.username,
          level: session.profile.level,
          avatarUrl: session.profile.avatarUrl,
        }),
      );
      if (pendingWsJoinRef.current) {
        const queuedRoomId = pendingWsJoinRef.current;
        pendingWsJoinRef.current = null;
        ws.send(
          JSON.stringify({
            type: 'kiss:join',
            roomId: queuedRoomId,
            gender: playerGender,
            hiddenIdentity,
            inviteCode: inviteCodeInput.trim() || undefined,
            ageVerified18: !isRegisteredMinor && ageConfirmed18,
            avatarUrl: session.profile.avatarUrl,
            eventId: `join_${session.uid}_${queuedRoomId}_${Date.now()}`,
          }),
        );
      }
    };

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.event === 'kiss:room_state' && data.room) {
          const nextRoom: NoxKissRoom = data.room;
          setActiveRoom(nextRoom);
          setRooms((prev) => {
            const exists = prev.some((r) => r.id === nextRoom.id);
            return exists ? prev.map((r) => (r.id === nextRoom.id ? nextRoom : r)) : [nextRoom, ...prev];
          });
        } else if (data.event === 'kiss:whisper' && data.whisper) {
          setWhispers((prev) => [...prev.slice(-79), data.whisper]);
          if (data.whisper.senderUid !== session.uid) {
            setUnreadDmCount((c) => c + 1);
          }
        } else if (data.event === 'kiss:gift_burst' && data.giftEvent) {
          setActiveGiftBurst(data.giftEvent);
          setTimeout(() => setActiveGiftBurst(null), 4000);
        } else if (data.event === 'kiss:card_emote' && data.userId && data.emote) {
          setLiveCardEmote({ userId: data.userId, emote: data.emote, seq: Date.now() });
        } else if (data.event === 'kiss:spin_resolved') {
          setSpinResolvedSignal({
            outcome: data.outcome === 'kiss' ? 'kiss' : 'pass',
            actorUid: data.actorUid,
            targetUid: data.targetUid,
            seq: Date.now(),
          });
        } else if (data.event === 'kiss:kicked') {
          setActiveRoom(null);
          setError(data.reason || 'تم إخراجك من الغرفة.');
          loadRooms();
        } else if (data.event === 'kiss:error') {
          setError(data.error);
        }
      } catch {
        // Ignore malformed WS message
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [session.uid]);

  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'auth:identify',
          uid: session.uid,
          displayName: session.profile.displayName,
          username: session.profile.username,
          level: session.profile.level,
          avatarUrl: session.profile.avatarUrl,
        }),
      );
    }
  }, [session.uid, session.profile.displayName, session.profile.username, session.profile.level, session.profile.avatarUrl]);

  useEffect(() => {
    return () => {
      localStream?.getTracks().forEach((t) => t.stop());
    };
  }, [localStream]);

  const performJoinRoom = (roomId: string) => {
    setError(null);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'kiss:join',
          roomId,
          gender: playerGender,
          hiddenIdentity,
          inviteCode: inviteCodeInput.trim() || undefined,
          ageVerified18: !isRegisteredMinor && ageConfirmed18,
          avatarUrl: session.profile.avatarUrl,
          frameStyle: session.profile.activeFrame || 'royal_gold',
          eventId: `join_${session.uid}_${roomId}_${Date.now()}`,
        }),
      );
    } else {
      pendingWsJoinRef.current = roomId;
    }
  };

  const handleQuickBottleRoom = () => {
    const bottleRoom =
      rooms.find((r) => r.gameType === 'bottle_spin' && r.playerCount < r.maxPlayers) ||
      rooms.find((r) => r.playerCount < r.maxPlayers);
    if (bottleRoom) {
      joinRoom(bottleRoom);
    } else {
      setError('لا توجد غرف متاحة حالياً، جرب إنشاء غرفة جديدة.');
    }
  };

  const joinRoom = (room: NoxKissRoom) => {
    if (room.gameType === 'bottle_spin') {
      if (isRegisteredMinor) {
        setError('حماية العمر: غرف دوران الزجاجة (18+) غير متاحة للحسابات دون 18 عاماً بناءً على تاريخ ميلادك المسجل.');
        return;
      }
      if (!ageConfirmed18) {
        setPendingJoinRoomId(room.id);
        return;
      }
    }
    performJoinRoom(room.id);
  };

  const leaveRoom = () => {
    localStream?.getTracks().forEach((t) => t.stop());
    setLocalStream(null);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'kiss:leave' }));
    }
    setActiveRoom(null);
    setWhispers([]);
    setUnreadDmCount(0);
    loadRooms();
  };

  const handleRandomHop = () => {
    const eligible = rooms.filter((r) => {
      if (r.id === activeRoom?.id) return false;
      if (r.playerCount >= r.maxPlayers) return false;
      if (r.gameType === 'bottle_spin' && isRegisteredMinor) return false;
      return true;
    });
    const pool = eligible.length > 0 ? eligible : rooms.filter((r) => r.playerCount < r.maxPlayers);
    if (pool.length === 0) {
      setError('جميع الغرف ممتلئة حالياً.');
      return;
    }
    const picked = pool[Math.floor(Math.random() * pool.length)];
    joinRoom(picked);
  };

  const sendRoomAction = (action: string, extra: Record<string, unknown> = {}) => {
    setError(null);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'kiss:action',
          action,
          eventId: `act_${session.uid}_${action}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ...extra,
        }),
      );
    }
  };

  const handleToggleMyMedia = async (nextCam: boolean, nextMic: boolean) => {
    if (!nextCam && !nextMic) {
      localStream?.getTracks().forEach((t) => t.stop());
      setLocalStream(null);
      sendRoomAction('toggle_media', { camOn: false, micOn: false });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: nextCam,
        audio: nextMic,
      });
      localStream?.getTracks().forEach((t) => t.stop());
      setLocalStream(stream);
      sendRoomAction('toggle_media', { camOn: nextCam, micOn: nextMic });
    } catch {
      setError('يرجى منح إذن الكاميرا أو الميكروفون من المتصفح لتشغيل البث الحي بموافقتك.');
    }
  };

  const handleCreateRoom = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!session.isAdmin) {
      setError('عذراً، إنشاء غرف اللعب مسموح لمدير التطبيق فقط.');
      return;
    }
    if (!newTitle.trim()) return;
    try {
      const authToken =
        session.authMode === 'local_api'
          ? session.token
          : await auth.currentUser?.getIdToken().catch(() => undefined);
      const res = await fetch('/api/v1/kiss/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          title: newTitle,
          visibility: newVisibility,
          backgroundPreset: newPreset,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء الغرفة.');
      setNewTitle('');
      setCreateOpen(false);
      setRooms((prev) => [data.room, ...prev]);
      performJoinRoom(data.room.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الغرفة.');
    }
  };

  const displayedBalanceNxc = walletBalanceNxc ?? 100;

  const filteredRooms = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return rooms.filter((r) => {
      if (q && !r.title.toLowerCase().includes(q) && !r.hostName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rooms, searchQ]);

  const totalOnlineInRooms = useMemo(
    () => rooms.reduce((acc, r) => acc + (r.playerCount || 0), 0),
    [rooms],
  );

  const gameLabel = () => 'دوران الزجاجة (18+) 🍾';

  // ACTIVE ROOM STAGE (Adopted from NoxRoomStage.tsx)
  if (activeRoom) {
    return (
      <div className="fixed inset-0 z-50 w-screen h-[100dvh] max-h-[100dvh] overflow-hidden bg-[#070210] select-none flex flex-col">
        {error && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl bg-rose-950/95 border border-rose-500/80 text-xs font-bold text-rose-100 flex items-center justify-between shadow-2xl gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer font-extrabold px-2 py-0.5 rounded-lg bg-rose-800">
              إغلاق
            </button>
          </div>
        )}
        <NoxRoomStage
          session={session}
          usersDirectory={usersDirectory}
          room={activeRoom}
          gifts={gifts}
          walletBalanceNxc={displayedBalanceNxc}
          whispers={whispers}
          unreadDmCount={unreadDmCount}
          activeGiftBurst={activeGiftBurst}
          liveCardEmote={liveCardEmote}
          spinResolvedSignal={spinResolvedSignal}
          localStream={localStream}
          onRefreshWallet={onRefreshWallet}
          onRewardsRefresh={onRewardsRefresh}
          onLeaveRoom={leaveRoom}
          onRandomHop={handleRandomHop}
          onOpenWalletTab={() => {
            leaveRoom();
            onNavigate?.('wallet');
          }}
          onOpenProfileTab={() => {
            leaveRoom();
            onNavigate?.('profile');
          }}
          onSendAction={sendRoomAction}
          onToggleMedia={handleToggleMyMedia}
          onClearUnreadDm={() => setUnreadDmCount(0)}
        />
      </div>
    );
  }

  // UNIFIED NOX KISS LOBBY (matches app light/dark surface & gradient identity)
  return (
    <div className="min-h-[100dvh] w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5 text-[var(--nox-text)]">
      {/* CLEAN UNIFIED ENTRY HERO */}
      <section className="rounded-3xl bg-[var(--nox-surface)] border border-[var(--nox-border)] p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            {/* Unified NOX KISS Emblem Icon */}
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl ring-nox-gradient shrink-0 shadow-md">
              <div className="w-full h-full rounded-[14px] bg-[var(--nox-surface)] flex items-center justify-center">
                <svg viewBox="0 0 40 40" className="w-11 h-11 sm:w-13 sm:h-13 -rotate-12" fill="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="noxLobbyBottleEmerald" x1="12" y1="6" x2="28" y2="34" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#34D399" />
                      <stop offset="50%" stopColor="#10B981" />
                      <stop offset="100%" stopColor="#047857" />
                    </linearGradient>
                    <linearGradient id="noxLobbyBottleHeart" x1="22" y1="8" x2="34" y2="19" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#E1306C" />
                      <stop offset="100%" stopColor="#F56040" />
                    </linearGradient>
                  </defs>
                  <rect x="14.5" y="4.5" width="7" height="3.2" rx="1.4" fill="#047857" />
                  <path
                    d="M15 8H21L21.8 12.2C23.7 14.3 25 17.1 25 20.5V30.5C25 32.7 23.4 34 21 34H15C12.6 34 11 32.7 11 30.5V20.5C11 17.1 12.3 14.3 14.2 12.2L15 8Z"
                    fill="url(#noxLobbyBottleEmerald)"
                  />
                  <path
                    d="M14.5 16.5C13.6 18.2 13.4 20.5 13.4 29"
                    stroke="#FFFFFF"
                    strokeOpacity="0.65"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M28.5 17.5C28.5 17.5 23 14.2 23 10.7C23 8.8 24.5 7.5 26.2 7.5C27.2 7.5 28.1 8.1 28.5 8.9C28.9 8.1 29.8 7.5 30.8 7.5C32.5 7.5 34 8.8 34 10.7C34 14.2 28.5 17.5 28.5 17.5Z"
                    fill="url(#noxLobbyBottleHeart)"
                    stroke="var(--nox-surface)"
                    strokeWidth="1.5"
                  />
                </svg>
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center flex-wrap gap-2 text-xs text-[var(--nox-muted)] font-semibold">
                <span className="font-display font-bold text-[#E1306C]">NOX KISS</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{totalOnlineInRooms} متصل الآن</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">مستوى {session.profile.level}</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--nox-text)] leading-tight">
                غرف دوران الزجاجة التفاعلية
              </h2>
              <p className="text-xs sm:text-sm text-[var(--nox-muted)] max-w-xl leading-relaxed">
                طاولة خشبية كلاسيكية لـ 12 لاعباً · دوران فوري مع اقتراب البطاقتين · خصوصية تامة وهوية مقنعة اختيارية.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isRegisteredMinor && (
              <button
                type="button"
                onClick={handleQuickBottleRoom}
                className="min-h-[44px] px-5 rounded-xl bg-nox-gradient hover:opacity-95 active:scale-[0.98] text-xs sm:text-sm font-bold text-white inline-flex items-center gap-2 cursor-pointer shadow-sm transition-all whitespace-nowrap"
              >
                <span>دخول سريع</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRandomHop}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--nox-surface-elevated)] hover:opacity-90 border border-[var(--nox-border)] text-xs font-bold text-[var(--nox-text)] inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
            >
              <Shuffle className="w-4 h-4 text-[var(--nox-muted)]" />
              <span>غرفة عشوائية</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('wallet')}
              className="min-h-[44px] px-3.5 rounded-xl bg-[var(--nox-surface-elevated)] hover:opacity-90 border border-[var(--nox-border)] text-xs font-mono-num font-bold text-[var(--nox-text)] inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
            >
              <Coins className="w-4 h-4 text-amber-500" />
              <span>{displayedBalanceNxc.toLocaleString()} NXC</span>
            </button>

            {session.isAdmin && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--nox-text)] text-[var(--nox-bg)] hover:opacity-90 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء غرفة</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => (onExitFullscreen ? onExitFullscreen() : onNavigate?.('home'))}
              className="w-11 h-11 rounded-xl bg-[var(--nox-surface-elevated)] hover:border-rose-400 border border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-rose-500 flex items-center justify-center cursor-pointer transition-colors"
              title="العودة للتطبيق"
              aria-label="العودة للتطبيق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Seating Identity Preferences Row */}
        <div className="pt-4 border-t border-[var(--nox-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--nox-muted)] font-semibold me-1">هوية الجلوس:</span>
            <div className="inline-flex items-center p-1 rounded-xl bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] gap-1">
              <button
                type="button"
                onClick={() => setPlayerGender('male')}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  playerGender === 'male'
                    ? 'bg-[var(--nox-surface)] text-sky-600 dark:text-sky-400 shadow-sm'
                    : 'text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                }`}
              >
                ♂ شاب
              </button>
              <button
                type="button"
                onClick={() => setPlayerGender('female')}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  playerGender === 'female'
                    ? 'bg-[var(--nox-surface)] text-[#E1306C] shadow-sm'
                    : 'text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                }`}
              >
                ♀ فتاة
              </button>
            </div>

            <button
              type="button"
              onClick={() => setHiddenIdentity(!hiddenIdentity)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer border transition-colors whitespace-nowrap ${
                hiddenIdentity
                  ? 'bg-[#E1306C]/10 border-[#E1306C]/50 text-[#E1306C]'
                  : 'bg-[var(--nox-surface-elevated)] border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
              }`}
            >
              {hiddenIdentity ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{hiddenIdentity ? 'هوية مقنعة' : 'هوية ظاهرة'}</span>
            </button>
          </div>

          <span className="text-xs text-[var(--nox-muted)] font-medium">
            لا يتم التقاط أو حفظ أي صور أو وسائط
          </span>
        </div>
      </section>

      {error && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/40 px-4 py-3 text-xs font-bold text-rose-600 dark:text-rose-300 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer underline">
            إغلاق
          </button>
        </div>
      )}

      {/* CLEAN SEGMENTED LOUNGE NAVIGATION */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1.5 rounded-2xl bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)]">
        {[
          { id: 'rooms' as const, label: 'غرف الزجاجة', count: `${rooms.length}` },
          { id: 'wheel' as const, label: 'عجلة الحظ', count: !fallbackSnapshot.freeWheelUsedToday ? 'مجاني' : undefined },
          { id: 'trivia' as const, label: 'تحدي الذكاء' },
          { id: 'dice' as const, label: 'نرد الملوك' },
        ].map((tab) => {
          const active = lobbyTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setLobbyTab(tab.id)}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[var(--nox-surface)] text-[#E1306C] shadow-sm border border-[var(--nox-border)]'
                  : 'text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count && (
                <span className="text-[11px] font-mono-num text-[var(--nox-muted)]">
                  · {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {lobbyTab === 'wheel' || lobbyTab === 'trivia' || lobbyTab === 'dice' ? (
        <NoxArcadeGames
          activeGame={lobbyTab}
          session={session}
          walletBalanceNxc={displayedBalanceNxc}
          rewardsSnapshot={fallbackSnapshot}
          onRewardApplied={(outcome) => onRewardApplied?.(outcome)}
        />
      ) : (
        <>
          {isRegisteredMinor && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/40 p-4 flex items-center gap-3 text-xs text-amber-800 dark:text-amber-200">
              <ShieldCheck className="w-5 h-5 text-amber-500 shrink-0" />
              <span>
                حماية العمر: غرف لعبة دوران الزجاجة (18+) غير متاحة للحسابات دون 18 عاماً بناءً على تاريخ ميلادك المسجل.
              </span>
            </div>
          )}

          {!isRegisteredMinor && !ageConfirmed18 && (
            <div className="rounded-2xl bg-[var(--nox-surface)] border border-[var(--nox-border)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-[var(--nox-text)]">
                <ShieldCheck className="w-5 h-5 text-[#E1306C] shrink-0" />
                <span>
                  غرف دوران الزجاجة مخصصة للبالغين 18+ فقط مع احترام كامل للخصوصية.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAgeConfirmed18(true)}
                className="px-4 py-2 rounded-xl bg-nox-gradient text-white font-bold text-xs cursor-pointer whitespace-nowrap"
              >
                أؤكد أن عمري 18+
              </button>
            </div>
          )}

          {/* SEARCH & INVITE BAR */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[var(--nox-muted)] absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="ابحث باسم الغرفة أو المضيف..."
                className="w-full h-11 ps-10 pe-3 rounded-xl bg-[var(--nox-surface)] border border-[var(--nox-border)] text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none focus:border-[#E1306C]"
              />
            </div>

            <div className="relative min-w-[180px]">
              <Lock className="w-4 h-4 text-[var(--nox-muted)] absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value)}
                placeholder="رمز الدعوة (اختياري)"
                className="w-full h-11 ps-10 pe-3 rounded-xl bg-[var(--nox-surface)] border border-[var(--nox-border)] text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none focus:border-[#E1306C] font-mono-num"
              />
            </div>
          </div>

          {/* UNIFIED MODERN ROOMS GRID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredRooms.map((r) => {
              const isFull = r.playerCount >= r.maxPlayers;
              const restrictedByAge = isRegisteredMinor;
              const activeMembers = r.players || [];
              const hasMusic = Boolean(r.musicState?.queue?.[r.musicState.trackIndex]);
              const isWood = !r.backgroundUrl && (!r.backgroundPreset || r.backgroundPreset === 'classic_wood' || r.backgroundPreset === 'party_carnival');

              return (
                <div
                  key={r.id}
                  className="rounded-2xl bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-[#E1306C]/60 overflow-hidden transition-all duration-200 flex flex-col justify-between shadow-sm"
                >
                  {/* Visual Room Preview Strip */}
                  <div
                    className="h-24 w-full relative overflow-hidden"
                    style={getNoxBackgroundStyle(isWood ? 'classic_wood' : r.backgroundPreset, r.backgroundUrl)}
                  >
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                    <div className="absolute bottom-2.5 inset-x-4 flex items-end justify-between gap-2 text-white">
                      <h3 className="font-display font-bold text-base truncate drop-shadow">
                        {r.title}
                      </h3>
                      <span className="text-xs font-mono-num font-bold shrink-0 drop-shadow">
                        {r.playerCount}/{r.maxPlayers}
                      </span>
                    </div>
                  </div>

                  {/* Clean Metadata & Action Footer */}
                  <div className="p-4 flex flex-col justify-between gap-3.5 flex-1">
                    <div className="space-y-1.5">
                      <div className="text-xs text-[var(--nox-muted)] flex items-center flex-wrap gap-1.5">
                        <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span className="text-[var(--nox-text)] font-semibold">{r.hostName}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {r.visibility === 'invite' ? 'بالدعوة' : r.visibility === 'private' ? 'خاصة' : 'عامة'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{gameLabel().replace(' 🍾', '')}</span>
                      </div>

                      {hasMusic && (
                        <div className="text-[11px] text-[#E1306C] font-medium truncate">
                          ♪ {r.musicState?.queue?.[r.musicState.trackIndex]?.title || 'موسيقى الغرفة'}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[var(--nox-border)] flex items-center justify-between gap-3">
                      <div className="flex items-center -space-x-2 rtl:space-x-reverse min-w-0">
                        {activeMembers.slice(0, 5).map((p) => (
                          <img
                            key={p.uid}
                            src={p.avatarUrl || NOX_ASSETS.emblem}
                            alt={p.displayName}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.src = NOX_ASSETS.emblem;
                            }}
                            className="w-8 h-8 rounded-full object-cover border-2 border-[var(--nox-surface)] shadow-sm"
                            title={p.displayName}
                          />
                        ))}
                        {r.maxPlayers > r.playerCount && (
                          <div
                            className="w-8 h-8 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] flex items-center justify-center text-[10px] font-mono-num font-bold text-[var(--nox-muted)]"
                            title={`${r.maxPlayers - r.playerCount} مقاعد شاغرة`}
                          >
                            +{r.maxPlayers - r.playerCount}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isFull || restrictedByAge}
                        onClick={() => joinRoom(r)}
                        className="min-h-[40px] px-4 rounded-xl bg-nox-gradient hover:opacity-95 text-xs font-bold text-white disabled:opacity-45 cursor-pointer shrink-0 transition-opacity whitespace-nowrap"
                      >
                        {restrictedByAge ? 'مقيد 18+' : isFull ? 'ممتلئة' : 'دخول الغرفة'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ADMIN-ONLY CREATE ROOM MODAL */}
      {session.isAdmin && createOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateRoom} className="w-full max-w-md rounded-3xl bg-[var(--nox-surface)] border border-[var(--nox-border)] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-bold text-base text-[var(--nox-text)]">افتتاح غرفة دوران الزجاجة</h4>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-xl bg-[var(--nox-surface-elevated)] text-[var(--nox-muted)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              required
              placeholder="اسم الغرفة..."
              className="w-full h-11 px-3 rounded-xl bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] text-xs text-[var(--nox-text)] outline-none focus:border-[#E1306C]"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={newVisibility}
                onChange={(e) => setNewVisibility(e.target.value as NoxKissRoom['visibility'])}
                className="h-11 px-2.5 rounded-xl bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] text-xs text-[var(--nox-text)]"
              >
                <option value="public">عامة</option>
                <option value="private">خاصة</option>
                <option value="invite">بالدعوة</option>
              </select>
              <select
                value={newPreset}
                onChange={(e) => setNewPreset(e.target.value)}
                className="h-11 px-2.5 rounded-xl bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] text-xs text-[var(--nox-text)]"
              >
                {BACKGROUND_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="w-full min-h-[44px] rounded-xl bg-nox-gradient text-white text-xs font-bold cursor-pointer">
              إنشاء الغرفة
            </button>
          </form>
        </div>
      )}

      {/* ADULT AGE GATE MODAL BEFORE JOINING BOTTLE_SPIN */}
      {pendingJoinRoomId && !isRegisteredMinor && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="rounded-3xl bg-[var(--nox-surface)] border border-[var(--nox-border)] max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-[#E1306C] font-bold text-base">
              <ShieldCheck className="w-5 h-5" />
              <span>التحقق العمري (18+) قبل الدخول</span>
            </div>
            <p className="text-xs text-[var(--nox-muted)] leading-relaxed">
              غرف لعبة دوران الزجاجة (NOX KISS) تتضمن تفاعلاً اجتماعياً وكاميرا حية بموافقة الطرفين وهي مخصصة للبالغين 18 عاماً فأكثر فقط.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingJoinRoomId(null)}
                className="px-4 py-2 rounded-xl bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] text-xs text-[var(--nox-text)] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingJoinRoomId;
                  setAgeConfirmed18(true);
                  setPendingJoinRoomId(null);
                  performJoinRoom(id);
                }}
                className="px-4 py-2 rounded-xl bg-nox-gradient text-white font-bold text-xs cursor-pointer"
              >
                أؤكد أن عمري 18+ وأوافق على الدخول
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
