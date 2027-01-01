import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FC, type FormEvent } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  Crown,
  Flag,
  Gift,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  ListMusic,
  Lock,
  Mail,
  Maximize2,
  Menu,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Moon,
  MoreHorizontal,
  Music,
  Pause,
  Pin,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCw,
  Search,
  Send,
  Shield,
  Shuffle,
  SkipBack,
  SkipForward,
  Smile,
  Sparkles,
  Star,
  Swords,
  Trash2,
  Trophy,
  User,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type KissFrameStyle,
  type NoxGiftItem,
  type NoxKissPlayer,
  type NoxKissRoom,
  type NoxKissWhisperMessage,
  type NoxRoomMusicTrack,
  type NoxSessionUser,
  type NoxUserPublic,
} from '../../types/nox';
import { submitReport } from '../../services/noxData';
import { ChatModule } from '../ChatModule';
import { NoxPlayerCard } from './NoxPlayerCard';
import { NoxGiftModal } from './NoxGiftModal';
import { NoxCharacterStudioModal } from './NoxCharacterStudioModal';
import { NoxPkBattleArena, NoxPkSetupModal } from './NoxPkBattleWidget';
import {
  AvatarWithFrame,
  BACKGROUND_PRESETS,
  NoxCrystalBottle,
  NoxGiftStageOverlay,
  NoxLevelBadge,
  NoxLevelVerificationBadge,
  NoxPlayfulBackdrop,
  getNoxBackgroundStyle,
  type NoxGiftBurstEvent,
} from './noxVisuals';
import {
  playBottleSpinSound,
  playBottleStopSound,
  playPassSound,
  playPkStartSound,
  playPkVictorySound,
  playVirtualKissSound,
} from '../../lib/noxSound';

interface NoxRoomStageProps {
  session: NoxSessionUser;
  usersDirectory?: NoxUserPublic[];
  room: NoxKissRoom;
  gifts: NoxGiftItem[];
  walletBalanceNxc: number;
  whispers: NoxKissWhisperMessage[];
  unreadDmCount: number;
  activeGiftBurst: NoxGiftBurstEvent | null;
  liveCardEmote: { userId: string; emote: string; seq: number } | null;
  spinResolvedSignal: { outcome: 'kiss' | 'pass'; actorUid: string; targetUid: string; seq: number } | null;
  localStream: MediaStream | null;
  onRefreshWallet?: () => void;
  onRewardsRefresh?: () => void;
  onLeaveRoom: () => void;
  onRandomHop: () => void;
  onOpenWalletTab: () => void;
  onOpenProfileTab?: () => void;
  onSendAction: (action: string, extra?: Record<string, unknown>) => void;
  onToggleMedia: (nextCam: boolean, nextMic: boolean) => void;
  onClearUnreadDm: () => void;
}

type DockPanel =
  | 'none'
  | 'menu'
  | 'public_chat'
  | 'private_chat'
  | 'music'
  | 'gifts'
  | 'players'
  | 'results'
  | 'settings'
  | 'studio'
  | 'invite'
  | 'pk_setup';

const ROOM_EMOTES = [
  { key: 'wave', icon: '👋', ar: 'تحية' },
  { key: 'dance', icon: '💃', ar: 'رقص' },
  { key: 'wink', icon: '😉', ar: 'غمزة' },
  { key: 'kiss_blow', icon: '💋', ar: 'قبلة' },
  { key: 'cheers', icon: '🥂', ar: 'نخب' },
  { key: 'heart_eyes', icon: '😍', ar: 'إعجاب' },
  { key: 'laugh', icon: '😄', ar: 'ضحك' },
];

// Explicit 12 perimeter slots in a 5x5 octagonal ring surrounding the open 3x3 center wood arena
const PERIMETER_SLOTS: { col: number; row: number }[] = [
  { col: 2, row: 1 },
  { col: 3, row: 1 },
  { col: 4, row: 1 },
  { col: 5, row: 2 },
  { col: 5, row: 3 },
  { col: 5, row: 4 },
  { col: 4, row: 5 },
  { col: 3, row: 5 },
  { col: 2, row: 5 },
  { col: 1, row: 4 },
  { col: 1, row: 3 },
  { col: 1, row: 2 },
];

