import { useState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import {
  Send,
  Paperclip,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Phone,
  PhoneOff,
  PhoneCall,
  History,
  RefreshCw,
  Gift,
  Users,
  Plus,
  BellOff,
  Flag,
  Reply,
  Forward,
  CheckCheck,
  Search,
  ArrowRight,
  MessageSquarePlus,
  CircleDot,
  MoreVertical,
  Smile,
  X,
  ChevronDown,
  Lock,
  Pencil,
  Languages,
  Loader2,
  Image as ImageIcon,
  EyeOff,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type ChatCallRecord,
  type NoxConversation,
  type NoxMessage,
  type NoxSessionUser,
  type NoxUserPublic,
  type NoxGiftItem,
  type NoxStory,
} from '../types/nox';
import {
  fetchMyConversations,
  getCachedConversations,
  subscribeMyConversations,
  createConversation,
  fetchConversationMessages,
  getCachedConversationMessages,
  subscribeConversationMessages,
  sendChatMessage,
  editChatMessage,
  markChatMessageViewedOnce,
  translateChatText,
  uploadMediaFile,
  getClientAuthToken,
  sendGiftAtomic,
  submitReport,
} from '../services/noxData';
import { StoriesBar } from './StoriesBar';
import { NoxLevelVerificationBadge } from './kiss/noxVisuals';

interface ChatModuleProps {
  session: NoxSessionUser;
  usersDirectory: NoxUserPublic[];
  gifts: NoxGiftItem[];
  initialPartner: NoxUserPublic | null;
  initialDraft?: string | null;
  onClearInitialPartner: () => void;
  onClearInitialDraft?: () => void;
  onRefreshWallet: () => void;
  embedded?: boolean;
  translucentOverlay?: boolean;
  gameStatusBanner?: ReactNode;
  roomPlayers?: NoxUserPublic[];
  onCloseEmbedded?: () => void;
}

const WHATSAPP_EMOJIS = ['❤️', '😂', '🔥', '👍', '😍', '🙏', '👏', '⚡', '🌹', '🎉', '😢', '🤝'];

const TRANSLATION_LANGUAGES = [
  { code: 'ar', label: 'العربية' },
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'es', label: 'Español' },
  { code: 'de', label: 'Deutsch' },
] as const;

function isVideoMediaUrl(url?: string): boolean {
  if (!url) return false;
  return /\.(mp4|webm|mov)(\?|$)/i.test(url);
}

function formatChatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

const LOCAL_CONVS_KEY = 'nox_shared_local_convs_v1';
const LOCAL_MSGS_PREFIX = 'nox_shared_local_msgs_v1_';

