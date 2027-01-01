import React, { useEffect, useMemo, useRef, useState } from 'react';
import AgoraRTC, { IAgoraRTCClient, IMicrophoneAudioTrack } from 'agora-rtc-sdk-ng';
import {
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coins,
  Crown,
  Flag,
  Gift,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  ListMusic,
  Lock,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Moon,
  Music,
  Plus,
  Power,
  RotateCw,
  Search,
  Send,
  Shuffle,
  SkipForward,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppLang, WesalUser } from '../../types/wesal';
import { NoxOverviewResponse, NoxRoomMember, NoxRoomState, NoxSpinGameState } from '../../types/nox';
import { apiFetch } from '../../lib/api';
import { AvatarWithFrame } from '../AvatarWithFrame';
import { NoxGiftModal } from './NoxGiftModal';
import { NoxPlayerCard } from './NoxPlayerCard';
import { NoxFloatingPrivateChat } from './NoxFloatingPrivateChat';
import { NoxCharacterStudioModal } from './NoxCharacterStudioModal';
import { NoxCrystalBottle, NoxGiftStageOverlay, NoxLevelBadge, getNoxBackgroundStyle } from './noxVisuals';
import { playBottleSpinSound, playBottleStopSound, playPassSound, playVirtualKissSound } from '../../lib/noxSound';

interface NoxRoomStageProps {
  lang: AppLang;
  currentUser: WesalUser;
  roomState: NoxRoomState;
  overview: NoxOverviewResponse;
  wsEvents: any[];
  unreadDmCount: number;
  onRefreshRoom: () => void;
  onRefreshOverview: () => void;
  onLeaveRoom: () => void;
  onRandomHop: () => void;
  onOpenPrivateChat: (targetUserId?: string) => void;
  onOpenWalletTab: () => void;
}

type DockPanel = 'none' | 'menu' | 'private_chat' | 'music' | 'gifts' | 'players' | 'results' | 'settings' | 'studio';

const ROOM_EMOTES = [
  { key: 'wave', icon: '👋', ar: 'تحية', en: 'Wave' },
  { key: 'dance', icon: '💃', ar: 'رقص', en: 'Dance' },
  { key: 'wink', icon: '😉', ar: 'غمزة', en: 'Wink' },
  { key: 'kiss_blow', icon: '💋', ar: 'قبلة', en: 'Kiss' },
  { key: 'cheers', icon: '🥂', ar: 'نخب', en: 'Cheers' },
  { key: 'heart_eyes', icon: '😍', ar: 'إعجاب', en: 'Adore' },
  { key: 'laugh', icon: '😄', ar: 'ضحك', en: 'Laugh' },
];

// Explicit 12 perimeter slots on a 4x4 grid surrounding the 2x2 center arena
const PERIMETER_SLOTS: { col: number; row: number }[] = [
  { col: 1, row: 1 },
  { col: 2, row: 1 },
  { col: 3, row: 1 },
  { col: 4, row: 1 },
  { col: 4, row: 2 },
  { col: 4, row: 3 },
  { col: 4, row: 4 },
  { col: 3, row: 4 },
  { col: 2, row: 4 },
  { col: 1, row: 4 },
  { col: 1, row: 3 },
  { col: 1, row: 2 },
];