export const NoxRoomStage: FC<NoxRoomStageProps> = ({
  session,
  usersDirectory = [],
  room,
  gifts,
  walletBalanceNxc,
  whispers: _whispers,
  unreadDmCount,
  activeGiftBurst,
  liveCardEmote,
  spinResolvedSignal,
  localStream,
  onRefreshWallet,
  onRewardsRefresh,
  onLeaveRoom,
  onRandomHop,
  onOpenWalletTab,
  onOpenProfileTab,
  onSendAction,
  onToggleMedia,
  onClearUnreadDm,
}) => {
  const [fullScreen, setFullScreen] = useState(true);
  const [activePanel, setActivePanel] = useState<DockPanel>('none');
  const [privateChatTargetId, setPrivateChatTargetId] = useState<string | null>(null);
  const [chatExpanded, setChatExpanded] = useState(true);
  const [showEmoteBar, setShowEmoteBar] = useState(false);
  const [showQuickChatMenu, setShowQuickChatMenu] = useState(false);
  const [isChatInputFocused, setIsChatInputFocused] = useState(false);
  const [mobileViewportHeight, setMobileViewportHeight] = useState<number | null>(null);
  const baseViewportHeightRef = useRef<number>(typeof window !== 'undefined' ? window.innerHeight : 0);

  const [chatText, setChatText] = useState('');
  const [giftTargetId, setGiftTargetId] = useState<string | null>(null);
  const [selectedMember, setSelectedMember] = useState<NoxKissPlayer | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Spin the Bottle state & celebration
  const [spinCountdownSec, setSpinCountdownSec] = useState(0);
  const [isBottleSpinningAnim, setIsBottleSpinningAnim] = useState(false);
  const [soloAngleDeg, setSoloAngleDeg] = useState<number>(room.targetAngleDeg || 0);
  const [spinHighlightSlot, setSpinHighlightSlot] = useState<number | null>(null);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [kissCelebrationPair, setKissCelebrationPair] = useState<{
    actorUid: string;
    targetUid: string;
  } | null>(null);
  const [outcomeOverlay, setOutcomeOverlay] = useState<{
    outcome: 'kiss' | 'pass';
    actor: NoxKissPlayer;
    target: NoxKissPlayer;
  } | null>(null);
  const lastActivePairPlayersRef = useRef<{ actor: NoxKissPlayer; target: NoxKissPlayer } | null>(null);
  const outcomeTimerRef = useRef<number | null>(null);
  const prevRoundRef = useRef<number>(room.roundNumber);
  const prevPkStatusRef = useRef<string>(room.pkBattle?.status || 'idle');
  const spinSweepTimerRef = useRef<number | null>(null);
  const spinEndTimerRef = useRef<number | null>(null);

  // Live Card Emotes & Speech Bubbles
  const [cardEmotes, setCardEmotes] = useState<Record<string, { emote: string; expiresAt: number }>>({});
  const [speechBubbles, setSpeechBubbles] = useState<Record<string, { text: string; expiresAt: number }>>({});
  const seenMsgIdsRef = useRef<Set<string>>(new Set(room.roomChat.map((m) => m.id)));

  // Music Player & Queue Drawer
  const [musicSearchQ, setMusicSearchQ] = useState('');
  const [musicResults, setMusicResults] = useState<NoxRoomMusicTrack[]>([]);
  const [searchingMusic, setSearchingMusic] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [localMusicMuted, setLocalMusicMuted] = useState(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const synthCtxRef = useRef<AudioContext | null>(null);
  const synthTimerRef = useRef<number | null>(null);

  // Room Settings / Background Drawer
  const [bgPreset, setBgPreset] = useState(room.backgroundPreset || 'classic_wood');
  const [bgCustomUrl, setBgCustomUrl] = useState(room.backgroundUrl || '');
  const [roomTitleEdit, setRoomTitleEdit] = useState(room.title);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const overlayChatEndRef = useRef<HTMLDivElement | null>(null);

  const flashNotice = (msg: string) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(null), 4000);
  };

  const flashError = (msg: string) => {
    setActionError(msg);
    setTimeout(() => setActionError(null), 5000);
  };

  useEffect(() => {
    setBgPreset(room.backgroundPreset || 'classic_wood');
    setBgCustomUrl(room.backgroundUrl || '');
    setRoomTitleEdit(room.title);
  }, [room.id, room.backgroundPreset, room.backgroundUrl, room.title]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateViewport = () => {
      const isMobile = window.innerWidth < 1024;
      if (!isMobile) {
        setMobileViewportHeight(null);
        return;
      }
      const vv = window.visualViewport;
      const currentHeight = Math.round(vv ? vv.height : window.innerHeight);
      if (currentHeight > baseViewportHeightRef.current) {
        baseViewportHeightRef.current = currentHeight;
      }
      setMobileViewportHeight(currentHeight);
    };
    updateViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      vv?.removeEventListener('resize', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  const isMobileKeyboardOpen = Boolean(
    mobileViewportHeight &&
      baseViewportHeightRef.current > 0 &&
      baseViewportHeightRef.current - mobileViewportHeight > 120,
  );
  const isChatTypingCompact =
    mobileViewportHeight !== null && (isChatInputFocused || isMobileKeyboardOpen);

  useEffect(() => {
    if (isChatTypingCompact) {
      const t = window.setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 120);
      return () => window.clearTimeout(t);
    }
  }, [isChatTypingCompact]);

  const startSweepAnimation = (landingSlotIdx: number | null, onFinish?: () => void) => {
    if (spinSweepTimerRef.current) window.clearInterval(spinSweepTimerRef.current);
    if (spinEndTimerRef.current) window.clearTimeout(spinEndTimerRef.current);

    setIsBottleSpinningAnim(true);
    if (!sfxMuted) playBottleSpinSound();

    let step = 0;
    spinSweepTimerRef.current = window.setInterval(() => {
      setSpinHighlightSlot(step % PERIMETER_SLOTS.length);
      step += 1;
    }, 115);

    spinEndTimerRef.current = window.setTimeout(() => {
      if (spinSweepTimerRef.current) {
        window.clearInterval(spinSweepTimerRef.current);
        spinSweepTimerRef.current = null;
      }
      setSpinHighlightSlot(landingSlotIdx);
      setIsBottleSpinningAnim(false);
      if (!sfxMuted) playBottleStopSound();
      onFinish?.();
    }, 1800);
  };

  useEffect(() => {
    return () => {
      if (spinSweepTimerRef.current) window.clearInterval(spinSweepTimerRef.current);
      if (spinEndTimerRef.current) window.clearTimeout(spinEndTimerRef.current);
      if (outcomeTimerRef.current) window.clearTimeout(outcomeTimerRef.current);
    };
  }, []);

  // Sync soloAngleDeg when server updates targetAngleDeg
  useEffect(() => {
    if (typeof room.targetAngleDeg === 'number' && room.targetAngleDeg > 0) {
      setSoloAngleDeg(room.targetAngleDeg);
    }
  }, [room.targetAngleDeg]);

  // Cache active pair player objects so reject overlay can still render both cards after server clears activePair
  useEffect(() => {
    if (!room.activePair) return;
    const actor = room.players.find((p) => p.uid === room.activePair!.actorUid);
    const target = room.players.find((p) => p.uid === room.activePair!.targetUid);
    if (actor && target) {
      lastActivePairPlayersRef.current = { actor, target };
    }
  }, [room.activePair, room.players]);

  // Detect new spin round -> 1.8s bottle spin + spotlight sweep across perimeter seats
  useEffect(() => {
    if (room.roundNumber !== prevRoundRef.current && room.activePair) {
      prevRoundRef.current = room.roundNumber;
      setKissCelebrationPair(null);
      setOutcomeOverlay(null);
      if (outcomeTimerRef.current) window.clearTimeout(outcomeTimerRef.current);
      const targetIdx = room.players.slice(0, 12).findIndex((p) => p.uid === room.activePair?.targetUid);
      startSweepAnimation(targetIdx >= 0 ? targetIdx : null);
    }
  }, [room.roundNumber, room.activePair, room.players, sfxMuted]);

  // Trigger kiss imprint or broken-heart + X overlay on WS spin_resolved signal
  useEffect(() => {
    if (!spinResolvedSignal) return;
    const actor =
      room.players.find((p) => p.uid === spinResolvedSignal.actorUid) ||
      lastActivePairPlayersRef.current?.actor ||
      null;
    const target =
      room.players.find((p) => p.uid === spinResolvedSignal.targetUid) ||
      lastActivePairPlayersRef.current?.target ||
      null;

    if (outcomeTimerRef.current) window.clearTimeout(outcomeTimerRef.current);

    if (spinResolvedSignal.outcome === 'kiss') {
      if (!sfxMuted) playVirtualKissSound();
      setKissCelebrationPair({
        actorUid: spinResolvedSignal.actorUid,
        targetUid: spinResolvedSignal.targetUid,
      });
      if (actor && target) {
        setOutcomeOverlay({ outcome: 'kiss', actor, target });
      }
      outcomeTimerRef.current = window.setTimeout(() => {
        setKissCelebrationPair(null);
        setOutcomeOverlay(null);
      }, 3600);
    } else {
      if (!sfxMuted) playPassSound();
      if (actor && target) {
        setOutcomeOverlay({ outcome: 'pass', actor, target });
      }
      outcomeTimerRef.current = window.setTimeout(() => {
        setOutcomeOverlay(null);
      }, 2800);
    }
  }, [spinResolvedSignal?.seq]);

  // Play PK Start / PK Victory audio on authoritative status transitions
  useEffect(() => {
    const nextStatus = room.pkBattle?.status || 'idle';
    const prevStatus = prevPkStatusRef.current;
    if (nextStatus !== prevStatus) {
      prevPkStatusRef.current = nextStatus;
      if (nextStatus === 'active' && !sfxMuted) {
        playPkStartSound();
      } else if (prevStatus === 'active' && nextStatus === 'resolved' && !sfxMuted) {
        playPkVictorySound();
      }
    }
  }, [room.pkBattle?.status, sfxMuted]);

  // Apply live card emotes received over WS
  useEffect(() => {
    if (!liveCardEmote) return;
    setCardEmotes((prev) => ({
      ...prev,
      [liveCardEmote.userId]: { emote: liveCardEmote.emote, expiresAt: Date.now() + 5000 },
    }));
  }, [liveCardEmote?.seq]);

  // Smooth countdown timer for active bottle spin decision
  useEffect(() => {
    const computeRemaining = () => {
      if (room.roundExpiresAt && room.activePair && !room.activePair.kissSent) {
        const ms = new Date(room.roundExpiresAt).getTime() - Date.now();
        setSpinCountdownSec(Math.max(0, Math.ceil(ms / 1000)));
      } else {
        setSpinCountdownSec(0);
      }
    };
    computeRemaining();
    const iv = setInterval(computeRemaining, 300);
    return () => clearInterval(iv);
  }, [room.roundExpiresAt, room.activePair?.kissSent]);

  // Populate speech bubbles above player cards for incoming chat messages
  useEffect(() => {
    const now = Date.now();
    const updates: Record<string, { text: string; expiresAt: number }> = {};
    for (const m of room.roomChat) {
      if (seenMsgIdsRef.current.has(m.id)) continue;
      seenMsgIdsRef.current.add(m.id);
      if (m.msgType === 'system') continue;
      const ageMs = now - new Date(m.createdAt).getTime();
      if (ageMs < 18_000) {
        updates[m.uid] = { text: m.text, expiresAt: now + 7500 };
      }
    }
    if (Object.keys(updates).length > 0) {
      setSpeechBubbles((prev) => ({ ...prev, ...updates }));
    }
  }, [room.roomChat]);

  // Cleanup expired bubbles & card emotes
  useEffect(() => {
    const iv = setInterval(() => {
      const now = Date.now();
      setSpeechBubbles((prev) => {
        const next: typeof prev = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v.expiresAt > now) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
      setCardEmotes((prev) => {
        const next: typeof prev = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v.expiresAt > now) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (activePanel === 'public_chat') {
      overlayChatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else if (chatExpanded) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [room.roomChat.length, chatExpanded, activePanel]);

  // Synced Music Playback (HTMLAudio for iTunes previews + Ambient Synth for curated tracks)
  const queue = room.musicState.queue && room.musicState.queue.length > 0 ? room.musicState.queue : [];
  const currentTrack = queue[room.musicState.trackIndex % Math.max(1, queue.length)] || null;
  const roomVolume = typeof room.musicState.volume === 'number' ? room.musicState.volume : 75;
  const effectiveVolume = localMusicMuted ? 0 : roomVolume / 100;

  useEffect(() => {
    if (synthTimerRef.current) {
      window.clearInterval(synthTimerRef.current);
      synthTimerRef.current = null;
    }

    const el = audioElRef.current;
    if (!room.musicState.isPlaying || !currentTrack) {
      if (el) el.pause();
      return;
    }

    if (currentTrack.sourceType === 'itunes_preview' && el) {
      if (el.src !== currentTrack.mediaRef) {
        el.src = currentTrack.mediaRef;
        el.currentTime = Math.min(28, Math.max(0, (room.musicState.positionSec || 0) % 30));
      }
      el.volume = effectiveVolume;
      el.muted = localMusicMuted;
      el.play().catch(() => {});
      return;
    }

    if (el) el.pause();
    if (currentTrack.sourceType === 'synth') {
      const notes = currentTrack.mediaRef
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n > 50);
      const scale = notes.length > 0 ? notes : [261.63, 329.63, 392.0, 493.88];
      let step = 0;

      const playNote = () => {
        if (localMusicMuted || effectiveVolume <= 0) return;
        try {
          const AudioCtor =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtor) return;
          if (!synthCtxRef.current) synthCtxRef.current = new AudioCtor();
          const ctx = synthCtxRef.current;
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(scale[step % scale.length], ctx.currentTime);
          gain.gain.setValueAtTime(0.001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.035 * effectiveVolume, ctx.currentTime + 0.08);
          gain.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + 0.85);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.9);
          step += 1;
        } catch {
          // Ignore autoplay policy restriction before gesture
        }
      };

      playNote();
      synthTimerRef.current = window.setInterval(playNote, 900);
    }

    return () => {
      if (synthTimerRef.current) {
        window.clearInterval(synthTimerRef.current);
        synthTimerRef.current = null;
      }
    };
  }, [
    room.musicState.isPlaying,
    room.musicState.trackIndex,
    currentTrack?.id,
    currentTrack?.mediaRef,
    currentTrack?.sourceType,
    effectiveVolume,
    localMusicMuted,
  ]);

  useEffect(() => {
    return () => {
      if (synthTimerRef.current) window.clearInterval(synthTimerRef.current);
      if (synthCtxRef.current) synthCtxRef.current.close().catch(() => {});
    };
  }, []);

  const myPlayer = room.players.find((p) => p.uid === session.uid) || null;
  const isHostOrAdmin = room.hostUid === session.uid || session.isAdmin;
  const canModerate = isHostOrAdmin || Boolean(myPlayer?.isModerator);
  const canControlMusic =
    room.musicState.controlPermission !== 'host_only' || canModerate;

  const tableMembers = useMemo(() => room.players.slice(0, 12), [room.players]);
  const activeTurnPlayer = useMemo(
    () => tableMembers.find((m) => m.uid === room.activeTurnUid) || tableMembers[0] || null,
    [tableMembers, room.activeTurnUid],
  );
  const canSpinNow =
    tableMembers.length < 2 ||
    !activeTurnPlayer ||
    activeTurnPlayer.uid === session.uid ||
    isHostOrAdmin;

  const actorMember = room.activePair
    ? tableMembers.find((m) => m.uid === room.activePair!.actorUid) || null
    : null;
  const targetMember = room.activePair
    ? tableMembers.find((m) => m.uid === room.activePair!.targetUid) || null
    : null;

  const isPairParticipant = Boolean(
    room.activePair &&
      (room.activePair.actorUid === session.uid || room.activePair.targetUid === session.uid),
  );
  const amIActor = room.activePair?.actorUid === session.uid;
  const myKissAgreed = Boolean(
    room.activePair &&
      ((amIActor && room.activePair.actorKissAgreed) ||
        (!amIActor && isPairParticipant && room.activePair.targetKissAgreed)),
  );
  const duelActorMember = actorMember || outcomeOverlay?.actor || null;
  const duelTargetMember = targetMember || outcomeOverlay?.target || null;
  const duelIsKiss = Boolean(room.activePair?.kissSent || outcomeOverlay?.outcome === 'kiss');
  const duelIsReject = Boolean(!room.activePair && outcomeOverlay?.outcome === 'pass');
  const showCenterDuelCards = Boolean(
    !isBottleSpinningAnim && duelActorMember && duelTargetMember && (room.activePair || outcomeOverlay),
  );

  const displayBottleAngleDeg =
    room.targetAngleDeg && room.targetAngleDeg > soloAngleDeg ? room.targetAngleDeg : soloAngleDeg;

  const handleSpinBottleClick = () => {
    if (isBottleSpinningAnim) return;
    if (tableMembers.length >= 2) {
      if (!canSpinNow && activeTurnPlayer) {
        flashError(`الدور الآن على ${activeTurnPlayer.displayName} لإدارة الزجاجة.`);
        return;
      }
      onSendAction('spin_bottle');
      return;
    }
    // Solo visual spin preview so user can always see & test the bottle spinning and selecting seats (RTL grid)
    const targetSlotIdx = Math.floor(Math.random() * PERIMETER_SLOTS.length);
    const pos = PERIMETER_SLOTS[targetSlotIdx];
    const rawDeg = Math.round((Math.atan2(3 - pos.col, 3 - pos.row) * 180) / Math.PI);
    const normDeg = ((rawDeg % 360) + 360) % 360;
    const nextAngle = Math.ceil((displayBottleAngleDeg + 1) / 360) * 360 + 1440 + normDeg;
    setSoloAngleDeg(nextAngle);
    startSweepAnimation(targetSlotIdx, () => {
      flashNotice(`🍾 توقفت الزجاجة عند المقعد #${targetSlotIdx + 1} · ادعُ لاعباً آخر أو افتح نافذة ثانية للعب الثنائي الحي!`);
    });
  };

  const pinnedMessage = room.pinnedMessageId
    ? room.roomChat.find((m) => m.id === room.pinnedMessageId) || null
    : null;

  const handleSendEmote = (emoteKey: string) => {
    setShowEmoteBar(false);
    setCardEmotes((prev) => ({
      ...prev,
      [session.uid]: { emote: emoteKey, expiresAt: Date.now() + 5000 },
    }));
    onSendAction('card_emote', { emote: emoteKey });
  };

  const handleSendMessage = (e: FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendAction('room_chat', { text: chatText.trim() });
    setChatText('');
  };

  const handleMusicSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (musicSearchQ.trim().length < 2) return;
    setSearchingMusic(true);
    try {
      const res = await fetch(`/api/v1/nox/music/search?q=${encodeURIComponent(musicSearchQ.trim())}`);
      const data = await res.json();
      setMusicResults(data.tracks || []);
    } catch {
      flashError('تعذر البحث عن الأغاني حالياً.');
    } finally {
      setSearchingMusic(false);
    }
  };

  const handleUploadBgFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_800_000) {
      flashError('الحد الأقصى لحجم صورة الخلفية 1.8 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setBgCustomUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleReportMember = async (targetUid: string) => {
    if (!reportReason.trim()) return;
    try {
      if (session.authMode === 'firebase') {
        await submitReport(
          session.uid,
          'game',
          targetUid,
          `[NOX KISS Room: ${room.title}] ${reportReason.trim()}`,
        );
      }
      setReportReason('');
      flashNotice('تم إرسال البلاغ لإدارة NOX للمراجعة.');
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'تعذر إرسال البلاغ.');
    }
  };

  const handleCopyInvite = () => {
    const inviteMsg = room.inviteCode
      ? `انضم إلى غرفتي "${room.title}" في NOX KISS برمز الدعوة: ${room.inviteCode}`
      : `انضم إلى غرفتي "${room.title}" في NOX ⚡ KISS (${window.location.origin}/kiss)`;
    navigator.clipboard?.writeText(inviteMsg).catch(() => {});
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2000);
  };

  const renderChatGameActionStrip = (prominent = false) => {
    const pairActor = room.activePair
      ? actorMember || room.players.find((p) => p.uid === room.activePair!.actorUid) || null
      : null;
    const pairTarget = room.activePair
      ? targetMember || room.players.find((p) => p.uid === room.activePair!.targetUid) || null
      : null;
    const actorDisplay = pairActor
      ? pairActor.hiddenIdentity && pairActor.uid !== session.uid && !pairActor.revealedToPair
        ? `مقنع #${pairActor.seat}`
        : pairActor.displayName
      : 'لاعب';
    const targetDisplay = pairTarget
      ? pairTarget.hiddenIdentity && pairTarget.uid !== session.uid && !pairTarget.revealedToPair
        ? `مقنع #${pairTarget.seat}`
        : pairTarget.displayName
      : 'لاعب';

    if (room.activePair && !isBottleSpinningAnim) {
      if (room.activePair.kissSent) {
        return (
          <div
            className={`px-3 ${
              prominent ? 'py-2.5 sm:px-4' : 'py-2'
            } bg-gradient-to-r from-rose-500/30 via-purple-600/30 to-amber-500/25 border-b border-rose-400/45 flex items-center justify-between gap-2 text-xs`}
          >
            <span className="font-extrabold text-amber-200 truncate">
              💋 تمت القبلة بموافقة الطرفين! ({actorDisplay} ⇄ {targetDisplay})
            </span>
            <button
              type="button"
              onClick={() => onSendAction('end_round')}
              className="px-3 py-1.5 rounded-xl nox-gold-cta text-[11px] font-extrabold cursor-pointer shrink-0 shadow"
            >
              جولة جديدة 🍾
            </button>
          </div>
        );
      }

      if (isPairParticipant) {
        return (
          <div
            className={`px-3 ${
              prominent ? 'py-3 sm:px-5 shadow-[0_6px_28px_rgba(225,48,108,0.45)] ring-1 ring-inset ring-amber-300/60' : 'py-2'
            } bg-gradient-to-r from-[#E1306C]/40 via-[#833AB4]/40 to-[#FCAF45]/30 border-b-2 border-[#E1306C]/70 flex flex-wrap items-center justify-between gap-2.5 text-xs`}
          >
            <div className="min-w-0 flex items-center gap-2">
              <span
                className={`${
                  prominent ? 'w-9 h-9' : 'w-6 h-6'
                } rounded-full bg-rose-500/30 border border-rose-300/70 flex items-center justify-center shrink-0 ${
                  myKissAgreed ? '' : 'animate-pulse'
                }`}
              >
                <Heart className={`${prominent ? 'w-4 h-4' : 'w-3.5 h-3.5'} text-rose-200 fill-rose-400`} />
              </span>
              <div className="min-w-0 flex flex-col">
                <div className="flex items-center gap-2">
                  <span className={`font-black text-white truncate ${prominent ? 'text-xs sm:text-sm' : 'text-xs'}`}>
                    {myKissAgreed
                      ? `بانتظار موافقة ${amIActor ? targetDisplay : actorDisplay}...`
                      : `الزجاجة اختارتك! ${actorDisplay} ⇄ ${targetDisplay}`}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full bg-black/55 border border-amber-300/50 font-mono-num text-[10px] text-amber-300 font-black shrink-0 inline-flex items-center gap-1">
                    <Clock className="w-2.5 h-2.5" />
                    {spinCountdownSec}s
                  </span>
                </div>
                {prominent && (
                  <span className="text-[11px] text-amber-100/90 font-semibold truncate">
                    {myKissAgreed
                      ? 'تم تسجيل موافقتك — يمكنك متابعة الدردشة بأمان أثناء الانتظار'
                      : 'اختر القبول أو الرفض مباشرة من هنا دون مغادرة الدردشة'}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                disabled={myKissAgreed}
                onClick={() => onSendAction('virtual_kiss')}
                className={`${
                  prominent ? 'flex-1 sm:flex-none min-h-[38px] px-4 text-xs' : 'min-h-[34px] px-3 text-[11px]'
                } rounded-xl bg-gradient-to-r from-rose-500 to-purple-600 hover:brightness-110 font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-lg disabled:opacity-60`}
              >
                <Heart className="w-3.5 h-3.5 fill-white" />
                <span>{myKissAgreed ? 'موافق ✓' : 'قبول القبلة'}</span>
              </button>
              <button
                type="button"
                onClick={() => onSendAction('pass_turn')}
                className={`${
                  prominent ? 'flex-1 sm:flex-none min-h-[38px] px-4 text-xs' : 'min-h-[34px] px-3 text-[11px]'
                } rounded-xl bg-black/70 hover:bg-black/90 border border-white/30 font-bold text-slate-100 cursor-pointer`}
              >
                رفض / تمرير
              </button>
            </div>
          </div>
        );
      }

      return (
        <div
          className={`px-3 ${
            prominent ? 'py-2.5 sm:px-4' : 'py-1.5'
          } bg-black/45 border-b border-white/15 flex items-center justify-between gap-2 text-[11px]`}
        >
          <span className="text-amber-200 font-bold truncate">
            🍾 {actorDisplay} ⇄ {targetDisplay} يتخذان قرار القبول أو الرفض الآن
          </span>
          <span className="font-mono-num text-amber-300 font-extrabold shrink-0 inline-flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {spinCountdownSec}s
          </span>
        </div>
      );
    }

    if (isBottleSpinningAnim) {
      return (
        <div
          className={`px-3 ${
            prominent ? 'py-2.5 sm:px-4' : 'py-1.5'
          } bg-purple-950/55 border-b border-amber-400/35 flex items-center gap-2 text-[11px] font-bold text-amber-200`}
        >
          <RotateCw className="w-3.5 h-3.5 animate-spin text-amber-300 shrink-0" />
          <span className="truncate">الزجاجة تدور الآن لاختيار الطرف المقابل...</span>
        </div>
      );
    }

    if (canSpinNow) {
      return (
        <div
          className={`px-3 ${
            prominent ? 'py-2.5 sm:px-4' : 'py-2'
          } bg-gradient-to-r from-amber-500/25 via-[#E1306C]/20 to-purple-600/25 border-b border-amber-400/45 flex items-center justify-between gap-2 text-xs`}
        >
          <div className="min-w-0 flex items-center gap-1.5">
            <RotateCw className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="font-extrabold text-amber-200 truncate">
              🎯 دورك الآن لإدارة الزجاجة!
            </span>
          </div>
          <button
            type="button"
            onClick={handleSpinBottleClick}
            className="min-h-[34px] px-3 rounded-xl nox-gold-cta text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0 shadow"
          >
            <RotateCw className="w-3 h-3" />
            <span>أدر الزجاجة</span>
          </button>
        </div>
      );
    }

    return activeTurnPlayer ? (
      <div
        className={`px-3 ${
          prominent ? 'py-2 sm:px-4' : 'py-1.5'
        } bg-black/35 border-b border-white/10 flex items-center justify-between gap-2 text-[11px]`}
      >
        <span className="text-slate-200 font-semibold truncate">
          🎯 الدور الآن على: <strong className="text-amber-200">{activeTurnPlayer.displayName}</strong>
        </span>
      </div>
    ) : null;
  };

  const renderCardSlot = (member: NoxKissPlayer, compact = false) => {
    const isSelf = member.uid === session.uid;
    const isSpinner = Boolean(room.activePair && room.activePair.actorUid === member.uid);
    const isTarget = Boolean(room.activePair && room.activePair.targetUid === member.uid);
    const isTurnOwner = Boolean(!room.activePair && activeTurnPlayer && activeTurnPlayer.uid === member.uid);
    const isKissCelebration =
      Boolean(kissCelebrationPair) &&
      (member.uid === kissCelebrationPair?.actorUid || member.uid === kissCelebrationPair?.targetUid);
    const activePk = room.pkBattle && room.pkBattle.status !== 'idle' ? room.pkBattle : null;
    const pkSide = activePk
      ? member.uid === activePk.redUid
        ? 'red'
        : member.uid === activePk.blueUid
        ? 'blue'
        : null
      : null;
    const pkScore =
      pkSide === 'red' ? activePk?.redScore : pkSide === 'blue' ? activePk?.blueScore : undefined;

    return (
      <NoxPlayerCard
        member={member}
        isSelf={isSelf}
        isHost={room.hostUid === member.uid}
        isTurnOwner={isTurnOwner}
        isSpinner={isSpinner}
        isTarget={isTarget}
        isKissCelebration={isKissCelebration}
        pkSide={pkSide}
        pkScore={pkScore}
        speechBubble={speechBubbles[member.uid]?.text || null}
        liveEmote={cardEmotes[member.uid]?.emote || null}
        localStream={localStream}
        compact={compact}
        onSelect={() => setSelectedMember(member)}
        onQuickGift={() => {
          setGiftTargetId(member.uid);
          setActivePanel('gifts');
        }}
        onQuickPrivateChat={() => {
          setPrivateChatTargetId(member.uid);
          onClearUnreadDm();
          setActivePanel('private_chat');
        }}
      />
    );
  };

  const isWoodTheme =
    !room.backgroundUrl &&
    (!room.backgroundPreset ||
      room.backgroundPreset === 'classic_wood' ||
      room.backgroundPreset === 'party_carnival');
  const resolvedStagePreset = isWoodTheme ? 'classic_wood' : room.backgroundPreset;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#C7955D] w-screen h-[100dvh] max-h-[100dvh] overflow-hidden select-none"
      style={mobileViewportHeight ? { height: `${mobileViewportHeight}px`, maxHeight: `${mobileViewportHeight}px` } : undefined}
    >
      <div className="relative w-full h-full flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
        <audio ref={audioElRef} className="hidden" />
        <NoxGiftStageOverlay event={activeGiftBurst} />

        {/* ================= LEFT / TOP ZONE: OAK WOOD GAME TABLE ================= */}
        <div
          className={`relative lg:h-full lg:col-span-7 xl:col-span-7 2xl:col-span-8 flex flex-col overflow-hidden shrink-0 transition-[height] duration-200 ease-out ${
            isChatTypingCompact ? 'h-[24%] min-h-[120px]' : 'h-[61dvh] sm:h-[62dvh]'
          }`}
          style={getNoxBackgroundStyle(resolvedStagePreset, room.backgroundUrl)}
        >
          {!isWoodTheme && <NoxPlayfulBackdrop preset={room.backgroundPreset} />}

          {/* Floating Translucent Top HUD Bar (Directly Over the Oak Wood) */}
          <div className="relative z-20 px-2 sm:px-3.5 pt-1.5 pb-1 shrink-0 flex items-center justify-between gap-2" dir="ltr">
            {/* Left cluster: Menu, Refresh/Hop, Coin Pill */}
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setActivePanel(activePanel === 'menu' ? 'none' : 'menu')}
                title="القائمة والأدوات"
                className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#5A452A]/70 hover:bg-[#5A452A]/90 border border-amber-100/25 flex items-center justify-center text-[#F2CA4E] cursor-pointer shadow-sm transition-colors shrink-0"
              >
                <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
                {unreadDmCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-rose-500 border-2 border-white" />
                )}
              </button>

              <button
                type="button"
                onClick={onRandomHop}
                title="الانتقال لغرفة عشوائية"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#5A452A]/70 hover:bg-[#5A452A]/90 border border-amber-100/25 flex items-center justify-center text-[#F2CA4E] cursor-pointer shadow-sm transition-colors shrink-0"
              >
                <RefreshCw className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
              </button>

              <button
                type="button"
                onClick={onOpenWalletTab}
                title="رصيد نوكس NXC"
                className="h-9 sm:h-10 ps-1.5 pe-1 rounded-full bg-[#5A452A]/72 hover:bg-[#5A452A]/90 border border-amber-100/25 inline-flex items-center gap-2 cursor-pointer shadow-sm transition-colors shrink-0"
              >
                <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-gradient-to-br from-[#FFE26A] to-[#D99B16] border border-amber-100/70 flex items-center justify-center text-amber-950 shadow-inner">
                  <Coins className="w-3.5 h-3.5" />
                </span>
                <span className="text-xs sm:text-sm font-black font-mono-num text-white drop-shadow-sm">
                  {walletBalanceNxc.toLocaleString()}
                </span>
                <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#16C45E] hover:bg-[#19DC6A] flex items-center justify-center text-white shadow-sm">
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                </span>
              </button>
            </div>

            {/* Right cluster: Music Note, Star/Rank, Mask, Exit */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActivePanel('music')}
                title="الموسيقى"
                className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#5A452A]/55 hover:bg-[#5A452A]/85 border border-amber-100/20 flex items-center justify-center text-[#FCD34D] cursor-pointer transition-colors shrink-0"
              >
                <Music className={`w-4 h-4 sm:w-5 sm:h-5 ${room.musicState.isPlaying ? 'animate-pulse text-amber-200' : ''}`} />
                {queue.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#16C45E] text-white text-[9px] font-black font-mono-num flex items-center justify-center border border-white/80">
                    {queue.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextVal = !myPlayer?.hiddenIdentity;
                  onSendAction('toggle_hidden_identity', { hiddenIdentity: nextVal });
                  flashNotice(nextVal ? '🎭 تم تفعيل قناع السرية' : '🎭 تم إظهار هويتك للغرفة');
                }}
                title={myPlayer?.hiddenIdentity ? 'إيقاف قناع السرية' : 'تفعيل قناع السرية'}
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full border flex items-center justify-center cursor-pointer transition-colors shrink-0 text-sm ${
                  myPlayer?.hiddenIdentity
                    ? 'bg-[#6441A5] border-amber-300 text-amber-200 shadow-md'
                    : 'bg-[#5A452A]/55 hover:bg-[#5A452A]/85 border-amber-100/20 text-white'
                }`}
              >
                <span aria-hidden="true">🎭</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel(activePanel === 'results' ? 'none' : 'results')}
                title="لوحة الصدارة والنتائج"
                className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#7A5428]/70 hover:bg-[#7A542A]/90 border border-amber-200/35 flex items-center justify-center text-[#FBBF24] cursor-pointer shadow-sm transition-colors shrink-0"
              >
                <Star className="w-4 h-4 sm:w-5 sm:h-5 fill-[#F59E0B] text-[#FEF08A]" />
                <span className="absolute inset-0 flex items-center justify-center text-[8px] font-black text-amber-950 font-mono-num pt-0.5">
                  {room.roundNumber}
                </span>
              </button>

              <button
                type="button"
                onClick={onLeaveRoom}
                title="خروج من الغرفة"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-rose-600/80 hover:bg-rose-600 border border-white/30 flex items-center justify-center text-white cursor-pointer shadow-sm transition-colors shrink-0"
              >
                <Power className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Inline Action Error / Notice Toast */}
          {(actionError || actionNotice) && (
            <div className="relative z-30 px-3 pt-0.5 shrink-0">
              {actionError && (
                <div className="rounded-xl bg-rose-900/90 border border-rose-300/60 px-3 py-1.5 text-[11px] font-bold text-white flex items-center justify-between shadow-lg">
                  <span>{actionError}</span>
                  <button type="button" onClick={() => setActionError(null)} className="cursor-pointer underline ms-2">
                    إغلاق
                  </button>
                </div>
              )}
              {actionNotice && (
                <div className="rounded-xl bg-[#1A3C27]/92 border border-emerald-300/60 px-3 py-1.5 text-[11px] font-bold text-emerald-100 flex items-center justify-between shadow-lg">
                  <span>{actionNotice}</span>
                  <button type="button" onClick={() => setActionNotice(null)} className="cursor-pointer underline ms-2">
                    إغلاق
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Compact PK Battle Banner if active */}
          {room.pkBattle && room.pkBattle.status !== 'idle' && (
            <div className="relative z-20 px-2 sm:px-4 pt-1 shrink-0 max-w-lg mx-auto w-full">
              <NoxPkBattleArena
                compact
                status={room.pkBattle.status}
                red={{
                  uid: room.pkBattle.redUid,
                  name: room.pkBattle.redName,
                  avatar: room.pkBattle.redAvatar,
                  level: room.pkBattle.redLevel,
                  score: room.pkBattle.redScore,
                }}
                blue={{
                  uid: room.pkBattle.blueUid,
                  name: room.pkBattle.blueName,
                  avatar: room.pkBattle.blueAvatar,
                  level: room.pkBattle.blueLevel,
                  score: room.pkBattle.blueScore,
                }}
                endsAt={room.pkBattle.endsAt}
                winnerSide={room.pkBattle.winnerSide}
                penaltyText={room.pkBattle.penaltyText}
                penaltyCompleted={room.pkBattle.penaltyCompleted}
                selfUid={session.uid}
                canControl={
                  canModerate ||
                  room.hostUid === 'system-host' ||
                  session.uid === room.pkBattle.redUid ||
                  session.uid === room.pkBattle.blueUid
                }
                onSupportSide={(side) => {
                  const targetId = side === 'red' ? room.pkBattle!.redUid : room.pkBattle!.blueUid;
                  setGiftTargetId(targetId);
                  setActivePanel('gifts');
                }}
                onEndEarly={() => onSendAction('pk_end')}
                onMarkPenaltyDone={() => onSendAction('pk_penalty_done')}
                onStartNewPk={() => {
                  onSendAction('pk_clear');
                  setActivePanel('pk_setup');
                }}
                onDismiss={() => onSendAction('pk_clear')}
              />
            </div>
          )}

          {/* INTERLOCKING 12-SEAT RING: BIGGER PORTRAIT CARDS + UNCLIPPED CENTER BOTTLE ARENA */}
          {(() => {
            const renderSeat = (slotIdx: number, extraClass = '') => {
              const member = tableMembers[slotIdx] || null;
              const isSpotlighted = spinHighlightSlot === slotIdx;
              return (
                <div
                  key={`slot-${slotIdx}`}
                  className={`relative w-full h-full min-h-0 min-w-0 transition-transform duration-150 ${
                    isSpotlighted ? 'scale-[1.05] z-20' : ''
                  } ${extraClass}`}
                >
                  {member ? (
                    renderCardSlot(member, false)
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActivePanel('invite')}
                      className={`w-full h-full rounded-[10px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all ${
                        isSpotlighted
                          ? 'bg-emerald-400/35 border-2 border-emerald-300 shadow-[0_0_16px_rgba(74,222,128,0.85)]'
                          : 'bg-[#5A3F1F]/22 hover:bg-[#5A3F1F]/35 border border-dashed border-[#5A3F1F]/45 text-[#4A3216]'
                      }`}
                    >
                      <Plus className="w-4 h-4 opacity-75" />
                      <span className="text-[9px] font-bold opacity-80">#{slotIdx + 1}</span>
                    </button>
                  )}
                </div>
              );
            };

            return isChatTypingCompact ? (
              <div className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center gap-2 px-3 pb-1 overflow-hidden lg:hidden">
                <span className="px-2.5 py-1 rounded-full bg-[#3E2B14]/75 text-[11px] font-bold text-white whitespace-nowrap">
                  {isBottleSpinningAnim
                    ? '🍾 الزجاجة تدور...'
                    : canSpinNow
                    ? '🍾 دورك الآن!'
                    : `دور ${activeTurnPlayer?.displayName || 'اللاعب'}`}
                </span>
                <span className="text-[11px] font-bold text-[#3E2B14] bg-white/60 px-2.5 py-1 rounded-full">
                  جولة #{room.roundNumber} · {room.playerCount} لاعبين
                </span>
              </div>
            ) : (
              <div
                className="relative z-10 flex-1 min-h-0 w-full flex items-stretch justify-center gap-1.5 sm:gap-2 px-1.5 sm:px-3 pb-1.5 pt-0.5 overflow-hidden"
                dir="ltr"
              >
                {/* Left Column: 3 Tall Portrait Cards (Slots 11, 10, 9 top-to-bottom) */}
                <div className="w-[22.5%] sm:w-[21%] min-w-[72px] max-w-[120px] h-full grid grid-rows-3 gap-1.5 sm:gap-2 py-5 sm:py-6 shrink-0">
                  {renderSeat(11)}
                  {renderSeat(10)}
                  {renderSeat(9)}
                </div>

                {/* Center Column: Top 3 Cards + Spacious Unclipped Bottle Arena + Bottom 3 Cards */}
                <div className="flex-1 min-w-0 h-full flex flex-col justify-between gap-1 sm:gap-1.5">
                  {/* Top Row: 3 Large Portrait Cards (Slots 0, 1, 2) */}
                  <div className="h-[25%] min-h-[78px] max-h-[144px] grid grid-cols-3 gap-1.5 sm:gap-2 shrink-0">
                    {renderSeat(0)}
                    {renderSeat(1)}
                    {renderSeat(2)}
                  </div>

                  {/* Open Center Wood Arena: Unclipped Square 3D Bottle + Turn Indicator + Duel Controls */}
                  <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center text-center overflow-visible">
                    {!showCenterDuelCards && (
                      <>
                        <div
                          className="pointer-events-none hidden sm:flex absolute bottom-3 end-3 flex-col items-center opacity-95 drop-shadow-md"
                          aria-hidden="true"
                        >
                          <span className="text-2xl leading-none">🍸</span>
                        </div>
                        <div
                          className="pointer-events-none hidden sm:flex absolute top-2 start-3 flex-col items-center opacity-95 drop-shadow-md"
                          aria-hidden="true"
                        >
                          <span className="text-xl leading-none">🧁</span>
                        </div>
                      </>
                    )}

                    {showCenterDuelCards && duelActorMember && duelTargetMember ? (
                      <div
                        className="w-full h-full flex flex-col items-center justify-center gap-2 z-10 px-1 overflow-visible"
                        dir="ltr"
                      >
                        {/* Two Approaching Selected Cards + Directional Arrow / Kiss Imprint / Broken Heart + X */}
                        <div className="relative flex items-center justify-center w-full max-w-[238px] h-[60%] min-h-[82px]">
                          {/* Spinner Card (Left) */}
                          <div
                            className={`relative w-[40%] max-w-[92px] h-full z-10 ${
                              duelIsKiss
                                ? 'nox-card-kiss-left'
                                : duelIsReject
                                ? 'nox-card-reject-left'
                                : 'nox-card-approach-left'
                            }`}
                          >
                            {renderCardSlot(duelActorMember, true)}
                          </div>

                          {/* Center Directional Arrow (While Deciding) */}
                          {!duelIsKiss && !duelIsReject && (
                            <div className="relative z-20 w-[20%] flex flex-col items-center justify-center pointer-events-none">
                              <svg
                                viewBox="0 0 48 28"
                                className="w-10 h-6 sm:w-12 sm:h-7 nox-arrow-glide drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)]"
                                fill="none"
                                aria-hidden="true"
                              >
                                <defs>
                                  <linearGradient id="noxDuelArrowGrad" x1="0" y1="14" x2="46" y2="14" gradientUnits="userSpaceOnUse">
                                    <stop offset="0%" stopColor="#FCAF45" />
                                    <stop offset="55%" stopColor="#E1306C" />
                                    <stop offset="100%" stopColor="#FF3B6B" />
                                  </linearGradient>
                                </defs>
                                <path
                                  d="M4 14 H38"
                                  stroke="url(#noxDuelArrowGrad)"
                                  strokeWidth="5"
                                  strokeLinecap="round"
                                />
                                <path
                                  d="M29 5 L42 14 L29 23"
                                  stroke="url(#noxDuelArrowGrad)"
                                  strokeWidth="5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                              {spinCountdownSec > 0 && (
                                <span className="mt-0.5 text-[10px] font-black font-mono-num text-white bg-black/65 px-1.5 rounded-full">
                                  {spinCountdownSec}s
                                </span>
                              )}
                            </div>
                          )}

                          {/* Target Card (Right) */}
                          <div
                            className={`relative w-[40%] max-w-[92px] h-full z-10 ${
                              duelIsKiss
                                ? 'nox-card-kiss-right'
                                : duelIsReject
                                ? 'nox-card-reject-right'
                                : 'nox-card-approach-right'
                            }`}
                          >
                            {renderCardSlot(duelTargetMember, true)}
                          </div>

                          {/* ACCEPTED: Vivid Kiss-Lip Imprint Mark + Floating Mini-Hearts */}
                          {duelIsKiss && (
                            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
                              <span className="nox-float-heart absolute -top-2 start-1/3 text-lg" aria-hidden="true">❤️</span>
                              <span
                                className="nox-float-heart absolute -top-1 end-1/3 text-base"
                                style={{ animationDelay: '0.35s' }}
                                aria-hidden="true"
                              >
                                💖
                              </span>
                              <svg
                                viewBox="0 0 120 76"
                                className="w-24 h-16 sm:w-28 sm:h-18 nox-kiss-stamp drop-shadow-[0_6px_16px_rgba(225,29,72,0.7)]"
                                aria-label="أثر قبلة"
                              >
                                <defs>
                                  <linearGradient id="noxKissMarkLipTop" x1="0" y1="0" x2="1" y2="1">
                                    <stop offset="0%" stopColor="#FF2E63" />
                                    <stop offset="50%" stopColor="#E11D48" />
                                    <stop offset="100%" stopColor="#9F1239" />
                                  </linearGradient>
                                  <linearGradient id="noxKissMarkLipBottom" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#FB3A6A" />
                                    <stop offset="100%" stopColor="#BE123C" />
                                  </linearGradient>
                                </defs>
                                {/* Upper Lip Imprint */}
                                <path
                                  d="M10 38 C24 14 42 8 60 22 C78 8 96 14 110 38 C94 31 76 34 60 30 C44 34 26 31 10 38 Z"
                                  fill="url(#noxKissMarkLipTop)"
                                />
                                {/* Lower Lip Imprint */}
                                <path
                                  d="M14 43 C30 37 45 40 60 38 C75 40 90 37 106 43 C96 66 78 72 60 72 C42 72 24 66 14 43 Z"
                                  fill="url(#noxKissMarkLipBottom)"
                                />
                                {/* Gloss Shine */}
                                <ellipse cx="42" cy="52" rx="11" ry="4" fill="#FFFFFF" opacity="0.38" transform="rotate(-10 42 52)" />
                                <ellipse cx="76" cy="24" rx="7" ry="2.2" fill="#FFFFFF" opacity="0.32" transform="rotate(14 76 24)" />
                              </svg>
                            </div>
                          )}

                          {/* REJECTED: Broken Heart + Bold Red X Mark */}
                          {duelIsReject && (
                            <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center">
                              <div className="nox-reject-stamp relative flex items-center justify-center drop-shadow-[0_6px_16px_rgba(0,0,0,0.65)]">
                                {/* Cracked Broken Heart SVG */}
                                <svg viewBox="0 0 96 86" className="w-20 h-18 sm:w-24 sm:h-20" aria-label="قلب مكسور">
                                  {/* Left Half */}
                                  <path
                                    d="M44 19 C38 8 23 4 12 13 C1 22 2 39 14 52 L44 80 L40 60 L50 48 L39 36 L47 26 Z"
                                    fill="#E11D48"
                                    stroke="#FFFFFF"
                                    strokeWidth="2.5"
                                    strokeLinejoin="round"
                                    transform="translate(-4, 0) rotate(-6 40 44)"
                                  />
                                  {/* Right Half */}
                                  <path
                                    d="M52 19 C58 8 73 4 84 13 C95 22 94 39 82 52 L52 80 L48 60 L58 48 L47 36 L55 26 Z"
                                    fill="#BE123C"
                                    stroke="#FFFFFF"
                                    strokeWidth="2.5"
                                    strokeLinejoin="round"
                                    transform="translate(4, 0) rotate(6 56 44)"
                                  />
                                </svg>
                                {/* Bold Red X Stamp */}
                                <span
                                  className="absolute -bottom-1 -end-1 w-9 h-9 rounded-full bg-rose-600 border-2 border-white flex items-center justify-center shadow-lg"
                                  aria-hidden="true"
                                >
                                  <X className="w-6 h-6 text-white stroke-[3.5]" />
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Minimal Action Buttons Directly Below Approaching Cards */}
                        {duelIsKiss && room.activePair ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOutcomeOverlay(null);
                              onSendAction('end_round');
                            }}
                            className="px-4 py-1.5 rounded-full bg-[#16C45E] hover:bg-[#19DC6A] text-white text-[11px] font-black cursor-pointer shadow-md border border-white/60"
                          >
                            جولة جديدة
                          </button>
                        ) : !duelIsReject && isPairParticipant && room.activePair ? (
                          <div className="flex items-center gap-2 w-full max-w-[206px]" dir="rtl">
                            <button
                              type="button"
                              disabled={myKissAgreed}
                              onClick={() => onSendAction('virtual_kiss')}
                              className="flex-1 py-1.5 rounded-full bg-[#E1306C] hover:brightness-110 text-[11px] font-black text-white inline-flex items-center justify-center gap-1 cursor-pointer shadow-md disabled:opacity-65"
                            >
                              <Heart className="w-3.5 h-3.5 fill-white" />
                              <span>{myKissAgreed ? 'موافق ✓' : 'قبول'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onSendAction('pass_turn')}
                              className="flex-1 py-1.5 rounded-full bg-[#2F1E0E]/88 hover:bg-[#2F1E0E] text-[11px] font-bold text-white inline-flex items-center justify-center gap-1 cursor-pointer shadow-md border border-white/20"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="relative w-full h-full flex items-center justify-center overflow-visible">
                        {/* Curved turn arrow & circular countdown badge beside the bottle */}
                        {!isBottleSpinningAnim && tableMembers.length >= 1 && (
                          <div className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-1 sm:start-5 flex flex-col items-center gap-1 z-10">
                            <svg viewBox="0 0 36 32" className="w-6 h-5 sm:w-7 sm:h-6 text-white drop-shadow" aria-hidden="true">
                              <path
                                d="M32 28 C14 26 8 18 8 6"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                              />
                              <path
                                d="M2 12 L8 5 L14 12"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border-2 border-white bg-[#5A3F1F]/60 text-white text-xs font-black font-mono-num flex items-center justify-center shadow">
                              {spinCountdownSec > 0 ? spinCountdownSec : room.roundNumber}
                            </span>
                          </div>
                        )}

                        {/* Clickable Unclipped Glossy Emerald-Green Glass Bottle */}
                        <button
                          type="button"
                          disabled={isBottleSpinningAnim || !canSpinNow}
                          onClick={handleSpinBottleClick}
                          title={canSpinNow ? 'اضغط لإدارة الزجاجة' : `بانتظار دور ${activeTurnPlayer?.displayName || ''}`}
                          className="relative flex items-center justify-center cursor-pointer disabled:cursor-default active:scale-95 transition-transform focus:outline-none overflow-visible"
                        >
                          <NoxCrystalBottle
                            angleDeg={displayBottleAngleDeg}
                            isSpinning={isBottleSpinningAnim || room.spinPhase === 'spinning'}
                          />
                        </button>

                        {/* Compact label tucked cleanly at bottom edge so it never shifts or clips the bottle */}
                        <div className="pointer-events-none absolute bottom-0 inset-x-0 flex justify-center z-10">
                          <span className="px-3 py-0.5 rounded-full bg-[#3E2B14]/75 text-[10px] sm:text-[11px] font-bold text-white shadow border border-white/25 whitespace-nowrap">
                            {isBottleSpinningAnim
                              ? 'تدور...'
                              : canSpinNow
                              ? 'أدر الزجاجة'
                              : `دور ${activeTurnPlayer?.displayName || 'اللاعب'}`}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Bottom Row: 3 Large Portrait Cards (Slots 8, 7, 6 left-to-right clockwise) */}
                  <div className="h-[25%] min-h-[78px] max-h-[144px] grid grid-cols-3 gap-1.5 sm:gap-2 shrink-0">
                    {renderSeat(8)}
                    {renderSeat(7)}
                    {renderSeat(6)}
                  </div>
                </div>

                {/* Right Column: 3 Tall Portrait Cards (Slots 3, 4, 5 top-to-bottom) */}
                <div className="w-[22.5%] sm:w-[21%] min-w-[72px] max-w-[120px] h-full grid grid-rows-3 gap-1.5 sm:gap-2 py-5 sm:py-6 shrink-0">
                  {renderSeat(3)}
                  {renderSeat(4)}
                  {renderSeat(5)}
                </div>
              </div>
            );
          })()}
        </div>

        {/* ================= RIGHT / BOTTOM ZONE: PURPLE TAB BAR + MINT CHAT + WHITE DOCK ================= */}
        <div className="flex-1 min-h-0 lg:h-full lg:col-span-5 xl:col-span-5 2xl:col-span-4 flex flex-col justify-between overflow-hidden bg-[#E3F6E7] lg:border-s border-[#523585]/35">
          {/* Signature Royal-Purple Segmented Tab Bar (Exact Screenshot Look) */}
          <div className="shrink-0 h-11 bg-[#563890] flex items-stretch gap-[2px] border-b border-[#472C7B]" dir="ltr">
            {/* Active Chat Tab (Clean White Background) */}
            <button
              type="button"
              onClick={() => {
                setChatExpanded(true);
                setActivePanel('none');
              }}
              title="الدردشة"
              className={`flex-1 flex items-center justify-center cursor-pointer transition-colors ${
                activePanel === 'none'
                  ? 'bg-white text-[#563890]'
                  : 'bg-[#6441A5] hover:bg-[#724DB8] text-white'
              }`}
            >
              <MessageCircle className="w-5 h-5 fill-current" />
            </button>

            {/* Crown / Leaderboard Tab */}
            <button
              type="button"
              onClick={() => setActivePanel(activePanel === 'results' ? 'none' : 'results')}
              title="الصدارة والهدايا"
              className={`flex-1 flex items-center justify-center cursor-pointer transition-colors ${
                activePanel === 'results'
                  ? 'bg-white text-[#563890]'
                  : 'bg-[#6441A5] hover:bg-[#724DB8] text-white'
              }`}
            >
              <Crown className="w-5 h-5 fill-current" />
            </button>

            {/* Players Roster Tab */}
            <button
              type="button"
              onClick={() => setActivePanel(activePanel === 'players' ? 'none' : 'players')}
              title={`اللاعبون (${room.playerCount}/${room.maxPlayers})`}
              className={`flex-1 flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                activePanel === 'players'
                  ? 'bg-white text-[#563890]'
                  : 'bg-[#6441A5] hover:bg-[#724DB8] text-white'
              }`}
            >
              <Users className="w-5 h-5 fill-current" />
              <span className="text-[10px] font-black font-mono-num hidden sm:inline">{room.playerCount}</span>
            </button>

            {/* Private Messages Mail Tab */}
            <button
              type="button"
              onClick={() => {
                setPrivateChatTargetId(null);
                onClearUnreadDm();
                setActivePanel('private_chat');
              }}
              title="الرسائل الخاصة"
              className="relative flex-1 bg-[#6441A5] hover:bg-[#724DB8] text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <Mail className="w-5 h-5" />
              {unreadDmCount > 0 && (
                <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black font-mono-num flex items-center justify-center">
                  {unreadDmCount}
                </span>
              )}
            </button>

            {/* Expand Chat Across Entire Game Button */}
            <button
              type="button"
              onClick={() => setActivePanel('public_chat')}
              title="توسيع الشات في كامل اللعبة"
              className="w-12 bg-white hover:bg-purple-50 text-[#563890] flex items-center justify-center cursor-pointer transition-colors shrink-0 border-s border-slate-200"
            >
              <ChevronUp className="w-5 h-5 stroke-[2.8]" />
            </button>
          </div>

          {/* Live Acceptance / Rejection Notification Strip Right Above Chat */}
          <div className="shrink-0 bg-[#4A2E7A] text-white">
            {renderChatGameActionStrip(false)}
          </div>

          {/* Active Truth/Dare Challenge Strip */}
          {room.partyChallenge && (
            <div className="shrink-0 mx-2 mt-1.5 rounded-lg bg-[#EFEFF5] border border-[#C9CBE0] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-800">
              <div className="min-w-0 flex-1 truncate">
                <strong className="text-[#563890] me-1">
                  {room.partyChallenge.kind === 'truth' ? 'صراحة:' : 'تحدي:'}
                </strong>
                {room.partyChallenge.prompt}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!room.partyChallenge.completed ? (
                  <button
                    type="button"
                    onClick={() => onSendAction('complete_challenge')}
                    className="px-2 py-0.5 rounded bg-[#16C45E] text-white font-bold text-[10px] cursor-pointer"
                  >
                    تم ✓
                  </button>
                ) : (
                  <span className="text-[10px] font-bold text-emerald-700">✓</span>
                )}
                <button
                  type="button"
                  onClick={() => onSendAction('clear_challenge')}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Soft Mint-Green Chat Messages Feed (Matches Reference Image!) */}
          <div className="relative flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-1.5 text-[13px] text-[#1F2937]">
            {/* Floating "•••" Quick Chat Actions Pill */}
            <div className="sticky top-0 float-end z-10 flex items-center gap-1">
              {showQuickChatMenu && (
                <div className="flex items-center gap-1 bg-white rounded-full shadow-md border border-slate-200 px-1.5 py-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSendAction('draw_challenge', { kind: 'truth' });
                      setShowQuickChatMenu(false);
                    }}
                    className="text-[10px] font-bold text-[#563890] hover:underline px-1.5 py-0.5 cursor-pointer"
                  >
                    صراحة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSendAction('draw_challenge', { kind: 'dare' });
                      setShowQuickChatMenu(false);
                    }}
                    className="text-[10px] font-bold text-rose-600 hover:underline px-1.5 py-0.5 cursor-pointer"
                  >
                    تحدي
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePanel('public_chat');
                      setShowQuickChatMenu(false);
                    }}
                    className="text-[10px] font-bold text-emerald-700 hover:underline px-1.5 py-0.5 cursor-pointer"
                  >
                    توسيع
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowQuickChatMenu((v) => !v)}
                title="خيارات الدردشة"
                className="w-9 h-6 rounded-full bg-white/95 hover:bg-white border border-slate-200 shadow-sm flex items-center justify-center text-[#6441A5] cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>

            {chatExpanded &&
              room.roomChat.map((m) => {
                const senderMember = room.players.find((mem) => mem.uid === m.uid);
                const gender = m.senderGender || senderMember?.gender || 'male';
                const isFemale = gender === 'female';
                const isPinned = room.pinnedMessageId === m.id;
                const timeStr = new Date(m.createdAt).toLocaleTimeString('en-GB', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                if (m.msgType === 'system' || m.msgType === 'gift') {
                  return (
                    <div
                      key={m.id}
                      className="rounded-lg bg-[#EFEFF5] border border-[#D4D6E2] px-3 py-1.5 text-center text-[11px] font-semibold text-[#555B6E]"
                    >
                      {m.text}
                    </div>
                  );
                }

                return (
                  <div
                    key={m.id}
                    className={`flex items-start justify-between gap-2 leading-snug rounded-md px-1 py-0.5 ${
                      isPinned ? 'bg-[#EFEFF5] border border-[#C5B3E6]' : ''
                    }`}
                  >
                    <p className="min-w-0 flex-1 break-words">
                      <span
                        className={`font-extrabold ${
                          isFemale ? 'text-[#E1306C]' : 'text-[#111827]'
                        }`}
                      >
                        {m.senderName}
                      </span>
                      <span
                        className={`ms-0.5 font-bold ${
                          isFemale ? 'text-[#E1306C]' : 'text-[#0284C7]'
                        }`}
                      >
                        {isFemale ? '♀' : '♂'}
                      </span>
                      <span className="font-bold text-slate-700 mx-1">:</span>
                      <span className="text-[#26303D]">{m.text}</span>
                    </p>
                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      {canModerate && (
                        <button
                          type="button"
                          onClick={() => onSendAction('pin_message', { messageId: m.id })}
                          title={isPinned ? 'إلغاء التثبيت' : 'تثبيت الرسالة'}
                          className={`cursor-pointer opacity-60 hover:opacity-100 ${
                            isPinned ? 'text-[#6441A5]' : 'text-slate-500'
                          }`}
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                      )}
                      {(m.uid === session.uid || canModerate) && (
                        <button
                          type="button"
                          onClick={() => onSendAction('delete_message', { messageId: m.id })}
                          className="text-slate-400 hover:text-rose-500 cursor-pointer opacity-60 hover:opacity-100"
                          title="حذف"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      <span className="text-[10px] font-mono-num text-[#6B7280]">{timeStr}</span>
                    </div>
                  </div>
                );
              })}

            {/* Classic Welcome / Pinned Notice Box inside Mint Chat */}
            <div className="clear-both pt-1">
              <div className="rounded-lg bg-[#EFEFF5] border border-[#D4D6E2] px-3 py-2 text-center text-[11px] sm:text-xs text-[#5C6070] space-y-1">
                {pinnedMessage ? (
                  <>
                    <div className="font-bold text-[#563890] flex items-center justify-center gap-1">
                      <Pin className="w-3 h-3" />
                      <span>{pinnedMessage.senderName}</span>
                    </div>
                    <p>{pinnedMessage.text}</p>
                  </>
                ) : (
                  <>
                    <p>مرحباً بك في NOX KISS! العب، أدر الزجاجة، وتعرّف بأجواء سرية آمنة.</p>
                    <p className="text-[10px] text-[#767A8C]">التزم باللعب الراقي واحترام جميع اللاعبين.</p>
                  </>
                )}
              </div>
            </div>
            <div ref={chatEndRef} />
          </div>

          {/* Emote Quick Strip */}
          {showEmoteBar && (
            <div className="shrink-0 bg-white border-t border-slate-200 px-2 py-1.5 flex items-center justify-around gap-1">
              {ROOM_EMOTES.map((em) => (
                <button
                  key={em.key}
                  type="button"
                  onClick={() => handleSendEmote(em.key)}
                  className="px-2 py-1 rounded-lg hover:bg-purple-50 flex flex-col items-center cursor-pointer"
                >
                  <span className="text-lg">{em.icon}</span>
                  <span className="text-[9px] text-slate-600 font-bold">{em.ar}</span>
                </button>
              ))}
            </div>
          )}

          {/* Crisp Pure-White Bottom Chat Input Dock with Flush Purple Gift Button */}
          <div className="shrink-0 h-12 bg-white border-t border-slate-200 flex items-stretch">
            <button
              type="button"
              onClick={() => setShowEmoteBar(!showEmoteBar)}
              title="الرموز والتعبيرات"
              className="px-2.5 sm:px-3 text-slate-400 hover:text-[#6441A5] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Smile className="w-6 h-6" />
            </button>

            <button
              type="button"
              onClick={() => onToggleMedia(Boolean(myPlayer?.camOn), !myPlayer?.micOn)}
              title={myPlayer?.micOn ? 'كتم المايك' : 'تشغيل المايك'}
              className={`px-1.5 flex items-center justify-center cursor-pointer shrink-0 ${
                myPlayer?.micOn ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {myPlayer?.micOn ? <Mic className="w-4 h-4 animate-pulse" /> : <MicOff className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => onToggleMedia(!myPlayer?.camOn, Boolean(myPlayer?.micOn))}
              title={myPlayer?.camOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
              className={`px-1.5 flex items-center justify-center cursor-pointer shrink-0 ${
                myPlayer?.camOn ? 'text-sky-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {myPlayer?.camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
            </button>

            <form onSubmit={handleSendMessage} className="flex-1 flex items-center min-w-0 px-1.5">
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                onFocus={() => setIsChatInputFocused(true)}
                onBlur={() => setIsChatInputFocused(false)}
                placeholder="اكتب في الدردشة..."
                className="flex-1 bg-transparent text-[16px] sm:text-sm text-slate-800 placeholder:text-slate-400 outline-none min-w-0"
              />
              <button
                type="submit"
                title="إرسال"
                className="px-2.5 h-full text-[#563890] hover:text-[#3D246C] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Send className="w-5 h-5" />
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                setGiftTargetId(null);
                setActivePanel('gifts');
              }}
              title="إرسال هدية"
              className="w-14 bg-[#7652B8] hover:bg-[#6441A5] text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <Gift className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* ================= SINGLE ACTIVE OVERLAYS ================= */}

        {/* GRID MENU SHEET */}
        {activePanel === 'menu' && (
          <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-md rounded-3xl nox-glass-panel nox-double-gold p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <span className="text-xs font-extrabold text-amber-200">أدوات الغرفة والتحكم</span>
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setActivePanel('pk_setup')}
                  className="col-span-2 p-3 rounded-2xl bg-gradient-to-r from-rose-600/35 via-purple-600/35 to-sky-600/35 hover:brightness-110 border border-amber-300/45 flex items-center justify-center gap-2 text-xs font-extrabold text-amber-100 cursor-pointer"
                >
                  <Swords className="w-4 h-4 text-rose-300" />
                  <span>تحدي PK مباشر (أحمر ضد أزرق + حكم الخاسر)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('music')}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <ListMusic className="w-4 h-4 text-amber-300" />
                  <span>مشغل الموسيقى</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('studio')}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-purple-300" />
                  <span>استوديو الكارت</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleMedia(!myPlayer?.camOn, Boolean(myPlayer?.micOn))}
                  className={`p-3 rounded-2xl border flex items-center gap-2 text-xs font-bold cursor-pointer ${
                    myPlayer?.camOn ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100' : 'bg-white/5 border-white/10 text-white'
                  }`}
                >
                  {myPlayer?.camOn ? <Video className="w-4 h-4 text-emerald-300" /> : <VideoOff className="w-4 h-4 text-slate-300" />}
                  <span>{myPlayer?.camOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleMedia(Boolean(myPlayer?.camOn), !myPlayer?.micOn)}
                  className={`p-3 rounded-2xl border flex items-center gap-2 text-xs font-bold cursor-pointer ${
                    myPlayer?.micOn ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100' : 'bg-white/5 border-white/10 text-white'
                  }`}
                >
                  {myPlayer?.micOn ? <Mic className="w-4 h-4 text-emerald-300" /> : <MicOff className="w-4 h-4 text-slate-300" />}
                  <span>{myPlayer?.micOn ? 'كتم المايك' : 'تشغيل المايك'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('invite')}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-sky-300" />
                  <span>دعوة أصدقاء</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActivePanel('none');
                    onRandomHop();
                  }}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <Shuffle className="w-4 h-4 text-purple-300" />
                  <span>غرفة عشوائية</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSfxMuted(!sfxMuted)}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  {sfxMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
                  <span>{sfxMuted ? 'صوت اللعبة مكتوم' : 'مؤثرات اللعبة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('settings')}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-300" />
                  <span>خلفية الغرفة</span>
                </button>
                {onOpenProfileTab && (
                  <button
                    type="button"
                    onClick={() => {
                      setActivePanel('none');
                      onOpenProfileTab();
                    }}
                    className="col-span-2 p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-[#D4AF37]/35 flex items-center justify-center gap-2 text-xs font-bold text-amber-200 cursor-pointer"
                  >
                    <User className="w-4 h-4 text-amber-300" />
                    <span>الانتقال إلى الملف الشخصي</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* RESULTS / SPIN LEADERBOARD PANEL */}
        {activePanel === 'results' && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl nox-glass-panel nox-double-gold p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold text-amber-200 flex items-center gap-1.5">
                  <Trophy className="w-4 h-4 text-amber-300" />
                  <span>نتائج الغرفة و NOX KISS</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-3 rounded-2xl bg-black/50 border border-white/10">
                  <div className="text-lg font-mono-num font-extrabold text-amber-300">{room.roundNumber}</div>
                  <div className="text-[10px] text-slate-400">الجولات</div>
                </div>
                <div className="p-3 rounded-2xl bg-black/50 border border-rose-500/30">
                  <div className="text-lg font-mono-num font-extrabold text-rose-300">{room.kissCount || 0}</div>
                  <div className="text-[10px] text-slate-400">القبلات</div>
                </div>
                <div className="p-3 rounded-2xl bg-black/50 border border-white/10">
                  <div className="text-lg font-mono-num font-extrabold text-slate-200">{room.passCount || 0}</div>
                  <div className="text-[10px] text-slate-400">التمرير</div>
                </div>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {[...room.players]
                  .sort((a, b) => b.score + b.giftsReceived - (a.score + a.giftsReceived))
                  .map((p, idx) => (
                    <div key={p.uid} className="px-3 py-2 rounded-xl bg-white/5 flex items-center justify-between text-xs">
                      <span className="font-bold text-white">
                        #{idx + 1} {p.hiddenIdentity ? `مقنع #${p.seat}` : p.displayName}
                      </span>
                      <span className="font-mono-num text-amber-300">{p.score} XP · 🎁 {p.giftsReceived}</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* FULL-GAME EXPANDED PUBLIC CHAT OVERLAY (Matches Classic Purple + Mint Theme with Pinned Accept/Reject Notification Above Chat) */}
        {activePanel === 'public_chat' && (
          <div className="fixed inset-0 z-[60] w-screen h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col bg-[#E3F6E7] nox-animate-enter">
            {/* Royal-Purple Top Bar */}
            <div className="px-3 sm:px-5 h-12 border-b border-[#472C7B] bg-[#563890] flex items-center justify-between gap-2 shrink-0 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <MessageCircle className="w-5 h-5 shrink-0" />
                <span className="text-sm font-extrabold truncate">{room.title}</span>
                <span className="hidden sm:inline text-[11px] text-purple-100/90 shrink-0">
                  · {room.playerCount}/{room.maxPlayers} متصل
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onSendAction('draw_challenge', { kind: 'truth' })}
                  className="hidden sm:inline-flex h-7 px-2.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white items-center cursor-pointer"
                >
                  صراحة
                </button>
                <button
                  type="button"
                  onClick={() => onSendAction('draw_challenge', { kind: 'dare' })}
                  className="hidden sm:inline-flex h-7 px-2.5 rounded-full bg-rose-500/85 hover:bg-rose-500 text-[11px] font-bold text-white items-center cursor-pointer"
                >
                  تحدي
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrivateChatTargetId(null);
                    onClearUnreadDm();
                    setActivePanel('private_chat');
                  }}
                  className="h-7 px-2.5 rounded-full bg-white/20 hover:bg-white/30 text-[11px] font-extrabold text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>الخاصة</span>
                  {unreadDmCount > 0 && (
                    <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center font-mono-num">
                      {unreadDmCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="h-8 px-2.5 rounded-lg bg-white hover:bg-purple-50 text-[#563890] inline-flex items-center gap-1 text-xs font-extrabold cursor-pointer shadow-sm"
                  title="تصغير والعودة للطاولة"
                >
                  <ChevronDown className="w-4 h-4 stroke-[2.8]" />
                  <span className="hidden sm:inline">الطاولة</span>
                </button>
              </div>
            </div>

            {/* PROMINENT ACCEPTANCE / REJECTION NOTIFICATION BAR PINNED ABOVE CHAT */}
            <div className="shrink-0 relative z-20 bg-[#3B2466] text-white">
              {renderChatGameActionStrip(true)}
            </div>

            {/* Inline Action Error / Notice Inside Expanded Chat */}
            {(actionError || actionNotice) && (
              <div className="shrink-0 px-3 sm:px-5 pt-2 relative z-20">
                {actionError && (
                  <div className="rounded-lg bg-rose-100 border border-rose-300 px-3 py-1.5 text-xs font-bold text-rose-800 flex items-center justify-between gap-2">
                    <span>{actionError}</span>
                    <button type="button" onClick={() => setActionError(null)} className="cursor-pointer underline text-[11px]">
                      إغلاق
                    </button>
                  </div>
                )}
                {actionNotice && (
                  <div className="rounded-lg bg-emerald-100 border border-emerald-300 px-3 py-1.5 text-xs font-bold text-emerald-900 flex items-center justify-between gap-2">
                    <span>{actionNotice}</span>
                    <button type="button" onClick={() => setActionNotice(null)} className="cursor-pointer underline text-[11px]">
                      إغلاق
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Active Truth / Dare Party Challenge Banner Inside Expanded Chat */}
            {room.partyChallenge && (
              <div className="mx-3 sm:mx-5 mt-2 rounded-lg bg-[#EFEFF5] border border-[#C9CBE0] px-3 py-2 flex items-center justify-between gap-2 text-xs text-slate-800 shrink-0">
                <div className="min-w-0 flex-1">
                  <strong className="text-[#563890] me-1.5">
                    {room.partyChallenge.kind === 'truth' ? 'صراحة:' : 'تحدي:'}
                  </strong>
                  <span className="font-semibold">{room.partyChallenge.prompt}</span>
                </div>
                {!room.partyChallenge.completed ? (
                  <button
                    type="button"
                    onClick={() => onSendAction('complete_challenge')}
                    className="px-2.5 py-1 rounded bg-[#16C45E] text-white font-bold text-[10px] cursor-pointer shrink-0"
                  >
                    نفّذ ✓
                  </button>
                ) : (
                  <span className="text-xs font-bold text-emerald-700 shrink-0">تم ✓</span>
                )}
              </div>
            )}

            {/* Full-Viewport Mint Messages Feed */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-3 space-y-2 text-[#1F2937]">
              <div className="max-w-4xl mx-auto space-y-2">
                {room.roomChat.map((m) => {
                  const senderMember = room.players.find((mem) => mem.uid === m.uid);
                  const gender = m.senderGender || senderMember?.gender || 'male';
                  const isFemale = gender === 'female';
                  const isPinned = room.pinnedMessageId === m.id;
                  const timeStr = new Date(m.createdAt).toLocaleTimeString('en-GB', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  if (m.msgType === 'system' || m.msgType === 'gift') {
                    return (
                      <div
                        key={`overlay-${m.id}`}
                        className="rounded-lg bg-[#EFEFF5] border border-[#D4D6E2] px-3 py-2 text-center text-xs font-semibold text-[#555B6E]"
                      >
                        {m.text}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`overlay-${m.id}`}
                      className={`flex items-start justify-between gap-3 rounded-lg px-2 py-1 text-sm leading-relaxed ${
                        isPinned ? 'bg-[#EFEFF5] border border-[#C5B3E6]' : ''
                      }`}
                    >
                      <p className="min-w-0 flex-1 break-words">
                        <span className={`font-extrabold ${isFemale ? 'text-[#E1306C]' : 'text-[#111827]'}`}>
                          {m.senderName}
                        </span>
                        <span className={`ms-1 font-bold ${isFemale ? 'text-[#E1306C]' : 'text-[#0284C7]'}`}>
                          {isFemale ? '♀' : '♂'}
                        </span>
                        <span className="font-bold text-slate-700 mx-1">:</span>
                        <span className="text-[#26303D]">{m.text}</span>
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                        {canModerate && (
                          <button
                            type="button"
                            onClick={() => onSendAction('pin_message', { messageId: m.id })}
                            title={isPinned ? 'إلغاء التثبيت' : 'تثبيت الرسالة'}
                            className={`cursor-pointer ${isPinned ? 'text-[#6441A5]' : 'text-slate-400 hover:text-[#6441A5]'}`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(m.uid === session.uid || canModerate) && (
                          <button
                            type="button"
                            onClick={() => onSendAction('delete_message', { messageId: m.id })}
                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <span className="text-[11px] font-mono-num text-[#6B7280]">{timeStr}</span>
                      </div>
                    </div>
                  );
                })}

                <div className="pt-2">
                  <div className="rounded-lg bg-[#EFEFF5] border border-[#D4D6E2] px-4 py-2.5 text-center text-xs text-[#5C6070] space-y-1">
                    {pinnedMessage ? (
                      <>
                        <div className="font-bold text-[#563890]">{pinnedMessage.senderName}</div>
                        <p>{pinnedMessage.text}</p>
                      </>
                    ) : (
                      <>
                        <p>مرحباً بك في NOX KISS! العب، أدر الزجاجة، وتعرّف بأجواء سرية آمنة.</p>
                        <p className="text-[11px] text-[#767A8C]">التزم باللعب الراقي واحترام جميع اللاعبين.</p>
                      </>
                    )}
                  </div>
                </div>
                <div ref={overlayChatEndRef} />
              </div>
            </div>

            {/* Emote Quick Strip */}
            {showEmoteBar && (
              <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-1.5">
                <div className="max-w-4xl mx-auto flex items-center justify-around gap-1">
                  {ROOM_EMOTES.map((em) => (
                    <button
                      key={`fs-${em.key}`}
                      type="button"
                      onClick={() => handleSendEmote(em.key)}
                      className="px-2.5 py-1 rounded-lg hover:bg-purple-50 flex flex-col items-center cursor-pointer"
                    >
                      <span className="text-lg">{em.icon}</span>
                      <span className="text-[10px] text-slate-600 font-bold">{em.ar}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Full-Width White Bottom Input Dock */}
            <div className="shrink-0 h-13 bg-white border-t border-slate-200 flex items-stretch">
              <button
                type="button"
                onClick={() => setShowEmoteBar(!showEmoteBar)}
                title="تعبيرات تفاعلية"
                className="px-3 sm:px-4 text-slate-400 hover:text-[#6441A5] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Smile className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => onToggleMedia(Boolean(myPlayer?.camOn), !myPlayer?.micOn)}
                title={myPlayer?.micOn ? 'كتم المايك' : 'تشغيل المايك'}
                className={`px-2 flex items-center justify-center cursor-pointer shrink-0 ${
                  myPlayer?.micOn ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {myPlayer?.micOn ? <Mic className="w-4.5 h-4.5 animate-pulse" /> : <MicOff className="w-4.5 h-4.5" />}
              </button>
              <button
                type="button"
                onClick={() => onToggleMedia(!myPlayer?.camOn, Boolean(myPlayer?.micOn))}
                title={myPlayer?.camOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
                className={`px-2 flex items-center justify-center cursor-pointer shrink-0 ${
                  myPlayer?.camOn ? 'text-sky-600' : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {myPlayer?.camOn ? <Video className="w-4.5 h-4.5" /> : <VideoOff className="w-4.5 h-4.5" />}
              </button>
              <form onSubmit={handleSendMessage} className="flex-1 flex items-center min-w-0 px-2">
                <input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  onFocus={() => setIsChatInputFocused(true)}
                  onBlur={() => setIsChatInputFocused(false)}
                  placeholder="اكتب في الدردشة..."
                  className="flex-1 bg-transparent text-[16px] sm:text-sm text-slate-800 placeholder:text-slate-400 outline-none min-w-0"
                />
                <button
                  type="submit"
                  className="px-3 h-full text-[#563890] hover:text-[#3D246C] flex items-center justify-center cursor-pointer shrink-0"
                  title="إرسال"
                >
                  <Send className="w-5 h-5" />
                </button>
              </form>
              <button
                type="button"
                onClick={() => {
                  setGiftTargetId(null);
                  setActivePanel('gifts');
                }}
                title="إرسال هدية"
                className="w-14 sm:w-16 bg-[#7652B8] hover:bg-[#6441A5] text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <Gift className="w-6 h-6" />
              </button>
            </div>
          </div>
        )}

        {/* FLOATING SEMI-TRANSPARENT UNIFIED APP PRIVATE CHAT OVERLAY */}
        {activePanel === 'private_chat' && (
          <div className="fixed inset-0 z-50 pointer-events-none flex items-end lg:items-center justify-center lg:justify-end p-2 sm:p-4">
            <div className="pointer-events-auto w-full max-w-lg lg:w-[450px] h-[58dvh] sm:h-[64dvh] lg:h-[82dvh]">
              <ChatModule
                session={session}
                usersDirectory={usersDirectory}
                roomPlayers={room.players
                  .filter((p) => p.uid !== session.uid)
                  .map((p) => ({
                    uid: p.uid,
                    username: p.username || `player_${p.seat}`,
                    displayName: p.hiddenIdentity ? `مقنع #${p.seat}` : p.displayName,
                    bio: '',
                    avatarUrl: p.hiddenIdentity ? NOX_ASSETS.emblem : p.avatarUrl,
                    level: p.level || 1,
                    xp: 0,
                    verified: false,
                    followersCount: 0,
                    followingCount: 0,
                    friendsCount: 0,
                    giftsReceivedCount: p.giftsReceived || 0,
                    giftsSentCount: 0,
                    isBanned: false,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  }))}
                gifts={gifts}
                initialPartner={(() => {
                  if (!privateChatTargetId) return null;
                  const dirMatch = usersDirectory.find((u) => u.uid === privateChatTargetId);
                  if (dirMatch) return dirMatch;
                  const p = room.players.find((pl) => pl.uid === privateChatTargetId);
                  if (!p) return null;
                  return {
                    uid: p.uid,
                    username: p.username || `player_${p.seat}`,
                    displayName: p.hiddenIdentity ? `مقنع #${p.seat}` : p.displayName,
                    bio: '',
                    avatarUrl: p.hiddenIdentity ? NOX_ASSETS.emblem : p.avatarUrl,
                    level: p.level || 1,
                    xp: 0,
                    verified: false,
                    followersCount: 0,
                    followingCount: 0,
                    friendsCount: 0,
                    giftsReceivedCount: p.giftsReceived || 0,
                    giftsSentCount: 0,
                    isBanned: false,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  };
                })()}
                onClearInitialPartner={() => setPrivateChatTargetId(null)}
                onRefreshWallet={() => onRefreshWallet?.()}
                embedded
                translucentOverlay
                gameStatusBanner={renderChatGameActionStrip(true)}
                onCloseEmbedded={() => {
                  setActivePanel('none');
                  setPrivateChatTargetId(null);
                }}
              />
            </div>
          </div>
        )}

        {/* GIFT MODAL OVERLAY */}
        {activePanel === 'gifts' && (
          <NoxGiftModal
            session={session}
            players={room.players}
            hostUid={room.hostUid}
            hostName={room.hostName}
            gifts={gifts}
            walletBalanceNxc={walletBalanceNxc}
            initialTargetUid={giftTargetId}
            onRefreshWallet={onRefreshWallet}
            onOpenWalletTab={onOpenWalletTab}
            onGiftSent={(payload) => onSendAction('send_gift_event', payload)}
            onClose={() => setActivePanel('none')}
          />
        )}

        {/* CHARACTER CARD STUDIO OVERLAY */}
        {activePanel === 'studio' && (
          <NoxCharacterStudioModal
            myPlayer={myPlayer}
            fallbackAvatarUrl={session.profile.avatarUrl}
            localStream={localStream}
            onSelectFrame={(frameStyle: KissFrameStyle) => onSendAction('frame_select', { frameStyle })}
            onToggleHiddenIdentity={(hidden) => onSendAction('toggle_hidden_identity', { hiddenIdentity: hidden })}
            onToggleMedia={onToggleMedia}
            onClose={() => setActivePanel('none')}
          />
        )}

        {/* 1v1 PK SETUP MODAL */}
        <NoxPkSetupModal
          open={activePanel === 'pk_setup'}
          mode="room_players"
          candidates={room.players.map((p) => ({
            uid: p.uid,
            name: p.hiddenIdentity && p.uid !== session.uid ? `مقنع #${p.seat}` : p.displayName,
            avatar: p.hiddenIdentity && p.uid !== session.uid ? undefined : p.avatarUrl,
          }))}
          onLaunch={({ redUid, blueUid, durationSec, penaltyText }) => {
            onSendAction('pk_start', { redUid, blueUid, durationSec, penaltyText });
            flashNotice('⚔️ انطلقت مواجهة الـ PK المباشرة! كل هدية تحرك الشريط فوراً.');
          }}
          onClose={() => setActivePanel('none')}
        />

        {/* INVITE FRIENDS OVERLAY */}
        {activePanel === 'invite' && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-3xl nox-glass-panel nox-double-gold p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-sky-300" />
                  <span>دعوة أصدقاء للغرفة</span>
                </span>
                <button type="button" onClick={() => setActivePanel('none')} className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                شارك رابط الغرفة المباشر أو رمز الدعوة مع أصدقائك للانضمام فوراً ({room.playerCount}/{room.maxPlayers} لاعبين).
              </p>
              {room.inviteCode && (
                <div className="p-3 rounded-2xl bg-black/55 border border-amber-400/40 text-center">
                  <div className="text-[10px] text-slate-400">رمز الدعوة</div>
                  <div className="text-lg font-mono-num font-black text-amber-300 tracking-widest mt-0.5">{room.inviteCode}</div>
                </div>
              )}
              <button
                type="button"
                onClick={handleCopyInvite}
                className="w-full min-h-[40px] rounded-xl nox-gold-cta text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                <span>{copiedInvite ? 'تم نسخ رابط الدعوة ✓' : 'نسخ الدعوة ومشاركتها'}</span>
              </button>
            </div>
          </div>
        )}

        {/* PLAYERS LIST PANEL */}
        {activePanel === 'players' && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md max-h-[80vh] rounded-3xl nox-glass-panel nox-double-gold flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                <span className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
                  <Users className="w-4 h-4" />
                  <span>اللاعبون المتصلون ({room.players.length}/{room.maxPlayers})</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 overflow-y-auto divide-y divide-white/10">
                {room.players.map((m) => (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => {
                      setActivePanel('none');
                      setSelectedMember(m);
                    }}
                    className="w-full py-2.5 flex items-center justify-between gap-2 text-start hover:bg-white/5 px-2 rounded-xl cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarWithFrame
                        src={m.avatarUrl}
                        name={m.displayName}
                        level={m.level}
                        size="sm"
                        isOnline={m.connected}
                        gender={m.gender}
                        hiddenIdentity={m.hiddenIdentity}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate flex items-center gap-1">
                          <span>{m.hiddenIdentity && m.uid !== session.uid ? `مقنع #${m.seat}` : m.displayName}</span>
                          <NoxLevelVerificationBadge level={m.level} size="xs" />
                          {room.hostUid === m.uid && <Crown className="w-3 h-3 text-amber-300" />}
                          {m.isModerator && <Shield className="w-3 h-3 text-purple-300" />}
                        </div>
                        <div className="text-[10px] font-mono-num text-amber-300">
                          مقعد #{m.seat} · {m.camOn ? '📷' : ''} {m.micOn ? '🎙️' : ''}
                        </div>
                      </div>
                    </div>
                    <NoxLevelBadge level={m.level} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* MEMBER PROFILE, MODERATION, DM & REPORT MODAL */}
        {selectedMember && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl bg-[#10131C] nox-double-gold p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <AvatarWithFrame
                    src={selectedMember.avatarUrl}
                    name={selectedMember.displayName}
                    level={selectedMember.level}
                    size="lg"
                    isOnline={selectedMember.connected}
                    gender={selectedMember.gender}
                    hiddenIdentity={selectedMember.hiddenIdentity && selectedMember.uid !== session.uid}
                  />
                  <div>
                    <h4 className="font-display font-extrabold text-base text-white flex items-center gap-1.5">
                      <span>
                        {selectedMember.hiddenIdentity && selectedMember.uid !== session.uid
                          ? `لاعب مقنع #${selectedMember.seat}`
                          : selectedMember.displayName}
                      </span>
                      <NoxLevelVerificationBadge level={selectedMember.level} size="sm" />
                    </h4>
                    <div className="text-xs font-mono-num text-amber-300 mt-0.5">
                      مقعد #{selectedMember.seat} · {selectedMember.gender === 'female' ? '♀ أنثى' : '♂ ذكر'}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1">
                      <NoxLevelBadge level={selectedMember.level} />
                      {room.hostUid === selectedMember.uid && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-200">HOST</span>
                      )}
                      {selectedMember.isModerator && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-500/20 text-purple-200">MOD</span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMember(null)}
                  className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {selectedMember.uid !== session.uid ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGiftTargetId(selectedMember.uid);
                        setSelectedMember(null);
                        setActivePanel('gifts');
                      }}
                      className="min-h-[42px] rounded-xl nox-gold-cta text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Gift className="w-4 h-4" />
                      <span>إرسال هدية</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPrivateChatTargetId(selectedMember.uid);
                        onClearUnreadDm();
                        setSelectedMember(null);
                        setActivePanel('private_chat');
                      }}
                      className="min-h-[42px] rounded-xl nox-purple-emerald-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>دردشة خاصة سرية</span>
                    </button>
                  </div>

                  {/* Report user */}
                  <div className="flex gap-1.5 pt-1">
                    <input
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      placeholder="سبب الإبلاغ للإدارة..."
                      className="flex-1 h-9 px-2.5 rounded-lg bg-black/50 border border-white/10 text-[11px] text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleReportMember(selectedMember.uid)}
                      className="h-9 px-3 rounded-lg bg-rose-900/50 hover:bg-rose-800 border border-rose-500/40 text-[11px] font-bold text-rose-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                      <span>إبلاغ</span>
                    </button>
                  </div>

                  {/* Host / Moderator Controls */}
                  {canModerate && selectedMember.uid !== room.hostUid && (
                    <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                      {isHostOrAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            onSendAction('host_toggle_mod', { targetUid: selectedMember.uid });
                            setSelectedMember(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-purple-600/30 border border-purple-400/40 text-purple-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Shield className="w-3 h-3" />
                          <span>{selectedMember.isModerator ? 'سحب الإشراف' : 'ترقية لمشرف'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onSendAction('host_kick', { targetUid: selectedMember.uid });
                          setSelectedMember(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600/30 text-rose-200 text-xs font-semibold cursor-pointer"
                      >
                        طرد من الغرفة
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSendAction('host_ban', { targetUid: selectedMember.uid });
                          setSelectedMember(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-700/50 text-rose-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Ban className="w-3 h-3" />
                        <span>حظر</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMember(null);
                      setActivePanel('studio');
                    }}
                    className="min-h-[40px] rounded-xl nox-gold-cta text-xs font-extrabold cursor-pointer"
                  >
                    تخصيص الكارت والكاميرا
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendAction('player_state', { state: selectedMember.state === 'Away' ? 'Active' : 'Away' })}
                    className="min-h-[40px] rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer"
                  >
                    {selectedMember.state === 'Away' ? 'العودة للنشاط' : 'وضع الابتعاد'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SHARED ROOM MUSIC PLAYER & QUEUE MODAL */}
        {activePanel === 'music' && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0E111A] nox-double-gold overflow-hidden shadow-2xl">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="font-display font-extrabold text-sm text-white truncate">
                    مشغل موسيقى الغرفة المتزامن
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    {room.musicState.controlPermission === 'host_only'
                      ? 'التحكم مقصور على مضيف الغرفة والمشرفين'
                      : 'التحكم متاح لجميع أعضاء الغرفة'}
                    {room.musicState.updatedBy ? ` · آخر تحديث: ${room.musicState.updatedBy}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isHostOrAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendAction('music_control', {
                          controlPermission: room.musicState.controlPermission === 'host_only' ? 'everyone' : 'host_only',
                        })
                      }
                      className="px-2.5 h-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[10px] font-bold text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Lock className="w-3 h-3" />
                      <span>{room.musicState.controlPermission === 'host_only' ? 'المضيف فقط' : 'للجميع'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLocalMusicMuted(!localMusicMuted)}
                    className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer"
                    title="كتم محلي"
                  >
                    {localMusicMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel('none')}
                    className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-4 overflow-y-auto">
                {/* Active Track Controls */}
                {currentTrack && (
                  <div className="p-3.5 rounded-2xl bg-gradient-to-r from-purple-950/60 to-black/60 border border-[#D4AF37]/40 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {currentTrack.artworkUrl ? (
                          <img src={currentTrack.artworkUrl} alt={currentTrack.title} className="w-11 h-11 rounded-xl object-cover shrink-0" />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-purple-600/35 border border-purple-400/40 flex items-center justify-center shrink-0">
                            <Music className="w-5 h-5 text-amber-300" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-white truncate">{currentTrack.title}</div>
                          <div className="text-[11px] text-slate-300 truncate">{currentTrack.artist} · {currentTrack.duration}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={!canControlMusic}
                          onClick={() => onSendAction('music_control', { prevTrack: true })}
                          className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <SkipBack className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!canControlMusic}
                          onClick={() => onSendAction('music_control', { isPlaying: !room.musicState.isPlaying })}
                          className="w-10 h-10 rounded-full nox-gold-cta flex items-center justify-center disabled:opacity-40 cursor-pointer shadow"
                        >
                          {room.musicState.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          disabled={!canControlMusic}
                          onClick={() => onSendAction('music_control', { nextTrack: true })}
                          className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <SkipForward className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Volume & Synced Position Sliders */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[10px] text-slate-300">
                      <label className="flex items-center gap-2">
                        <Volume2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span className="shrink-0">الصوت {roomVolume}%</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={roomVolume}
                          disabled={!canControlMusic}
                          onChange={(e) => onSendAction('music_control', { volume: Number(e.target.value) })}
                          className="flex-1 accent-amber-400"
                        />
                      </label>
                      <label className="flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                        <span className="shrink-0">{room.musicState.positionSec || 0}ث</span>
                        <input
                          type="range"
                          min={0}
                          max={Math.max(30, currentTrack.durationSec || 180)}
                          value={room.musicState.positionSec || 0}
                          disabled={!canControlMusic}
                          onChange={(e) => onSendAction('music_control', { positionSec: Number(e.target.value) })}
                          className="flex-1 accent-purple-400"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {currentTrack?.sourceType === 'youtube' && room.musicState.isPlaying && (
                  <iframe
                    title="NOX Room YouTube Player"
                    className="w-full h-40 rounded-2xl border border-white/15"
                    src={`https://www.youtube.com/embed/${currentTrack.mediaRef.replace(/^.*(?:v=|youtu\.be\/)([^&?]+).*$/, '$1')}?autoplay=1&mute=${localMusicMuted ? 1 : 0}`}
                    allow="autoplay; encrypted-media"
                  />
                )}

                {/* Search Music */}
                <form onSubmit={handleMusicSearch} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                    <input
                      value={musicSearchQ}
                      onChange={(e) => setMusicSearchQ(e.target.value)}
                      placeholder="ابحث باسم الأغنية أو الفنان..."
                      className="w-full h-10 ps-9 pe-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white outline-none focus:border-purple-400"
                    />
                  </div>
                  <button type="submit" disabled={searchingMusic} className="h-10 px-4 rounded-xl nox-purple-emerald-cta text-xs font-bold cursor-pointer">
                    {searchingMusic ? '...' : 'بحث'}
                  </button>
                </form>

                {musicResults.length > 0 && (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {musicResults.map((tr) => (
                      <div key={tr.id} className="p-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {tr.artworkUrl && <img src={tr.artworkUrl} alt={tr.title} className="w-9 h-9 rounded-lg object-cover shrink-0" />}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{tr.title}</div>
                            <div className="text-[11px] text-slate-400 truncate">{tr.artist}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!canControlMusic}
                          onClick={() => {
                            onSendAction('music_queue_add', { track: tr, playNow: true });
                            flashNotice(`تمت إضافة وتشغيل "${tr.title}"`);
                          }}
                          className="px-3 py-1.5 rounded-lg nox-gold-cta text-[11px] font-extrabold shrink-0 disabled:opacity-40 cursor-pointer"
                        >
                          + تشغيل
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add YouTube Track */}
                <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                  <div className="text-xs font-bold text-purple-200">أو إضافة رابط يوتيوب</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      value={youtubeTitle}
                      onChange={(e) => setYoutubeTitle(e.target.value)}
                      placeholder="اسم الأغنية..."
                      className="h-9 px-3 rounded-lg bg-[#141722] border border-white/10 text-xs text-white"
                    />
                    <input
                      value={youtubeUrl}
                      onChange={(e) => setYoutubeUrl(e.target.value)}
                      placeholder="https://youtube.com/watch?v=..."
                      className="h-9 px-3 rounded-lg bg-[#141722] border border-white/10 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={!canControlMusic || !youtubeUrl.trim() || !youtubeTitle.trim()}
                      onClick={() => {
                        onSendAction('music_queue_add', {
                          track: {
                            title: youtubeTitle.trim(),
                            artist: 'YouTube',
                            duration: '03:30',
                            durationSec: 210,
                            sourceType: 'youtube',
                            mediaRef: youtubeUrl.trim(),
                          },
                          playNow: true,
                        });
                        setYoutubeTitle('');
                        setYoutubeUrl('');
                      }}
                      className="h-9 px-3 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-bold text-white disabled:opacity-45 cursor-pointer"
                    >
                      تشغيل يوتيوب
                    </button>
                  </div>
                </div>

                {/* Playlist Queue */}
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-amber-200">قائمة التشغيل ({queue.length})</div>
                  {queue.map((q, idx) => {
                    const isCurrent = idx === room.musicState.trackIndex % Math.max(1, queue.length);
                    return (
                      <div
                        key={q.id}
                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                          isCurrent ? 'bg-purple-700/35 border-[#D4AF37]/60' : 'bg-white/5 border-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={!canControlMusic}
                          onClick={() => onSendAction('music_control', { trackIndex: idx, isPlaying: true })}
                          className="min-w-0 flex-1 text-start truncate cursor-pointer"
                        >
                          <span className="font-mono-num text-amber-300 me-2">#{idx + 1}</span>
                          <span className="font-bold text-white">{q.title}</span>
                          <span className="text-slate-400 ms-1.5">· {q.artist}</span>
                        </button>
                        {canControlMusic && queue.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onSendAction('music_queue_remove', { trackId: q.id })}
                            className="text-slate-400 hover:text-rose-400 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ROOM SETTINGS & BACKGROUND MODAL */}
        {activePanel === 'settings' && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-3xl bg-[#10131C] nox-double-gold p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h4 className="font-display font-extrabold text-sm text-amber-200">تخصيص خلفية وإعدادات الغرفة</h4>
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="w-8 h-8 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!isHostOrAdmin ? (
                <p className="text-xs text-slate-300">
                  فقط مضيف الغرفة يمكنه تعديل عنوان الغرفة والخلفيات، بينما يمكنك تخصيص إطار الكارت والكاميرا من استوديو الكارت.
                </p>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] text-slate-400">عنوان الغرفة</label>
                    <input
                      value={roomTitleEdit}
                      onChange={(e) => setRoomTitleEdit(e.target.value)}
                      className="w-full h-10 px-3 mt-1 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400">خلفيات NOX الجاهزة</label>
                    <div className="grid grid-cols-2 gap-2 mt-1.5 max-h-44 overflow-y-auto">
                      {BACKGROUND_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setBgPreset(p.id);
                            setBgCustomUrl('');
                          }}
                          className={`p-2.5 rounded-xl border text-xs font-bold text-start cursor-pointer ${
                            bgPreset === p.id && !bgCustomUrl ? 'border-[#D4AF37] text-amber-200' : 'border-white/10 text-slate-300'
                          }`}
                          style={getNoxBackgroundStyle(p.id)}
                        >
                          {p.nameAr}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400">أو رفع صورة خلفية من جهازك</label>
                    <div className="flex items-center gap-2 mt-1">
                      <label className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                        <ImageIcon className="w-4 h-4 text-emerald-300" />
                        <span>اختيار صورة</span>
                        <input type="file" accept="image/*" onChange={handleUploadBgFile} className="hidden" />
                      </label>
                      {bgCustomUrl && (
                        <button
                          type="button"
                          onClick={() => setBgCustomUrl('')}
                          className="px-3 py-1.5 rounded-lg bg-rose-600/30 text-rose-200 text-xs cursor-pointer"
                        >
                          إزالة الصورة
                        </button>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onSendAction('room_settings', {
                        title: roomTitleEdit,
                        backgroundPreset: bgPreset,
                        backgroundUrl: bgCustomUrl,
                      });
                      setActivePanel('none');
                      flashNotice('تم تحديث خلفية وإعدادات الغرفة بنجاح.');
                    }}
                    className="w-full min-h-[42px] rounded-xl nox-gold-cta text-xs font-extrabold cursor-pointer"
                  >
                    حفظ وتطبيق على الغرفة
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
