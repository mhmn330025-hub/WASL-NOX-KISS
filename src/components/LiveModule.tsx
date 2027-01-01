import { useState, useEffect, useRef, type FormEvent } from 'react';
import {
  Crown,
  Flame,
  Gift,
  Heart,
  KeyRound,
  Lock,
  LockOpen,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
  Radio,
  Send,
  Sparkles,
  Swords,
  Ticket,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type NoxGiftItem,
  type NoxLiveCategory,
  type NoxLiveComment,
  type NoxLiveGuest,
  type NoxLiveLockType,
  type NoxLivePkState,
  type NoxLiveSession,
  type NoxSessionUser,
} from '../types/nox';
import {
  addLiveComment,
  endLiveSession,
  fetchLiveComments,
  fetchLiveGuests,
  fetchLiveSessions,
  followUser,
  getClientAuthToken,
  sendGiftAtomic,
  startLiveSession,
  updateLiveGuestSeat,
  updateLiveSessionSettings,
} from '../services/noxData';
import {
  FloatingHeartsLayer,
  HostLockModal,
  LiveLockGateOverlay,
  SuperGiftArtwork,
  SuperGiftDrawer,
  SuperGiftStageOverlay,
  type FloatingHeartItem,
  type SuperLiveGiftBurst,
} from './live/SuperLiveEffects';
import { NoxPkBattleArena, NoxPkSetupModal } from './kiss/NoxPkBattleWidget';
import { playGiftSound, playPkStartSound, playPkVictorySound } from '../lib/noxSound';

interface LiveModuleProps {
  session: NoxSessionUser;
  gifts: NoxGiftItem[];
  walletBalanceNxc?: number;
  onRefreshWallet: () => void;
  onOpenWallet?: () => void;
  initialSession?: NoxLiveSession | null;
  autoOpenStartModal?: boolean;
  embeddedOverlay?: boolean;
  onExitRoom?: () => void;
}

interface LiveSupporterEntry {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  level: number;
  totalNxc: number;
}

interface LiveViewerEntry {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  level: number;
}

const BEAUTY_FILTERS = [
  { id: 'natural', label: 'طبيعي', css: 'none' },
  { id: 'glow', label: 'توهج سوبر', css: 'brightness(1.08) contrast(1.04) saturate(1.14)' },
  { id: 'cinema', label: 'ليلي سينمائي', css: 'contrast(1.12) saturate(1.18) hue-rotate(-4deg)' },
] as const;

const CATEGORY_LABELS: Record<NoxLiveCategory, string> = {
  chat: 'دردشة وسهر',
  music: 'غناء وطرب',
  games: 'ألعاب وتحديات',
  vip: 'سهرات VIP',
};