export const NoxRoomStage: React.FC<NoxRoomStageProps> = ({
  lang,
  currentUser,
  roomState,
  overview,
  wsEvents,
  unreadDmCount,
  onRefreshRoom,
  onRefreshOverview,
  onLeaveRoom,
  onRandomHop,
  onOpenPrivateChat,
  onOpenWalletTab,
}) => {
  const { room, members, messages, music, viewerMembership } = roomState;

  const [fullScreen, setFullScreen] = useState(false);
  const [activePanel, setActivePanel] = useState<DockPanel>('none');
  const [privateChatTargetId, setPrivateChatTargetId] = useState<string | null>(null);
  const [chatExpanded, setChatExpanded] = useState(true);
  const [showEmoteBar, setShowEmoteBar] = useState(false);

  const [chatText, setChatText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const [giftTargetId, setGiftTargetId] = useState<string | null>(null);
  const [activeGiftOverlay, setActiveGiftOverlay] = useState<any>(null);

  const [selectedMember, setSelectedMember] = useState<NoxRoomMember | null>(null);
  const [revealNote, setRevealNote] = useState('');
  const [reportReason, setReportReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Spin the Bottle Live Synced State
  const [spinState, setSpinState] = useState<NoxSpinGameState>(roomState.spinGame);
  const [spinCountdownSec, setSpinCountdownSec] = useState<number>(roomState.spinGame?.decisionRemainingSec || 0);
  const [spinningRequest, setSpinningRequest] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [kissCelebrationPair, setKissCelebrationPair] = useState<{ spinnerId: string | null; targetId: string | null } | null>(null);

  // Live Card Emotes & Speech Bubbles
  const [cardEmotes, setCardEmotes] = useState<Record<string, { emote: string; expiresAt: number }>>({});
  const [speechBubbles, setSpeechBubbles] = useState<Record<string, { text: string; expiresAt: number }>>({});
  const seenMsgIdsRef = useRef<Set<string>>(new Set(messages.map((m) => m.id)));

  // Music Player & Queue Drawer
  const [musicSearchQ, setMusicSearchQ] = useState('');
  const [musicResults, setMusicResults] = useState<any[]>([]);
  const [searchingMusic, setSearchingMusic] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [musicMuted, setMusicMuted] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Room Settings / Background Drawer
  const [bgPreset, setBgPreset] = useState(room.backgroundPreset);
  const [bgCustomUrl, setBgCustomUrl] = useState(room.backgroundUrl || '');
  const [roomTitleEdit, setRoomTitleEdit] = useState(room.title);

  // Optional Agora Room Audio
  const [voiceActive, setVoiceActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const agoraClientRef = useRef<IAgoraRTCClient | null>(null);
  const localMicRef = useRef<IMicrophoneAudioTrack | null>(null);

  const lastWsEvtRef = useRef<any>(wsEvents.length > 0 ? wsEvents[wsEvents.length - 1] : null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBgPreset(room.backgroundPreset);
    setBgCustomUrl(room.backgroundUrl || '');
    setRoomTitleEdit(room.title);
    setSpinState(roomState.spinGame);
  }, [room.id, room.backgroundPreset, room.backgroundUrl, room.title, roomState.spinGame]);

  // Smoothly tick 10-second Spin the Bottle countdown
  useEffect(() => {
    const computeRemaining = () => {
      if (spinState?.phase === 'awaiting_decision' && spinState.decisionDeadlineAt) {
        const ms = new Date(spinState.decisionDeadlineAt).getTime() - Date.now();
        setSpinCountdownSec(Math.max(0, Math.ceil(ms / 1000)));
      } else {
        setSpinCountdownSec(0);
      }
    };
    computeRemaining();
    const iv = setInterval(computeRemaining, 250);
    return () => clearInterval(iv);
  }, [spinState?.phase, spinState?.decisionDeadlineAt]);

  // Populate speech bubbles above cards on fresh incoming chat messages
  useEffect(() => {
    const now = Date.now();
    const updates: Record<string, { text: string; expiresAt: number }> = {};
    for (const m of messages) {
      if (seenMsgIdsRef.current.has(m.id)) continue;
      seenMsgIdsRef.current.add(m.id);
      if (m.msgType === 'system') continue;
      const ageMs = now - new Date(m.createdAt).getTime();
      if (ageMs < 18_000) {
        updates[m.userId] = { text: m.content, expiresAt: now + 7500 };
      }
    }
    if (Object.keys(updates).length > 0) {
      setSpeechBubbles((prev) => ({ ...prev, ...updates }));
    }
  }, [messages]);

  // Cleanup expired bubbles & emotes periodically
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

  // Process incoming WebSocket room events
  useEffect(() => {
    if (wsEvents.length === 0) return;
    const lastIdx = lastWsEvtRef.current ? wsEvents.indexOf(lastWsEvtRef.current) : -1;
    const fresh = lastIdx >= 0 ? wsEvents.slice(lastIdx + 1) : wsEvents.slice(-1);
    if (fresh.length === 0) return;
    lastWsEvtRef.current = wsEvents[wsEvents.length - 1];

    for (const evt of fresh) {
      if (evt.roomId && evt.roomId !== room.id) continue;
      if (evt.type === 'nox:gift' && evt.giftEvent) {
        setActiveGiftOverlay(evt.giftEvent);
        setTimeout(() => setActiveGiftOverlay(null), 3800);
        onRefreshRoom();
        onRefreshOverview();
      } else if (evt.type === 'nox:spin_started' && evt.spinGame) {
        setSpinState(evt.spinGame);
        setKissCelebrationPair(null);
        if (!sfxMuted) playBottleSpinSound();
      } else if (evt.type === 'nox:spin_landed' && evt.spinGame) {
        setSpinState(evt.spinGame);
        if (!sfxMuted) playBottleStopSound();
      } else if (evt.type === 'nox:spin_resolved' && evt.spinGame) {
        setSpinState(evt.spinGame);
        if (evt.spinGame.lastOutcome === 'kiss') {
          if (!sfxMuted) playVirtualKissSound();
          setKissCelebrationPair({
            spinnerId: evt.spinnerUserId || evt.spinGame.spinnerUserId,
            targetId: evt.targetUserId || evt.spinGame.targetUserId,
          });
          setTimeout(() => setKissCelebrationPair(null), 4000);
        } else {
          if (!sfxMuted) playPassSound();
        }
        onRefreshRoom();
      } else if (evt.type === 'nox:spin_sync' && evt.spinGame) {
        setSpinState(evt.spinGame);
      } else if (evt.type === 'nox:card_action' && evt.userId && evt.emote) {
        setCardEmotes((prev) => ({
          ...prev,
          [evt.userId]: { emote: evt.emote, expiresAt: Date.now() + 5000 },
        }));
      } else if (
        evt.type === 'nox:message' ||
        evt.type === 'nox:message_deleted' ||
        evt.type === 'nox:room_state_changed' ||
        evt.type === 'nox:music_sync'
      ) {
        onRefreshRoom();
      } else if (evt.type === 'nox:kicked' && evt.roomId === room.id) {
        setActionError(evt.reason || (lang === 'ar' ? 'تم إخراجك من الغرفة' : 'Removed from room'));
        onLeaveRoom();
      }
    }
  }, [wsEvents, room.id, sfxMuted]);

  useEffect(() => {
    if (chatExpanded) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, chatExpanded]);

  // Sync audio playback with active room track
  useEffect(() => {
    const track = music.currentTrack;
    const el = audioRef.current;
    if (!track || track.sourceType !== 'itunes_preview') {
      if (el) {
        el.pause();
        el.removeAttribute('src');
      }
      return;
    }

    if (el) {
      if (el.src !== track.mediaRef) {
        el.src = track.mediaRef;
        el.currentTime = Math.min(28, Math.max(0, track.elapsedSec % 30));
      }
      el.muted = musicMuted;
      el.play().catch(() => {});
    }
  }, [music.currentTrack?.id, musicMuted]);

  // Poll music track advance when current track reaches end
  useEffect(() => {
    const track = music.currentTrack;
    if (!track) return;
    const remainingMs = Math.max(2000, (track.durationSec - track.elapsedSec) * 1000 + 800);
    const timer = setTimeout(() => {
      apiFetch(`/nox/rooms/${room.id}/music/advance`, { method: 'POST', body: JSON.stringify({}) })
        .then(() => onRefreshRoom())
        .catch(() => {});
    }, remainingMs);
    return () => clearTimeout(timer);
  }, [music.currentTrack?.id]);

  // Cleanup Agora room voice on unmount
  useEffect(() => {
    return () => {
      localMicRef.current?.close();
      agoraClientRef.current?.leave().catch(() => {});
    };
  }, []);

  const flashNotice = (msg: string) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(null), 4000);
  };

  const flashError = (msg: string) => {
    setActionError(msg);
    setTimeout(() => setActionError(null), 5000);
  };

  const handleSpinBottle = async () => {
    if (spinningRequest) return;
    setSpinningRequest(true);
    try {
      const res = await apiFetch<{ spinGame: NoxSpinGameState }>(`/nox/rooms/${room.id}/spin`, {
        method: 'POST',
      });
      if (res.spinGame) {
        setSpinState(res.spinGame);
        setKissCelebrationPair(null);
      }
    } catch (err: any) {
      flashError(err.message);
    } finally {
      setSpinningRequest(false);
    }
  };

  const handleRespondSpin = async (action: 'kiss' | 'pass') => {
    try {
      const res = await apiFetch<{ spinGame: NoxSpinGameState }>(`/nox/rooms/${room.id}/spin/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      if (res.spinGame) setSpinState(res.spinGame);
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleSendEmote = async (emoteKey: string) => {
    setShowEmoteBar(false);
    setCardEmotes((prev) => ({
      ...prev,
      [currentUser.id]: { emote: emoteKey, expiresAt: Date.now() + 5000 },
    }));
    try {
      await apiFetch(`/nox/rooms/${room.id}/emote`, {
        method: 'POST',
        body: JSON.stringify({ emote: emoteKey }),
      });
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim() || sendingMsg) return;
    setSendingMsg(true);
    try {
      await apiFetch(`/nox/rooms/${room.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: chatText.trim() }),
      });
      setChatText('');
      onRefreshRoom();
    } catch (err: any) {
      flashError(err.message);
    } finally {
      setSendingMsg(false);
    }
  };

  const handleDeleteRoomMessage = async (messageId: string) => {
    try {
      await apiFetch(`/nox/rooms/${room.id}/messages/${messageId}`, { method: 'DELETE' });
      onRefreshRoom();
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleMusicSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (musicSearchQ.trim().length < 2) return;
    setSearchingMusic(true);
    try {
      const res = await apiFetch<{ tracks: any[] }>(`/nox/music/search?q=${encodeURIComponent(musicSearchQ.trim())}`);
      setMusicResults(res.tracks || []);
    } catch (err: any) {
      flashError(err.message);
    } finally {
      setSearchingMusic(false);
    }
  };

  const handleQueueTrack = async (track: any) => {
    try {
      await apiFetch(`/nox/rooms/${room.id}/music/queue`, {
        method: 'POST',
        body: JSON.stringify(track),
      });
      flashNotice(lang === 'ar' ? `تمت إضافة "${track.title}" لقائمة التشغيل` : `Added "${track.title}" to queue`);
      onRefreshRoom();
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleSaveRoomSettings = async () => {
    try {
      await apiFetch(`/nox/rooms/${room.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: roomTitleEdit,
          backgroundPreset: bgPreset,
          backgroundUrl: bgCustomUrl,
        }),
      });
      setActivePanel('none');
      flashNotice(lang === 'ar' ? 'تم تحديث خلفية وإعدادات الغرفة' : 'Room settings updated');
      onRefreshRoom();
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleUploadBgFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) {
      flashError(lang === 'ar' ? 'الحد الأقصى لحجم صورة الخلفية 2 ميجابايت' : 'Max background image size is 2MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setBgCustomUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleModerate = async (targetUserId: string, action: string) => {
    try {
      await apiFetch(`/nox/rooms/${room.id}/moderate`, {
        method: 'POST',
        body: JSON.stringify({ targetUserId, action }),
      });
      setSelectedMember(null);
      onRefreshRoom();
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleReportMember = async (targetUserId: string) => {
    if (!reportReason.trim()) return;
    try {
      await apiFetch('/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'user',
          targetId: targetUserId,
          reason: `[NOX Room ${room.title}] ${reportReason.trim()}`,
        }),
      });
      setReportReason('');
      flashNotice(lang === 'ar' ? 'تم إرسال البلاغ للإدارة للمراجعة' : 'Report submitted for moderation review');
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleRequestIdReveal = async (recipientId: string) => {
    try {
      await apiFetch('/nox/id-reveal/request', {
        method: 'POST',
        body: JSON.stringify({ recipientId, note: revealNote }),
      });
      setRevealNote('');
      flashNotice(lang === 'ar' ? 'تم إرسال طلب كشف الـ ID للعضوة — بانتظار موافقتها' : 'ID-reveal request sent');
      setSelectedMember(null);
      onRefreshRoom();
      onRefreshOverview();
    } catch (err: any) {
      flashError(err.message);
    }
  };

  const handleToggleRoomVoice = async () => {
    if (voiceActive) {
      localMicRef.current?.close();
      localMicRef.current = null;
      await agoraClientRef.current?.leave().catch(() => {});
      agoraClientRef.current = null;
      setVoiceActive(false);
      return;
    }

    try {
      const tok = await apiFetch<{ appId: string | null; token: string | null; channelName: string; agoraUid: number; agoraConfigured: boolean }>(
        `/nox/rooms/${room.id}/agora-token`,
        { method: 'POST' }
      );
      if (!tok.agoraConfigured || !tok.appId) {
        flashError(lang === 'ar' ? 'مكالمات الصوت للغرف تحتاج إعداد AGORA_APP_ID على الخادم' : 'Agora App ID not configured');
        return;
      }
      const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
      agoraClientRef.current = client;
      client.on('user-published', async (user, mediaType) => {
        await client.subscribe(user, mediaType);
        if (mediaType === 'audio') user.audioTrack?.play();
      });
      await client.join(tok.appId, tok.channelName, tok.token, tok.agoraUid);
      const mic = await AgoraRTC.createMicrophoneAudioTrack();
      localMicRef.current = mic;
      await client.publish([mic]);
      setVoiceActive(true);
      flashNotice(lang === 'ar' ? 'تم الاتصال بصوت الغرفة عبر Agora' : 'Connected to Agora room voice');
    } catch (err: any) {
      flashError(err.message || 'Voice connection failed');
    }
  };

  const isHostOrAdmin = room.hostUserId === currentUser.id || Boolean(currentUser.adminRole);
  const canModerate = isHostOrAdmin || viewerMembership?.role === 'moderator';

  const tableMembers = useMemo(() => members.filter((m) => !m.isStealthMember), [members]);
  const spinnerMember = tableMembers.find((m) => m.id === spinState?.spinnerUserId) || null;
  const targetMember = tableMembers.find((m) => m.id === spinState?.targetUserId) || null;
  const canSpin =
    tableMembers.length >= 2 &&
    (spinState?.phase === 'idle' || spinState?.phase === 'resolved') &&
    !spinningRequest;
  const isDecisionForMe = spinState?.phase === 'awaiting_decision' && spinState?.targetUserId === currentUser.id;
  const showCenterDuelCards =
    (spinState?.phase === 'awaiting_decision' || (spinState?.phase === 'resolved' && Boolean(kissCelebrationPair))) &&
    Boolean(spinnerMember && targetMember);

  const renderCardSlot = (member: NoxRoomMember, compact = false) => {
    const isSelf = member.id === currentUser.id;
    const isSpinner = spinState?.spinnerUserId === member.id && spinState?.phase !== 'idle';
    const isTarget = spinState?.targetUserId === member.id && (spinState?.phase === 'awaiting_decision' || spinState?.phase === 'spinning');
    const isKissCelebration =
      Boolean(kissCelebrationPair) &&
      (member.id === kissCelebrationPair?.spinnerId || member.id === kissCelebrationPair?.targetId);
    const liveEmote = cardEmotes[member.id]?.emote || null;
    const bubble = speechBubbles[member.id]?.text || null;

    return (
      <NoxPlayerCard
        member={member}
        lang={lang}
        isSelf={isSelf}
        isSpinner={isSpinner}
        isTarget={isTarget}
        isKissCelebration={isKissCelebration}
        worldType={room.worldType || 'lounge'}
        speechBubble={bubble}
        liveEmote={liveEmote}
        compact={compact}
        onSelect={() => setSelectedMember(member)}
        onQuickGift={() => {
          setGiftTargetId(member.id);
          setActivePanel('gifts');
        }}
        onQuickPrivateChat={() => {
          setPrivateChatTargetId(member.id);
          setActivePanel('private_chat');
        }}
      />
    );
  };

  return (
    <div className={fullScreen ? 'fixed inset-0 z-40 bg-black w-screen h-screen' : 'w-full'}>
      <div
        className={`relative w-full text-white flex flex-col overflow-hidden shadow-2xl ${
          fullScreen ? 'h-full rounded-none' : 'min-h-[calc(100vh-7.5rem)] rounded-3xl border border-[#D4AF37]/35'
        }`}
        style={getNoxBackgroundStyle(room.backgroundPreset, room.backgroundUrl, room.worldType)}
      >
        <audio ref={audioRef} className="hidden" />
        <NoxGiftStageOverlay event={activeGiftOverlay} lang={lang} />

        {/* 1. TOP HUD ROW (Coins + Results Pills + Kiss/Music Counter + Leave Power Icon) */}
        <div className="relative z-20 px-3 pt-3 pb-1.5 flex items-center justify-between gap-1.5 bg-gradient-to-b from-black/75 to-transparent">
          {/* NXC Wallet Pill */}
          <button
            type="button"
            onClick={onOpenWalletTab}
            className="h-9 px-2.5 rounded-full bg-black/55 border border-[#D4AF37]/45 backdrop-blur-md flex items-center gap-1.5 text-xs font-mono-num font-extrabold text-white cursor-pointer shrink-0"
          >
            <span className="w-5 h-5 rounded-full bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center text-[#0B0D14]">
              <Coins className="w-3 h-3" />
            </span>
            <span>{overview.wallet.nxc_balance.toLocaleString()}</span>
            <Plus className="w-3.5 h-3.5 text-amber-400" />
          </button>

          {/* Two Results / Leaderboard Pill Tabs (Trophy + Crown) */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActivePanel(activePanel === 'results' ? 'none' : 'results')}
              className="px-3 py-1 rounded-xl bg-[#2B194D]/85 hover:bg-[#3A2268] border border-purple-400/40 backdrop-blur-md flex flex-col items-center cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5 text-purple-200" />
              <span className="text-[9px] font-bold text-slate-200 leading-tight">{lang === 'ar' ? 'النتائج' : 'Results'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePanel(activePanel === 'players' ? 'none' : 'players')}
              className="px-3 py-1 rounded-xl bg-black/55 hover:bg-black/75 border border-white/15 backdrop-blur-md flex flex-col items-center cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              <span className="text-[9px] font-bold text-slate-200 leading-tight font-mono-num">
                {room.memberCount}/{room.maxCapacity}
              </span>
            </button>
          </div>

          {/* Kiss/Music Pill + Power Exit */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActivePanel('music')}
              className="h-9 px-2.5 rounded-xl bg-black/55 border border-white/15 backdrop-blur-md flex items-center gap-1.5 text-[10px] cursor-pointer"
            >
              <Heart className="w-3.5 h-3.5 text-pink-400 fill-pink-500" />
              <span className="font-mono-num font-bold text-white">{spinState?.kissCount || 0}</span>
              <Music className="w-3 h-3 text-emerald-300" />
            </button>
            <button
              type="button"
              onClick={() => setFullScreen(!fullScreen)}
              title={lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}
              className="w-8 h-8 rounded-full bg-black/65 border border-white/15 flex items-center justify-center cursor-pointer"
            >
              {fullScreen ? <Minimize2 className="w-3.5 h-3.5 text-amber-200" /> : <Maximize2 className="w-3.5 h-3.5 text-slate-200" />}
            </button>
          </div>
        </div>

        {/* 2. EVENTS & ROOM BANNER STRIP (Matching "الأحداث >" + Treasures/Room Banner + Power Button) */}
        <div className="relative z-20 px-3 pb-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActivePanel('studio')}
            className="h-9 px-3 rounded-xl bg-gradient-to-r from-[#4C1D95] to-[#6D28D9] border border-purple-400/50 text-[11px] font-extrabold text-white inline-flex items-center gap-1 shrink-0 cursor-pointer shadow"
          >
            <span>{lang === 'ar' ? 'الأحداث' : 'Studio'}</span>
            {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setActivePanel('music')}
            className="flex-1 h-9 px-3 rounded-xl bg-gradient-to-r from-[#2D1A12]/90 via-[#4B2C18]/85 to-[#1E142D]/90 border border-[#D4AF37]/45 flex items-center justify-between gap-2 min-w-0 cursor-pointer"
          >
            <span className="text-[11px] font-bold text-amber-100 truncate">
              {music.currentTrack ? `♪ ${music.currentTrack.title}` : room.title}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-rose-600/90 text-[9px] font-extrabold text-white shrink-0 font-mono-num">
              {room.worldType === 'beach' ? 'BEACH' : `R${spinState?.roundNumber || 0}`}
            </span>
          </button>

          <button
            type="button"
            onClick={onLeaveRoom}
            title={lang === 'ar' ? 'خروج من الغرفة' : 'Leave Room'}
            className="w-9 h-9 rounded-full bg-black/75 hover:bg-rose-900 border border-white/15 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Power className="w-4 h-4 text-white" />
          </button>
        </div>

        {/* Inline Feedback Banners */}
        {(actionError || actionNotice) && (
          <div className="relative z-30 px-3 pb-1">
            {actionError && (
              <div className="rounded-xl bg-rose-950/90 border border-rose-500/60 px-3 py-1.5 text-[11px] font-bold text-rose-100">
                {actionError}
              </div>
            )}
            {actionNotice && (
              <div className="rounded-xl bg-emerald-950/90 border border-emerald-500/60 px-3 py-1.5 text-[11px] font-bold text-emerald-100">
                {actionNotice}
              </div>
            )}
          </div>
        )}

        {/* 3. FULL-WIDTH RESPONSIVE STAGE: 4x4 GAME ARENA + LIVE ROOM CHAT & DOCK */}
        <div className="relative z-10 flex-1 min-h-0 px-3 sm:px-5 pb-3 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* LEFT / PRIMARY STAGE: 4x4 PERIMETER SEATS + 2x2 CENTER SPIN & DUEL ARENA */}
          <div className="lg:col-span-7 flex flex-col items-center justify-center min-h-0">
            <div className="w-full max-w-[580px] mx-auto grid grid-cols-4 grid-rows-4 gap-2 sm:gap-3">
              {/* 12 Perimeter Seats Around the 2x2 Center */}
              {PERIMETER_SLOTS.map((pos, slotIdx) => {
                const member = tableMembers[slotIdx] || null;
                return (
                  <div
                    key={`slot-${slotIdx}`}
                    style={{ gridColumn: pos.col, gridRow: pos.row }}
                    className="relative"
                  >
                    {member ? (
                      renderCardSlot(member)
                    ) : (
                      <div className="w-full aspect-square rounded-2xl bg-white/[0.04] border border-white/10 backdrop-blur-[2px] flex items-center justify-center">
                        {slotIdx < 10 && <Plus className="w-5 h-5 text-white/25" />}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* 2x2 CENTER ARENA: SPIN THE BOTTLE + TWO DUEL CARDS + 10s TIMER */}
              <div
                style={{ gridColumn: '2 / span 2', gridRow: '2 / span 2' }}
                className="flex flex-col items-center justify-center text-center p-1.5 relative"
              >
                {showCenterDuelCards && spinnerMember && targetMember ? (
                  <div className="w-full flex flex-col items-center gap-1.5">
                    <div className="flex flex-col items-center leading-tight">
                      <div className="flex items-center gap-1 text-xs font-mono-num font-extrabold text-white">
                        <Clock className="w-3.5 h-3.5 text-amber-300" />
                        <span>{spinState.phase === 'awaiting_decision' ? spinCountdownSec : '💋'}</span>
                      </div>
                      <div className="text-[11px] font-bold text-slate-200 mt-0.5">
                        {spinState.phase === 'resolved'
                          ? lang === 'ar'
                            ? 'قبلة افتراضية متبادلة! 💋'
                            : 'Virtual Kiss Exchanged! 💋'
                          : isDecisionForMe
                          ? lang === 'ar'
                            ? 'اختر الآن! قبلة أم تمرير؟'
                            : 'Your turn! Kiss or Pass?'
                          : lang === 'ar'
                          ? 'انتظر · اللاعبون يتخذون قراراتهم'
                          : 'Wait · Players are deciding'}
                      </div>
                    </div>

                    {/* Two Center Duel Cards Side-by-Side */}
                    <div className="grid grid-cols-2 gap-2 w-full px-1">
                      {renderCardSlot(spinnerMember, true)}
                      {renderCardSlot(targetMember, true)}
                    </div>

                    {isDecisionForMe && (
                      <div className="flex items-center gap-1.5 w-full px-1 pt-1">
                        <button
                          type="button"
                          onClick={() => handleRespondSpin('kiss')}
                          className="flex-1 py-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-purple-600 text-[11px] font-extrabold text-white inline-flex items-center justify-center gap-1 cursor-pointer shadow-lg"
                        >
                          <Heart className="w-3 h-3 fill-white" />
                          <span>{lang === 'ar' ? 'قبلة' : 'Kiss'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondSpin('pass')}
                          className="flex-1 py-1.5 rounded-xl bg-black/65 border border-white/20 text-[11px] font-bold text-slate-100 cursor-pointer"
                        >
                          {lang === 'ar' ? 'تمرير' : 'Pass'}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1.5">
                    <NoxCrystalBottle angleDeg={spinState?.targetAngleDeg || 0} isSpinning={spinState?.phase === 'spinning'} />
                    <button
                      type="button"
                      disabled={!canSpin}
                      onClick={handleSpinBottle}
                      className="px-4 py-1.5 rounded-full nox-gold-cta text-[11px] font-extrabold inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer shadow-xl"
                    >
                      <RotateCw className={`w-3 h-3 ${spinState?.phase === 'spinning' ? 'animate-spin' : ''}`} />
                      <span>
                        {spinState?.phase === 'spinning'
                          ? lang === 'ar'
                            ? 'تدور...'
                            : 'Spinning...'
                          : tableMembers.length < 2
                          ? lang === 'ar'
                            ? 'بانتظار لاعب'
                            : 'Need 2+'
                          : lang === 'ar'
                          ? 'أدر الزجاجة'
                          : 'SPIN'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: FLOATING PUBLIC CHAT FEED + EMOTES + INPUT & ACTION DOCK */}
          <div className="lg:col-span-5 flex flex-col justify-end min-h-0 lg:bg-black/28 lg:backdrop-blur-md lg:rounded-2xl lg:border lg:border-white/10 lg:p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="hidden lg:inline-block text-[11px] font-bold text-amber-200/90">
                {lang === 'ar' ? 'الدردشة المباشرة في الغرفة' : 'Live Room Chat'}
              </span>
              <button
                type="button"
                onClick={() => setChatExpanded(!chatExpanded)}
                className="ms-auto w-8 h-8 rounded-full bg-black/55 border border-white/15 flex items-center justify-center cursor-pointer"
              >
                {chatExpanded ? <ChevronDown className="w-4 h-4 text-white" /> : <ChevronUp className="w-4 h-4 text-white" />}
              </button>
            </div>

            {chatExpanded && (
              <div className="max-h-52 lg:max-h-none lg:flex-1 overflow-y-auto space-y-2 pe-1 pb-2">
                {messages.map((m) => {
                  const isHighlight = m.msgType === 'gift' || m.msgType === 'system' || m.isRoomHost;
                  const senderMember = members.find((mem) => mem.id === m.userId);
                  return (
                    <div key={m.id} className="flex items-end gap-2">
                      <AvatarWithFrame
                        src={senderMember?.avatarUrl || m.avatarUrl}
                        name={m.displayName}
                        frame={senderMember?.activeFrame}
                        size="sm"
                        isOnline={senderMember?.isOnline}
                        gender={m.gender}
                      />
                      <div
                        className={`flex-1 rounded-2xl px-3 py-2 backdrop-blur-md text-xs relative ${
                          isHighlight
                            ? 'bg-black/62 border border-[#D4AF37]/65'
                            : 'bg-black/48 border border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-extrabold text-white">{m.displayName}</span>
                            <NoxLevelBadge level={m.noxLevel} lang={lang} />
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] font-mono-num text-slate-400">
                              {new Date(m.createdAt).toLocaleTimeString(lang === 'ar' ? 'ar-SA' : 'en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {(m.userId === currentUser.id || canModerate) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteRoomMessage(m.id)}
                                className="text-slate-400 hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-slate-100 mt-0.5 break-words leading-relaxed">{m.content}</p>
                      </div>
                    </div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>
            )}

            {/* Emote Quick Strip */}
            {showEmoteBar && (
              <div className="pb-1.5">
                <div className="rounded-2xl nox-glass-panel border border-[#D4AF37]/45 p-1.5 flex items-center justify-around gap-1">
                  {ROOM_EMOTES.map((em) => (
                    <button
                      key={em.key}
                      type="button"
                      onClick={() => handleSendEmote(em.key)}
                      className="px-2 py-1 rounded-xl hover:bg-white/15 flex flex-col items-center cursor-pointer"
                    >
                      <span className="text-base">{em.icon}</span>
                      <span className="text-[9px] text-slate-200 font-bold">{lang === 'ar' ? em.ar : em.en}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Bottom Input & Action Dock */}
            <div className="pt-1.5 flex items-center gap-2">
              <form onSubmit={handleSendMessage} className="flex-1 h-11 rounded-full bg-white/10 border border-white/15 backdrop-blur-md px-3 flex items-center gap-2">
                <input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  disabled={viewerMembership?.isMuted}
                  placeholder={
                    viewerMembership?.isMuted
                      ? lang === 'ar'
                        ? 'أنت مكتوم'
                        : 'Muted'
                      : lang === 'ar'
                      ? 'رسالة'
                      : 'Message'
                  }
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-300 outline-none min-w-0"
                />
                {chatText.trim() ? (
                  <button type="submit" disabled={sendingMsg} className="text-amber-300 hover:text-amber-200 cursor-pointer">
                    <Send className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowEmoteBar(!showEmoteBar)}
                    title={lang === 'ar' ? 'تفاعلات الكارت' : 'Card Emotes'}
                    className="text-slate-200 hover:text-amber-300 cursor-pointer"
                  >
                    <Moon className="w-4 h-4" />
                  </button>
                )}
              </form>

              <button
                type="button"
                onClick={() => {
                  setGiftTargetId(null);
                  setActivePanel('gifts');
                }}
                title={lang === 'ar' ? 'إرسال هدية' : 'Send Gift'}
                className="w-11 h-11 rounded-full bg-gradient-to-br from-rose-500 via-purple-600 to-amber-500 flex items-center justify-center shadow-lg cursor-pointer shrink-0"
              >
                <Gift className="w-5 h-5 text-white" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setPrivateChatTargetId(null);
                  setActivePanel('private_chat');
                }}
                title={lang === 'ar' ? 'الدردشة الخاصة والمكالمات' : 'Private Chat & Calls'}
                className="relative w-11 h-11 rounded-full bg-black/65 hover:bg-black/80 border border-white/15 flex items-center justify-center cursor-pointer shrink-0"
              >
                <MessageCircle className="w-5 h-5 text-white" />
                {unreadDmCount > 0 && (
                  <span className="absolute -top-1 -end-1 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-[10px] font-mono-num font-extrabold flex items-center justify-center">
                    {unreadDmCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActivePanel(activePanel === 'menu' ? 'none' : 'menu')}
                title={lang === 'ar' ? 'القائمة والأدوات' : 'Room Menu'}
                className="w-11 h-11 rounded-full bg-black/65 hover:bg-black/80 border border-white/15 flex items-center justify-center cursor-pointer shrink-0"
              >
                <LayoutGrid className="w-5 h-5 text-white" />
              </button>
            </div>
          </div>
        </div>

        {/* ================= SINGLE ACTIVE OVERLAYS ================= */}

        {/* GRID MENU SHEET (Music, Card Studio, Agora Voice, Random Hop, Settings) */}
        {activePanel === 'menu' && (
          <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-md rounded-3xl nox-glass-panel nox-double-gold p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <span className="text-xs font-extrabold text-amber-200">{lang === 'ar' ? 'أدوات الغرفة' : 'Room Controls'}</span>
                <button type="button" onClick={() => setActivePanel('none')} className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setActivePanel('music')}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <ListMusic className="w-4 h-4 text-amber-300" />
                  <span>{lang === 'ar' ? 'الموسيقى' : 'Music Queue'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('studio')}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-purple-300" />
                  <span>{lang === 'ar' ? 'استوديو الكارت' : 'Card Studio'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleRoomVoice}
                  className={`p-3 rounded-2xl border flex items-center gap-2 text-xs font-bold cursor-pointer ${
                    voiceActive ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100' : 'bg-white/5 border-white/10 text-white'
                  }`}
                >
                  {voiceActive ? <Mic className="w-4 h-4 text-emerald-300" /> : <MicOff className="w-4 h-4 text-slate-300" />}
                  <span>{voiceActive ? (lang === 'ar' ? 'إيقاف الصوت' : 'Voice On') : lang === 'ar' ? 'صوت الغرفة' : 'Room Voice'}</span>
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
                  <span>{lang === 'ar' ? 'غرفة عشوائية' : 'Random Room'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSfxMuted(!sfxMuted)}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  {sfxMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
                  <span>{sfxMuted ? (lang === 'ar' ? 'صوت اللعبة مكتوم' : 'SFX Muted') : lang === 'ar' ? 'مؤثرات اللعبة' : 'Game SFX'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('settings')}
                  className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-xs font-bold cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-300" />
                  <span>{lang === 'ar' ? 'خلفية الغرفة' : 'Backdrop'}</span>
                </button>
              </div>
              {voiceActive && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!localMicRef.current) return;
                    await localMicRef.current.setEnabled(micMuted);
                    setMicMuted(!micMuted);
                  }}
                  className="w-full py-2.5 rounded-xl bg-white/10 text-xs font-bold cursor-pointer"
                >
                  {micMuted ? (lang === 'ar' ? 'تشغيل الميكروفون' : 'Unmute Mic') : lang === 'ar' ? 'كتم الميكروفون' : 'Mute Mic'}
                </button>
              )}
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
                  <span>{lang === 'ar' ? 'نتائج الغرفة و Spin the Bottle' : 'Room & Spin Results'}</span>
                </span>
                <button type="button" onClick={() => setActivePanel('none')} className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-3 rounded-2xl bg-black/50 border border-white/10">
                  <div className="text-lg font-mono-num font-extrabold text-amber-300">{spinState?.roundNumber || 0}</div>
                  <div className="text-[10px] text-slate-400">{lang === 'ar' ? 'الجولات' : 'Rounds'}</div>
                </div>
                <div className="p-3 rounded-2xl bg-black/50 border border-rose-500/30">
                  <div className="text-lg font-mono-num font-extrabold text-rose-300">{spinState?.kissCount || 0}</div>
                  <div className="text-[10px] text-slate-400">{lang === 'ar' ? 'Virtual Kiss' : 'Kisses'}</div>
                </div>
                <div className="p-3 rounded-2xl bg-black/50 border border-white/10">
                  <div className="text-lg font-mono-num font-extrabold text-slate-200">{spinState?.passCount || 0}</div>
                  <div className="text-[10px] text-slate-400">{lang === 'ar' ? 'Pass' : 'Passes'}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FLOATING GLASS PRIVATE CHAT + AGORA CALLS OVERLAY */}
        {activePanel === 'private_chat' && (
          <NoxFloatingPrivateChat
            lang={lang}
            currentUser={currentUser}
            initialTargetUserId={privateChatTargetId}
            wsEvents={wsEvents}
            onClose={() => {
              setActivePanel('none');
              setPrivateChatTargetId(null);
            }}
            onOpenFullChatTab={() => {
              setActivePanel('none');
              onOpenPrivateChat(privateChatTargetId || undefined);
            }}
          />
        )}

        {/* CHARACTER CARD STUDIO OVERLAY */}
        {activePanel === 'studio' && (
          <NoxCharacterStudioModal
            lang={lang}
            currentUser={currentUser}
            onClose={() => setActivePanel('none')}
            onSaved={() => {
              onRefreshRoom();
              onRefreshOverview();
            }}
          />
        )}

        {/* PLAYERS LIST PANEL */}
        {activePanel === 'players' && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md max-h-[80vh] rounded-3xl nox-glass-panel nox-double-gold flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                <span className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
                  <Users className="w-4 h-4" />
                  <span>{lang === 'ar' ? `أعضاء الغرفة (${members.length}/${room.maxCapacity})` : `Players (${members.length}/${room.maxCapacity})`}</span>
                </span>
                <button type="button" onClick={() => setActivePanel('none')} className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 overflow-y-auto divide-y divide-white/10">
                {members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setActivePanel('none');
                      setSelectedMember(m);
                    }}
                    className="w-full py-2.5 flex items-center justify-between gap-2 text-start hover:bg-white/5 px-2 rounded-xl cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarWithFrame src={m.avatarUrl} name={m.displayName} frame={m.activeFrame} size="sm" isOnline={m.isOnline} gender={m.gender} />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{m.displayName}</div>
                        <div className="text-[10px] font-mono-num text-amber-300">{m.wesalId}</div>
                      </div>
                    </div>
                    <NoxLevelBadge level={m.noxLevel} lang={lang} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* MEMBER PROFILE, 1,000 NXC ID REVEAL, REPORT & MODERATION MODAL */}
        {selectedMember && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl bg-[#10131C] nox-double-gold p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <AvatarWithFrame
                    src={selectedMember.avatarUrl}
                    name={selectedMember.displayName}
                    frame={selectedMember.activeFrame}
                    size="lg"
                    isOnline={selectedMember.isOnline}
                    gender={selectedMember.gender}
                  />
                  <div>
                    <h4 className="font-display font-extrabold text-base text-white">{selectedMember.displayName}</h4>
                    <div className="text-xs font-mono-num text-amber-300 flex items-center gap-1.5 mt-0.5">
                      {!selectedMember.idRevealed && <Lock className="w-3 h-3 text-purple-300" />}
                      <span>{selectedMember.wesalId}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-1">
                      <NoxLevelBadge level={selectedMember.noxLevel} lang={lang} />
                      {selectedMember.isHost && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-200">HOST</span>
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

              {selectedMember.id !== currentUser.id && (
                <div className="space-y-3">
                  {selectedMember.gender === 'female' && !selectedMember.idRevealed && (
                    <div className="p-3.5 rounded-2xl bg-purple-950/35 border border-purple-500/35 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-purple-200">
                          {lang === 'ar' ? 'فتح طلب كشف الـ ID والتواصل الخاص' : 'Unlock ID-Reveal Request'}
                        </span>
                        <span className="font-mono-num text-amber-300 font-bold">
                          {selectedMember.cumulativeSupportFromViewer.toLocaleString()} / {selectedMember.idRevealThreshold.toLocaleString()} NXC
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full nox-gold-cta"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((selectedMember.cumulativeSupportFromViewer / Math.max(1, selectedMember.idRevealThreshold)) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                      {selectedMember.revealStatus === 'eligible' && (
                        <div className="space-y-2 pt-1">
                          <input
                            value={revealNote}
                            onChange={(e) => setRevealNote(e.target.value)}
                            placeholder={lang === 'ar' ? 'رسالة تعريفية للعضوة (اختياري)...' : 'Optional note...'}
                            className="w-full h-9 px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleRequestIdReveal(selectedMember.id)}
                            className="w-full min-h-[38px] rounded-xl nox-gold-cta text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <UserCheck className="w-4 h-4" />
                            <span>{lang === 'ar' ? 'إرسال طلب كشف الـ ID والتواصل' : 'Request ID Reveal & Private Contact'}</span>
                          </button>
                        </div>
                      )}
                      {selectedMember.revealStatus === 'pending' && (
                        <div className="text-[11px] text-amber-200 font-semibold">
                          {lang === 'ar' ? 'طلبك قيد المراجعة لدى العضوة' : 'Reveal request pending member approval'}
                        </div>
                      )}
                      {selectedMember.revealStatus === 'declined' && (
                        <div className="text-[11px] text-rose-300 font-semibold">
                          {lang === 'ar' ? 'اعتذرت العضوة عن كشف المعرف' : 'Member declined ID reveal'}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGiftTargetId(selectedMember.id);
                        setSelectedMember(null);
                        setActivePanel('gifts');
                      }}
                      className="min-h-[42px] rounded-xl nox-gold-cta text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Gift className="w-4 h-4" />
                      <span>{lang === 'ar' ? 'إرسال هدية' : 'Send Gift'}</span>
                    </button>

                    {selectedMember.idRevealed ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPrivateChatTargetId(selectedMember.id);
                          setSelectedMember(null);
                          setActivePanel('private_chat');
                        }}
                        className="min-h-[42px] rounded-xl nox-purple-emerald-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>{lang === 'ar' ? 'دردشة / اتصال' : 'DM / Call'}</span>
                      </button>
                    ) : (
                      <div className="min-h-[42px] rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-400 flex items-center justify-center gap-1 px-2 text-center">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>{lang === 'ar' ? 'الخاص بعد كشف ID' : 'DM locked'}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-1.5 pt-1">
                    <input
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      placeholder={lang === 'ar' ? 'سبب الإبلاغ للإدارة...' : 'Report reason...'}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-black/50 border border-white/10 text-[11px] text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleReportMember(selectedMember.id)}
                      className="h-8 px-2.5 rounded-lg bg-rose-900/50 hover:bg-rose-800 border border-rose-500/40 text-[11px] font-bold text-rose-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                      <span>{lang === 'ar' ? 'إبلاغ' : 'Report'}</span>
                    </button>
                  </div>

                  {canModerate && (
                    <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleModerate(selectedMember.id, selectedMember.isMutedInRoom ? 'unmute' : 'mute')}
                        className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-semibold cursor-pointer"
                      >
                        {selectedMember.isMutedInRoom ? (lang === 'ar' ? 'فك الكتم' : 'Unmute') : lang === 'ar' ? 'كتم' : 'Mute'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModerate(selectedMember.id, 'kick')}
                        className="px-3 py-1.5 rounded-lg bg-rose-600/30 text-rose-200 text-xs font-semibold cursor-pointer"
                      >
                        {lang === 'ar' ? 'طرد' : 'Kick'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModerate(selectedMember.id, 'ban')}
                        className="px-3 py-1.5 rounded-lg bg-rose-700/50 text-rose-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Ban className="w-3 h-3" />
                        <span>{lang === 'ar' ? 'حظر' : 'Ban'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SHARED MUSIC PLAYER & QUEUE MODAL */}
        {activePanel === 'music' && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0E111A] nox-double-gold overflow-hidden shadow-2xl">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                <div>
                  <h4 className="font-display font-extrabold text-sm text-white">
                    {lang === 'ar' ? 'مشغل الموسيقى الجماعي المتزامن' : 'Synced Room Music Queue'}
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    {lang === 'ar'
                      ? `الحد: ${overview.settings.musicMaxSongs} أغنية كل ${overview.settings.musicWindowMinutes} دقيقة · أولوية تلقائية لحساب الأولوية`
                      : `Limit: ${overview.settings.musicMaxSongs} tracks / ${overview.settings.musicWindowMinutes} min`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMusicMuted(!musicMuted)}
                    className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer"
                  >
                    {musicMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
                  </button>
                  {(isHostOrAdmin || currentUser.id === overview.settings.priorityMusicUserId) && music.currentTrack && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/nox/rooms/${room.id}/music/advance`, {
                          method: 'POST',
                          body: JSON.stringify({ forceSkip: true }),
                        });
                        onRefreshRoom();
                      }}
                      className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4 text-amber-300" />
                    </button>
                  )}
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
                {music.currentTrack?.sourceType === 'youtube' && (
                  <iframe
                    title="NOX Room YouTube Player"
                    className="w-full h-40 rounded-2xl border border-white/15"
                    src={`https://www.youtube.com/embed/${music.currentTrack.mediaRef}?autoplay=1&mute=${musicMuted ? 1 : 0}`}
                    allow="autoplay; encrypted-media"
                  />
                )}

                <form onSubmit={handleMusicSearch} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                    <input
                      value={musicSearchQ}
                      onChange={(e) => setMusicSearchQ(e.target.value)}
                      placeholder={lang === 'ar' ? 'ابحث باسم الأغنية أو الفنان...' : 'Search song or artist...'}
                      className="w-full h-10 ps-9 pe-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white outline-none focus:border-purple-400"
                    />
                  </div>
                  <button type="submit" disabled={searchingMusic} className="h-10 px-4 rounded-xl nox-purple-emerald-cta text-xs font-bold cursor-pointer">
                    {searchingMusic ? '...' : lang === 'ar' ? 'بحث' : 'Search'}
                  </button>
                </form>

                {musicResults.length > 0 && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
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
                          onClick={() => handleQueueTrack(tr)}
                          className="px-3 py-1.5 rounded-lg nox-gold-cta text-[11px] font-extrabold shrink-0 cursor-pointer"
                        >
                          {lang === 'ar' ? '+ إضافة' : '+ Queue'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                  <div className="text-xs font-bold text-purple-200">{lang === 'ar' ? 'أو إضافة رابط يوتيوب رسمي' : 'Or Queue Official YouTube Link'}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      value={youtubeTitle}
                      onChange={(e) => setYoutubeTitle(e.target.value)}
                      placeholder={lang === 'ar' ? 'اسم الأغنية...' : 'Song title...'}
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
                      onClick={() => {
                        if (!youtubeUrl.trim() || !youtubeTitle.trim()) return;
                        handleQueueTrack({
                          title: youtubeTitle.trim(),
                          artist: 'YouTube',
                          sourceType: 'youtube',
                          mediaRef: youtubeUrl.trim(),
                          durationSec: 180,
                        });
                        setYoutubeTitle('');
                        setYoutubeUrl('');
                      }}
                      className="h-9 px-3 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-bold text-white cursor-pointer"
                    >
                      {lang === 'ar' ? 'تشغيل يوتيوب' : 'Queue YouTube'}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-amber-200">
                    {lang === 'ar' ? `قائمة الانتظار (${music.queue.length})` : `Upcoming Queue (${music.queue.length})`}
                  </div>
                  {music.queue.length === 0 ? (
                    <p className="text-xs text-slate-400">{lang === 'ar' ? 'القائمة فارغة' : 'Queue is empty'}</p>
                  ) : (
                    music.queue.map((q, i) => (
                      <div key={q.id} className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between text-xs">
                        <div className="min-w-0">
                          <span className="font-mono-num text-slate-400 me-2">#{i + 1}</span>
                          <span className="font-bold text-white">{q.title}</span>
                          <span className="text-slate-400 ms-1.5">· {q.addedByName}</span>
                        </div>
                        {q.isPriority && <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">PRIORITY</span>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ROOM SETTINGS & CUSTOM BACKGROUND MODAL (HOST / ADMIN) */}
        {activePanel === 'settings' && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-3xl bg-[#10131C] nox-double-gold p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h4 className="font-display font-extrabold text-sm text-amber-200">
                  {lang === 'ar' ? 'تخصيص خلفية وإعدادات الغرفة' : 'Room Background & Settings'}
                </h4>
                <button type="button" onClick={() => setActivePanel('none')} className="w-8 h-8 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!isHostOrAdmin ? (
                <p className="text-xs text-slate-300">
                  {lang === 'ar' ? 'فقط مضيف الغرفة أو الإدارة يمكنهم تغيير خلفية الغرفة.' : 'Only the room host or admin can update room background.'}
                </p>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] text-slate-400">{lang === 'ar' ? 'عنوان الغرفة' : 'Room Title'}</label>
                    <input
                      value={roomTitleEdit}
                      onChange={(e) => setRoomTitleEdit(e.target.value)}
                      className="w-full h-10 px-3 mt-1 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400">{lang === 'ar' ? 'خلفيات NOX الجاهزة' : 'NOX Curated Backdrops'}</label>
                    <div className="grid grid-cols-2 gap-2 mt-1.5 max-h-48 overflow-y-auto">
                      {overview.backgroundPresets.map((p) => (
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
                          {lang === 'ar' ? p.nameAr : p.nameEn}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400">{lang === 'ar' ? 'أو رفع صورة خلفية من جهازك' : 'Or Upload Image from Device'}</label>
                    <div className="flex items-center gap-2 mt-1">
                      <label className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                        <ImageIcon className="w-4 h-4 text-emerald-300" />
                        <span>{lang === 'ar' ? 'اختيار صورة' : 'Choose Image'}</span>
                        <input type="file" accept="image/*" onChange={handleUploadBgFile} className="hidden" />
                      </label>
                      {bgCustomUrl && (
                        <button
                          type="button"
                          onClick={() => setBgCustomUrl('')}
                          className="px-3 py-1.5 rounded-lg bg-rose-600/30 text-rose-200 text-xs cursor-pointer"
                        >
                          {lang === 'ar' ? 'إزالة الصورة' : 'Clear Image'}
                        </button>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveRoomSettings}
                    className="w-full min-h-[42px] rounded-xl nox-gold-cta text-xs font-extrabold cursor-pointer"
                  >
                    {lang === 'ar' ? 'حفظ وتطبيق على الغرفة' : 'Save & Apply Background'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 50 GIFTS MODAL */}
        {activePanel === 'gifts' && (
          <NoxGiftModal
            lang={lang}
            gifts={overview.gifts}
            nxcBalance={overview.wallet.nxc_balance}
            roomId={room.id}
            members={members}
            currentUserId={currentUser.id}
            initialRecipientId={giftTargetId}
            onClose={() => setActivePanel('none')}
            onSent={(res) => {
              if (res.unlockedRevealRecipients?.length > 0) {
                flashNotice(
                  lang === 'ar'
                    ? 'تهانينا! وصلت لدعم 1,000 NXC — يمكنك الآن إرسال طلب كشف الـ ID'
                    : '1,000+ NXC support reached — ID-reveal request unlocked!'
                );
              }
              onRefreshRoom();
              onRefreshOverview();
            }}
          />
        )}
      </div>
    </div>
  );
};