function readLocalConvs(uid: string): NoxConversation[] {
  try {
    const raw = localStorage.getItem(LOCAL_CONVS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as NoxConversation[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function writeLocalConvs(list: NoxConversation[]) {
  try {
    localStorage.setItem(LOCAL_CONVS_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('nox:local_chat_sync'));
  } catch {
    // ignore
  }
}

function readLocalMsgs(convId: string): NoxMessage[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_MSGS_PREFIX}${convId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as NoxMessage[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function writeLocalMsgs(convId: string, list: NoxMessage[]) {
  try {
    localStorage.setItem(`${LOCAL_MSGS_PREFIX}${convId}`, JSON.stringify(list.slice(-80)));
    window.dispatchEvent(new CustomEvent('nox:local_chat_sync', { detail: { convId } }));
  } catch {
    // ignore
  }
}

export function ChatModule({
  session,
  usersDirectory,
  gifts,
  initialPartner,
  initialDraft,
  onClearInitialPartner,
  onClearInitialDraft,
  onRefreshWallet,
  embedded = false,
  translucentOverlay = false,
  gameStatusBanner,
  roomPlayers = [],
  onCloseEmbedded,
}: ChatModuleProps) {
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'statuses' | 'calls'>('chats');
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'groups'>('all');
  const [conversations, setConversations] = useState<NoxConversation[]>(() => {
    if (session.authMode === 'firebase') {
      return getCachedConversations(session.uid) || [];
    }
    return readLocalConvs(session.uid);
  });
  const [activeConv, setActiveConv] = useState<NoxConversation | null>(() => {
    if (initialPartner) return null;
    const cached =
      session.authMode === 'firebase'
        ? getCachedConversations(session.uid)
        : readLocalConvs(session.uid);
    return cached && cached.length > 0 ? cached[0] : null;
  });
  const [messages, setMessages] = useState<NoxMessage[]>(() => {
    const firstId = activeConv?.id;
    if (!firstId) return [];
    return session.authMode === 'firebase'
      ? getCachedConversationMessages(firstId) || []
      : readLocalMsgs(firstId);
  });
  const [searchChat, setSearchChat] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<NoxMessage | null>(null);
  const [forwardMessage, setForwardMessage] = useState<NoxMessage | null>(null);
  const [activeMsgMenuId, setActiveMsgMenuId] = useState<string | null>(null);
  const [newChatTitle, setNewChatTitle] = useState('');
  const [newChatType, setNewChatType] = useState<'direct' | 'group'>('direct');
  const [selectedPartnerUid, setSelectedPartnerUid] = useState('');
  const [showNewForm, setShowNewForm] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showThreadMenu, setShowThreadMenu] = useState(false);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [mutedIds, setMutedIds] = useState<Set<string>>(new Set());
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [recording, setRecording] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'thread'>(() =>
    initialPartner ? 'thread' : 'list',
  );

  // Edit Message, View-Once Media & Instant Translation State
  const [editingMsg, setEditingMsg] = useState<NoxMessage | null>(null);
  const [composerViewOnce, setComposerViewOnce] = useState(false);
  const [pendingMedia, setPendingMedia] = useState<{
    file: File;
    previewUrl: string;
    kind: 'image' | 'post_share';
    viewOnce: boolean;
    caption: string;
    sending: boolean;
  } | null>(null);
  const [viewOnceModalMsg, setViewOnceModalMsg] = useState<NoxMessage | null>(null);
  const [targetLang, setTargetLang] = useState<string>(() => {
    try {
      return localStorage.getItem('nox_chat_target_lang') || 'ar';
    } catch {
      return 'ar';
    }
  });
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [hiddenTranslations, setHiddenTranslations] = useState<Set<string>>(new Set());
  const [translatingKeys, setTranslatingKeys] = useState<Set<string>>(new Set());
  const autoTranslatedRef = useRef<Set<string>>(new Set());
  const composerInputRef = useRef<HTMLInputElement | null>(null);

  // Agora Calls inside NOX CHAT
  const [activeCall, setActiveCall] = useState<ChatCallRecord | null>(null);
  const [incomingCall, setIncomingCall] = useState<ChatCallRecord | null>(null);
  const [callHistory, setCallHistory] = useState<ChatCallRecord[]>([]);
  const [showCallHistory, setShowCallHistory] = useState(false);
  const [callMicOn, setCallMicOn] = useState(true);
  const [callCamOn, setCallCamOn] = useState(false);
  const [callAgoraProject, setCallAgoraProject] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const callStreamRef = useRef<MediaStream | null>(null);
  const callVideoRef = useRef<HTMLVideoElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadCallHistory = async (convId: string) => {
    try {
      const res = await fetch(`/api/v1/chat/calls/${encodeURIComponent(convId)}`);
      const data = await res.json();
      setCallHistory(data.calls || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (session.authMode !== 'firebase') {
      const list = readLocalConvs(session.uid);
      setConversations(list);
      if (list.length > 0 && !activeConv && !initialPartner) {
        setActiveConv(list[0]);
      }
      const onLocalSync = () => {
        setConversations(readLocalConvs(session.uid));
      };
      window.addEventListener('nox:local_chat_sync', onLocalSync);
      return () => window.removeEventListener('nox:local_chat_sync', onLocalSync);
    }

    let cancelled = false;
    const cached = getCachedConversations(session.uid);
    if (cached && cached.length > 0) {
      setConversations(cached);
      setActiveConv((prev) => prev || (initialPartner ? null : cached[0]));
    } else {
      fetchMyConversations(session.uid)
        .then((list) => {
          if (cancelled) return;
          setConversations(list);
          if (list.length > 0) setActiveConv((prev) => prev || list[0]);
        })
        .catch(console.error);
    }

    const unsub = subscribeMyConversations(session.uid, (list) => {
      if (cancelled) return;
      setConversations(list);
      setActiveConv((prev) => prev || (list.length > 0 && !initialPartner ? list[0] : null));
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [session.uid, session.authMode]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      callStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const openConversation = (conv: NoxConversation) => {
    setActiveConv(conv);
    setMobileView('thread');
    setShowThreadMenu(false);
    setActiveMsgMenuId(null);
    setEditingMsg(null);
    setReplyTo(null);
    setUnreadCounts((prev) => {
      if (!prev[conv.id]) return prev;
      const next = { ...prev };
      delete next[conv.id];
      return next;
    });
  };

  const startDirectWithUser = async (partner: NoxUserPublic) => {
    const title = partner.displayName || partner.username;
    if (session.authMode === 'firebase') {
      const existing = conversations.find(
        (c) => c.type === 'direct' && (c.title === title || c.title === `محادثة مع ${partner.displayName}`),
      );
      if (existing) {
        openConversation(existing);
      } else {
        const conv = await createConversation(session.profile, title, 'direct', partner);
        setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
        openConversation(conv);
      }
    } else {
      const localConv: NoxConversation = {
        id: `conv_${partner.uid}`,
        type: 'direct',
        title,
        createdBy: session.uid,
        lastMessage: 'محادثة مباشرة',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setConversations((prev) => {
        const next = [localConv, ...prev.filter((c) => c.id !== localConv.id)];
        writeLocalConvs(next);
        return next;
      });
      openConversation(localConv);
    }
    setSelectedPartnerUid(partner.uid);
    setSidebarTab('chats');
    setShowNewForm(false);
  };

  useEffect(() => {
    if (!initialPartner) return;
    startDirectWithUser(initialPartner).then(() => {
      onClearInitialPartner();
    });
  }, [initialPartner?.uid]);

  useEffect(() => {
    if (!initialDraft) return;
    setDraft(initialDraft);
    onClearInitialDraft?.();
  }, [initialDraft]);

  useEffect(() => {
    if (!activeConv) return;
    setBanner(null);

    let unsubMessages: (() => void) | null = null;
    if (session.authMode === 'firebase' && !activeConv.id.startsWith('conv_')) {
      const cached = getCachedConversationMessages(activeConv.id);
      setMessages(cached || []);
      if (!cached) {
        fetchConversationMessages(activeConv.id)
          .then((list) => setMessages(list))
          .catch((err) => {
            console.error(err);
            setBanner('تعذر تحميل رسائل هذه المحادثة حالياً.');
          });
      }
      unsubMessages = subscribeConversationMessages(
        activeConv.id,
        (list) => setMessages(list),
        (err) => {
          console.error(err);
        },
      );
    } else {
      setMessages(readLocalMsgs(activeConv.id));
    }

    loadCallHistory(activeConv.id);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      void (async () => {
        const token = await getClientAuthToken(session.authMode === 'firebase' ? undefined : session.token);
        if (!token || ws.readyState !== WebSocket.OPEN) {
          setBanner('تعذر توثيق اتصال المراسلة. أعد تسجيل الدخول وحاول مجدداً.');
          ws.close();
          return;
        }
        ws.send(JSON.stringify({ type: 'auth:identify', idToken: token }));
      })();
    };

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.event === 'auth:ok') {
          if (session.authMode === 'firebase' && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'chat:subscribe', convId: activeConv.id }));
          }
        } else if (data.event === 'auth:error' || data.event === 'chat:error') {
          setBanner(String(data.error || 'تعذر تأمين اتصال المحادثة.'));
        } else if (data.event === 'chat:typing' && data.convId === activeConv.id && data.uid !== session.uid) {
          setTypingUser(data.isTyping ? data.displayName : null);
        } else if (
          data.event === 'chat:message' &&
          data.convId === activeConv.id &&
          data.message &&
          data.message.senderUid !== session.uid
        ) {
          setMessages((prev) => {
            const next = prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message];
            if (session.authMode !== 'firebase') writeLocalMsgs(activeConv.id, next);
            return next;
          });
        } else if (data.event === 'chat:message_edited' && data.convId === activeConv.id && data.messageId) {
          setMessages((prev) => {
            const next = prev.map((m) =>
              m.id === data.messageId
                ? { ...m, content: String(data.content || m.content), editedAt: String(data.editedAt || new Date().toISOString()) }
                : m,
            );
            if (session.authMode !== 'firebase') writeLocalMsgs(activeConv.id, next);
            return next;
          });
        } else if (data.event === 'chat:message_viewed' && data.convId === activeConv.id && data.messageId) {
          setMessages((prev) => {
            const next = prev.map((m) =>
              m.id === data.messageId
                ? {
                    ...m,
                    viewedOnceBy: String(data.viewedOnceBy || m.viewedOnceBy || ''),
                    viewedOnceAt: String(data.viewedOnceAt || m.viewedOnceAt || new Date().toISOString()),
                  }
                : m,
            );
            if (session.authMode !== 'firebase') writeLocalMsgs(activeConv.id, next);
            return next;
          });
        } else if (data.event === 'chat:call_invite' && data.convId === activeConv.id && data.call) {
          if (data.call.callerUid === session.uid) {
            setActiveCall(data.call);
            setCallAgoraProject(data.agora?.projectName || null);
          } else {
            setIncomingCall(data.call);
            setCallAgoraProject(data.agora?.projectName || null);
          }
          loadCallHistory(activeConv.id);
        } else if (data.event === 'chat:call_accept' && data.convId === activeConv.id) {
          setActiveCall((prev) => (prev && prev.id === data.callId ? { ...prev, status: 'active' } : prev));
          loadCallHistory(activeConv.id);
        } else if (
          (data.event === 'chat:call_reject' || data.event === 'chat:call_end') &&
          data.convId === activeConv.id
        ) {
          callStreamRef.current?.getTracks().forEach((t) => t.stop());
          callStreamRef.current = null;
          setActiveCall(null);
          setIncomingCall(null);
          loadCallHistory(activeConv.id);
        }
      } catch {
        // Ignore malformed WS payloads
      }
    };

    return () => {
      if (unsubMessages) unsubMessages();
      ws.close();
      wsRef.current = null;
    };
  }, [activeConv?.id, session.authMode]);

  useEffect(() => {
    try {
      localStorage.setItem('nox_chat_target_lang', targetLang);
    } catch {
      // ignore
    }
  }, [targetLang]);

  const getTranslationCacheKey = (msg: NoxMessage, lang = targetLang) =>
    `${msg.id}:${msg.editedAt || 'orig'}:${lang}`;

  const handleTranslateMessage = async (msg: NoxMessage, langOverride?: string) => {
    const lang = langOverride || targetLang;
    const key = `${msg.id}:${msg.editedAt || 'orig'}:${lang}`;
    if (translations[key]) {
      setHiddenTranslations((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      return;
    }
    if (translatingKeys.has(key)) return;
    setTranslatingKeys((prev) => new Set(prev).add(key));
    try {
      const translated = await translateChatText(msg.content, lang, session.token);
      setTranslations((prev) => ({ ...prev, [key]: translated }));
      setHiddenTranslations((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر ترجمة الرسالة الآن.');
    } finally {
      setTranslatingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  useEffect(() => {
    if (!autoTranslate || !activeConv) return;
    const incomingTextMsgs = messages
      .filter((m) => m.senderUid !== session.uid && m.kind === 'text' && m.content.trim().length > 0)
      .slice(-8);
    for (const m of incomingTextMsgs) {
      const key = `${m.id}:${m.editedAt || 'orig'}:${targetLang}`;
      if (!translations[key] && !autoTranslatedRef.current.has(key)) {
        autoTranslatedRef.current.add(key);
        void handleTranslateMessage(m, targetLang);
      }
    }
  }, [autoTranslate, targetLang, messages, activeConv?.id]);

  const handleReplyFromStory = async (story: NoxStory, replyText: string) => {
    const existingUser = usersDirectory.find((u) => u.uid === story.authorUid);
    const partner: NoxUserPublic = existingUser || {
      uid: story.authorUid,
      username: story.authorUsername,
      displayName: story.authorName,
      bio: '',
      avatarUrl: story.authorAvatar,
      level: 1,
      xp: 0,
      verified: Boolean(story.authorVerified),
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      giftsReceivedCount: 0,
      giftsSentCount: 0,
      isBanned: false,
      createdAt: story.createdAt,
      updatedAt: story.createdAt,
    };
    await startDirectWithUser(partner);
    setDraft(`رد على حالتك: "${replyText}"`);
  };

  const startCallStream = async (video: boolean, audio: boolean) => {
    if (!video && !audio) {
      callStreamRef.current?.getTracks().forEach((t) => t.stop());
      callStreamRef.current = null;
      if (callVideoRef.current) callVideoRef.current.srcObject = null;
      setCallCamOn(false);
      setCallMicOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio });
      callStreamRef.current?.getTracks().forEach((t) => t.stop());
      callStreamRef.current = stream;
      if (callVideoRef.current) callVideoRef.current.srcObject = stream;
      setCallCamOn(video);
      setCallMicOn(audio);
    } catch {
      setBanner('تعذر الوصول إلى الميكروفون أو الكاميرا — تعمل المكالمة بصلاحيات المتصفح المتاحة.');
    }
  };

  const handleStartCall = async (callType: 'audio' | 'video' | 'group') => {
    if (!activeConv) return;
    const withVideo = callType === 'video' || callType === 'group';
    await startCallStream(withVideo, true);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'chat:call_invite',
          callType,
          eventId: `call_${session.uid}_${Date.now()}`,
        }),
      );
    }
  };

  const handleAcceptIncomingCall = async () => {
    if (!incomingCall) return;
    const withVideo = incomingCall.callType === 'video' || incomingCall.callType === 'group';
    await startCallStream(withVideo, true);
    const token = await getClientAuthToken(session.token);
    await fetch('/api/v1/agora/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        channelName: incomingCall.channelName,
        uid: session.uid,
        module: 'chat',
      }),
    }).catch(() => {});
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:call_accept', callId: incomingCall.id }));
    }
    setActiveCall({ ...incomingCall, status: 'active' });
    setIncomingCall(null);
  };

  const handleRejectIncomingCall = () => {
    if (!incomingCall) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:call_reject', callId: incomingCall.id }));
    }
    setIncomingCall(null);
  };

  const handleEndCall = async () => {
    const call = activeCall;
    callStreamRef.current?.getTracks().forEach((t) => t.stop());
    callStreamRef.current = null;
    if (call) {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'chat:call_end', callId: call.id }));
      }
      const token = await getClientAuthToken(session.token);
      await fetch(`/api/v1/agora/sessions/${encodeURIComponent(call.channelName)}/end`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      }).catch(() => {});
    }
    setActiveCall(null);
  };

  const handleReconnectCall = async () => {
    if (!activeCall) return;
    const token = await getClientAuthToken(session.token);
    const res = await fetch('/api/v1/agora/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        channelName: activeCall.channelName,
        uid: session.uid,
        module: 'chat',
      }),
    });
    const data = await res.json();
    if (data.projectName) setCallAgoraProject(data.projectName);
    setBanner('تمت إعادة تجديد اتصال المكالمة بنجاح.');
  };

  const handleCreateConversation = async (e: FormEvent) => {
    e.preventDefault();
    const partner = usersDirectory.find((u) => u.uid === selectedPartnerUid) || null;
    const title =
      newChatTitle.trim() || (partner ? partner.displayName : 'مجموعة نوكس الجديدة');

    if (session.authMode === 'firebase') {
      const conv = await createConversation(session.profile, title, newChatType, partner);
      setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
      openConversation(conv);
    } else {
      const localConv: NoxConversation = {
        id: `conv_${Date.now()}`,
        type: newChatType,
        title,
        createdBy: session.uid,
        lastMessage: 'محادثة جديدة',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setConversations((prev) => {
        const next = [localConv, ...prev];
        writeLocalConvs(next);
        return next;
      });
      openConversation(localConv);
    }
    setShowNewForm(false);
    setNewChatTitle('');
  };

  const handleStartEditMessage = (msg: NoxMessage) => {
    setEditingMsg(msg);
    setReplyTo(null);
    setDraft(msg.content);
    setActiveMsgMenuId(null);
    setShowEmojiPicker(false);
    setTimeout(() => composerInputRef.current?.focus(), 40);
  };

  const handleCancelEdit = () => {
    setEditingMsg(null);
    setDraft('');
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim()) return;

    if (editingMsg) {
      const nextContent = draft.trim().slice(0, 2000);
      const targetMsg = editingMsg;
      setEditingMsg(null);
      setDraft('');
      setShowEmojiPicker(false);

      if (nextContent === targetMsg.content.trim()) return;

      const editedAt = new Date().toISOString();
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === targetMsg.id ? { ...m, content: nextContent, editedAt } : m,
        );
        if (session.authMode !== 'firebase') writeLocalMsgs(activeConv.id, next);
        return next;
      });

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'chat:message_edit',
            messageId: targetMsg.id,
            content: nextContent,
            editedAt,
          }),
        );
      }

      if (session.authMode === 'firebase' && !activeConv.id.startsWith('conv_')) {
        try {
          await editChatMessage(activeConv.id, targetMsg.id, nextContent);
        } catch (err) {
          setBanner(err instanceof Error ? err.message : 'تعذر حفظ تعديل الرسالة.');
        }
      }
      return;
    }

    const content = replyTo ? `↩ رد على ${replyTo.senderName}: ${draft.trim()}` : draft.trim();
    setDraft('');
    setReplyTo(null);
    setShowEmojiPicker(false);

    const nowIso = new Date().toISOString();
    const tempId = `msg_${Date.now()}`;
    const optimistic: NoxMessage = {
      id: tempId,
      senderUid: session.uid,
      senderName: session.profile.displayName,
      kind: 'text',
      content,
      createdAt: nowIso,
    };
    setMessages((prev) => {
      const next = [...prev, optimistic];
      if (session.authMode !== 'firebase') writeLocalMsgs(activeConv.id, next);
      return next;
    });
    setConversations((prev) => {
      const next = prev.map((c) =>
        c.id === activeConv.id
          ? { ...c, lastMessage: content.slice(0, 80), updatedAt: nowIso }
          : c,
      );
      if (session.authMode !== 'firebase') writeLocalConvs(next);
      return next;
    });

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:typing', isTyping: false }));
      if (session.authMode !== 'firebase' || activeConv.id.startsWith('conv_')) {
        wsRef.current.send(JSON.stringify({ type: 'chat:message', message: optimistic }));
      }
    }

    if (session.authMode === 'firebase' && !activeConv.id.startsWith('conv_')) {
      try {
        const saved = await sendChatMessage(activeConv.id, session.profile, { kind: 'text', content });
        setMessages((prev) => {
          const withoutDup = prev.filter((m) => m.id !== saved.id);
          return withoutDup.map((m) => (m.id === tempId ? saved : m));
        });
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'chat:message', message: saved }));
        }
      } catch (err) {
        setBanner(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
      }
    }
  };

  const uploadAndSendMedia = async (
    file: File,
    options?: { viewOnce?: boolean; caption?: string },
  ) => {
    if (!activeConv) return;
    const isImg = file.type.startsWith('image/');
    const isVid = file.type.startsWith('video/');
    const kind: NoxMessage['kind'] = isImg ? 'image' : isVid ? 'post_share' : 'audio';
    const viewOnce = Boolean(options?.viewOnce && (isImg || isVid));
    const url = await uploadMediaFile(file, session.uid, session.token);
    const defaultLabel = viewOnce
      ? isImg
        ? '1️⃣ صورة للعرض مرة واحدة'
        : '1️⃣ فيديو للعرض مرة واحدة'
      : isImg
        ? `صورة مرفقة: ${file.name}`
        : isVid
          ? `فيديو مرفق: ${file.name}`
          : `رسالة صوتية (${file.name})`;
    const content = (options?.caption?.trim() || defaultLabel).slice(0, 2000);
    const nowIso = new Date().toISOString();
    const tempId = `msg_${Date.now()}`;

    const newMsg: NoxMessage = {
      id: tempId,
      senderUid: session.uid,
      senderName: session.profile.displayName,
      kind,
      content,
      attachmentUrl: url,
      viewOnce: viewOnce || undefined,
      createdAt: nowIso,
    };

    setMessages((prev) => {
      const next = [...prev, newMsg];
      if (session.authMode !== 'firebase') writeLocalMsgs(activeConv.id, next);
      return next;
    });
    setConversations((prev) => {
      const next = prev.map((c) =>
        c.id === activeConv.id
          ? { ...c, lastMessage: (viewOnce ? defaultLabel : content).slice(0, 80), updatedAt: nowIso }
          : c,
      );
      if (session.authMode !== 'firebase') writeLocalConvs(next);
      return next;
    });

    if (
      wsRef.current?.readyState === WebSocket.OPEN &&
      (session.authMode !== 'firebase' || activeConv.id.startsWith('conv_'))
    ) {
      wsRef.current.send(JSON.stringify({ type: 'chat:message', message: newMsg }));
    }

    if (session.authMode === 'firebase' && !activeConv.id.startsWith('conv_')) {
      const saved = await sendChatMessage(activeConv.id, session.profile, {
        kind,
        content,
        attachmentUrl: url,
        viewOnce,
      });
      setMessages((prev) => {
        const withoutDup = prev.filter((m) => m.id !== saved.id);
        return withoutDup.map((m) => (m.id === tempId ? saved : m));
      });
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'chat:message', message: saved }));
      }
    }
  };

  const handleAttachment = async (file: File | null) => {
    if (!file || !activeConv) return;
    const isImg = file.type.startsWith('image/');
    const isVid = file.type.startsWith('video/');
    if (isImg || isVid) {
      const previewUrl = URL.createObjectURL(file);
      setPendingMedia({
        file,
        previewUrl,
        kind: isImg ? 'image' : 'post_share',
        viewOnce: composerViewOnce,
        caption: '',
        sending: false,
      });
      return;
    }
    try {
      await uploadAndSendMedia(file);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر رفع المرفق.');
    }
  };

  const handleConfirmPendingMedia = async () => {
    if (!pendingMedia || pendingMedia.sending) return;
    const current = pendingMedia;
    setPendingMedia((prev) => (prev ? { ...prev, sending: true } : null));
    try {
      await uploadAndSendMedia(current.file, {
        viewOnce: current.viewOnce,
        caption: current.caption,
      });
      URL.revokeObjectURL(current.previewUrl);
      setPendingMedia(null);
      setComposerViewOnce(false);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر إرسال الوسائط.');
      setPendingMedia((prev) => (prev ? { ...prev, sending: false } : null));
    }
  };

  const handleCancelPendingMedia = () => {
    if (pendingMedia) URL.revokeObjectURL(pendingMedia.previewUrl);
    setPendingMedia(null);
  };

  const handleOpenViewOnceMedia = async (msg: NoxMessage) => {
    if (!activeConv || !msg.viewOnce || msg.viewedOnceBy || msg.senderUid === session.uid) return;
    setViewOnceModalMsg(msg);
    const viewedIso = new Date().toISOString();

    setMessages((prev) => {
      const next = prev.map((m) =>
        m.id === msg.id ? { ...m, viewedOnceBy: session.uid, viewedOnceAt: viewedIso } : m,
      );
      if (session.authMode !== 'firebase') writeLocalMsgs(activeConv.id, next);
      return next;
    });

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'chat:message_view_once',
          messageId: msg.id,
          viewedOnceAt: viewedIso,
        }),
      );
    }

    if (session.authMode === 'firebase' && !activeConv.id.startsWith('conv_')) {
      try {
        await markChatMessageViewedOnce(activeConv.id, msg.id, session.uid);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleToggleVoiceRecord = async () => {
    if (!activeConv) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const file = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
        try {
          await uploadAndSendMedia(file);
        } catch (err) {
          setBanner(err instanceof Error ? err.message : 'تعذر إرسال التسجيل الصوتي.');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setBanner('يرجى السماح بصلاحية الميكروفون لتسجيل رسالة صوتية.');
    }
  };

  const handleForwardToConv = async (targetConv: NoxConversation) => {
    if (!forwardMessage) return;
    const forwardedContent = `↪ رسالة مُعاد توجيهها: ${forwardMessage.content}`;
    if (session.authMode === 'firebase') {
      await sendChatMessage(targetConv.id, session.profile, {
        kind: 'text',
        content: forwardedContent,
      });
    }
    setForwardMessage(null);
    setBanner(`تمت إعادة توجيه الرسالة إلى "${targetConv.title}".`);
  };

  const handleSendChatGift = async (gift: NoxGiftItem) => {
    if (!activeConv) return;
    const content = `🎁 أرسل هدية ${gift.name} (${gift.priceNxc} NXC)`;
    const giftMsg: NoxMessage = {
      id: `gift_${Date.now()}`,
      senderUid: session.uid,
      senderName: session.profile.displayName,
      kind: 'gift',
      content,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, giftMsg]);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:message', message: giftMsg }));
    }
    if (session.authMode === 'firebase') {
      await sendChatMessage(activeConv.id, session.profile, { kind: 'gift', content });
      if (selectedPartnerUid) {
        const partner = usersDirectory.find((u) => u.uid === selectedPartnerUid);
        if (partner) {
          await sendGiftAtomic({
            sender: session.profile,
            recipientUid: partner.uid,
            recipientName: partner.displayName,
            gift,
            contextLabel: 'NOX CHAT',
          });
          onRefreshWallet();
        }
      }
    }
  };

  const filteredConversations = conversations.filter((c) => {
    const matchesSearch = !searchChat.trim()
      ? true
      : c.title.toLowerCase().includes(searchChat.toLowerCase()) ||
        (c.lastMessage || '').toLowerCase().includes(searchChat.toLowerCase());
    if (!matchesSearch) return false;
    if (chatFilter === 'groups') return c.type === 'group';
    if (chatFilter === 'unread') return (unreadCounts[c.id] || 0) > 0;
    return true;
  });

  // Subtle geometric NOX doodle SVG wallpaper matching app theme
  const noxPatternBg =
    "url(\"data:image/svg+xml,%3Csvg width='80' height='80' viewBox='0 0 80 80' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%23E1306C' stroke-opacity='0.09' stroke-width='1.2'%3E%3Ccircle cx='18' cy='18' r='5'/%3E%3Cpath d='M52 14l6 10h-12z'/%3E%3Crect x='14' y='52' width='10' height='10' rx='2'/%3E%3Cpath d='M52 54c4-4 10-4 14 0s4 10 0 14'/%3E%3C/g%3E%3C/svg%3E\")";

  const otherUsers = (() => {
    const map = new Map<string, NoxUserPublic>();
    for (const u of roomPlayers) {
      if (u.uid !== session.uid) map.set(u.uid, u);
    }
    for (const u of usersDirectory) {
      if (u.uid !== session.uid && !map.has(u.uid)) map.set(u.uid, u);
    }
    return Array.from(map.values());
  })();

  const filteredContactsLocal = otherUsers.filter((u) =>
    !contactSearch.trim()
      ? true
      : u.displayName.toLowerCase().includes(contactSearch.toLowerCase()) ||
        u.username.toLowerCase().includes(contactSearch.toLowerCase()) ||
        (u.noxId || '').toLowerCase().includes(contactSearch.toLowerCase()),
  );

  return (
    <div
      className={`relative overflow-hidden nox-animate-enter ${
        translucentOverlay
          ? 'dark h-full rounded-3xl bg-[#0A0814]/40 backdrop-blur-md border border-white/20 flex flex-col shadow-2xl text-[var(--nox-text)]'
          : `bg-[var(--nox-surface)] border border-[var(--nox-border)] grid grid-cols-1 lg:grid-cols-12 shadow-xl ${
              embedded
                ? 'h-full rounded-none sm:rounded-3xl'
                : 'h-[calc(100dvh-7.6rem)] lg:h-[calc(100dvh-5.4rem)] sm:rounded-2xl'
            }`
      }`}
    >
      {translucentOverlay && gameStatusBanner && (
        <div className="shrink-0 relative z-30 border-b border-white/15 bg-black/35 backdrop-blur-md">
          {gameStatusBanner}
        </div>
      )}

      <div
        className={
          translucentOverlay
            ? 'flex-1 min-h-0 grid grid-cols-1 overflow-hidden'
            : 'contents'
        }
      >
      {/* LEFT PANE: Chats / Updates (Statuses) / Calls */}
      <aside
        className={`relative flex-col h-full overflow-hidden ${
          translucentOverlay
            ? `bg-black/15 ${mobileView === 'thread' ? 'hidden' : 'flex'}`
            : `lg:col-span-4 lg:border-l border-[var(--nox-border)] bg-[var(--nox-surface)] ${
                mobileView === 'thread' ? 'hidden lg:flex' : 'flex'
              }`
        }`}
      >
        {/* NOX Chat Top Bar */}
        <div
          className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${
            translucentOverlay
              ? 'bg-black/30 border-white/15'
              : 'bg-[var(--nox-surface)] border-[var(--nox-border)]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="ring-nox-gradient rounded-full shrink-0">
              <img
                src={session.profile.avatarUrl || NOX_ASSETS.emblem}
                alt={session.profile.displayName}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.src = NOX_ASSETS.emblem;
                }}
                className="w-9 h-9 rounded-full object-cover bg-[var(--nox-bg)]"
              />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-[var(--nox-text)] leading-tight">
                {sidebarTab === 'chats'
                  ? 'الدردشات'
                  : sidebarTab === 'statuses'
                    ? 'المستجدات'
                    : 'المكالمات'}
              </h1>
              <p className="text-[10px] text-nox-gradient font-extrabold">NOX CHAT ⚡</p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSidebarTab('statuses')}
              className="w-9 h-9 rounded-full hover:bg-[var(--nox-surface-elevated)] flex items-center justify-center text-[var(--nox-text)] cursor-pointer"
              title="الحالات"
            >
              <CircleDot className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSidebarTab('chats');
                setShowNewForm(true);
              }}
              className="w-9 h-9 rounded-full hover:bg-[var(--nox-surface-elevated)] flex items-center justify-center text-[#E1306C] cursor-pointer"
              title="محادثة جديدة"
            >
              <MessageSquarePlus className="w-5 h-5" />
            </button>
            {embedded && onCloseEmbedded && (
              <button
                type="button"
                onClick={onCloseEmbedded}
                className="w-9 h-9 rounded-full bg-[var(--nox-surface-elevated)] hover:bg-[#E1306C]/15 flex items-center justify-center text-[var(--nox-text)] cursor-pointer"
                title="إغلاق الدردشة والعودة للعبة"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* In-Game Room Players Quick-Chat Strip when inside NOX KISS */}
        {embedded && roomPlayers.filter((p) => p.uid !== session.uid).length > 0 && (
          <div
            className={`px-3 py-2 border-b flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0 ${
              translucentOverlay
                ? 'border-white/15 bg-black/20'
                : 'border-[var(--nox-border)] bg-[var(--nox-bg)]/60'
            }`}
          >
            <span className="text-[10px] font-bold text-[#E1306C] shrink-0">في الغرفة:</span>
            {roomPlayers
              .filter((p) => p.uid !== session.uid)
              .map((p) => (
                <button
                  key={p.uid}
                  type="button"
                  onClick={() => startDirectWithUser(p)}
                  className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-[#E1306C] flex items-center gap-1.5 text-[11px] font-bold text-[var(--nox-text)] cursor-pointer transition-colors"
                >
                  <img
                    src={p.avatarUrl || NOX_ASSETS.emblem}
                    alt={p.displayName}
                    className="w-4 h-4 rounded-full object-cover"
                  />
                  <span className="max-w-[80px] truncate">{p.displayName}</span>
                  <NoxLevelVerificationBadge level={p.level} size="xs" />
                </button>
              ))}
          </div>
        )}

        {/* Pane Body */}
        <div className="flex-1 overflow-y-auto flex flex-col">
          {sidebarTab === 'statuses' ? (
            <div className="p-3">
              <StoriesBar
                session={session}
                variant="whatsapp_list"
                onReplyToStory={handleReplyFromStory}
              />
            </div>
          ) : sidebarTab === 'calls' ? (
            <div className="p-3 space-y-2">
              {callHistory.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <PhoneCall className="w-10 h-10 text-[#E1306C] mx-auto opacity-85" />
                  <p className="text-xs font-bold text-[var(--nox-text)]">لا توجد مكالمات حديثة</p>
                  <p className="text-[11px] text-[var(--nox-muted)]">
                    افتح أي محادثة واضغط على زر الهاتف أو الفيديو لإجراء مكالمة فورية.
                  </p>
                </div>
              ) : (
                callHistory.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-[var(--nox-surface-elevated)] border-b border-[var(--nox-border)]/50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#E1306C]/15 text-[#E1306C] flex items-center justify-center shrink-0">
                        {c.callType === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--nox-text)] truncate">{c.callerName}</div>
                        <div className="text-[11px] text-[var(--nox-muted)]">
                          {c.callType === 'video' ? 'مكالمة فيديو' : c.callType === 'group' ? 'مكالمة جماعية' : 'مكالمة صوتية'} ·{' '}
                          {formatChatTime(c.startedAt)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStartCall(c.callType === 'video' ? 'video' : 'audio')}
                      className="p-2 rounded-full text-[#E1306C] hover:bg-[#E1306C]/15 cursor-pointer"
                      title="إعادة الاتصال"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              {/* Search + Filter Chips */}
              <div className="p-3 pb-2 space-y-2.5 shrink-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--nox-muted)] absolute right-3.5 top-2.5" />
                  <input
                    type="text"
                    value={searchChat}
                    onChange={(e) => setSearchChat(e.target.value)}
                    placeholder="ابحث أو ابدأ محادثة جديدة..."
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full pr-10 pl-3 py-2 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {[
                    { id: 'all' as const, label: 'الكل' },
                    { id: 'unread' as const, label: 'غير مقروء' },
                    { id: 'groups' as const, label: 'المجموعات' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setChatFilter(f.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        chatFilter === f.id
                          ? 'bg-[#E1306C]/15 text-[#E1306C] border border-[#E1306C]/40'
                          : 'bg-[var(--nox-bg)] text-[var(--nox-muted)] border border-[var(--nox-border)] hover:text-[var(--nox-text)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Conversation Rows */}
              <div className="flex-1 divide-y divide-[var(--nox-border)]/45">
                {filteredConversations.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--nox-muted)] space-y-3">
                    <MessageSquarePlus className="w-9 h-9 text-[#E1306C] mx-auto" />
                    <p>لا توجد محادثات مطابقة. ابدأ محادثة في NOX CHAT الآن.</p>
                    <button
                      type="button"
                      onClick={() => setShowNewForm(true)}
                      className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer shadow-sm"
                    >
                      محادثة جديدة
                    </button>
                  </div>
                ) : (
                  filteredConversations.map((conv) => {
                    const isSelected = activeConv?.id === conv.id;
                    const unread = unreadCounts[conv.id] || 0;
                    const isMuted = mutedIds.has(conv.id);
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => openConversation(conv)}
                        className={`w-full px-3.5 py-3 flex items-center gap-3 text-right transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#E1306C]/10 dark:bg-[#E1306C]/15'
                            : 'hover:bg-[var(--nox-surface-elevated)]'
                        }`}
                      >
                        <div className="relative shrink-0">
                          <div className="w-12 h-12 rounded-full bg-nox-gradient text-white font-bold flex items-center justify-center text-sm shadow-sm overflow-hidden">
                            {conv.type === 'group' ? (
                              <Users className="w-5 h-5" />
                            ) : (
                              <span>{conv.title.slice(0, 1)}</span>
                            )}
                          </div>
                          <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#E1306C] border-2 border-[var(--nox-surface)]" />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[var(--nox-text)] truncate">{conv.title}</span>
                            <span
                              className={`text-[10px] font-mono-num shrink-0 ${
                                unread > 0 ? 'text-[#E1306C] font-bold' : 'text-[var(--nox-muted)]'
                              }`}
                            >
                              {formatChatTime(conv.updatedAt)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-[var(--nox-muted)] truncate inline-flex items-center gap-1 min-w-0">
                              <CheckCheck className="w-3.5 h-3.5 text-[#0095F6] shrink-0" />
                              <span className="truncate">{conv.lastMessage || 'اضغط لبدء المراسلة'}</span>
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {isMuted && <BellOff className="w-3.5 h-3.5 text-[var(--nox-muted)]" />}
                              {unread > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-nox-gradient text-white text-[10px] font-bold flex items-center justify-center font-mono-num">
                                  {unread}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* Floating New Chat Action Button */}
        {sidebarTab === 'chats' && (
          <button
            type="button"
            onClick={() => setShowNewForm(true)}
            aria-label="بدء محادثة جديدة"
            title="بدء محادثة جديدة"
            className="absolute bottom-16 left-4 z-20 w-12 h-12 rounded-2xl bg-nox-gradient hover:opacity-95 text-white shadow-xl flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>
        )}

        {/* Bottom 3-Tab Switcher (الدردشات · المستجدات · المكالمات) */}
        <div
          className={`grid grid-cols-3 border-t shrink-0 ${
            translucentOverlay
              ? 'border-white/15 bg-black/35'
              : 'border-[var(--nox-border)] bg-[var(--nox-surface)]'
          }`}
        >
          {[
            { id: 'chats' as const, label: 'الدردشات', icon: MessageSquarePlus, count: conversations.length },
            { id: 'statuses' as const, label: 'المستجدات', icon: CircleDot },
            { id: 'calls' as const, label: 'المكالمات', icon: Phone },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = sidebarTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSidebarTab(tab.id)}
                className={`py-2.5 flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer transition-colors ${
                  active ? 'text-[#E1306C] font-bold' : 'text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                }`}
              >
                <span
                  className={`px-3.5 py-0.5 rounded-full ${
                    active ? 'bg-[#E1306C]/15' : ''
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* RIGHT PANE: Active Thread Screen */}
      <section
        className={`flex-col h-full overflow-hidden ${
          translucentOverlay
            ? `bg-transparent ${mobileView === 'list' ? 'hidden' : 'flex'}`
            : `lg:col-span-8 bg-[var(--nox-bg)] ${mobileView === 'list' ? 'hidden lg:flex' : 'flex'}`
        }`}
      >
        {activeConv ? (
          <>
            {/* Thread Header */}
            <header
              className={`px-3 sm:px-4 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 relative z-20 ${
                translucentOverlay
                  ? 'border-white/15 bg-black/30'
                  : 'border-[var(--nox-border)] bg-[var(--nox-surface)]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  className={`${
                    translucentOverlay ? 'flex' : 'lg:hidden flex'
                  } min-w-[38px] min-h-[38px] rounded-full hover:bg-[var(--nox-surface-elevated)] items-center justify-center text-[var(--nox-text)] cursor-pointer shrink-0`}
                  title="العودة للمحادثات"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>

                <div className="w-10 h-10 rounded-full bg-nox-gradient text-white font-bold flex items-center justify-center text-sm shrink-0">
                  {activeConv.type === 'group' ? <Users className="w-5 h-5" /> : activeConv.title.slice(0, 1)}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-sm font-bold text-[var(--nox-text)] truncate">{activeConv.title}</h2>
                    {activeConv.type === 'direct' && (() => {
                      const partner = usersDirectory.find((u) => u.uid === selectedPartnerUid || activeConv.title.includes(u.displayName) || activeConv.title.includes(u.username));
                      return partner ? <NoxLevelVerificationBadge level={partner.level} size="xs" /> : null;
                    })()}
                  </div>
                  <p className="text-[11px] text-[#E1306C] truncate font-medium">
                    {typingUser
                      ? `${typingUser} يكتب الآن...`
                      : activeConv.type === 'group'
                        ? 'مجموعة نشطة · اضغط للمكالمة أو الدردشة'
                        : 'متصل الآن'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleStartCall('video')}
                  className="w-9 h-9 rounded-full hover:bg-[var(--nox-surface-elevated)] flex items-center justify-center text-[var(--nox-text)] cursor-pointer"
                  title="مكالمة فيديو"
                >
                  <Video className="w-4.5 h-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall('audio')}
                  className="w-9 h-9 rounded-full hover:bg-[var(--nox-surface-elevated)] flex items-center justify-center text-[var(--nox-text)] cursor-pointer"
                  title="مكالمة صوتية"
                >
                  <Phone className="w-4.5 h-4.5" />
                </button>
                {gifts[0] && (
                  <button
                    type="button"
                    onClick={() => handleSendChatGift(gifts[0])}
                    className="w-9 h-9 rounded-full hover:bg-[#FCAF45]/15 flex items-center justify-center text-[#FCAF45] cursor-pointer"
                    title={`إرسال ${gifts[0].name}`}
                  >
                    <Gift className="w-4.5 h-4.5" />
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowThreadMenu(!showThreadMenu)}
                    className="w-9 h-9 rounded-full hover:bg-[var(--nox-surface-elevated)] flex items-center justify-center text-[var(--nox-text)] cursor-pointer"
                    title="خيارات المحادثة"
                  >
                    <MoreVertical className="w-4.5 h-4.5" />
                  </button>

                  {showThreadMenu && (
                    <div className="absolute left-0 mt-2 w-56 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl shadow-2xl py-1.5 z-40 text-xs">
                      <div className="px-3.5 py-2 border-b border-[var(--nox-border)]/70 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[var(--nox-text)] font-bold">
                          <span className="inline-flex items-center gap-1.5">
                            <Languages className="w-3.5 h-3.5 text-[#E1306C]" />
                            لغة الترجمة الفورية
                          </span>
                          <select
                            value={targetLang}
                            onChange={(e) => setTargetLang(e.target.value)}
                            className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-lg px-2 py-1 text-[11px] text-[var(--nox-text)] outline-none cursor-pointer"
                          >
                            {TRANSLATION_LANGUAGES.map((l) => (
                              <option key={l.code} value={l.code}>
                                {l.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAutoTranslate((v) => !v)}
                          className={`w-full py-1.5 px-2.5 rounded-xl text-[11px] font-bold flex items-center justify-between cursor-pointer border ${
                            autoTranslate
                              ? 'bg-[#E1306C]/15 text-[#E1306C] border-[#E1306C]/40'
                              : 'bg-[var(--nox-bg)] text-[var(--nox-muted)] border-[var(--nox-border)]'
                          }`}
                        >
                          <span>ترجمة تلقائية للوارد</span>
                          <span>{autoTranslate ? 'مفعّلة' : 'متوقفة'}</span>
                        </button>
                      </div>
                      {activeConv.type === 'group' && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowThreadMenu(false);
                            handleStartCall('group');
                          }}
                          className="w-full px-3.5 py-2.5 text-right hover:bg-[var(--nox-surface-elevated)] flex items-center gap-2 text-[var(--nox-text)] cursor-pointer"
                        >
                          <PhoneCall className="w-3.5 h-3.5 text-[#E1306C]" />
                          مكالمة جماعية
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setShowThreadMenu(false);
                          setShowCallHistory(!showCallHistory);
                          loadCallHistory(activeConv.id);
                        }}
                        className="w-full px-3.5 py-2.5 text-right hover:bg-[var(--nox-surface-elevated)] flex items-center gap-2 text-[var(--nox-text)] cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        سجل المكالمات
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowThreadMenu(false);
                          setMutedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(activeConv.id)) next.delete(activeConv.id);
                            else next.add(activeConv.id);
                            return next;
                          });
                        }}
                        className="w-full px-3.5 py-2.5 text-right hover:bg-[var(--nox-surface-elevated)] flex items-center gap-2 text-[var(--nox-text)] cursor-pointer"
                      >
                        <BellOff className="w-3.5 h-3.5" />
                        {mutedIds.has(activeConv.id) ? 'إلغاء كتم الإشعارات' : 'كتم الإشعارات'}
                      </button>
                    </div>
                  )}
                </div>

                {embedded && onCloseEmbedded && (
                  <button
                    type="button"
                    onClick={onCloseEmbedded}
                    className="w-9 h-9 rounded-full bg-[var(--nox-surface-elevated)] hover:bg-[#E1306C]/15 flex items-center justify-center text-[var(--nox-text)] cursor-pointer"
                    title="العودة إلى اللعبة"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </header>

            {/* Incoming Call Banner */}
            {incomingCall && (
              <div className="px-4 py-3 bg-[#E1306C]/15 border-b border-[#E1306C]/35 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="text-xs text-[var(--nox-text)] flex items-center gap-2 font-bold">
                  <PhoneCall className="w-4 h-4 text-[#E1306C]" />
                  <span>
                    مكالمة {incomingCall.callType === 'video' ? 'فيديو' : incomingCall.callType === 'group' ? 'جماعية' : 'صوتية'} واردة من {incomingCall.callerName}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAcceptIncomingCall}
                    className="px-4 py-1.5 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer"
                  >
                    رد
                  </button>
                  <button
                    type="button"
                    onClick={handleRejectIncomingCall}
                    className="px-4 py-1.5 rounded-full bg-red-600 text-white font-bold text-xs cursor-pointer"
                  >
                    رفض
                  </button>
                </div>
              </div>
            )}

            {/* Active Call Stage */}
            {activeCall && (
              <div className="p-3 bg-[var(--nox-surface-elevated)] text-[var(--nox-text)] border-b border-[#E1306C]/35 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3">
                  {callCamOn && (
                    <video
                      ref={callVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className="w-20 h-14 rounded-xl object-cover border border-[#E1306C]/50 bg-black"
                    />
                  )}
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold">
                      {activeCall.callType === 'video'
                        ? 'مكالمة فيديو جارية'
                        : activeCall.callType === 'group'
                          ? 'مكالمة جماعية جارية'
                          : 'مكالمة صوتية جارية'}
                    </div>
                    <div className="text-[11px] text-[#E1306C] font-mono-num">
                      {callAgoraProject || 'NOX Voice/Video'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startCallStream(callCamOn, !callMicOn)}
                    className={`p-2 rounded-full cursor-pointer ${
                      callMicOn ? 'bg-[var(--nox-surface)] text-[var(--nox-text)] border border-[var(--nox-border)]' : 'bg-red-500/20 text-red-500'
                    }`}
                  >
                    {callMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => startCallStream(!callCamOn, callMicOn)}
                    className={`p-2 rounded-full cursor-pointer ${
                      callCamOn ? 'bg-[#E1306C]/20 text-[#E1306C]' : 'bg-[var(--nox-surface)] text-[var(--nox-muted)] border border-[var(--nox-border)]'
                    }`}
                  >
                    {callCamOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleReconnectCall}
                    className="p-2 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)] cursor-pointer"
                    title="إعادة الاتصال"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleEndCall}
                    className="px-3.5 py-1.5 rounded-full bg-red-600 text-white font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    إنهاء
                  </button>
                </div>
              </div>
            )}

            {/* Collapsible Call History */}
            {showCallHistory && (
              <div className="p-3 bg-[var(--nox-surface)] border-b border-[var(--nox-border)] space-y-2 max-h-40 overflow-y-auto shrink-0">
                <div className="flex items-center justify-between text-xs font-bold text-[#E1306C]">
                  <span>سجل المكالمات ({callHistory.length})</span>
                  <button type="button" onClick={() => setShowCallHistory(false)} className="text-[var(--nox-muted)] cursor-pointer">
                    إغلاق
                  </button>
                </div>
                {callHistory.length === 0 ? (
                  <p className="text-[11px] text-[var(--nox-muted)]">لا توجد مكالمات مسجلة في هذه المحادثة بعد.</p>
                ) : (
                  callHistory.map((c) => (
                    <div key={c.id} className="flex items-center justify-between text-[11px] p-2 rounded-lg bg-[var(--nox-bg)] border border-[var(--nox-border)]">
                      <span className="text-[var(--nox-text)]">
                        {c.callType === 'video' ? 'فيديو' : c.callType === 'group' ? 'جماعية' : 'صوتية'} · {c.callerName}
                      </span>
                      <span className="font-mono-num text-[var(--nox-muted)]">{formatChatTime(c.startedAt)}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {banner && (
              <div className="px-4 py-2 bg-[#E1306C]/15 border-b border-[#E1306C]/30 text-xs text-[var(--nox-text)] flex items-center justify-between shrink-0">
                <span>{banner}</span>
                <button type="button" onClick={() => setBanner(null)} className="text-[#E1306C] font-bold cursor-pointer">
                  إغلاق
                </button>
              </div>
            )}

            {/* NOX Branded Messages Wallpaper */}
            <div
              className="flex-1 p-3 sm:p-5 space-y-2 overflow-y-auto"
              style={translucentOverlay ? undefined : { backgroundImage: noxPatternBg }}
            >
              {/* Encryption / Day Separator */}
              <div className="flex flex-col items-center gap-2 py-2">
                <span
                  className={`px-3 py-1 rounded-lg border text-[11px] font-semibold text-[var(--nox-muted)] shadow-xs ${
                    translucentOverlay
                      ? 'bg-black/35 border-white/15 backdrop-blur-sm'
                      : 'bg-[var(--nox-surface)]/95 border-[var(--nox-border)]'
                  }`}
                >
                  اليوم
                </span>
                <div className="px-3 py-1.5 rounded-xl bg-[#833AB4]/15 border border-[#E1306C]/25 text-[10px] text-[var(--nox-muted)] inline-flex items-center gap-1.5 max-w-md text-center backdrop-blur-sm">
                  <Lock className="w-3 h-3 shrink-0 text-[#E1306C]" />
                  <span>المحادثة موحدة ومحمية بين التطبيق واللعبة داخل NOX CHAT.</span>
                </div>
              </div>

              {messages.length === 0 && (
                <div className="text-center py-8 text-xs text-[var(--nox-muted)]">
                  قل مرحباً 👋 لبدء المحادثة الآن.
                </div>
              )}

              {messages.map((m) => {
                const mine = m.senderUid === session.uid;
                const videoAttached = isVideoMediaUrl(m.attachmentUrl) || (m.kind === 'post_share' && Boolean(m.attachmentUrl));
                const menuOpen = activeMsgMenuId === m.id;
                const isViewOnceMedia = Boolean(m.viewOnce && (m.kind === 'image' || m.kind === 'post_share'));
                const isViewOnceOpened = Boolean(m.viewedOnceBy);
                const tKey = getTranslationCacheKey(m);
                const translatedText = translations[tKey];
                const isTranslating = translatingKeys.has(tKey);
                const translationVisible = Boolean(translatedText) && !hiddenTranslations.has(tKey);
                const targetLangLabel =
                  TRANSLATION_LANGUAGES.find((l) => l.code === targetLang)?.label || targetLang;

                return (
                  <div key={m.id} className={`flex flex-col ${mine ? 'items-start' : 'items-end'}`}>
                    <div
                      className={`group relative max-w-[85%] sm:max-w-[74%] rounded-2xl px-3.5 py-2 shadow-sm ${
                        translucentOverlay
                          ? mine
                            ? 'bg-nox-gradient/85 backdrop-blur-sm text-white rounded-tr-sm'
                            : 'bg-black/45 backdrop-blur-md border border-white/20 text-white rounded-tl-sm'
                          : mine
                            ? 'bg-nox-gradient text-white rounded-tr-sm'
                            : 'bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)] rounded-tl-sm'
                      }`}
                    >
                      {/* Quick Message Actions Chevron */}
                      <button
                        type="button"
                        onClick={() => setActiveMsgMenuId(menuOpen ? null : m.id)}
                        className="absolute top-1.5 left-1.5 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-0.5 rounded-full hover:bg-black/15 dark:hover:bg-white/15 transition-opacity cursor-pointer"
                        title="خيارات الرسالة"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>

                      {menuOpen && (
                        <div className="absolute top-7 left-2 z-30 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-xl shadow-xl py-1 text-[11px] min-w-[136px]">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo(m);
                              setEditingMsg(null);
                              setActiveMsgMenuId(null);
                            }}
                            className="w-full px-3 py-1.5 text-right hover:bg-[var(--nox-surface-elevated)] flex items-center gap-1.5 text-[var(--nox-text)] cursor-pointer"
                          >
                            <Reply className="w-3 h-3" />
                            رد
                          </button>
                          {mine && m.kind === 'text' && (
                            <button
                              type="button"
                              onClick={() => handleStartEditMessage(m)}
                              className="w-full px-3 py-1.5 text-right hover:bg-[var(--nox-surface-elevated)] flex items-center gap-1.5 text-[var(--nox-text)] cursor-pointer"
                            >
                              <Pencil className="w-3 h-3 text-[#E1306C]" />
                              تعديل الكلام
                            </button>
                          )}
                          {m.kind === 'text' && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMsgMenuId(null);
                                void handleTranslateMessage(m);
                              }}
                              className="w-full px-3 py-1.5 text-right hover:bg-[var(--nox-surface-elevated)] flex items-center gap-1.5 text-[var(--nox-text)] cursor-pointer"
                            >
                              <Languages className="w-3 h-3 text-[#0095F6]" />
                              ترجمة فورية
                            </button>
                          )}
                          {!isViewOnceMedia && (
                            <button
                              type="button"
                              onClick={() => {
                                setForwardMessage(m);
                                setActiveMsgMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-right hover:bg-[var(--nox-surface-elevated)] flex items-center gap-1.5 text-[var(--nox-text)] cursor-pointer"
                            >
                              <Forward className="w-3 h-3" />
                              تحويل
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              setActiveMsgMenuId(null);
                              if (session.authMode === 'firebase') {
                                await submitReport(session.uid, 'message', m.id, 'رسالة مخالفة في الدردشة');
                              }
                              setBanner('تم الإبلاغ عن الرسالة.');
                            }}
                            className="w-full px-3 py-1.5 text-right hover:bg-red-500/10 flex items-center gap-1.5 text-red-500 cursor-pointer"
                          >
                            <Flag className="w-3 h-3" />
                            إبلاغ
                          </button>
                        </div>
                      )}

                      {!mine && activeConv.type === 'group' && (
                        <div className="text-[11px] font-bold text-[#E1306C] mb-0.5">{m.senderName}</div>
                      )}

                      {isViewOnceMedia ? (
                        <div className="py-1 pl-4">
                          {isViewOnceOpened ? (
                            <div
                              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border ${
                                mine
                                  ? 'bg-black/20 border-white/20 text-white/85'
                                  : 'bg-[var(--nox-bg)] border-[var(--nox-border)] text-[var(--nox-muted)]'
                              }`}
                            >
                              <span className="w-7 h-7 rounded-full border border-dashed border-current flex items-center justify-center shrink-0">
                                <EyeOff className="w-3.5 h-3.5" />
                              </span>
                              <div className="min-w-0 text-xs">
                                <div className="font-bold">تم الفتح</div>
                                <div className="text-[10px] opacity-80">انتهت صلاحية العرض مرة واحدة</div>
                              </div>
                            </div>
                          ) : mine ? (
                            <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/20 border border-white/25 text-white">
                              <span className="w-7 h-7 rounded-full border-2 border-dashed border-white flex items-center justify-center text-xs font-extrabold shrink-0">
                                1
                              </span>
                              <div className="min-w-0 text-xs">
                                <div className="font-bold flex items-center gap-1.5">
                                  {videoAttached ? <Video className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
                                  <span>{videoAttached ? 'فيديو للعرض مرة واحدة' : 'صورة للعرض مرة واحدة'}</span>
                                </div>
                                <div className="text-[10px] opacity-80">لم يتم فتحها بعد</div>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenViewOnceMedia(m)}
                              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#E1306C]/15 hover:bg-[#E1306C]/25 border border-[#E1306C]/45 text-[var(--nox-text)] text-right transition-colors cursor-pointer"
                            >
                              <span className="w-8 h-8 rounded-full border-2 border-dashed border-[#E1306C] text-[#E1306C] flex items-center justify-center text-xs font-extrabold shrink-0">
                                1
                              </span>
                              <div className="min-w-0 text-xs">
                                <div className="font-bold flex items-center gap-1.5 text-[#E1306C]">
                                  {videoAttached ? <Video className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
                                  <span>{videoAttached ? 'فيديو للعرض مرة واحدة' : 'صورة للعرض مرة واحدة'}</span>
                                </div>
                                <div className="text-[10px] text-[var(--nox-muted)]">اضغط للمشاهدة مرة واحدة فقط</div>
                              </div>
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          {m.attachmentUrl && m.kind === 'image' && (
                            <img
                              src={m.attachmentUrl}
                              alt="مرفق"
                              referrerPolicy="no-referrer"
                              className="max-h-60 rounded-lg mb-1.5 border border-black/10"
                            />
                          )}
                          {m.attachmentUrl && videoAttached && (
                            <video
                              src={m.attachmentUrl}
                              controls
                              playsInline
                              className="max-h-60 w-full rounded-lg mb-1.5 bg-black"
                            />
                          )}
                          {m.attachmentUrl && m.kind === 'audio' && !videoAttached && (
                            <audio src={m.attachmentUrl} controls className="w-full max-w-xs mb-1.5" />
                          )}

                          <div className="flex flex-wrap items-end gap-x-2 gap-y-0.5 pl-4">
                            <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">{m.content}</p>
                            <span className="inline-flex items-center gap-1 text-[10px] opacity-80 font-mono-num mr-auto pt-1">
                              {m.editedAt && <span className="font-sans opacity-90">تم التعديل ·</span>}
                              <span>{formatChatTime(m.createdAt)}</span>
                              {mine && <CheckCheck className="w-3.5 h-3.5 text-[#FCAF45]" />}
                            </span>
                          </div>

                          {m.kind === 'text' && !mine && !translationVisible && (
                            <div className="mt-1 flex items-center justify-end">
                              <button
                                type="button"
                                onClick={() => handleTranslateMessage(m)}
                                disabled={isTranslating}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0095F6] hover:text-[#E1306C] cursor-pointer disabled:opacity-60"
                              >
                                {isTranslating ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Languages className="w-3 h-3" />
                                )}
                                <span>{isTranslating ? 'جاري الترجمة...' : `ترجمة إلى ${targetLangLabel}`}</span>
                              </button>
                            </div>
                          )}

                          {translationVisible && (
                            <div
                              className={`mt-2 pt-1.5 border-t text-xs space-y-1 ${
                                mine
                                  ? 'border-white/25 text-white/95'
                                  : 'border-[var(--nox-border)] text-[var(--nox-text)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-[10px] opacity-80">
                                <span className="inline-flex items-center gap-1 font-bold">
                                  <Languages className="w-3 h-3" />
                                  ترجمة فورية ({targetLangLabel})
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setHiddenTranslations((prev) => new Set(prev).add(tKey))
                                  }
                                  className="underline cursor-pointer"
                                >
                                  إخفاء
                                </button>
                              </div>
                              <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                                {translatedText}
                              </p>
                            </div>
                          )}
                        </>
                      )}

                      {isViewOnceMedia && (
                        <div className="flex items-center justify-end gap-1 text-[10px] opacity-80 font-mono-num mt-0.5 pl-4">
                          <span>{formatChatTime(m.createdAt)}</span>
                          {mine && <CheckCheck className="w-3.5 h-3.5 text-[#FCAF45]" />}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer Bar */}
            <form
              onSubmit={handleSend}
              className={`p-2 sm:p-2.5 border-t space-y-2 shrink-0 ${
                translucentOverlay
                  ? 'bg-black/35 border-white/15'
                  : 'bg-[var(--nox-surface)] border-[var(--nox-border)]'
              }`}
            >
              {editingMsg && (
                <div className="flex items-center justify-between text-xs bg-[var(--nox-bg)]/80 px-3 py-2 rounded-xl border border-[#0095F6]/50">
                  <div className="min-w-0">
                    <div className="font-bold text-[#0095F6] text-[11px] flex items-center gap-1">
                      <Pencil className="w-3 h-3" />
                      تعديل الرسالة
                    </div>
                    <div className="text-[var(--nox-muted)] truncate">{editingMsg.content}</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="text-[var(--nox-muted)] hover:text-[var(--nox-text)] p-1 cursor-pointer shrink-0"
                    title="إلغاء التعديل"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {replyTo && !editingMsg && (
                <div className="flex items-center justify-between text-xs bg-[var(--nox-bg)]/80 px-3 py-2 rounded-xl border border-[#E1306C]/40">
                  <div className="min-w-0">
                    <div className="font-bold text-[#E1306C] text-[11px]">{replyTo.senderName}</div>
                    <div className="text-[var(--nox-muted)] truncate">{replyTo.content}</div>
                  </div>
                  <button type="button" onClick={() => setReplyTo(null)} className="text-[var(--nox-muted)] hover:text-[var(--nox-text)] p-1 cursor-pointer shrink-0">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {showEmojiPicker && (
                <div className="flex items-center gap-1.5 px-2 py-1.5 bg-[var(--nox-bg)]/80 rounded-2xl border border-[var(--nox-border)] overflow-x-auto no-scrollbar">
                  {WHATSAPP_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setDraft((d) => d + em)}
                      className="w-8 h-8 rounded-lg hover:bg-[var(--nox-surface-elevated)] text-lg flex items-center justify-center cursor-pointer shrink-0"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <div
                  className={`flex-1 flex items-center gap-1.5 border focus-within:border-[#E1306C] rounded-full px-3 py-1.5 ${
                    translucentOverlay
                      ? 'bg-black/35 border-white/20'
                      : 'bg-[var(--nox-bg)] border-[var(--nox-border)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                    className={`p-1.5 rounded-full cursor-pointer ${
                      showEmojiPicker ? 'text-[#E1306C]' : 'text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                    }`}
                    title="رموز تعبيرية"
                  >
                    <Smile className="w-5 h-5" />
                  </button>

                  <input
                    ref={composerInputRef}
                    type="text"
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      if (wsRef.current?.readyState === WebSocket.OPEN) {
                        wsRef.current.send(
                          JSON.stringify({ type: 'chat:typing', isTyping: e.target.value.length > 0 }),
                        );
                      }
                    }}
                    placeholder={editingMsg ? 'عدّل نص الرسالة...' : 'اكتب رسالة...'}
                    className="flex-1 bg-transparent text-sm text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none py-1 min-w-0"
                  />

                  {!editingMsg && (
                    <>
                      <button
                        type="button"
                        onClick={() => setComposerViewOnce((v) => !v)}
                        title={composerViewOnce ? 'عرض مرة واحدة مفعّل للصور والفيديو' : 'تفعيل العرض مرة واحدة'}
                        className={`w-7 h-7 rounded-full border-2 border-dashed text-[11px] font-extrabold flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                          composerViewOnce
                            ? 'bg-nox-gradient text-white border-white shadow-sm'
                            : 'border-[var(--nox-muted)] text-[var(--nox-muted)] hover:border-[#E1306C] hover:text-[#E1306C]'
                        }`}
                      >
                        1
                      </button>

                      <label
                        className="p-1.5 rounded-full text-[var(--nox-muted)] hover:text-[#E1306C] cursor-pointer"
                        title="إرفاق صورة أو فيديو أو ملف"
                      >
                        <Paperclip className="w-5 h-5" />
                        <input
                          type="file"
                          accept="image/*,video/mp4,video/webm,audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            e.currentTarget.value = '';
                            void handleAttachment(f);
                          }}
                        />
                      </label>
                    </>
                  )}
                </div>

                {draft.trim().length > 0 || editingMsg ? (
                  <button
                    type="submit"
                    aria-label={editingMsg ? 'حفظ التعديل' : 'إرسال الرسالة'}
                    className="w-11 h-11 rounded-full bg-nox-gradient hover:opacity-95 text-white flex items-center justify-center shrink-0 cursor-pointer shadow-md active:scale-95 transition-transform"
                  >
                    {editingMsg ? <CheckCheck className="w-5 h-5" /> : <Send className="w-5 h-5" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleToggleVoiceRecord}
                    aria-label={recording ? 'إيقاف وإرسال الصوت' : 'تسجيل رسالة صوتية'}
                    title={recording ? 'اضغط للإرسال' : 'تسجيل رسالة صوتية'}
                    className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer shadow-md transition-all ${
                      recording
                        ? 'bg-red-600 text-white animate-pulse'
                        : 'bg-nox-gradient hover:opacity-95 text-white'
                    }`}
                  >
                    <Mic className="w-5 h-5" />
                  </button>
                )}
              </div>
            </form>
          </>
        ) : (
          <div
            className={`flex-1 flex flex-col items-center justify-center p-10 text-center space-y-3 ${
              translucentOverlay ? 'bg-transparent' : 'bg-[var(--nox-surface)]'
            }`}
          >
            <div className="w-16 h-16 rounded-full bg-[#E1306C]/15 text-[#E1306C] flex items-center justify-center">
              <MessageSquarePlus className="w-8 h-8" />
            </div>
            <div className="text-base font-extrabold text-[var(--nox-text)]">NOX CHAT ⚡</div>
            <p className="text-xs text-[var(--nox-muted)] max-w-sm leading-relaxed">
              اختر محادثة من القائمة أو اضغط على زر المحادثة الجديدة لبدء المراسلة والمكالمات الفورية داخل التطبيق واللعبة.
            </p>
          </div>
        )}
      </section>
      </div>

      {/* New Chat / Select Contact Sheet Modal */}
      {showNewForm && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl max-w-md w-full overflow-hidden shadow-2xl flex flex-col max-h-[82vh]">
            <div className="px-4 py-3.5 bg-nox-gradient text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquarePlus className="w-5 h-5" />
                <h3 className="text-sm font-bold">تحديد جهة اتصال أو مجموعة جديدة</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="p-1 rounded-full hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewChatType('direct')}
                  className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    newChatType === 'direct'
                      ? 'bg-nox-gradient text-white'
                      : 'bg-[var(--nox-bg)] text-[var(--nox-muted)] border border-[var(--nox-border)]'
                  }`}
                >
                  محادثة فردية
                </button>
                <button
                  type="button"
                  onClick={() => setNewChatType('group')}
                  className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    newChatType === 'group'
                      ? 'bg-nox-gradient text-white'
                      : 'bg-[var(--nox-bg)] text-[var(--nox-muted)] border border-[var(--nox-border)]'
                  }`}
                >
                  مجموعة جديدة
                </button>
              </div>

              {newChatType === 'group' ? (
                <form onSubmit={handleCreateConversation} className="space-y-3 pt-1">
                  <input
                    type="text"
                    required
                    value={newChatTitle}
                    onChange={(e) => setNewChatTitle(e.target.value)}
                    placeholder="اسم المجموعة الجديدة..."
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-xl px-3 py-2.5 text-xs text-[var(--nox-text)] outline-none"
                  />
                  {otherUsers.length > 0 && (
                    <select
                      value={selectedPartnerUid}
                      onChange={(e) => setSelectedPartnerUid(e.target.value)}
                      className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2.5 text-xs text-[var(--nox-text)] outline-none"
                    >
                      <option value="">إضافة عضو معك (اختياري)</option>
                      {otherUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({u.noxId ? `ID: ${u.noxId}` : `@${u.username}`})
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-full bg-nox-gradient text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    إنشاء المجموعة الآن
                  </button>
                </form>
              ) : (
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[var(--nox-muted)] absolute right-3 top-2.5" />
                    <input
                      type="text"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="ابحث بالاسم أو NOX ID..."
                      className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full pr-9 pl-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                    />
                  </div>
                  <div className="divide-y divide-[var(--nox-border)]/45 max-h-64 overflow-y-auto">
                    {filteredContactsLocal.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => startDirectWithUser(u)}
                        className="w-full py-2.5 px-2 flex items-center gap-3 text-right hover:bg-[var(--nox-surface-elevated)] rounded-xl cursor-pointer"
                      >
                        <img
                          src={u.avatarUrl || NOX_ASSETS.emblem}
                          alt={u.displayName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-[var(--nox-border)] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[var(--nox-text)] truncate flex items-center gap-1">
                            <span className="truncate">{u.displayName}</span>
                            <NoxLevelVerificationBadge level={u.level} size="xs" />
                          </div>
                          <div className="text-[11px] text-[var(--nox-muted)] truncate font-mono-num">
                            {u.noxId ? `ID: ${u.noxId}` : `@${u.username}`}
                          </div>
                        </div>
                        <span className="text-[11px] text-[#E1306C] font-bold">مراسلة</span>
                      </button>
                    ))}
                    {filteredContactsLocal.length === 0 && (
                      <p className="text-xs text-center text-[var(--nox-muted)] py-6">
                        لا توجد جهات اتصال مطابقة. يمكنك البحث بـ NOX ID من شريط البحث العلوي.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pending Media Send Preview (with WhatsApp-style View-Once Toggle) */}
      {pendingMedia && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl max-w-md w-full overflow-hidden shadow-2xl flex flex-col">
            <div className="px-4 py-3 bg-[var(--nox-surface-elevated)] border-b border-[var(--nox-border)] flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--nox-text)]">
                معاينة قبل الإرسال {pendingMedia.viewOnce ? '· للعرض مرة واحدة 1️⃣' : ''}
              </span>
              <button
                type="button"
                onClick={handleCancelPendingMedia}
                className="w-8 h-8 rounded-full hover:bg-[var(--nox-bg)] flex items-center justify-center text-[var(--nox-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-black flex items-center justify-center max-h-[52vh] overflow-hidden">
              {pendingMedia.kind === 'image' ? (
                <img
                  src={pendingMedia.previewUrl}
                  alt="معاينة الصورة"
                  className="max-h-[50vh] w-auto object-contain"
                />
              ) : (
                <video
                  src={pendingMedia.previewUrl}
                  controls
                  playsInline
                  className="max-h-[50vh] w-full"
                />
              )}
            </div>

            <div className="p-4 space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={pendingMedia.caption}
                  onChange={(e) =>
                    setPendingMedia((prev) => (prev ? { ...prev, caption: e.target.value } : null))
                  }
                  placeholder={pendingMedia.viewOnce ? 'تم إخفاء الوصف في وضع المرة الواحدة' : 'أضف تعليقاً (اختياري)...'}
                  disabled={pendingMedia.viewOnce}
                  className="flex-1 bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full px-3.5 py-2 text-xs text-[var(--nox-text)] outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() =>
                    setPendingMedia((prev) => (prev ? { ...prev, viewOnce: !prev.viewOnce } : null))
                  }
                  className={`w-10 h-10 rounded-full border-2 border-dashed text-xs font-extrabold flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                    pendingMedia.viewOnce
                      ? 'bg-nox-gradient text-white border-white shadow-md scale-105'
                      : 'border-[var(--nox-muted)] text-[var(--nox-muted)] hover:border-[#E1306C] hover:text-[#E1306C]'
                  }`}
                  title="عرض مرة واحدة"
                >
                  1
                </button>
              </div>

              {pendingMedia.viewOnce && (
                <p className="text-[11px] text-[#E1306C] font-bold">
                  سيتم إغلاق هذا الملف تلقائياً ولن يتمكن المستلم من فتحه مرة ثانية بعد المشاهدة.
                </p>
              )}

              <button
                type="button"
                disabled={pendingMedia.sending}
                onClick={handleConfirmPendingMedia}
                className="w-full py-2.5 rounded-full bg-nox-gradient text-white font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {pendingMedia.sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{pendingMedia.sending ? 'جاري الرفع والإرسال...' : 'إرسال الآن'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen View-Once Media Viewer Modal */}
      {viewOnceModalMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="px-4 py-3 flex items-center justify-between border-b border-white/15 text-white shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full border-2 border-dashed border-[#E1306C] text-[#E1306C] flex items-center justify-center text-xs font-extrabold">
                1
              </span>
              <div>
                <div className="text-xs font-bold">{viewOnceModalMsg.senderName}</div>
                <div className="text-[10px] text-white/70">للعرض مرة واحدة · ستنتهي صلاحيتها عند الإغلاق</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setViewOnceModalMsg(null)}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
            {viewOnceModalMsg.kind === 'image' && viewOnceModalMsg.attachmentUrl ? (
              <img
                src={viewOnceModalMsg.attachmentUrl}
                alt="عرض مرة واحدة"
                referrerPolicy="no-referrer"
                draggable={false}
                className="max-h-[82vh] max-w-full rounded-xl object-contain"
              />
            ) : viewOnceModalMsg.attachmentUrl ? (
              <video
                src={viewOnceModalMsg.attachmentUrl}
                controls
                autoPlay
                playsInline
                controlsList="nodownload"
                className="max-h-[82vh] max-w-full rounded-xl bg-black"
              />
            ) : (
              <p className="text-xs text-white/75">تعذر عرض هذا الوسائط.</p>
            )}
          </div>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardMessage && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--nox-text)]">تحويل الرسالة إلى:</h3>
              <button
                type="button"
                onClick={() => setForwardMessage(null)}
                className="text-xs text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
              >
                إغلاق
              </button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleForwardToConv(c)}
                  className="w-full text-right p-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-xs text-[var(--nox-text)] cursor-pointer"
                >
                  {c.title}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