export function LiveModule({
  session,
  gifts,
  walletBalanceNxc,
  onRefreshWallet,
  onOpenWallet,
  initialSession = null,
  autoOpenStartModal = false,
  embeddedOverlay = false,
  onExitRoom,
}: LiveModuleProps) {
  const [sessions, setSessions] = useState<NoxLiveSession[]>([]);
  const [activeLive, setActiveLive] = useState<NoxLiveSession | null>(() => initialSession);
  const [hasAccess, setHasAccess] = useState<boolean>(true);
  const [localBalanceOffset, setLocalBalanceOffset] = useState<number | null>(null);

  const [modeFilter, setModeFilter] = useState<'all' | 'group' | 'solo' | 'pk' | 'locked'>('all');
  const [comments, setComments] = useState<NoxLiveComment[]>([]);
  const [guests, setGuests] = useState<NoxLiveGuest[]>([]);
  const [viewersList, setViewersList] = useState<LiveViewerEntry[]>([]);
  const [topSupporters, setTopSupporters] = useState<LiveSupporterEntry[]>([]);
  const [pkState, setPkState] = useState<NoxLivePkState>({
    active: false,
    status: 'idle',
    hostScore: 0,
    opponentUid: null,
    opponentName: 'فريق الضيوف ⚡',
    opponentScore: 0,
    endsAt: null,
    durationSec: 180,
    winnerSide: null,
    penaltyText: null,
    penaltyCompleted: false,
  });

  // Go-Live Setup Modal State
  const [showStartModal, setShowStartModal] = useState(() => Boolean(autoOpenStartModal));
  const [newTitle, setNewTitle] = useState('');
  const [newMode, setNewMode] = useState<'solo' | 'group'>('group');
  const [newCategory, setNewCategory] = useState<NoxLiveCategory>('chat');
  const [newLockType, setNewLockType] = useState<NoxLiveLockType>('open');
  const [newPinCode, setNewPinCode] = useState('');
  const [newTicketPrice, setNewTicketPrice] = useState(25);
  const [startingLive, setStartingLive] = useState(false);

  // Stage Interaction State
  const [commentText, setCommentText] = useState('');
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [beautyIdx, setBeautyIdx] = useState(0);
  const [followingHost, setFollowingHost] = useState(false);
  const [rtcStatus, setRtcStatus] = useState<string>('بوابة البث المباشر');
  const [banner, setBanner] = useState<string | null>(null);

  // Super Live Drawers & Effects
  const [showGiftDrawer, setShowGiftDrawer] = useState(false);
  const [giftInitialTargetUid, setGiftInitialTargetUid] = useState<string | null>(null);
  const [showPkSetupModal, setShowPkSetupModal] = useState(false);
  const [showLockModal, setShowLockModal] = useState(false);
  const [showViewersDrawer, setShowViewersDrawer] = useState(false);
  const [showGuestsDrawer, setShowGuestsDrawer] = useState(false);
  const [comboQueue, setComboQueue] = useState<SuperLiveGiftBurst[]>([]);
  const [showcaseBurst, setShowcaseBurst] = useState<SuperLiveGiftBurst | null>(null);
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeartItem[]>([]);
  const [entranceNotice, setEntranceNotice] = useState<{ name: string; level: number } | null>(null);

  // Quick Combo Ring after sending a gift
  const [quickCombo, setQuickCombo] = useState<{
    gift: NoxGiftItem;
    quantity: number;
    comboCount: number;
    targetUid: string;
    targetName: string;
    pkSide?: 'host' | 'opponent';
    expiresAt: number;
  } | null>(null);
  const [quickComboBusy, setQuickComboBusy] = useState(false);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const prevPkStatusRef = useRef<string>('idle');
  const activeLiveRef = useRef<NoxLiveSession | null>(null);
  activeLiveRef.current = activeLive;

  const effectiveBalance = localBalanceOffset ?? walletBalanceNxc ?? 100;

  const loadSessions = async () => {
    try {
      const token = await getClientAuthToken(session.token);
      const serverPromise = fetch('/api/v1/live/sessions', {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      })
        .then((r) => (r.ok ? r.json() : { sessions: [] }))
        .catch(() => ({ sessions: [] }));

      const firestorePromise =
        session.authMode === 'firebase' ? fetchLiveSessions().catch(() => []) : Promise.resolve([]);

      const [serverData, firestoreList] = await Promise.all([serverPromise, firestorePromise]);
      const merged = new Map<string, NoxLiveSession>();

      for (const item of firestoreList) {
        merged.set(item.id, item);
      }
      for (const sItem of (serverData.sessions || []) as NoxLiveSession[]) {
        const prev = merged.get(sItem.id);
        merged.set(sItem.id, prev ? { ...prev, ...sItem } : sItem);
      }

      setSessions(
        Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      );
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadSessions();
  }, [session.uid]);

  useEffect(() => {
    if (initialSession) {
      setActiveLive(initialSession);
    }
  }, [initialSession]);

  useEffect(() => {
    if (autoOpenStartModal) {
      setShowStartModal(true);
    }
  }, [autoOpenStartModal]);

  // Play PK Start / PK Victory audio on authoritative status transitions
  useEffect(() => {
    const nextStatus = pkState.status || 'idle';
    const prevStatus = prevPkStatusRef.current;
    if (nextStatus !== prevStatus) {
      prevPkStatusRef.current = nextStatus;
      if (nextStatus === 'active') playPkStartSound();
      else if (prevStatus === 'active' && nextStatus === 'resolved') playPkVictorySound();
    }
  }, [pkState.status]);

  // Auto-expire Quick Combo Ring
  useEffect(() => {
    if (!quickCombo) return;
    const ms = Math.max(0, quickCombo.expiresAt - Date.now());
    const t = window.setTimeout(() => setQuickCombo(null), ms);
    return () => window.clearTimeout(t);
  }, [quickCombo]);

  // Connect Agora token + Room State + WebSocket when activeLive opens
  useEffect(() => {
    if (!activeLive) return;

    const current = activeLive;
    const isCurrentHost = current.hostUid === session.uid;
    setHasAccess(
      isCurrentHost ||
        !current.isLocked ||
        current.lockType === 'open' ||
        Boolean(current.hasAccess),
    );
    setPkState(
      current.pkState || {
        active: Boolean(current.pkEnabled),
        status: current.pkEnabled ? 'active' : 'idle',
        hostScore: current.pkHostScore || 0,
        opponentUid: null,
        opponentName: current.pkOpponentName || 'فريق الضيوف ⚡',
        opponentScore: current.pkOpponentScore || 0,
        endsAt: null,
        durationSec: 180,
        winnerSide: null,
        penaltyText: null,
        penaltyCompleted: false,
      },
    );

    const loadRoomDetails = async () => {
      try {
        const token = await getClientAuthToken(session.token);
        const [agoraRes, liveDetailRes] = await Promise.all([
          fetch('/api/v1/agora/token', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              channelName: current.channelName,
              uid: session.uid,
              module: 'live',
              role: isCurrentHost ? 'publisher' : 'subscriber',
            }),
          }).catch(() => null),
          fetch(`/api/v1/live/${encodeURIComponent(current.id)}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          }).catch(() => null),
        ]);

        if (agoraRes?.ok) {
          const tok = await agoraRes.json();
          setRtcStatus(
            tok.agoraConfigured
              ? `Agora RTC · ${tok.projectName || 'Pool'}`
              : `مزامنة البث · ${tok.projectName || 'NOX Pool'}`,
          );
        }

        if (liveDetailRes?.ok) {
          const detail = await liveDetailRes.json();
          if (detail.session) {
            setActiveLive((prev) => (prev ? { ...prev, ...detail.session } : prev));
            setHasAccess(isCurrentHost || Boolean(detail.session.hasAccess));
            if (Array.isArray(detail.session.topSupporters)) setTopSupporters(detail.session.topSupporters);
            if (Array.isArray(detail.session.viewersList)) setViewersList(detail.session.viewersList);
            if (Array.isArray(detail.session.guestsList)) setGuests(detail.session.guestsList);
            if (detail.session.pkState) setPkState(detail.session.pkState);
          }
          if (Array.isArray(detail.comments) && detail.comments.length > 0) {
            setComments(detail.comments);
          }
        }
      } catch {
        setRtcStatus(`قناة البث (${current.channelName})`);
      }

      if (session.authMode === 'firebase') {
        const [cList, gList] = await Promise.all([
          fetchLiveComments(current.id).catch(() => []),
          fetchLiveGuests(current.id).catch(() => []),
        ]);
        if (cList.length > 0) {
          setComments((prev) => (prev.length > cList.length ? prev : cList));
        }
        if (gList.length > 0) {
          setGuests((prev) => (prev.length > gList.length ? prev : gList));
        }
      }
    };
    loadRoomDetails();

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
          level: session.profile.level || 1,
          avatarUrl: session.profile.avatarUrl,
        }),
      );
      ws.send(
        JSON.stringify({
          type: 'live:join',
          sessionId: current.id,
          hostUid: current.hostUid,
          hostName: current.hostName,
          hostUsername: current.hostUsername,
          hostAvatar: current.hostAvatar,
          hostLevel: current.hostLevel || 1,
          title: current.title,
          mode: current.mode,
          channelName: current.channelName,
          coverUrl: current.coverUrl,
          lockType: current.lockType || 'open',
          isLocked: Boolean(current.isLocked),
          ticketPriceNxc: current.ticketPriceNxc || 0,
          likesCount: current.likesCount || 0,
          maxSeats: current.maxSeats || 6,
          totalGiftsNxc: current.totalGiftsNxc || 0,
        }),
      );
    };

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.sessionId && data.sessionId !== current.id) return;

        if (data.event === 'live:room_sync' && data.session) {
          setActiveLive((prev) => (prev ? { ...prev, ...data.session } : prev));
          setHasAccess(isCurrentHost || Boolean(data.session.hasAccess));
          if (Array.isArray(data.session.topSupporters)) setTopSupporters(data.session.topSupporters);
          if (Array.isArray(data.session.viewersList)) setViewersList(data.session.viewersList);
          if (Array.isArray(data.session.guestsList)) setGuests(data.session.guestsList);
          if (data.session.pkState) setPkState(data.session.pkState);
          if (Array.isArray(data.comments) && data.comments.length > 0) setComments(data.comments);
          return;
        }

        if (data.event === 'live:viewer_joined') {
          if (typeof data.viewerCount === 'number') {
            setActiveLive((prev) => (prev ? { ...prev, viewerCount: data.viewerCount } : prev));
          }
          if (Array.isArray(data.viewersList)) setViewersList(data.viewersList);
          if (data.displayName) {
            setEntranceNotice({ name: data.displayName, level: Number(data.level) || 1 });
            window.setTimeout(() => setEntranceNotice(null), 2600);
            setComments((prev) => [
              ...prev.slice(-80),
              {
                id: `ent_${Date.now()}_${Math.random()}`,
                authorUid: String(data.uid || ''),
                authorName: String(data.displayName),
                authorLevel: Number(data.level) || 1,
                content: 'دخل إلى البث المباشر ✨',
                kind: 'entrance',
                createdAt: new Date().toISOString(),
              },
            ]);
          }
          return;
        }

        if (data.event === 'live:viewers_updated') {
          if (typeof data.viewerCount === 'number') {
            setActiveLive((prev) => (prev ? { ...prev, viewerCount: data.viewerCount } : prev));
          }
          if (Array.isArray(data.viewersList)) setViewersList(data.viewersList);
          return;
        }

        if (data.event === 'live:comment' && data.comment) {
          setComments((prev) => {
            if (prev.some((c) => c.id === data.comment.id)) return prev;
            return [...prev.slice(-80), data.comment];
          });
          return;
        }

        if (data.event === 'live:heart_burst') {
          const heartId = `h_${Date.now()}_${Math.random()}`;
          setFloatingHearts((prev) => [
            ...prev.slice(-18),
            { id: heartId, colorIndex: Number(data.colorIndex || 0), offsetX: Math.floor(Math.random() * 48) },
          ]);
          window.setTimeout(() => {
            setFloatingHearts((prev) => prev.filter((h) => h.id !== heartId));
          }, 1200);
          if (typeof data.likesCount === 'number') {
            setActiveLive((prev) => (prev ? { ...prev, likesCount: data.likesCount } : prev));
          }
          return;
        }

        if (data.event === 'live:gift_burst') {
          const burst: SuperLiveGiftBurst = {
            id: `gb_${Date.now()}_${Math.random()}`,
            giftId: String(data.giftId || ''),
            senderUid: String(data.senderUid || ''),
            senderName: String(data.senderName || 'داعم'),
            senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : undefined,
            senderLevel: Number(data.senderLevel) || 1,
            targetUid: String(data.targetUid || current.hostUid),
            targetName: String(data.targetName || current.hostName),
            giftName: String(data.giftName || 'هدية'),
            iconKey: String(data.iconKey || 'gift'),
            amountNxc: Number(data.amountNxc || 0),
            quantity: Number(data.quantity || 1),
            comboCount: Number(data.comboCount || 1),
            tier: data.tier === 'legendary' || data.tier === 'vip' ? data.tier : 'standard',
            createdAt: Date.now(),
          };
          triggerGiftAnimations(burst);

          setActiveLive((prev) =>
            prev
              ? {
                  ...prev,
                  totalGiftsNxc:
                    typeof data.totalGiftsNxc === 'number'
                      ? data.totalGiftsNxc
                      : prev.totalGiftsNxc + burst.amountNxc,
                }
              : prev,
          );
          if (Array.isArray(data.topSupporters)) setTopSupporters(data.topSupporters);
          if (data.pkState) setPkState(data.pkState);
          setComments((prev) => [
            ...prev.slice(-80),
            {
              id: `lgc_${burst.id}`,
              authorUid: burst.senderUid,
              authorName: burst.senderName,
              authorLevel: burst.senderLevel,
              content: `أرسل ${burst.giftName} إلى ${burst.targetName} (${burst.amountNxc.toLocaleString()} NXC)`,
              kind: 'gift',
              giftName: burst.giftName,
              giftIconKey: burst.iconKey,
              giftAmountNxc: burst.amountNxc,
              comboCount: burst.comboCount,
              createdAt: new Date().toISOString(),
            },
          ]);
          return;
        }

        if (data.event === 'live:lock_changed') {
          const lockedNow = Boolean(data.isLocked);
          const unlockedUids: string[] = Array.isArray(data.unlockedUids) ? data.unlockedUids : [];
          setActiveLive((prev) =>
            prev
              ? {
                  ...prev,
                  lockType: data.lockType,
                  isLocked: lockedNow,
                  ticketPriceNxc: Number(data.ticketPriceNxc || 0),
                }
              : prev,
          );
          if (!isCurrentHost) {
            const allowed = !lockedNow || unlockedUids.includes(session.uid);
            setHasAccess(allowed);
          }
          if (data.systemComment) {
            setComments((prev) => [...prev.slice(-80), data.systemComment]);
          }
          return;
        }

        if (data.event === 'live:ticket_unlocked') {
          if (typeof data.totalGiftsNxc === 'number') {
            setActiveLive((prev) => (prev ? { ...prev, totalGiftsNxc: data.totalGiftsNxc } : prev));
          }
          if (Array.isArray(data.topSupporters)) setTopSupporters(data.topSupporters);
          return;
        }

        if (data.event === 'live:pk_changed' && data.pkState) {
          setPkState(data.pkState);
          return;
        }

        if (data.event === 'live:guests_changed' && Array.isArray(data.guestsList)) {
          setGuests(data.guestsList);
          return;
        }

        if (data.event === 'live:ended') {
          setBanner('انتهى هذا البث المباشر.');
          setSessions((prev) => prev.filter((s) => s.id !== current.id));
          setActiveLive(null);
        }
      } catch {
        // Ignore malformed WS events
      }
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'live:leave' }));
      }
      ws.close();
      wsRef.current = null;
    };
  }, [activeLive?.id]);

  const triggerGiftAnimations = (burst: SuperLiveGiftBurst) => {
    setComboQueue((prev) => [...prev.slice(-3), burst]);
    window.setTimeout(() => {
      setComboQueue((prev) => prev.filter((b) => b.id !== burst.id));
    }, 3600);

    if (burst.amountNxc >= 150 || burst.tier !== 'standard') {
      setShowcaseBurst(burst);
      window.setTimeout(() => {
        setShowcaseBurst((curr) => (curr?.id === burst.id ? null : curr));
      }, 3600);
    }
  };

  const toggleMediaStream = async (nextCam: boolean, nextMic: boolean) => {
    if (!nextCam && !nextMic) {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      if (videoElRef.current) videoElRef.current.srcObject = null;
      setCamOn(false);
      setMicOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: nextCam,
        audio: nextMic,
      });
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      if (videoElRef.current) videoElRef.current.srcObject = stream;
      setCamOn(nextCam);
      setMicOn(nextMic);
    } catch {
      setBanner('تعذر الوصول إلى الكاميرا أو الميكروفون من المتصفح.');
    }
  };

  useEffect(() => {
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleStartLive = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || startingLive) return;
    if (newLockType === 'pin' && newPinCode.trim().length < 4) {
      setBanner('أدخل رمزاً سرياً لا يقل عن 4 خانات لقفل البث.');
      return;
    }

    setStartingLive(true);
    setBanner(null);
    try {
      const isLocked = newLockType !== 'open';
      let created: NoxLiveSession;

      if (session.authMode === 'firebase') {
        created = await startLiveSession(session.profile, newTitle, newMode, {
          category: newCategory,
          lockType: newLockType,
          isLocked,
          ticketPriceNxc: newLockType === 'ticket' ? newTicketPrice : 0,
          maxSeats: newMode === 'group' ? 6 : 1,
        });
      } else {
        created = {
          id: `live_${Date.now().toString(36)}`,
          hostUid: session.uid,
          hostName: session.profile.displayName,
          hostUsername: session.profile.username,
          hostAvatar: session.profile.avatarUrl,
          hostLevel: session.profile.level || 1,
          title: newTitle.trim(),
          mode: newMode,
          category: newCategory,
          status: 'live',
          channelName: `nox_live_${session.uid.slice(0, 8)}_${Date.now().toString(36)}`,
          coverUrl: session.profile.avatarUrl || NOX_ASSETS.liveStage,
          lockType: newLockType,
          isLocked,
          ticketPriceNxc: newLockType === 'ticket' ? newTicketPrice : 0,
          likesCount: 0,
          maxSeats: newMode === 'group' ? 6 : 1,
          viewerCount: 1,
          totalGiftsNxc: 0,
          createdAt: new Date().toISOString(),
        };
      }

      const token = await getClientAuthToken(session.token);
      const serverRes = await fetch('/api/v1/live/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          id: created.id,
          title: created.title,
          mode: created.mode,
          category: created.category,
          channelName: created.channelName,
          coverUrl: created.coverUrl,
          hostAvatar: session.profile.avatarUrl,
          hostLevel: session.profile.level || 1,
          lockType: newLockType,
          pinCode: newLockType === 'pin' ? newPinCode.trim() : undefined,
          ticketPriceNxc: newLockType === 'ticket' ? newTicketPrice : 0,
          maxSeats: created.maxSeats,
        }),
      });
      if (serverRes.ok) {
        const sData = await serverRes.json();
        if (sData.session) created = { ...created, ...sData.session };
      }

      setSessions((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
      setActiveLive(created);
      setHasAccess(true);
      setShowStartModal(false);
      setNewTitle('');
      setNewPinCode('');
      setNewLockType('open');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر بدء البث المباشر.');
    } finally {
      setStartingLive(false);
    }
  };

  const handleEndLive = async () => {
    if (!activeLive) return;
    await toggleMediaStream(false, false);
    const token = await getClientAuthToken(session.token);
    await Promise.allSettled([
      fetch(`/api/v1/agora/sessions/${encodeURIComponent(activeLive.channelName)}/end`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      }),
      fetch(`/api/v1/live/${encodeURIComponent(activeLive.id)}/end`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      }),
    ]);
    if (session.authMode === 'firebase') {
      await endLiveSession(activeLive.id).catch(() => {});
    }
    setSessions((prev) => prev.filter((s) => s.id !== activeLive.id));
    setActiveLive(null);
    onExitRoom?.();
  };

  const handleSaveHostLock = async (payload: {
    lockType: NoxLiveLockType;
    pinCode?: string;
    ticketPriceNxc?: number;
  }) => {
    if (!activeLive) return;
    const token = await getClientAuthToken(session.token);
    const res = await fetch(`/api/v1/live/${encodeURIComponent(activeLive.id)}/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر تحديث قفل البث.');

    const nextLocked = payload.lockType !== 'open';
    setActiveLive((prev) =>
      prev
        ? {
            ...prev,
            lockType: payload.lockType,
            isLocked: nextLocked,
            ticketPriceNxc: payload.ticketPriceNxc || 0,
          }
        : prev,
    );
    if (session.authMode === 'firebase') {
      await updateLiveSessionSettings(activeLive.id, {
        lockType: payload.lockType,
        isLocked: nextLocked,
        ticketPriceNxc: payload.ticketPriceNxc || 0,
      }).catch(() => {});
    }
  };

  const handleSendComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeLive || !commentText.trim()) return;
    const content = commentText.trim();
    setCommentText('');

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'live:comment', content }));
    } else {
      setComments((prev) => [
        ...prev,
        {
          id: `lc_${Date.now()}`,
          authorUid: session.uid,
          authorName: session.profile.displayName,
          authorLevel: session.profile.level || 1,
          content,
          kind: 'chat',
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    if (session.authMode === 'firebase') {
      await addLiveComment(activeLive.id, session.profile, content, 'chat').catch(() => {});
    }
  };

  const handleTapHeart = () => {
    if (!activeLive) return;
    const colorIndex = Math.floor(Math.random() * 6);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'live:heart', colorIndex }));
    } else {
      const heartId = `h_${Date.now()}_${Math.random()}`;
      setFloatingHearts((prev) => [...prev.slice(-16), { id: heartId, colorIndex, offsetX: Math.random() * 44 }]);
      setActiveLive((prev) => (prev ? { ...prev, likesCount: (prev.likesCount || 0) + 1 } : prev));
    }
  };

  const broadcastGiftAfterPayment = async (payload: {
    gift: NoxGiftItem;
    quantity: number;
    comboCount: number;
    totalCost: number;
    targetUid: string;
    targetName: string;
    pkSide?: 'host' | 'opponent';
    nextBalance?: number;
  }) => {
    if (!activeLive) return;
    if (typeof payload.nextBalance === 'number') setLocalBalanceOffset(payload.nextBalance);

    const resolvedPkSide: 'host' | 'opponent' =
      payload.pkSide || (payload.targetUid === activeLive.hostUid ? 'host' : 'opponent');

    if (session.authMode === 'firebase') {
      await addLiveComment(
        activeLive.id,
        session.profile,
        `أرسل ${payload.gift.name} ×${payload.quantity} (${payload.totalCost} NXC)`,
        'gift',
      ).catch(() => {});
    }

    setQuickCombo({
      gift: payload.gift,
      quantity: payload.quantity,
      comboCount: payload.comboCount,
      targetUid: payload.targetUid,
      targetName: payload.targetName,
      pkSide: resolvedPkSide,
      expiresAt: Date.now() + 4500,
    });

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'live:gift_burst',
          giftId: payload.gift.id,
          giftName: payload.gift.name,
          iconKey: payload.gift.iconKey,
          amountNxc: payload.totalCost,
          quantity: payload.quantity,
          comboCount: payload.comboCount,
          targetUid: payload.targetUid,
          targetName: payload.targetName,
          pkSide: resolvedPkSide,
        }),
      );
    } else {
      triggerGiftAnimations({
        id: `local_gb_${Date.now()}`,
        giftId: payload.gift.id,
        senderUid: session.uid,
        senderName: session.profile.displayName,
        senderAvatar: session.profile.avatarUrl,
        senderLevel: session.profile.level || 1,
        targetUid: payload.targetUid,
        targetName: payload.targetName,
        giftName: payload.gift.name,
        iconKey: payload.gift.iconKey,
        amountNxc: payload.totalCost,
        quantity: payload.quantity,
        comboCount: payload.comboCount,
        tier: payload.totalCost >= 1000 ? 'legendary' : payload.totalCost >= 150 ? 'vip' : 'standard',
        createdAt: Date.now(),
      });
      setActiveLive((prev) =>
        prev ? { ...prev, totalGiftsNxc: prev.totalGiftsNxc + payload.totalCost } : prev,
      );
    }
  };

  const handleQuickComboTap = async () => {
    if (!activeLive || !quickCombo || quickComboBusy) return;
    const cost = quickCombo.gift.priceNxc * quickCombo.quantity;
    if (effectiveBalance < cost) {
      setBanner('رصيد NXC غير كافٍ لمواصلة الكومبو.');
      setQuickCombo(null);
      return;
    }

    setQuickComboBusy(true);
    try {
      const scaledGift: NoxGiftItem = {
        ...quickCombo.gift,
        name: quickCombo.quantity > 1 ? `${quickCombo.gift.name} ×${quickCombo.quantity}` : quickCombo.gift.name,
        priceNxc: cost,
        xpValue: quickCombo.gift.xpValue * quickCombo.quantity,
      };
      const isVirtualPkOpponent = quickCombo.targetUid === 'pk_opponent';
      const walletRecipientUid = isVirtualPkOpponent ? activeLive.hostUid : quickCombo.targetUid;
      let nextBal: number | undefined;
      if (session.authMode === 'firebase') {
        await sendGiftAtomic({
          sender: session.profile,
          recipientUid: walletRecipientUid,
          recipientName: quickCombo.targetName,
          gift: scaledGift,
          contextLabel: 'NOX SUPER LIVE COMBO',
          liveSessionId: activeLive.id,
        });
      } else {
        const token = await getClientAuthToken(session.token);
        const res = await fetch('/api/v1/wallet/gift', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            recipientUid: walletRecipientUid,
            recipientName: quickCombo.targetName,
            giftId: quickCombo.gift.id,
            giftName: scaledGift.name,
            amountNxc: cost,
            contextLabel: 'NOX SUPER LIVE COMBO',
            idempotencyKey: `sl_combo_${session.uid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر تنفيذ الكومبو.');
        if (typeof data.balanceNxc === 'number') nextBal = data.balanceNxc;
      }

      playGiftSound();
      onRefreshWallet();
      await broadcastGiftAfterPayment({
        gift: quickCombo.gift,
        quantity: quickCombo.quantity,
        comboCount: quickCombo.comboCount + quickCombo.quantity,
        totalCost: cost,
        targetUid: quickCombo.targetUid,
        targetName: quickCombo.targetName,
        pkSide: quickCombo.pkSide,
        nextBalance: nextBal,
      });
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر إرسال الكومبو.');
    } finally {
      setQuickComboBusy(false);
    }
  };

  const handleGuestRequest = async (seatNumber?: number) => {
    if (!activeLive) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'live:guest_action',
          guestUid: session.uid,
          displayName: session.profile.displayName,
          avatarUrl: session.profile.avatarUrl,
          seatNumber,
          status: 'requested',
          micOn: true,
          camOn: false,
        }),
      );
    }
    if (session.authMode === 'firebase') {
      await updateLiveGuestSeat(activeLive.id, session.uid, session.profile.displayName, 'requested', true, false).catch(() => {});
    }
    setBanner('تم إرسال طلب الصعود إلى المايك للمضيف.');
  };

  const handleGuestAction = async (guest: NoxLiveGuest, status: NoxLiveGuest['status'], micToggle?: boolean) => {
    if (!activeLive) return;
    const nextMic = typeof micToggle === 'boolean' ? micToggle : status === 'on_stage';
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'live:guest_action',
          guestUid: guest.uid,
          displayName: guest.displayName,
          avatarUrl: guest.avatarUrl,
          seatNumber: guest.seatNumber,
          status,
          micOn: nextMic,
          camOn: guest.camOn,
        }),
      );
    }
    if (session.authMode === 'firebase') {
      await updateLiveGuestSeat(activeLive.id, guest.uid, guest.displayName, status, nextMic, guest.camOn).catch(() => {});
    }
  };

  const handleTogglePk = () => {
    if (!activeLive || !isHost) return;
    if (pkState.status === 'active') {
      wsRef.current?.send(JSON.stringify({ type: 'live:pk_action', action: 'end' }));
      if (session.authMode === 'firebase') {
        updateLiveSessionSettings(activeLive.id, { pkEnabled: false }).catch(() => {});
      }
      return;
    }
    setShowPkSetupModal(true);
  };

  const handleLaunchLivePk = async (payload: {
    blueUid: string;
    opponentName: string;
    durationSec: number;
    penaltyText: string;
  }) => {
    if (!activeLive || !isHost) return;
    const guestAvatar = guests.find((g) => g.uid === payload.blueUid)?.avatarUrl;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'live:pk_action',
          action: 'start',
          opponentUid: payload.blueUid || null,
          opponentName: payload.opponentName,
          opponentAvatar: guestAvatar,
          durationSec: payload.durationSec,
          penaltyText: payload.penaltyText,
        }),
      );
    }
    if (session.authMode === 'firebase') {
      await updateLiveSessionSettings(activeLive.id, { pkEnabled: true }).catch(() => {});
    }
  };

  const handleFollowHost = async () => {
    if (!activeLive || activeLive.hostUid === session.uid || followingHost) return;
    setFollowingHost(true);
    try {
      await followUser(
        session.profile,
        activeLive.hostUid,
        session.authMode === 'local_api' ? session.token : undefined,
      );
    } catch {
      setFollowingHost(false);
    }
  };

  const isHost = activeLive?.hostUid === session.uid;
  const isSeatedGuest = guests.some((g) => g.uid === session.uid && g.status === 'on_stage');
  const pendingRequestsCount = guests.filter((g) => g.status === 'requested').length;
  const activeSeatGuests = guests.filter((g) => g.status === 'on_stage' || g.status === 'muted');

  const filteredSessions = sessions.filter((s) => {
    if (modeFilter === 'group') return s.mode === 'group';
    if (modeFilter === 'solo') return s.mode === 'solo';
    if (modeFilter === 'pk') return Boolean(s.pkEnabled);
    if (modeFilter === 'locked') return Boolean(s.isLocked);
    return true;
  });

  // ---------------------------------------------------------------------------
  // Fullscreen Super Live Room Viewport
  // ---------------------------------------------------------------------------
  if (activeLive) {
    const activeFilter = BEAUTY_FILTERS[beautyIdx] || BEAUTY_FILTERS[0];
    return (
      <div className="fixed inset-0 z-40 bg-[#070310] text-white flex flex-col lg:flex-row overflow-hidden nox-animate-enter">
        {/* Main Broadcast Canvas */}
        <div className="relative flex-1 h-full overflow-hidden bg-black">
          {/* Video Feed or Host Avatar Stage */}
          {camOn ? (
            <video
              ref={videoElRef}
              autoPlay
              muted
              playsInline
              style={{ filter: activeFilter.css }}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full relative flex flex-col items-center justify-center bg-[radial-gradient(circle_at_top,_rgba(225,48,108,0.28),_transparent_55%),radial-gradient(circle_at_bottom,_rgba(131,58,180,0.35),_#070310_80%)]">
              <img
                src={activeLive.hostAvatar || activeLive.coverUrl || NOX_ASSETS.liveStage}
                alt={activeLive.hostName}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-25 blur-xl scale-110"
              />
              <div className="relative z-10 flex flex-col items-center gap-3 px-4 text-center">
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full ring-nox-gradient shadow-[0_0_50px_rgba(225,48,108,0.45)]">
                  <img
                    src={activeLive.hostAvatar || activeLive.coverUrl || NOX_ASSETS.emblem}
                    alt={activeLive.hostName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover bg-black"
                  />
                </div>
                <div className="text-sm font-extrabold text-white">{activeLive.hostName}</div>
                <div className="text-[11px] text-white/70">{rtcStatus}</div>
              </div>
            </div>
          )}

          {/* Contrast Scrim */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/75 via-transparent to-black/90" />

          {/* Top Super Live HUD */}
          <header className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2">
            {/* Host Pill + Follow + Gift Diamonds */}
            <div className="flex items-center gap-2 bg-black/55 backdrop-blur-md border border-white/15 rounded-full ps-1.5 pe-3 py-1 min-w-0 max-w-[62%]">
              <img
                src={activeLive.hostAvatar || NOX_ASSETS.emblem}
                alt={activeLive.hostName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-[#FCAF45] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-white truncate">{activeLive.hostName}</div>
                <div className="text-[10px] text-amber-300 font-mono-num flex items-center gap-1.5 truncate">
                  <span>💎 {activeLive.totalGiftsNxc.toLocaleString()}</span>
                  <span>·</span>
                  <span>❤️ {(activeLive.likesCount || 0).toLocaleString()}</span>
                </div>
              </div>
              {!isHost && (
                <button
                  type="button"
                  onClick={handleFollowHost}
                  className={`ms-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 cursor-pointer transition-colors ${
                    followingHost ? 'bg-white/15 text-white' : 'bg-nox-gradient text-white'
                  }`}
                >
                  {followingHost ? 'متابَع' : '+ متابعة'}
                </button>
              )}
            </div>

            {/* Right HUD: Viewers + Lock Badge + Exit */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowViewersDrawer(true)}
                className="h-9 px-3 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs font-mono-num font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                title="المشاهدون والداعمون"
              >
                <Users className="w-3.5 h-3.5 text-[#FCAF45]" />
                <span>{activeLive.viewerCount}</span>
              </button>

              {isHost ? (
                <button
                  type="button"
                  onClick={() => setShowLockModal(true)}
                  className={`h-9 px-3 rounded-full backdrop-blur-md border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    activeLive.isLocked
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                      : 'bg-black/55 border-white/15 text-white'
                  }`}
                  title="قفل أو فتح البث"
                >
                  {activeLive.isLocked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{activeLive.isLocked ? 'مقفل' : 'مفتوح'}</span>
                </button>
              ) : (
                activeLive.isLocked && (
                  <span className="h-9 px-2.5 rounded-full bg-amber-500/25 border border-amber-400/60 text-amber-200 text-[11px] font-bold inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span className="hidden sm:inline">مقفل</span>
                  </span>
                )
              )}

              <button
                type="button"
                onClick={
                  isHost
                    ? handleEndLive
                    : () => {
                        setActiveLive(null);
                        onExitRoom?.();
                      }
                }
                className={`h-9 px-3 rounded-full text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                  isHost
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'bg-black/65 border border-white/20 text-white hover:bg-white/15'
                }`}
                aria-label={isHost ? 'إنهاء البث' : 'مغادرة البث'}
              >
                {isHost ? <PhoneOff className="w-3.5 h-3.5" /> : <X className="w-4 h-4" />}
                <span className="hidden sm:inline">{isHost ? 'إنهاء' : 'خروج'}</span>
              </button>
            </div>
          </header>

          {/* PK Battle Arena Bar (Red vs Blue 1v1 + Funny Penalty) */}
          {pkState.status !== 'idle' && (
            <div className="absolute top-14 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[460px] z-20">
              <NoxPkBattleArena
                compact
                status={pkState.status}
                red={{
                  uid: activeLive.hostUid,
                  name: activeLive.hostName,
                  avatar: activeLive.hostAvatar,
                  level: activeLive.hostLevel,
                  score: pkState.hostScore,
                }}
                blue={{
                  uid: pkState.opponentUid || 'pk_opponent',
                  name: pkState.opponentName,
                  avatar: pkState.opponentAvatar,
                  score: pkState.opponentScore,
                }}
                endsAt={pkState.endsAt}
                winnerSide={
                  pkState.winnerSide === 'host'
                    ? 'red'
                    : pkState.winnerSide === 'opponent'
                    ? 'blue'
                    : pkState.winnerSide
                }
                penaltyText={pkState.penaltyText}
                penaltyCompleted={pkState.penaltyCompleted}
                selfUid={session.uid}
                canControl={isHost}
                onSupportSide={(side) => {
                  const target =
                    side === 'red'
                      ? activeLive.hostUid
                      : pkState.opponentUid || 'pk_opponent';
                  setGiftInitialTargetUid(target);
                  setShowGiftDrawer(true);
                }}
                onEndEarly={() => wsRef.current?.send(JSON.stringify({ type: 'live:pk_action', action: 'end' }))}
                onMarkPenaltyDone={() => wsRef.current?.send(JSON.stringify({ type: 'live:pk_action', action: 'penalty_done' }))}
                onStartNewPk={() => {
                  wsRef.current?.send(JSON.stringify({ type: 'live:pk_action', action: 'clear' }));
                  setShowPkSetupModal(true);
                }}
                onDismiss={() => wsRef.current?.send(JSON.stringify({ type: 'live:pk_action', action: 'clear' }))}
              />
            </div>
          )}

          {/* Banner Toast */}
          {banner && (
            <div className="absolute top-16 inset-x-4 z-30 flex justify-center pointer-events-none">
              <div className="px-4 py-2 rounded-full bg-black/80 border border-[#E1306C]/60 text-xs font-bold text-white shadow-xl">
                {banner}
              </div>
            </div>
          )}

          {/* Entrance Ribbon */}
          {entranceNotice && (
            <div className="pointer-events-none absolute bottom-56 start-3 z-20 nox-animate-enter">
              <div className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#833AB4]/90 to-[#E1306C]/85 border border-amber-300/60 text-[11px] font-extrabold text-white shadow-lg flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>انضم {entranceNotice.name}</span>
                <span className="text-amber-200 font-mono-num">Lv.{entranceNotice.level}</span>
              </div>
            </div>
          )}

          {/* Multi-Guest Audio/Video Seats (Group Mode) */}
          {activeLive.mode === 'group' && (
            <div className="absolute top-28 end-3 z-20 grid grid-cols-2 gap-2 w-40 sm:w-48">
              {Array.from({ length: Math.min(6, activeLive.maxSeats || 6) }).map((_, idx) => {
                const seatNum = idx + 1;
                const guest = activeSeatGuests[idx];
                return (
                  <div
                    key={seatNum}
                    className="rounded-2xl bg-black/55 backdrop-blur-md border border-white/15 p-2 flex flex-col items-center gap-1 text-center"
                  >
                    {guest ? (
                      <>
                        <div className="relative">
                          <img
                            src={guest.avatarUrl || NOX_ASSETS.emblem}
                            alt={guest.displayName}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover border border-[#FCAF45]"
                          />
                          <span
                            className={`absolute -bottom-0.5 -end-0.5 w-4 h-4 rounded-full flex items-center justify-center ${
                              guest.status === 'muted' || !guest.micOn ? 'bg-red-600' : 'bg-emerald-500'
                            }`}
                          >
                            {guest.status === 'muted' || !guest.micOn ? (
                              <MicOff className="w-2.5 h-2.5 text-white" />
                            ) : (
                              <Mic className="w-2.5 h-2.5 text-white" />
                            )}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-white truncate w-full">{guest.displayName}</span>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => (!isHost && !isSeatedGuest ? handleGuestRequest(seatNum) : setShowGuestsDrawer(true))}
                        className="w-full py-1.5 flex flex-col items-center gap-1 text-white/70 hover:text-white cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-full border border-dashed border-white/30 flex items-center justify-center">
                          <Plus className="w-3.5 h-3.5" />
                        </div>
                        <span className="text-[10px] font-semibold">مقعد #{seatNum}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Super Live Gift Animations & Floating Hearts */}
          <SuperGiftStageOverlay comboQueue={comboQueue} showcaseBurst={showcaseBurst} />
          <FloatingHeartsLayer hearts={floatingHearts} />

          {/* Mobile / Stage Translucent Floating Comments */}
          <div className="lg:hidden absolute bottom-20 start-3 end-20 z-20 max-h-44 overflow-y-auto no-scrollbar space-y-1.5 pointer-events-auto">
            {comments.slice(-18).map((c) => (
              <div
                key={c.id}
                className={`px-3 py-1.5 rounded-2xl text-[11px] backdrop-blur-md w-fit max-w-full ${
                  c.kind === 'gift'
                    ? 'bg-gradient-to-r from-[#833AB4]/85 to-[#E1306C]/85 border border-amber-300/50 text-white font-bold'
                    : c.kind === 'system'
                      ? 'bg-amber-500/25 border border-amber-400/40 text-amber-100'
                      : c.kind === 'entrance'
                        ? 'bg-purple-600/45 text-purple-100'
                        : 'bg-black/45 text-white'
                }`}
              >
                <span className="font-extrabold text-[#FCAF45] ml-1">{c.authorName}:</span>
                <span className="break-words">{c.content}</span>
              </div>
            ))}
          </div>

          {/* Quick Combo Ring Button (4.5s Super Live Combo) */}
          {quickCombo && (
            <button
              type="button"
              disabled={quickComboBusy}
              onClick={handleQuickComboTap}
              className="absolute bottom-24 end-3 z-30 w-16 h-16 rounded-full bg-nox-gradient border-2 border-[#FCAF45] shadow-[0_0_30px_rgba(252,175,69,0.75)] flex flex-col items-center justify-center animate-pulse cursor-pointer"
              title="اضغط للتكرار السريع (Combo)"
            >
              <span className="text-[10px] font-black text-white leading-none">COMBO</span>
              <span className="text-sm font-mono-num font-black text-amber-200">
                x{quickCombo.comboCount}
              </span>
            </button>
          )}

          {/* Bottom Action Dock */}
          <div className="absolute bottom-3 inset-x-3 z-20 flex items-center gap-2">
            <form onSubmit={handleSendComment} className="flex-1 min-w-0 flex items-center gap-1.5 bg-black/55 backdrop-blur-md border border-white/15 rounded-full ps-3 pe-1.5 py-1">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="اكتب تعليقاً مباشراً..."
                className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder:text-white/55 outline-none"
              />
              <button
                type="submit"
                className="w-8 h-8 rounded-full bg-nox-gradient flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="إرسال"
              >
                <Send className="w-3.5 h-3.5 text-white" />
              </button>
            </form>

            {/* Host Tools */}
            {(isHost || isSeatedGuest) && (
              <>
                <button
                  type="button"
                  onClick={() => toggleMediaStream(!camOn, micOn)}
                  className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                    camOn ? 'bg-nox-gradient border-transparent' : 'bg-black/60 border-white/20'
                  }`}
                  title="الكاميرا"
                >
                  {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => toggleMediaStream(camOn, !micOn)}
                  className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                    micOn ? 'bg-nox-gradient border-transparent' : 'bg-black/60 border-white/20'
                  }`}
                  title="الميكروفون"
                >
                  {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                </button>
              </>
            )}

            {isHost && (
              <>
                <button
                  type="button"
                  onClick={() => setBeautyIdx((i) => (i + 1) % BEAUTY_FILTERS.length)}
                  className="w-10 h-10 rounded-full bg-black/60 border border-white/20 flex items-center justify-center shrink-0 cursor-pointer"
                  title={`فلتر التجميل: ${BEAUTY_FILTERS[beautyIdx].label}`}
                >
                  <Sparkles className="w-4 h-4 text-[#FCAF45]" />
                </button>
                <button
                  type="button"
                  onClick={handleTogglePk}
                  className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                    pkState.active ? 'bg-nox-gradient border-amber-300' : 'bg-black/60 border-white/20'
                  }`}
                  title="تحدي PK"
                >
                  <Swords className="w-4 h-4 text-white" />
                </button>
                {activeLive.mode === 'group' && (
                  <button
                    type="button"
                    onClick={() => setShowGuestsDrawer(true)}
                    className="relative w-10 h-10 rounded-full bg-black/60 border border-white/20 flex items-center justify-center shrink-0 cursor-pointer"
                    title="إدارة الضيوف"
                  >
                    <Users className="w-4 h-4 text-cyan-300" />
                    {pendingRequestsCount > 0 && (
                      <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-[#E1306C] text-[10px] font-bold flex items-center justify-center">
                        {pendingRequestsCount}
                      </span>
                    )}
                  </button>
                )}
              </>
            )}

            {!isHost && activeLive.mode === 'group' && !isSeatedGuest && (
              <button
                type="button"
                onClick={() => handleGuestRequest()}
                className="h-10 px-3 rounded-full bg-black/60 border border-white/20 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                title="طلب المايك"
              >
                <UserPlus className="w-3.5 h-3.5 text-cyan-300" />
                <span className="hidden sm:inline">طلب المايك</span>
              </button>
            )}

            {/* Heart & Super Gift Triggers */}
            <button
              type="button"
              onClick={handleTapHeart}
              className="w-10 h-10 rounded-full bg-black/60 border border-pink-400/40 flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition-transform"
              aria-label="إعجاب"
            >
              <Heart className="w-4 h-4 text-rose-400 fill-rose-500" />
            </button>
            <button
              type="button"
              onClick={() => setShowGiftDrawer(true)}
              className="w-11 h-11 rounded-full bg-nox-gradient border border-amber-300/70 flex items-center justify-center shrink-0 cursor-pointer shadow-[0_0_20px_rgba(225,48,108,0.65)] active:scale-95 transition-transform"
              aria-label="إرسال هدية"
            >
              <Gift className="w-5 h-5 text-white" />
            </button>
          </div>

          {/* Live Lock Gate Overlay (Blocks viewers when stream is locked with PIN or Ticket) */}
          {!isHost && !hasAccess && activeLive.isLocked && (
            <LiveLockGateOverlay
              liveSession={activeLive}
              walletBalanceNxc={effectiveBalance}
              session={session}
              onOpenWallet={() => {
                setActiveLive(null);
                onExitRoom?.();
                onOpenWallet?.();
              }}
              onUnlocked={(nextBal) => {
                if (typeof nextBal === 'number') setLocalBalanceOffset(nextBal);
                onRefreshWallet();
                setHasAccess(true);
              }}
              onLeave={() => {
                setActiveLive(null);
                onExitRoom?.();
              }}
            />
          )}
        </div>

        {/* Desktop Side Panel (Comments + Top Supporters + Guests) */}
        <aside className="hidden lg:flex lg:w-96 flex-col bg-[#0F091A] border-s border-white/10 h-full">
          <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-white truncate">{activeLive.title}</h2>
              <p className="text-[11px] text-white/60">
                {CATEGORY_LABELS[activeLive.category || 'chat']} · {activeLive.mode === 'group' ? 'بث جماعي' : 'بث فردي'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowViewersDrawer(true)}
              className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[11px] font-bold text-amber-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" />
              الداعمون
            </button>
          </div>

          {/* Top 3 Supporters Strip */}
          {topSupporters.length > 0 && (
            <div className="px-4 py-2.5 border-b border-white/10 bg-black/30 flex items-center gap-2 overflow-x-auto no-scrollbar">
              <Crown className="w-4 h-4 text-amber-400 shrink-0" />
              {topSupporters.slice(0, 4).map((sup, i) => (
                <div key={sup.uid} className="shrink-0 flex items-center gap-1.5 text-[11px] bg-white/5 px-2.5 py-1 rounded-full">
                  <span className="text-amber-300 font-black">#{i + 1}</span>
                  <span className="font-bold text-white truncate max-w-[80px]">{sup.displayName}</span>
                  <span className="font-mono-num text-amber-300">{sup.totalNxc.toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}

          {/* Comments Stream */}
          <div className="flex-1 p-4 space-y-2.5 overflow-y-auto">
            {comments.map((c) => (
              <div
                key={c.id}
                className={`p-2.5 rounded-2xl text-xs ${
                  c.kind === 'gift'
                    ? 'bg-gradient-to-r from-[#833AB4]/35 to-[#E1306C]/35 border border-amber-400/40 text-amber-100'
                    : c.kind === 'system'
                      ? 'bg-amber-500/15 border border-amber-400/30 text-amber-200'
                      : c.kind === 'entrance'
                        ? 'bg-purple-500/15 text-purple-200'
                        : 'bg-white/5 text-white'
                }`}
              >
                <span className="font-extrabold text-[#FCAF45] ml-1.5">{c.authorName}:</span>
                <span className="break-words">{c.content}</span>
              </div>
            ))}
            {comments.length === 0 && (
              <p className="text-xs text-white/50 text-center py-8">ابدأ التفاعل مع البث المباشر!</p>
            )}
          </div>

          {/* Desktop Quick Gift & Comment Footer */}
          <div className="p-3 border-t border-white/10 bg-black/40 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-white/70">رصيدك: <strong className="text-amber-300 font-mono-num">{effectiveBalance.toLocaleString()} NXC</strong></span>
              <button
                type="button"
                onClick={() => setShowGiftDrawer(true)}
                className="px-3.5 py-1.5 rounded-full bg-nox-gradient text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Gift className="w-3.5 h-3.5" />
                إرسال هدية
              </button>
            </div>
          </div>
        </aside>

        {/* Modals inside Live Stage */}
        <SuperGiftDrawer
          open={showGiftDrawer}
          session={session}
          liveSession={activeLive}
          gifts={gifts}
          guests={guests}
          walletBalanceNxc={effectiveBalance}
          initialTargetUid={giftInitialTargetUid}
          pkOpponentOption={
            pkState.status === 'active'
              ? { uid: pkState.opponentUid || 'pk_opponent', name: pkState.opponentName }
              : null
          }
          onOpenWallet={() => {
            setActiveLive(null);
            onExitRoom?.();
            onOpenWallet?.();
          }}
          onRefreshWallet={onRefreshWallet}
          onSendSuccess={broadcastGiftAfterPayment}
          onClose={() => {
            setShowGiftDrawer(false);
            setGiftInitialTargetUid(null);
          }}
        />

        <NoxPkSetupModal
          open={showPkSetupModal}
          mode="live_host"
          hostCandidate={{
            uid: activeLive.hostUid,
            name: activeLive.hostName,
            avatar: activeLive.hostAvatar,
          }}
          candidates={activeSeatGuests
            .filter((g) => g.uid !== activeLive.hostUid)
            .map((g) => ({ uid: g.uid, name: g.displayName, avatar: g.avatarUrl }))}
          onLaunch={handleLaunchLivePk}
          onClose={() => setShowPkSetupModal(false)}
        />

        <HostLockModal
          open={showLockModal}
          currentLockType={activeLive.lockType || 'open'}
          currentIsLocked={Boolean(activeLive.isLocked)}
          currentTicketPrice={activeLive.ticketPriceNxc || 25}
          onSaveLock={handleSaveHostLock}
          onClose={() => setShowLockModal(false)}
        />

        {/* Viewers & Top Supporters Drawer */}
        {showViewersDrawer && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setShowViewersDrawer(false)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[75vh] rounded-t-3xl sm:rounded-3xl bg-[#130C21] border border-white/15 p-5 text-white flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" />
                  قائمة الداعمين والمشاهدين ({activeLive.viewerCount})
                </h3>
                <button type="button" onClick={() => setShowViewersDrawer(false)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto space-y-3">
                {topSupporters.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-amber-300">كبار الداعمين</div>
                    {topSupporters.map((s, idx) => (
                      <div key={s.uid} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/25 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-amber-300">#{idx + 1}</span>
                          <span className="font-bold">{s.displayName}</span>
                        </div>
                        <span className="font-mono-num text-amber-300 font-bold">{s.totalNxc.toLocaleString()} NXC</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-white/70">المتواجدون حالياً</div>
                  {viewersList.length === 0 ? (
                    <p className="text-xs text-white/50">لا توجد قائمة مفصلة حالياً.</p>
                  ) : (
                    viewersList.map((v) => (
                      <div key={v.uid} className="p-2.5 rounded-xl bg-white/5 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <img src={v.avatarUrl || NOX_ASSETS.emblem} alt={v.displayName} referrerPolicy="no-referrer" className="w-7 h-7 rounded-full object-cover" />
                          <span className="font-semibold">{v.displayName}</span>
                        </div>
                        <span className="text-[11px] font-mono-num text-white/60">Lv.{v.level}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Host Guest Management Drawer */}
        {showGuestsDrawer && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setShowGuestsDrawer(false)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[75vh] rounded-t-3xl sm:rounded-3xl bg-[#130C21] border border-white/15 p-5 text-white flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold">الضيوف وطلبات المايك ({guests.length})</h3>
                <button type="button" onClick={() => setShowGuestsDrawer(false)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto space-y-2">
                {guests.length === 0 ? (
                  <p className="text-xs text-white/60 text-center py-6">لا توجد طلبات صعود حالياً.</p>
                ) : (
                  guests.map((g) => (
                    <div key={g.uid} className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold">{g.displayName}</div>
                        <div className="text-[11px] text-cyan-300">
                          {g.status === 'on_stage' ? 'على المنصة' : g.status === 'muted' ? 'مكتوم' : 'بانتظار الموافقة'}
                        </div>
                      </div>
                      {isHost && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleGuestAction(g, 'on_stage', true)}
                            className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 cursor-pointer"
                            title="قبول على المايك"
                          >
                            <UserCheck className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleGuestAction(g, 'muted', false)}
                            className="p-2 rounded-xl bg-amber-500/20 text-amber-300 cursor-pointer"
                            title="كتم الصوت"
                          >
                            <MicOff className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleGuestAction(g, 'removed', false)}
                            className="p-2 rounded-xl bg-red-500/20 text-red-300 cursor-pointer"
                            title="إزالة"
                          >
                            <UserX className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Super Live Discovery Lobby (or Embedded Go-Live Modal Overlay)
  // ---------------------------------------------------------------------------
  if (embeddedOverlay) {
    if (!showStartModal) return null;
    return (
      <div
        className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={() => {
          setShowStartModal(false);
          onExitRoom?.();
        }}
      >
        <form
          onSubmit={handleStartLive}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[var(--nox-surface)] border border-[var(--nox-border)] p-5 text-[var(--nox-text)] space-y-4 shadow-2xl nox-animate-enter"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <Flame className="w-5 h-5 text-[#E1306C]" />
              إعداد بث سوبر لايف الجديد
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowStartModal(false);
                onExitRoom?.();
              }}
              className="w-8 h-8 rounded-full bg-[var(--nox-surface-elevated)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold">عنوان البث المباشر:</label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="مثال: سهرة غنائية وهدايا سوبر لايف ⚡"
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-4 py-2.5 text-xs outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold">نمط الغرفة:</label>
              <select
                value={newMode}
                onChange={(e) => setNewMode(e.target.value as 'solo' | 'group')}
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2.5 text-xs outline-none"
              >
                <option value="group">بث جماعي (6 مقاعد)</option>
                <option value="solo">بث فردي (Solo)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold">التصنيف:</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as NoxLiveCategory)}
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2.5 text-xs outline-none"
              >
                <option value="chat">دردشة وسهر</option>
                <option value="music">غناء وطرب</option>
                <option value="games">ألعاب وتحديات</option>
                <option value="vip">سهرات VIP</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#E1306C]" />
              خيارات قفل اللايف:
            </label>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {[
                { id: 'open', label: 'مفتوح للجميع', icon: LockOpen },
                { id: 'pin', label: 'قفل برقم سري', icon: KeyRound },
                { id: 'ticket', label: 'بتذكرة NXC', icon: Ticket },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = newLockType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setNewLockType(opt.id as NoxLiveLockType)}
                    className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                      active
                        ? 'bg-nox-gradient border-transparent text-white font-bold'
                        : 'bg-[var(--nox-bg)] border-[var(--nox-border)] text-[var(--nox-muted)]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {newLockType === 'pin' && (
              <input
                type="text"
                inputMode="numeric"
                maxLength={12}
                value={newPinCode}
                onChange={(e) => setNewPinCode(e.target.value)}
                placeholder="أدخل الرقم السري للدخول (4 أرقام على الأقل)..."
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-4 py-2.5 text-xs text-center tracking-widest outline-none"
              />
            )}

            {newLockType === 'ticket' && (
              <div className="flex items-center gap-2">
                {[10, 25, 50, 100].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setNewTicketPrice(v)}
                    className={`px-3 py-1.5 rounded-full text-xs font-mono-num font-bold cursor-pointer ${
                      newTicketPrice === v
                        ? 'bg-amber-400 text-black'
                        : 'bg-[var(--nox-bg)] border border-[var(--nox-border)]'
                    }`}
                  >
                    {v} NXC
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={newTicketPrice}
                  onChange={(e) => setNewTicketPrice(Math.max(1, Number(e.target.value) || 1))}
                  className="w-24 bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-2.5 py-1.5 text-xs font-mono-num outline-none"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={startingLive}
            className="w-full h-11 rounded-full bg-nox-gradient hover:opacity-95 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 shadow-lg"
          >
            {startingLive ? 'جاري فتح البث...' : 'ابدأ البث المباشر الآن ⚡'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[var(--nox-text)] flex items-center gap-2">
            <Radio className="w-5 h-5 text-[#E1306C]" />
            NOX LIVE · البث المباشر بأسلوب سوبر لايف
          </h1>
          <p className="text-xs text-[var(--nox-muted)] mt-1">
            بث فردي وجماعي متعدد المقاعد، هدايا كومبو متحركة، تحديات PK، وقفل اللايف برقم سري أو تذكرة NXC.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowStartModal(true)}
          className="px-5 py-2.5 rounded-full bg-nox-gradient hover:opacity-95 text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shadow-md"
        >
          <Sparkles className="w-4 h-4" />
          ابدأ بث سوبر لايف
        </button>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-[var(--nox-border)] pb-3">
        {[
          { id: 'all', label: `الكل (${sessions.length})` },
          { id: 'group', label: 'بث جماعي' },
          { id: 'solo', label: 'بث فردي' },
          { id: 'pk', label: 'تحديات PK ⚡' },
          { id: 'locked', label: 'مقفل 🔐' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setModeFilter(t.id as typeof modeFilter)}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              modeFilter === t.id
                ? 'bg-nox-gradient text-white shadow-sm'
                : 'bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-[#E1306C]/10 border border-[#E1306C]/30 text-xs text-[var(--nox-text)]">
          {banner}
        </div>
      )}

      {/* Sessions Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredSessions.length === 0 ? (
          <div className="col-span-full bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-10 text-center space-y-3 shadow-sm">
            <Radio className="w-9 h-9 text-[#E1306C] mx-auto" />
            <h2 className="text-base font-bold text-[var(--nox-text)]">لا توجد جلسات بث نشطة في هذا القسم</h2>
            <p className="text-xs text-[var(--nox-muted)]">افتح بثك المباشر الآن مع ميزات سوبر لايف والهدايا وقفل الغرفة.</p>
            <button
              type="button"
              onClick={() => setShowStartModal(true)}
              className="px-5 py-2 rounded-full bg-nox-gradient text-white text-xs font-extrabold cursor-pointer"
            >
              إنشاء بث مباشر الآن
            </button>
          </div>
        ) : (
          filteredSessions.map((s) => (
            <div
              key={s.id}
              onClick={() => setActiveLive(s)}
              className="bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-[#E1306C]/70 rounded-2xl overflow-hidden flex flex-col transition-all cursor-pointer shadow-sm group"
            >
              <div className="relative aspect-[16/10] bg-black overflow-hidden">
                <img
                  src={s.hostAvatar || s.coverUrl || NOX_ASSETS.liveStage}
                  alt={s.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/45" />

                <div className="absolute top-3 start-3 end-3 flex items-center justify-between gap-2 text-[11px] font-bold text-white">
                  <span className="px-2.5 py-0.5 rounded-full bg-black/65 backdrop-blur-md">
                    {s.viewerCount} مشاهد
                  </span>
                  {s.isLocked && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/85 text-black inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      {s.lockType === 'ticket' ? `${s.ticketPriceNxc || 25} NXC` : 'برمز سري'}
                    </span>
                  )}
                </div>

                <div className="absolute bottom-3 start-3 end-3 space-y-1">
                  <div className="text-sm font-extrabold text-white truncate">{s.title}</div>
                  <div className="text-[11px] text-white/80 flex items-center gap-1.5">
                    <span>{s.hostName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{s.mode === 'group' ? 'بث جماعي' : 'بث فردي'}</span>
                    {s.pkEnabled && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300 font-bold">PK</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={s.hostAvatar || NOX_ASSETS.emblem}
                    alt={s.hostName}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-[var(--nox-border)] shrink-0"
                  />
                  <div className="min-w-0 text-xs">
                    <div className="font-bold text-[var(--nox-text)] truncate">{CATEGORY_LABELS[s.category || 'chat']}</div>
                    <div className="text-[11px] text-amber-600 dark:text-amber-400 font-mono-num">
                      💎 {s.totalGiftsNxc.toLocaleString()} NXC
                    </div>
                  </div>
                </div>
                <span className="px-4 py-1.5 rounded-full bg-nox-gradient text-white font-bold text-xs shrink-0">
                  مشاهدة
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Go Live Setup Modal (Includes Live Lock Settings) */}
      {showStartModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setShowStartModal(false)}>
          <form
            onSubmit={handleStartLive}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[var(--nox-surface)] border border-[var(--nox-border)] p-5 text-[var(--nox-text)] space-y-4 shadow-2xl nox-animate-enter"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <Flame className="w-5 h-5 text-[#E1306C]" />
                إعداد بث سوبر لايف الجديد
              </h2>
              <button
                type="button"
                onClick={() => setShowStartModal(false)}
                className="w-8 h-8 rounded-full bg-[var(--nox-surface-elevated)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold">عنوان البث المباشر:</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثال: سهرة غنائية وهدايا سوبر لايف ⚡"
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-4 py-2.5 text-xs outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold">نمط الغرفة:</label>
                <select
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value as 'solo' | 'group')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2.5 text-xs outline-none"
                >
                  <option value="group">بث جماعي (6 مقاعد)</option>
                  <option value="solo">بث فردي (Solo)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold">التصنيف:</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as NoxLiveCategory)}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2.5 text-xs outline-none"
                >
                  <option value="chat">دردشة وسهر</option>
                  <option value="music">غناء وطرب</option>
                  <option value="games">ألعاب وتحديات</option>
                  <option value="vip">سهرات VIP</option>
                </select>
              </div>
            </div>

            {/* Live Lock Picker */}
            <div className="space-y-2">
              <label className="text-xs font-bold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#E1306C]" />
                خيارات قفل اللايف:
              </label>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { id: 'open', label: 'مفتوح للجميع', icon: LockOpen },
                  { id: 'pin', label: 'قفل برقم سري', icon: KeyRound },
                  { id: 'ticket', label: 'بتذكرة NXC', icon: Ticket },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = newLockType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewLockType(opt.id as NoxLiveLockType)}
                      className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                        active
                          ? 'bg-nox-gradient border-transparent text-white font-bold'
                          : 'bg-[var(--nox-bg)] border-[var(--nox-border)] text-[var(--nox-muted)]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {newLockType === 'pin' && (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  value={newPinCode}
                  onChange={(e) => setNewPinCode(e.target.value)}
                  placeholder="أدخل الرقم السري للدخول (4 أرقام على الأقل)..."
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl px-4 py-2.5 text-xs text-center tracking-widest outline-none"
                />
              )}

              {newLockType === 'ticket' && (
                <div className="flex items-center gap-2">
                  {[10, 25, 50, 100].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setNewTicketPrice(v)}
                      className={`px-3 py-1.5 rounded-full text-xs font-mono-num font-bold cursor-pointer ${
                        newTicketPrice === v
                          ? 'bg-amber-400 text-black'
                          : 'bg-[var(--nox-bg)] border border-[var(--nox-border)]'
                      }`}
                    >
                      {v} NXC
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={newTicketPrice}
                    onChange={(e) => setNewTicketPrice(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-2.5 py-1.5 text-xs font-mono-num outline-none"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={startingLive}
              className="w-full h-11 rounded-full bg-nox-gradient hover:opacity-95 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 shadow-lg"
            >
              {startingLive ? 'جاري فتح البث...' : 'ابدأ البث المباشر الآن ⚡'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
