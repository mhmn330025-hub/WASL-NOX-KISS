import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const PORT = 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Security Helpers: Password Hashing (scrypt), Token Hashing, Rate Limiter
// ---------------------------------------------------------------------------
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizePhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (cleaned.startsWith('00')) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith('0') && cleaned.length === 11) return `+2${cleaned}`; // Egypt default international normalization
  if (!cleaned.startsWith('+')) return `+${cleaned}`;
  return cleaned;
}

interface RateBucket {
  count: number;
  resetAt: number;
}
const rateBuckets = new Map<string, RateBucket>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

const NOX_ID_REGEX = /^[a-z0-9_-]{3,24}$/;
const NOX_ID_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

function normalizeNoxId(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

function isValidNoxIdFormat(raw: string): boolean {
  return NOX_ID_REGEX.test(normalizeNoxId(raw));
}

function calculateAgeFromBirthDate(birthDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [yStr, mStr, dStr] = birthDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const dob = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(dob.getTime()) ||
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month - 1 ||
    dob.getUTCDate() !== day
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const mDiff = now.getUTCMonth() + 1 - month;
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  if (age < 0 || age > 120) return null;
  return age;
}

// ---------------------------------------------------------------------------
// Server-Side Account & Session Store (No-OTP Phone/Email Accounts)
// ---------------------------------------------------------------------------
interface LocalAccount {
  uid: string;
  noxId: string;
  username: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  passwordHash: string;
  birthDate: string;
  calculatedAge: number;
  gender: 'male' | 'female';
  allowPhoneSearch: boolean;
  showGender: boolean;
  noxIdLastChangedAt: string | null;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  level: number;
  xp: number;
  activeFrame: KissFrameStyle;
  ownedFrames: KissFrameStyle[];
  vipTier: number;
  vipExpiresAt: string | null;
  supporterXp: number;
  charmXp: number;
  verified: boolean;
  isBanned: boolean;
  followersCount: number;
  followingCount: number;
  friendsCount: number;
  giftsReceivedCount: number;
  giftsSentCount: number;
  role: 'user' | 'super_admin' | 'admin' | 'financial_admin' | 'content_moderator' | 'live_moderator' | 'game_moderator' | 'support_agent';
  balanceNxc: number;
  totalEarnedNxc: number;
  totalSpentNxc: number;
  earningsDiamonds: number;
  withdrawnNxc: number;
  createdAt: string;
  updatedAt: string;
}

interface FriendRequestRecord {
  id: string;
  senderUid: string;
  senderName: string;
  senderUsername: string;
  senderNoxId?: string;
  senderAvatar?: string;
  targetUid: string;
  targetName: string;
  targetUsername: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

interface SessionRecord {
  id: string;
  tokenHash: string;
  uid: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastActiveAt: string;
}

const accountsByUid = new Map<string, LocalAccount>();
const uidByEmail = new Map<string, string>();
const uidByPhone = new Map<string, string>();
const uidByUsername = new Map<string, string>();
const uidByNoxId = new Map<string, string>();
const sessionsByTokenHash = new Map<string, SessionRecord>();
const friendRequestsStore = new Map<string, FriendRequestRecord>();
const followsStore = new Set<string>();
const seenIdempotencyKeys = new Set<string>();

interface AuthedRequest extends Request {
  account?: LocalAccount;
  sessionRecord?: SessionRecord;
}

function requireLocalAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }
  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }
  const tokenHash = hashToken(rawToken);
  const session = sessionsByTokenHash.get(tokenHash);
  if (!session) {
    res.status(401).json({ error: 'Unauthorized: Session expired or revoked' });
    return;
  }
  const account = accountsByUid.get(session.uid);
  if (!account || account.isBanned) {
    res.status(403).json({ error: 'Account disabled or unavailable' });
    return;
  }
  session.lastActiveAt = new Date().toISOString();
  req.account = account;
  req.sessionRecord = session;
  next();
}

function sanitizePublicProfile(acc: LocalAccount) {
  // Strictly NEVER includes phone, email, or birthDate. Gender only when user explicitly opted into showGender.
  return {
    uid: acc.uid,
    noxId: acc.noxId,
    username: acc.username,
    displayName: acc.displayName,
    bio: acc.bio,
    avatarUrl: acc.avatarUrl,
    coverUrl: acc.coverUrl,
    level: acc.level,
    xp: acc.xp,
    activeFrame: acc.activeFrame,
    ownedFrames: acc.ownedFrames,
    vipTier: acc.vipTier,
    ...(acc.vipExpiresAt ? { vipExpiresAt: acc.vipExpiresAt } : {}),
    supporterXp: acc.supporterXp,
    charmXp: acc.charmXp,
    verified: acc.verified,
    showGender: acc.showGender,
    ...(acc.showGender ? { gender: acc.gender } : {}),
    isAdult: acc.calculatedAge >= 18,
    followersCount: acc.followersCount,
    followingCount: acc.followingCount,
    friendsCount: acc.friendsCount,
    giftsReceivedCount: acc.giftsReceivedCount,
    giftsSentCount: acc.giftsSentCount,
    isBanned: acc.isBanned,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
  };
}

function sanitizeAccount(acc: LocalAccount) {
  return {
    uid: acc.uid,
    noxId: acc.noxId,
    username: acc.username,
    displayName: acc.displayName,
    email: acc.email,
    phone: acc.phone,
    birthDate: acc.birthDate,
    calculatedAge: acc.calculatedAge,
    isAdult: acc.calculatedAge >= 18,
    gender: acc.gender,
    allowPhoneSearch: acc.allowPhoneSearch,
    showGender: acc.showGender,
    noxIdLastChangedAt: acc.noxIdLastChangedAt,
    bio: acc.bio,
    avatarUrl: acc.avatarUrl,
    coverUrl: acc.coverUrl,
    level: acc.level,
    xp: acc.xp,
    activeFrame: acc.activeFrame,
    ownedFrames: acc.ownedFrames,
    vipTier: acc.vipTier,
    vipExpiresAt: acc.vipExpiresAt,
    supporterXp: acc.supporterXp,
    charmXp: acc.charmXp,
    verified: acc.verified,
    followersCount: acc.followersCount,
    followingCount: acc.followingCount,
    friendsCount: acc.friendsCount,
    giftsReceivedCount: acc.giftsReceivedCount,
    giftsSentCount: acc.giftsSentCount,
    role: acc.role,
    balanceNxc: acc.balanceNxc,
    totalEarnedNxc: acc.totalEarnedNxc,
    totalSpentNxc: acc.totalSpentNxc,
    earningsDiamonds: acc.earningsDiamonds,
    withdrawnNxc: acc.withdrawnNxc,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// NOX KISS Real-Time Room State (Bottle Spin Only, up to 100 Rooms x 10 Players)
// ---------------------------------------------------------------------------
type GameType = 'bottle_spin';
type KissPlayerState =
  | 'Waiting'
  | 'Active'
  | 'Playing'
  | 'Disconnected'
  | 'Away'
  | 'Left'
  | 'Kicked';

type KissFrameStyle =
  | 'royal_gold'
  | 'neon_rose'
  | 'sapphire_crown'
  | 'vip_crystal'
  | 'emerald_crown'
  | 'phoenix_flame'
  | 'aurora_halo'
  | 'sugo_imperial'
  | 'diamond_halo'
  | 'celestial_nova';

const ALL_KISS_FRAMES: KissFrameStyle[] = [
  'royal_gold',
  'neon_rose',
  'sapphire_crown',
  'vip_crystal',
  'emerald_crown',
  'phoenix_flame',
  'aurora_halo',
  'sugo_imperial',
  'diamond_halo',
  'celestial_nova',
];

const FRAME_PRICES_SERVER: Record<KissFrameStyle, number> = {
  royal_gold: 0,
  neon_rose: 0,
  sapphire_crown: 0,
  vip_crystal: 0,
  emerald_crown: 120,
  phoenix_flame: 280,
  aurora_halo: 450,
  sugo_imperial: 750,
  diamond_halo: 1200,
  celestial_nova: 2000,
};

const VIP_PRICES_SERVER: Record<number, { priceNxc: number; unlockedFrameId: KissFrameStyle; name: string }> = {
  1: { priceNxc: 150, unlockedFrameId: 'emerald_crown', name: 'فارس نوكس' },
  2: { priceNxc: 400, unlockedFrameId: 'phoenix_flame', name: 'نبيل نوكس' },
  3: { priceNxc: 900, unlockedFrameId: 'aurora_halo', name: 'أمير القمة' },
  4: { priceNxc: 1800, unlockedFrameId: 'sugo_imperial', name: 'سلطان البث' },
  5: { priceNxc: 3500, unlockedFrameId: 'diamond_halo', name: 'إمبراطور سوجو' },
  6: { priceNxc: 6500, unlockedFrameId: 'diamond_halo', name: 'أسطورة نوكس' },
  7: { priceNxc: 12000, unlockedFrameId: 'celestial_nova', name: 'تاج السماء' },
};

interface KissPlayer {
  uid: string;
  displayName: string;
  username: string;
  gender: 'male' | 'female';
  seat: number;
  score: number;
  level: number;
  giftsReceived: number;
  frameStyle: KissFrameStyle;
  isModerator?: boolean;
  ready: boolean;
  connected: boolean;
  state: KissPlayerState;
  camOn: boolean;
  micOn: boolean;
  hiddenIdentity: boolean;
  revealedToPair: boolean;
  ageVerified18: boolean;
  avatarUrl?: string;
}

interface RoomMusicTrack {
  id: string;
  title: string;
  artist: string;
  duration: string;
  durationSec: number;
  sourceType: 'synth' | 'itunes_preview' | 'youtube';
  mediaRef: string;
  artworkUrl?: string;
  addedByName?: string;
}

const DEFAULT_ROOM_MUSIC_TRACKS: RoomMusicTrack[] = [
  {
    id: 'habibi',
    title: 'حبيبي الدنيا',
    artist: 'أنغام · Chill Mix',
    duration: '03:45',
    durationSec: 225,
    sourceType: 'synth',
    mediaRef: '261.63,329.63,392.0,493.88',
  },
  {
    id: 'layali',
    title: 'ليالي القاهرة',
    artist: 'NOX Lounge · Deep',
    duration: '04:12',
    durationSec: 252,
    sourceType: 'synth',
    mediaRef: '293.66,349.23,440.0,523.25',
  },
  {
    id: 'stars',
    title: 'نجوم السهر',
    artist: 'سهر الليالي · Oud',
    duration: '03:28',
    durationSec: 208,
    sourceType: 'synth',
    mediaRef: '220.0,261.63,329.63,440.0',
  },
  {
    id: 'nox_beats',
    title: 'نوكس بيتس',
    artist: 'NOX⚡ Arena',
    duration: '02:56',
    durationSec: 176,
    sourceType: 'synth',
    mediaRef: '246.94,311.13,369.99,493.88',
  },
];

const CHALLENGE_PROMPTS = [
  'أرسل مجاملة راقية للطرف الآخر في الدردشة العامة',
  'أرسل هدية وردة أو قلب لبداية جولة مميزة',
  'اختر أغنية رومانسية في مشغل موسيقى الغرفة',
  'افتح الكاميرا أو الميكروفون لمدة 15 ثانية بالموافقة',
];

const PK_FUNNY_PENALTIES = [
  'غناء مقطع رومانسي أو شعبي بصوت أوبرالي أمام الغرفة لمدة 15 ثانية 🎤🎭',
  'تقليد صوت حيوان تختاره الغرفة لمدة 10 ثوانٍ بجدية 😂🦁',
  'كتابة مدح شعري مضحك ومبالغ فيه للفائز في الدردشة العامة فوراً ✍️💘',
  'العد العكسي من 10 إلى 1 بأسرع صوت مذيع حماسي دون تلعثم 🎬⚡',
  'إعلان في الشات: "أنا اليوم تحت أمر فريق الفائز وبكل روح رياضية!" 👑😜',
  'تأليف نكتة سريعة تضحك الغرفة أو إهداء وردة شكر للفائز 🌹🤣',
  'عمل 3 إيموجيات رقص وتفاعل متتالية أو تشغيل الكاميرا بابتسامة عريضة 💃🔥',
];

function pickRandomPkPenalty(): string {
  return PK_FUNNY_PENALTIES[crypto.randomInt(0, PK_FUNNY_PENALTIES.length)];
}

interface ServerKissPkBattleState {
  active: boolean;
  status: 'idle' | 'active' | 'resolved';
  redUid: string;
  redName: string;
  redAvatar?: string;
  redLevel?: number;
  redScore: number;
  blueUid: string;
  blueName: string;
  blueAvatar?: string;
  blueLevel?: number;
  blueScore: number;
  startedAt: string | null;
  endsAt: string | null;
  durationSec: number;
  winnerSide: 'red' | 'blue' | 'draw' | null;
  penaltyText: string | null;
  penaltyCompleted: boolean;
}

function createEmptyKissPkBattle(): ServerKissPkBattleState {
  return {
    active: false,
    status: 'idle',
    redUid: '',
    redName: '',
    redScore: 0,
    blueUid: '',
    blueName: '',
    blueScore: 0,
    startedAt: null,
    endsAt: null,
    durationSec: 180,
    winnerSide: null,
    penaltyText: null,
    penaltyCompleted: false,
  };
}

interface KissQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

const TRIVIA_BANK: KissQuestion[] = [
  {
    id: 'q1',
    prompt: 'ما هو الشعار الرسمي لمنصة NOX – نوكس؟',
    options: ['⚡ البرق', '🌙 القمر', '🔥 الشعلة', '💎 الماسة'],
    correctIndex: 0,
  },
  {
    id: 'q2',
    prompt: 'ما اسم العملة الموحدة داخل محفظة منصة NOX؟',
    options: ['NOX Gold', 'NXC', 'EGP Token', 'Bolt Coin'],
    correctIndex: 1,
  },
  {
    id: 'q3',
    prompt: 'كم الحد الأقصى للاعبين في الغرفة الواحدة داخل NOX KISS؟',
    options: ['4 لاعبين', '6 لاعبين', '10 لاعبين', '20 لاعباً'],
    correctIndex: 2,
  },
  {
    id: 'q4',
    prompt: 'أي تقنية تُستخدم لنقل البث المباشر في وحدة NOX LIVE؟',
    options: ['Agora RTC', 'SMTP Relay', 'FTP Stream', 'Static HLS'],
    correctIndex: 0,
  },
  {
    id: 'q5',
    prompt: 'ما نوع الشحن المعتمد في المرحلة الحالية لمحفظة NXC؟',
    options: ['بطاقات بنكية آلية', 'تحويل يدوي عبر Orange Cash', 'عملات رقمية', 'فواتير أرضية'],
    correctIndex: 1,
  },
];

const PARTY_CHALLENGES_DECK: { kind: 'truth' | 'dare'; prompt: string }[] = [
  { kind: 'truth', prompt: 'ما هو أكثر موقف محرج وطريف حصل لك هذا الشهر؟' },
  { kind: 'truth', prompt: 'من هو الشخص الذي تبتسم فوراً عندما ترى رسالته على NOX؟' },
  { kind: 'truth', prompt: 'لو ربحت 5000 NXC الآن، لمن سترسل أول هدية فاخرة؟' },
  { kind: 'truth', prompt: 'ما هي أغرب موهبة سرية تجيدها ولا يعرفها أصدقاؤك؟' },
  { kind: 'truth', prompt: 'هل سبق وغيرت رأيك في شخص بعد أول مكالمة صوتية معه؟' },
  { kind: 'truth', prompt: 'ما هي الأغنية التي ترفع مزاجك خلال ثوانٍ عندما تسمعها؟' },
  { kind: 'dare', prompt: 'أرسل إهداءً أو كلمة تشجيع مميزة لصاحب الدور في الشات العام!' },
  { kind: 'dare', prompt: 'غَنِّ سطراً من أغنيتك المفضلة أو اكتبه بإيقاع في الدردشة الآن!' },
  { kind: 'dare', prompt: 'غيّر مزاج الغرفة: اقترح أغنية جديدة في قائمة موسيقى الغرفة!' },
  { kind: 'dare', prompt: 'تحدي الثقة: اكتب 3 صفات إيجابية في اللاعب المقابل لك بالزجاجة!' },
  { kind: 'dare', prompt: 'أرسل رمز ⚡ مع جملة ترحيبية مبدعة لكل المتواجدين على الطاولة!' },
  { kind: 'dare', prompt: 'تحدي السرعة: شارك بأقرب نكتة أو موقف طريف في شات الغرفة خلال 20 ثانية!' },
];

interface ServerPartyChallenge {
  id: string;
  kind: 'truth' | 'dare';
  prompt: string;
  assignedUid?: string;
  assignedName?: string;
  completed: boolean;
  updatedAt: string;
}

interface KissRoom {
  id: string;
  title: string;
  gameType: GameType;
  visibility: 'public' | 'private' | 'invite' | 'host';
  inviteCode?: string;
  hostUid: string;
  hostName: string;
  moderators: Set<string>;
  backgroundPreset: string;
  backgroundUrl?: string;
  pinnedMessageId: string | null;
  status: 'waiting' | 'playing' | 'ended';
  maxPlayers: number;
  roundNumber: number;
  kissCount: number;
  passCount: number;
  lastOutcome: 'kiss' | 'pass' | null;
  targetAngleDeg: number;
  spinPhase: 'idle' | 'spinning' | 'awaiting_decision' | 'resolved';
  roundExpiresAt: string | null;
  activeTurnUid: string | null;
  activePair: {
    actorUid: string;
    targetUid: string;
    kissSent: boolean;
    actorKissAgreed: boolean;
    targetKissAgreed: boolean;
    passed: boolean;
    challengePrompt?: string;
    challengeAccepted?: boolean;
  } | null;
  pairConsent: {
    actorAudio: boolean;
    actorVideo: boolean;
    targetAudio: boolean;
    targetVideo: boolean;
    actorReveal: boolean;
    targetReveal: boolean;
    callActive: boolean;
    channelName: string | null;
  } | null;
  pkBattle: ServerKissPkBattleState;
  partyChallenge: ServerPartyChallenge | null;
  musicState: {
    trackIndex: number;
    isPlaying: boolean;
    volume: number;
    positionSec: number;
    controlPermission: 'host_only' | 'everyone';
    queue: RoomMusicTrack[];
    updatedBy?: string;
  };
  lastGiftBroadcast: {
    id: string;
    senderName: string;
    giftName: string;
    amountNxc: number;
    targetName: string;
    createdAt: string;
  } | null;
  lastPairKey: string | null;
  kickedUids: Set<string>;
  currentQuestionIndex: number;
  lastSpinResult: number | null;
  players: Map<string, KissPlayer>;
  roomChat: {
    id: string;
    uid: string;
    senderName: string;
    senderLevel?: number;
    senderAvatar?: string;
    senderGender?: 'male' | 'female';
    isRoomHost?: boolean;
    msgType?: 'chat' | 'gift' | 'system';
    text: string;
    createdAt: string;
  }[];
  eventsLog: { id: string; text: string; createdAt: string }[];
  createdAt: string;
}

const MAX_KISS_ROOMS = 100;
const MAX_PLAYERS_PER_ROOM = 10;
const kissRooms = new Map<string, KissRoom>();

function serializeKissRoom(room: KissRoom) {
  return {
    id: room.id,
    title: room.title,
    gameType: room.gameType,
    visibility: room.visibility,
    inviteCode: room.inviteCode,
    hostUid: room.hostUid,
    hostName: room.hostName,
    moderators: Array.from(room.moderators),
    backgroundPreset: room.backgroundPreset,
    backgroundUrl: room.backgroundUrl,
    pinnedMessageId: room.pinnedMessageId,
    status: room.status,
    maxPlayers: room.maxPlayers,
    playerCount: room.players.size,
    roundNumber: room.roundNumber,
    kissCount: room.kissCount,
    passCount: room.passCount,
    lastOutcome: room.lastOutcome,
    targetAngleDeg: room.targetAngleDeg,
    spinPhase: room.spinPhase,
    roundExpiresAt: room.roundExpiresAt,
    activeTurnUid: room.activeTurnUid,
    activePair: room.activePair,
    pairConsent: room.pairConsent,
    pkBattle: room.pkBattle,
    partyChallenge: room.partyChallenge,
    musicState: room.musicState,
    lastGiftBroadcast: room.lastGiftBroadcast,
    currentQuestion: null,
    lastSpinResult: room.lastSpinResult,
    players: Array.from(room.players.values())
      .map((p) => ({ ...p, isModerator: room.moderators.has(p.uid) }))
      .sort((a, b) => a.seat - b.seat),
    roomChat: room.roomChat.slice(-60),
    eventsLog: room.eventsLog.slice(-18),
    createdAt: room.createdAt,
  };
}

const BOTTLE_PERIMETER_SLOTS: { col: number; row: number }[] = [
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
];

function getBottleSlotAngleDeg(slotIdx: number): number {
  const pos = BOTTLE_PERIMETER_SLOTS[Math.max(0, Math.min(BOTTLE_PERIMETER_SLOTS.length - 1, slotIdx))];
  // App root uses dir="rtl", so CSS grid col=1 sits on the right (+X) and col=4 on the left (-X).
  const raw = Math.round((Math.atan2(2.5 - pos.col, 2.5 - pos.row) * 180) / Math.PI);
  return ((raw % 360) + 360) % 360;
}

function getNextTurnUid(room: KissRoom, afterUid?: string | null): string | null {
  const eligible = Array.from(room.players.values())
    .filter((p) => p.connected && p.state !== 'Away' && p.state !== 'Disconnected' && p.state !== 'Kicked')
    .sort((a, b) => a.seat - b.seat);
  if (eligible.length === 0) return null;
  if (!afterUid) return eligible[0].uid;
  const idx = eligible.findIndex((p) => p.uid === afterUid);
  return eligible[(idx + 1) % eligible.length].uid;
}

function selectOppositeGenderPair(room: KissRoom, requestedActorUid?: string) {
  const eligible = Array.from(room.players.values()).filter(
    (p) => p.connected && p.state !== 'Away' && p.state !== 'Disconnected' && p.state !== 'Kicked',
  );
  if (eligible.length < 2) {
    return null;
  }

  const sorted = [...eligible].sort((a, b) => a.seat - b.seat);
  let actor = requestedActorUid ? eligible.find((p) => p.uid === requestedActorUid) : undefined;
  if (!actor && room.activeTurnUid) {
    actor = eligible.find((p) => p.uid === room.activeTurnUid);
  }
  if (!actor) {
    const prevIdx = room.activeTurnUid ? sorted.findIndex((p) => p.uid === room.activeTurnUid) : -1;
    actor = sorted[(prevIdx + 1) % sorted.length];
  }

  // Strictly match opposite gender of whoever has the turn:
  // male spinner -> female target; female spinner -> male target.
  const oppositeGender = actor.gender === 'male' ? 'female' : 'male';
  let candidates = eligible.filter((p) => p.uid !== actor!.uid && p.gender === oppositeGender);
  const matchedOppositeGender = candidates.length > 0;

  if (!matchedOppositeGender) {
    candidates = eligible.filter((p) => p.uid !== actor!.uid);
  }

  if (candidates.length === 0) {
    return null;
  }

  // Prevent repeat of last pair when other eligible candidates exist
  const nonRepeat = candidates.filter((c) => `${actor!.uid}:${c.uid}` !== room.lastPairKey);
  const pool = nonRepeat.length > 0 ? nonRepeat : candidates;
  const picked = pool[crypto.randomInt(0, pool.length)];

  return { actor, target: picked, matchedOppositeGender };
}

function ensureSeedKissRooms() {
  if (kissRooms.size > 0) return;
  const makeDefaultMusic = () => ({
    trackIndex: 0,
    isPlaying: false,
    volume: 75,
    positionSec: 0,
    controlPermission: 'everyone' as const,
    queue: DEFAULT_ROOM_MUSIC_TRACKS.map((t) => ({ ...t })),
  });
  const rBottle: KissRoom = {
    id: 'nox-kiss-bottle-01',
    title: 'غرفة دوران الزجاجة الرئيسية #1 ⚡',
    gameType: 'bottle_spin',
    visibility: 'public',
    hostUid: 'system-host',
    hostName: 'نوكس أرينا',
    moderators: new Set(),
    backgroundPreset: 'party_carnival',
    pinnedMessageId: null,
    status: 'waiting',
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    roundNumber: 1,
    kissCount: 0,
    passCount: 0,
    lastOutcome: null,
    targetAngleDeg: 0,
    spinPhase: 'idle',
    roundExpiresAt: null,
    activeTurnUid: null,
    activePair: null,
    pairConsent: null,
    pkBattle: createEmptyKissPkBattle(),
    partyChallenge: null,
    musicState: makeDefaultMusic(),
    lastGiftBroadcast: null,
    lastPairKey: null,
    kickedUids: new Set(),
    currentQuestionIndex: 0,
    lastSpinResult: null,
    players: new Map(),
    roomChat: [
      {
        id: 'chat-seed-bottle',
        uid: 'system-host',
        senderName: 'إدارة NOX KISS ⚡',
        senderLevel: 99,
        isRoomHost: true,
        msgType: 'system',
        text: 'مرحباً بكم في غرفة دوران الزجاجة الرسمية! القبلة الافتراضية تتم بموافقة الطرفين فقط.',
        createdAt: new Date().toISOString(),
      },
    ],
    eventsLog: [
      {
        id: 'ev-bottle-init',
        text: 'غرفة دوران الزجاجة جاهزة (18+) · الحد الأقصى 10 لاعبين · اختيار السيرفر للجنس المقابل.',
        createdAt: new Date().toISOString(),
      },
    ],
    createdAt: new Date().toISOString(),
  };
  const r1: KissRoom = {
    id: 'nox-kiss-bottle-02',
    title: 'غرفة كاندي بوب — دوران الزجاجة #2 🍬',
    gameType: 'bottle_spin',
    visibility: 'public',
    hostUid: 'system-host',
    hostName: 'نوكس أرينا',
    moderators: new Set(),
    backgroundPreset: 'candy_pop',
    pinnedMessageId: null,
    status: 'waiting',
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    roundNumber: 1,
    kissCount: 0,
    passCount: 0,
    lastOutcome: null,
    targetAngleDeg: 0,
    spinPhase: 'idle',
    roundExpiresAt: null,
    activeTurnUid: null,
    activePair: null,
    pairConsent: null,
    pkBattle: createEmptyKissPkBattle(),
    partyChallenge: null,
    musicState: makeDefaultMusic(),
    lastGiftBroadcast: null,
    lastPairKey: null,
    kickedUids: new Set(),
    currentQuestionIndex: 0,
    lastSpinResult: null,
    players: new Map(),
    roomChat: [],
    eventsLog: [
      { id: 'ev-init-1', text: 'غرفة دوران الزجاجة جاهزة لاستقبال حتى 10 لاعبين متزامنين.', createdAt: new Date().toISOString() },
    ],
    createdAt: new Date().toISOString(),
  };
  const r2: KissRoom = {
    id: 'nox-kiss-bottle-03',
    title: 'غرفة غروب الفرح — دوران الزجاجة #3 🪩',
    gameType: 'bottle_spin',
    visibility: 'public',
    hostUid: 'system-host',
    hostName: 'نوكس أرينا',
    moderators: new Set(),
    backgroundPreset: 'sunset_fiesta',
    pinnedMessageId: null,
    status: 'waiting',
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    roundNumber: 1,
    kissCount: 0,
    passCount: 0,
    lastOutcome: null,
    targetAngleDeg: 0,
    spinPhase: 'idle',
    roundExpiresAt: null,
    activeTurnUid: null,
    activePair: null,
    pairConsent: null,
    pkBattle: createEmptyKissPkBattle(),
    partyChallenge: null,
    musicState: makeDefaultMusic(),
    lastGiftBroadcast: null,
    lastPairKey: null,
    kickedUids: new Set(),
    currentQuestionIndex: 0,
    lastSpinResult: null,
    players: new Map(),
    roomChat: [],
    eventsLog: [
      { id: 'ev-init-2', text: 'أدر الزجاجة مع أصدقائك واستمتع بالموسيقى والهدايا.', createdAt: new Date().toISOString() },
    ],
    createdAt: new Date().toISOString(),
  };
  kissRooms.set(rBottle.id, rBottle);
  kissRooms.set(r1.id, r1);
  kissRooms.set(r2.id, r2);
}
ensureSeedKissRooms();

// ---------------------------------------------------------------------------
// Express App & Middleware
// ---------------------------------------------------------------------------
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '15mb' }));

// Baseline security headers (iframe-compatible for preview/embedding)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
  next();
});

// Static Media Uploads & Project Export Downloads
const DOWNLOADS_DIR = path.resolve(process.cwd(), 'public', 'downloads');
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
app.use('/uploads', express.static(UPLOADS_DIR, { fallthrough: true }));
app.use('/downloads', express.static(DOWNLOADS_DIR, { fallthrough: true }));

app.get('/api/v1/export/nox-project.zip', (_req: Request, res: Response) => {
  const zipPath = path.join(DOWNLOADS_DIR, 'nox-platform-complete.zip');
  if (!fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'حزمة تسليم المشروع غير متوفرة حالياً.' });
    return;
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="nox-platform-complete.zip"');
  res.sendFile(zipPath);
});

// Health check
app.get('/api/v1/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    platform: 'NOX – نوكس ⚡',
    activeKissRooms: kissRooms.size,
    maxKissRooms: MAX_KISS_ROOMS,
    agoraPoolProjects: agoraProjects.size,
    agoraActiveSessions: agoraChannelProjectMap.size,
    agoraConfigured: Boolean(process.env.AGORA_APP_ID && process.env.AGORA_APP_CERTIFICATE),
  });
});

// ---------------------------------------------------------------------------
// Auth, NOX ID, Unified Search & Friends Routes (/api/v1/*)
// ---------------------------------------------------------------------------
app.get('/api/v1/nox-id/check', (req: Request, res: Response) => {
  const raw = String(req.query.noxId || '');
  const normalized = normalizeNoxId(raw);
  if (!isValidNoxIdFormat(normalized)) {
    res.json({
      valid: false,
      available: false,
      normalized,
      reason: 'يجب أن يتكون NOX ID من 3 إلى 24 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_ / -) فقط.',
    });
    return;
  }
  const taken = uidByNoxId.has(normalized);
  res.json({
    valid: true,
    available: !taken,
    normalized,
    reason: taken ? 'معرف NOX ID مستخدم بالفعل، يرجى اختيار معرف آخر.' : undefined,
  });
});

app.post('/api/v1/auth/register', (req: Request, res: Response) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(`reg:${clientIp}`, 20, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز الحد المسموح للمحاولات. يرجى الانتظار قليلاً.' });
    return;
  }

  const {
    mode,
    identifier,
    email: bodyEmail,
    phone: bodyPhone,
    noxId,
    password,
    username,
    displayName,
    birthDate,
    gender,
    allowPhoneSearch,
    showGender,
    acceptedTerms,
  } = req.body ?? {};

  if (acceptedTerms !== true) {
    res.status(400).json({ error: 'يجب الموافقة على شروط الاستخدام أولاً.' });
    return;
  }
  if (typeof password !== 'string' || typeof username !== 'string' || typeof displayName !== 'string') {
    res.status(400).json({ error: 'الاسم الشخصي واسم المستخدم وكلمة المرور مطلوبة.' });
    return;
  }
  if (typeof noxId !== 'string' || !isValidNoxIdFormat(noxId)) {
    res.status(400).json({
      error: 'يرجى اختيار معرف NOX ID خاص بك (3 إلى 24 حرفاً إنجليزياً أو أرقاماً أو _ أو -).',
    });
    return;
  }
  const cleanNoxId = normalizeNoxId(noxId);
  if (uidByNoxId.has(cleanNoxId)) {
    res.status(409).json({ error: 'معرف NOX ID مستخدم بالفعل من حساب آخر. اختر معرفاً فريداً.' });
    return;
  }

  if (typeof birthDate !== 'string') {
    res.status(400).json({ error: 'تاريخ الميلاد مطلوب (اليوم والشهر والسنة).' });
    return;
  }
  const calculatedAge = calculateAgeFromBirthDate(birthDate.trim());
  if (calculatedAge === null) {
    res.status(400).json({ error: 'صيغة تاريخ الميلاد غير صالحة.' });
    return;
  }
  if (calculatedAge < 13) {
    res.status(400).json({ error: 'عذراً، الحد الأدنى للعمر المسموح به للانضمام إلى NOX هو 13 عاماً.' });
    return;
  }
  if (gender !== 'male' && gender !== 'female') {
    res.status(400).json({ error: 'يرجى تحديد النوع (ذكر أو أنثى).' });
    return;
  }

  const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  const cleanDisplayName = displayName.trim();
  if (cleanUsername.length < 3 || cleanUsername.length > 32) {
    res.status(400).json({ error: 'اسم المستخدم يجب أن يكون بين 3 و32 حرفاً (أحرف إنجليزية وأرقام).' });
    return;
  }
  if (cleanDisplayName.length < 2 || cleanDisplayName.length > 80) {
    res.status(400).json({ error: 'الاسم الشخصي يجب أن يكون بين حرفين و80 حرفاً.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.' });
    return;
  }
  if (uidByUsername.has(cleanUsername)) {
    res.status(409).json({ error: 'اسم المستخدم محجوز بالفعل.' });
    return;
  }

  let email: string | null = null;
  let phone: string | null = null;

  const rawEmailInput =
    typeof bodyEmail === 'string' && bodyEmail.trim()
      ? bodyEmail.trim()
      : typeof identifier === 'string' && identifier.includes('@')
        ? identifier.trim()
        : '';

  const rawPhoneInput =
    typeof bodyPhone === 'string' && bodyPhone.trim()
      ? bodyPhone.trim()
      : typeof identifier === 'string' && !identifier.includes('@') && (mode === 'phone' || identifier.trim().length > 0)
        ? identifier.trim()
        : '';

  if (!rawEmailInput && !rawPhoneInput) {
    res.status(400).json({ error: 'يرجى إدخال رقم الهاتف أو البريد الإلكتروني على الأقل.' });
    return;
  }

  if (rawEmailInput) {
    const normalizedEmail = rawEmailInput.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      res.status(400).json({ error: 'صيغة البريد الإلكتروني غير صحيحة.' });
      return;
    }
    if (uidByEmail.has(normalizedEmail)) {
      res.status(409).json({ error: 'البريد الإلكتروني مسجل مسبقاً.' });
      return;
    }
    email = normalizedEmail;
  }

  if (rawPhoneInput) {
    const normalized = normalizePhone(rawPhoneInput);
    if (!/^\+[0-9]{8,15}$/.test(normalized)) {
      res.status(400).json({ error: 'صيغة رقم الهاتف غير صحيحة.' });
      return;
    }
    if (uidByPhone.has(normalized)) {
      res.status(409).json({ error: 'رقم الهاتف مسجل مسبقاً.' });
      return;
    }
    phone = normalized;
  }

  const nowIso = new Date().toISOString();
  const uid = crypto.randomUUID();
  const account: LocalAccount = {
    uid,
    noxId: cleanNoxId,
    username: cleanUsername,
    displayName: cleanDisplayName,
    email,
    phone,
    passwordHash: hashPassword(password),
    birthDate: birthDate.trim(),
    calculatedAge,
    gender,
    allowPhoneSearch: Boolean(allowPhoneSearch),
    showGender: Boolean(showGender),
    noxIdLastChangedAt: null,
    bio: 'عضو جديد في منصة NOX ⚡',
    avatarUrl: '/src/assets/images/nox_brand_emblem_1797295905683.jpg',
    coverUrl: '/src/assets/images/nox_creator_cover_1797295907431.jpg',
    level: 1,
    xp: 0,
    activeFrame: 'royal_gold',
    ownedFrames: [],
    vipTier: 0,
    vipExpiresAt: null,
    supporterXp: 0,
    charmXp: 0,
    verified: false,
    isBanned: false,
    followersCount: 0,
    followingCount: 0,
    friendsCount: 0,
    giftsReceivedCount: 0,
    giftsSentCount: 0,
    role: 'user',
    balanceNxc: 100,
    totalEarnedNxc: 100,
    totalSpentNxc: 0,
    earningsDiamonds: 0,
    withdrawnNxc: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  accountsByUid.set(uid, account);
  uidByNoxId.set(cleanNoxId, uid);
  uidByUsername.set(cleanUsername, uid);
  if (email) uidByEmail.set(email, uid);
  if (phone) uidByPhone.set(phone, uid);

  const rawToken = crypto.randomBytes(32).toString('hex');
  const session: SessionRecord = {
    id: crypto.randomUUID(),
    tokenHash: hashToken(rawToken),
    uid,
    userAgent: String(req.headers['user-agent'] || 'NOX Web Client').slice(0, 120),
    ip: clientIp,
    createdAt: nowIso,
    lastActiveAt: nowIso,
  };
  sessionsByTokenHash.set(session.tokenHash, session);

  res.status(201).json({
    token: rawToken,
    sessionId: session.id,
    user: sanitizeAccount(account),
  });
});

app.post('/api/v1/auth/login', (req: Request, res: Response) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(`login:${clientIp}`, 15, 60_000)) {
    res.status(429).json({ error: 'محاولات دخول متكررة. يرجى الانتظار دقيقة واحدة.' });
    return;
  }

  const { identifier, password } = req.body ?? {};
  if (typeof identifier !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'يرجى إدخال المعرّف وكلمة المرور.' });
    return;
  }

  const trimmed = identifier.trim();
  let uid: string | undefined;
  if (trimmed.includes('@')) {
    uid = uidByEmail.get(trimmed.toLowerCase());
  } else {
    const noxCandidate = normalizeNoxId(trimmed);
    uid = uidByNoxId.get(noxCandidate) || uidByPhone.get(normalizePhone(trimmed)) || uidByUsername.get(noxCandidate);
  }

  const account = uid ? accountsByUid.get(uid) : undefined;
  if (!account || !verifyPassword(password, account.passwordHash)) {
    res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    return;
  }
  if (account.isBanned) {
    res.status(403).json({ error: 'تم إيقاف هذا الحساب إدارياً.' });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const nowIso = new Date().toISOString();
  const session: SessionRecord = {
    id: crypto.randomUUID(),
    tokenHash: hashToken(rawToken),
    uid: account.uid,
    userAgent: String(req.headers['user-agent'] || 'NOX Web Client').slice(0, 120),
    ip: clientIp,
    createdAt: nowIso,
    lastActiveAt: nowIso,
  };
  sessionsByTokenHash.set(session.tokenHash, session);

  res.json({
    token: rawToken,
    sessionId: session.id,
    user: sanitizeAccount(account),
  });
});

app.get('/api/v1/auth/me', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: sanitizeAccount(req.account!) });
});

app.patch('/api/v1/auth/nox-id', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const rawNoxId = String(req.body?.noxId || '');
  const nextNoxId = normalizeNoxId(rawNoxId);

  if (!isValidNoxIdFormat(nextNoxId)) {
    res.status(400).json({
      error: 'معرف NOX ID يجب أن يتكون من 3 إلى 24 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_ / -) فقط.',
    });
    return;
  }
  if (nextNoxId === account.noxId) {
    res.json({ ok: true, user: sanitizeAccount(account) });
    return;
  }

  if (account.noxIdLastChangedAt) {
    const elapsed = Date.now() - new Date(account.noxIdLastChangedAt).getTime();
    if (elapsed < NOX_ID_COOLDOWN_MS) {
      const daysRemaining = Math.max(1, Math.ceil((NOX_ID_COOLDOWN_MS - elapsed) / (24 * 60 * 60 * 1000)));
      res.status(429).json({
        error: `يمكن تغيير معرف NOX ID مرة واحدة كل 30 يوماً. متبقي ${daysRemaining} يوم.`,
        daysRemaining,
      });
      return;
    }
  }

  const existingOwner = uidByNoxId.get(nextNoxId);
  if (existingOwner && existingOwner !== account.uid) {
    res.status(409).json({ error: 'هذا المعرف مستخدم بالفعل من حساب آخر.' });
    return;
  }

  uidByNoxId.delete(account.noxId);
  uidByNoxId.set(nextNoxId, account.uid);
  account.noxId = nextNoxId;
  account.noxIdLastChangedAt = new Date().toISOString();
  account.updatedAt = account.noxIdLastChangedAt;

  res.json({ ok: true, user: sanitizeAccount(account) });
});

app.patch('/api/v1/auth/profile', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const { displayName, username, bio, avatarUrl, coverUrl } = req.body ?? {};
  if (typeof displayName === 'string' && displayName.trim().length >= 2 && displayName.trim().length <= 80) {
    account.displayName = displayName.trim();
  }
  if (typeof username === 'string' && username.trim()) {
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (cleanUsername.length >= 3 && cleanUsername.length <= 32 && cleanUsername !== account.username) {
      if (uidByUsername.has(cleanUsername)) {
        res.status(409).json({ error: 'اسم المستخدم محجوز بالفعل.' });
        return;
      }
      uidByUsername.delete(account.username);
      uidByUsername.set(cleanUsername, account.uid);
      account.username = cleanUsername;
    }
  }
  if (typeof bio === 'string') {
    account.bio = bio.trim().slice(0, 300);
  }
  if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
    account.avatarUrl = avatarUrl.trim().slice(0, 500);
  }
  if (typeof coverUrl === 'string' && coverUrl.trim()) {
    account.coverUrl = coverUrl.trim().slice(0, 500);
  }
  account.updatedAt = new Date().toISOString();
  res.json({ ok: true, user: sanitizeAccount(account) });
});

app.patch('/api/v1/auth/privacy', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const { allowPhoneSearch, showGender, phone } = req.body ?? {};
  if (typeof allowPhoneSearch === 'boolean') {
    account.allowPhoneSearch = allowPhoneSearch;
  }
  if (typeof showGender === 'boolean') {
    account.showGender = showGender;
  }
  if (typeof phone === 'string') {
    const trimmed = phone.trim();
    if (!trimmed) {
      if (account.phone) uidByPhone.delete(account.phone);
      account.phone = null;
    } else {
      const normalized = normalizePhone(trimmed);
      if (!/^\+[0-9]{8,15}$/.test(normalized)) {
        res.status(400).json({ error: 'صيغة رقم الهاتف غير صحيحة.' });
        return;
      }
      const existingOwner = uidByPhone.get(normalized);
      if (existingOwner && existingOwner !== account.uid) {
        res.status(409).json({ error: 'رقم الهاتف مسجل لحساب آخر.' });
        return;
      }
      if (account.phone) uidByPhone.delete(account.phone);
      uidByPhone.set(normalized, account.uid);
      account.phone = normalized;
    }
  }
  account.updatedAt = new Date().toISOString();
  res.json({ ok: true, user: sanitizeAccount(account) });
});

app.get('/api/v1/users/search', (req: Request, res: Response) => {
  const rawQuery = String(req.query.q || '').trim();
  if (!rawQuery) {
    res.json({ exactNoxIdMatch: null, results: [] });
    return;
  }

  const lower = rawQuery.toLowerCase();
  const cleanNoxCandidate = normalizeNoxId(rawQuery);
  const looksLikePhone = /^[+0-9][0-9\s\-()]{6,}$/.test(rawQuery);
  const normalizedPhone = looksLikePhone ? normalizePhone(rawQuery) : '';

  const exactNoxUid = isValidNoxIdFormat(cleanNoxCandidate) ? uidByNoxId.get(cleanNoxCandidate) : undefined;
  const exactAccount = exactNoxUid ? accountsByUid.get(exactNoxUid) : undefined;
  const exactNoxIdMatch =
    exactAccount && !exactAccount.isBanned ? sanitizePublicProfile(exactAccount) : null;

  const matched: ReturnType<typeof sanitizePublicProfile>[] = [];
  const seenUids = new Set<string>();

  if (exactNoxIdMatch) {
    matched.push(exactNoxIdMatch);
    seenUids.add(exactNoxIdMatch.uid);
  }

  for (const acc of accountsByUid.values()) {
    if (acc.isBanned || seenUids.has(acc.uid)) continue;
    const matchNox = acc.noxId.includes(cleanNoxCandidate);
    const matchName = acc.displayName.toLowerCase().includes(lower);
    const matchUser = acc.username.toLowerCase().includes(lower.replace(/^@+/, ''));
    // Phone search strictly respects owner opt-in allowPhoneSearch === true
    const matchPhone = Boolean(looksLikePhone && acc.allowPhoneSearch && acc.phone === normalizedPhone);

    if (matchNox || matchName || matchUser || matchPhone) {
      matched.push(sanitizePublicProfile(acc));
      seenUids.add(acc.uid);
    }
    if (matched.length >= 25) break;
  }

  res.json({
    exactNoxIdMatch,
    results: matched,
  });
});

app.get('/api/v1/friends/requests', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const uid = req.account!.uid;
  const all = Array.from(friendRequestsStore.values());
  res.json({
    incoming: all.filter((r) => r.targetUid === uid).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    outgoing: all.filter((r) => r.senderUid === uid).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  });
});

app.post('/api/v1/friends/requests', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const sender = req.account!;
  const targetUid = String(req.body?.targetUid || '').trim();
  if (!targetUid || targetUid === sender.uid) {
    res.status(400).json({ error: 'معرف المستخدم المستهدف غير صالح.' });
    return;
  }

  const targetAccount = accountsByUid.get(targetUid);
  const targetName =
    targetAccount?.displayName || String(req.body?.targetName || 'مستخدم نوكس').slice(0, 80);
  const targetUsername =
    targetAccount?.username || String(req.body?.targetUsername || 'user').slice(0, 40);

  const duplicate = Array.from(friendRequestsStore.values()).find(
    (r) =>
      ((r.senderUid === sender.uid && r.targetUid === targetUid) ||
        (r.senderUid === targetUid && r.targetUid === sender.uid)) &&
      r.status !== 'rejected',
  );
  if (duplicate) {
    res.status(409).json({ error: duplicate.status === 'accepted' ? 'أنتما أصدقاء بالفعل.' : 'طلب الصداقة قيد الانتظار بالفعل.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const record: FriendRequestRecord = {
    id: `fr_${crypto.randomUUID().slice(0, 10)}`,
    senderUid: sender.uid,
    senderName: sender.displayName,
    senderUsername: sender.username,
    senderNoxId: sender.noxId,
    senderAvatar: sender.avatarUrl,
    targetUid,
    targetName,
    targetUsername,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  friendRequestsStore.set(record.id, record);
  res.status(201).json({ request: record });
});

app.patch('/api/v1/friends/requests/:id', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const me = req.account!;
  const record = friendRequestsStore.get(String(req.params.id || ''));
  if (!record) {
    res.status(404).json({ error: 'طلب الصداقة غير موجود.' });
    return;
  }
  if (record.targetUid !== me.uid) {
    res.status(403).json({ error: 'غير مصرح لك بالرد على هذا الطلب.' });
    return;
  }
  const decision = req.body?.status === 'accepted' ? 'accepted' : 'rejected';
  if (record.status !== 'pending') {
    res.json({ request: record });
    return;
  }
  record.status = decision;
  record.updatedAt = new Date().toISOString();
  if (decision === 'accepted') {
    me.friendsCount += 1;
    const senderAcc = accountsByUid.get(record.senderUid);
    if (senderAcc) senderAcc.friendsCount += 1;
  }
  res.json({ request: record });
});

app.post('/api/v1/follows', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const follower = req.account!;
  const targetUid = String(req.body?.targetUid || '').trim();
  if (!targetUid || targetUid === follower.uid) {
    res.status(400).json({ error: 'معرف المتابعة غير صالح.' });
    return;
  }
  const key = `${follower.uid}_${targetUid}`;
  const targetAcc = accountsByUid.get(targetUid);
  if (followsStore.has(key)) {
    res.json({ following: true, alreadyFollowing: true });
    return;
  }
  followsStore.add(key);
  follower.followingCount += 1;
  if (targetAcc) targetAcc.followersCount += 1;
  res.status(201).json({ following: true });
});

app.get('/api/v1/stats/demographics', (_req: Request, res: Response) => {
  let maleCount = 0;
  let femaleCount = 0;
  const ageGroups = {
    '13-17': 0,
    '18-24': 0,
    '25-34': 0,
    '35+': 0,
  };
  for (const acc of accountsByUid.values()) {
    if (acc.gender === 'male') maleCount += 1;
    else if (acc.gender === 'female') femaleCount += 1;

    if (acc.calculatedAge < 18) ageGroups['13-17'] += 1;
    else if (acc.calculatedAge <= 24) ageGroups['18-24'] += 1;
    else if (acc.calculatedAge <= 34) ageGroups['25-34'] += 1;
    else ageGroups['35+'] += 1;
  }
  res.json({
    totalUsers: accountsByUid.size,
    maleCount,
    femaleCount,
    ageGroups,
  });
});

app.get('/api/v1/auth/sessions', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const uid = req.account!.uid;
  const list = Array.from(sessionsByTokenHash.values())
    .filter((s) => s.uid === uid)
    .map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      ip: s.ip,
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt,
      current: s.id === req.sessionRecord!.id,
    }));
  res.json({ sessions: list });
});

app.post('/api/v1/auth/logout', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  sessionsByTokenHash.delete(req.sessionRecord!.tokenHash);
  res.json({ ok: true });
});

app.post('/api/v1/auth/logout-all', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const uid = req.account!.uid;
  for (const [key, sess] of sessionsByTokenHash.entries()) {
    if (sess.uid === uid) sessionsByTokenHash.delete(key);
  }
  res.json({ ok: true });
});

app.post('/api/v1/auth/password/change', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
    res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.' });
    return;
  }
  const account = req.account!;
  if (!verifyPassword(currentPassword, account.passwordHash)) {
    res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
    return;
  }
  account.passwordHash = hashPassword(newPassword);
  for (const [key, sess] of sessionsByTokenHash.entries()) {
    if (sess.uid === account.uid) sessionsByTokenHash.delete(key);
  }
  const rawToken = crypto.randomBytes(32).toString('hex');
  const nextSession: SessionRecord = {
    id: crypto.randomUUID(),
    tokenHash: hashToken(rawToken),
    uid: account.uid,
    userAgent: String(req.headers['user-agent'] || 'NOX Web Client').slice(0, 120),
    ip: req.ip || 'unknown',
    createdAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
  };
  sessionsByTokenHash.set(nextSession.tokenHash, nextSession);
  res.json({ ok: true, token: rawToken });
});

app.post('/api/v1/auth/password/recovery', (req: Request, res: Response) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(`rec:${clientIp}`, 5, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز حد طلبات الاستعادة. حاول لاحقاً.' });
    return;
  }
  res.json({
    ok: true,
    message: 'تم استلام طلب المراجعة الأمنية. نظراً لعدم تفعيل التحقق عبر OTP، يتم استرداد الحساب عبر فريق الدعم بعد التحقق اليدوي من الهوية.',
  });
});

// ---------------------------------------------------------------------------
// Media Storage Endpoint (Separated from DB, Validated MIME + Size)
// ---------------------------------------------------------------------------
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
};

app.post('/api/v1/media/upload', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لرفع الوسائط.' });
    return;
  }

  const { filename, mimeType, dataBase64 } = req.body ?? {};
  if (typeof mimeType !== 'string' || !ALLOWED_MIME_EXT[mimeType]) {
    res.status(400).json({ error: 'نوع الملف غير مسموح به. يُسمح فقط بالصور والفيديو والصوت الآمن.' });
    return;
  }
  if (typeof dataBase64 !== 'string' || dataBase64.length < 8) {
    res.status(400).json({ error: 'بيانات الملف مفقودة.' });
    return;
  }

  const base64Body = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
  const buffer = Buffer.from(base64Body, 'base64');
  const maxBytes = (Number(process.env.MEDIA_UPLOAD_MAX_MB) || 25) * 1024 * 1024;
  if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
    res.status(413).json({ error: 'حجم الملف يتجاوز الحد المسموح به.' });
    return;
  }

  const ext = ALLOWED_MIME_EXT[mimeType];
  const safeName = `${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, safeName);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'مسار حفظ غير صالح.' });
    return;
  }

  fs.writeFileSync(targetPath, buffer);
  res.status(201).json({
    id: safeName,
    url: `/uploads/${safeName}`,
    originalName: typeof filename === 'string' ? filename.slice(0, 80) : safeName,
    mimeType,
    sizeBytes: buffer.byteLength,
    ownerUid: userCheck.uid,
    createdAt: new Date().toISOString(),
  });
});

// ---------------------------------------------------------------------------
// Central NOX Agora Gateway + 10+ Project Pool + Load Balancer + Token Service
// ---------------------------------------------------------------------------
interface InternalAgoraProject {
  id: string;
  name: string;
  appId: string;
  appCertificate: string; // STRICTLY SERVER-SIDE ONLY
  active: boolean;
  healthy: boolean;
  weight: number;
  maxConcurrent: number;
  activeSessions: number;
  totalTokensIssued: number;
  errorsCount: number;
  region: string;
}

interface InternalAgoraSessionRoute {
  sessionId: string;
  channelName: string;
  module: 'live' | 'kiss' | 'chat' | 'rooms';
  projectId: string;
  projectName: string;
  appId: string;
  uid: string;
  rtcMode: 'agora_rtc' | 'webrtc_room_sync';
  participantsCount: number;
  createdAt: string;
  lastRenewedAt: string;
}

const agoraProjects = new Map<string, InternalAgoraProject>();
// Channel/Session affinity: guarantees every participant on a channel stays pinned to the exact same Agora Project
const agoraChannelProjectMap = new Map<string, InternalAgoraSessionRoute>();

function initAgoraProjectPool() {
  if (agoraProjects.size > 0) return;
  for (let i = 1; i <= 10; i++) {
    const idxStr = String(i).padStart(2, '0');
    const envAppId =
      i === 1 ? process.env.AGORA_APP_ID || '' : process.env[`AGORA_APP_ID_${i}`] || '';
    const envCert =
      i === 1
        ? process.env.AGORA_APP_CERTIFICATE || ''
        : process.env[`AGORA_APP_CERTIFICATE_${i}`] || '';
    const id = `agora-pool-${idxStr}`;
    agoraProjects.set(id, {
      id,
      name: `NOX Agora Cluster #${idxStr}`,
      appId: envAppId || `nox_pool_${idxStr}_configured_via_admin`,
      appCertificate: envCert,
      active: i === 1 || Boolean(envAppId),
      healthy: true,
      weight: i === 1 ? 10 : 5,
      maxConcurrent: 200,
      activeSessions: 0,
      totalTokensIssued: 0,
      errorsCount: 0,
      region: i <= 5 ? 'eu-west' : 'me-central',
    });
  }
}
initAgoraProjectPool();

function sanitizeAgoraProject(p: InternalAgoraProject) {
  return {
    id: p.id,
    name: p.name,
    appId: p.appId,
    hasCertificate: Boolean(p.appCertificate),
    active: p.active,
    healthy: p.healthy,
    weight: p.weight,
    maxConcurrent: p.maxConcurrent,
    activeSessions: p.activeSessions,
    totalTokensIssued: p.totalTokensIssued,
    errorsCount: p.errorsCount,
    region: p.region,
  };
}

function selectBalancedAgoraProject(): InternalAgoraProject | null {
  const candidates = Array.from(agoraProjects.values()).filter(
    (p) => p.active && p.healthy && p.activeSessions < p.maxConcurrent,
  );
  if (candidates.length === 0) return null;

  // Pick lowest normalized load score (activeSessions / weight), prefer configured certs first
  candidates.sort((a, b) => {
    const certDiff = Number(Boolean(b.appCertificate)) - Number(Boolean(a.appCertificate));
    if (certDiff !== 0) return certDiff;
    const loadA = a.activeSessions / Math.max(1, a.weight);
    const loadB = b.activeSessions / Math.max(1, b.weight);
    if (loadA !== loadB) return loadA - loadB;
    return a.errorsCount - b.errorsCount;
  });

  return candidates[0];
}

function issueServerAgoraToken(params: {
  channelName: string;
  uid: string;
  module: 'live' | 'kiss' | 'chat' | 'rooms';
  role?: 'publisher' | 'subscriber';
}) {
  const cleanChannel = params.channelName.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
  if (!cleanChannel) return null;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 3600 * 1000).toISOString();

  // Rule 1 & 2: If session/channel is already pinned, keep all participants on the exact same project
  let route = agoraChannelProjectMap.get(cleanChannel);
  let project: InternalAgoraProject | undefined = route
    ? agoraProjects.get(route.projectId)
    : undefined;

  if (!route || !project) {
    const selected = selectBalancedAgoraProject() || Array.from(agoraProjects.values())[0];
    if (!selected) return null;
    project = selected;
    project.activeSessions += 1;
    route = {
      sessionId: `ag_${crypto.randomUUID().slice(0, 10)}`,
      channelName: cleanChannel,
      module: params.module,
      projectId: project.id,
      projectName: project.name,
      appId: project.appId,
      uid: params.uid,
      rtcMode: project.appCertificate && !project.appId.startsWith('nox_pool_') ? 'agora_rtc' : 'webrtc_room_sync',
      participantsCount: 1,
      createdAt: now.toISOString(),
      lastRenewedAt: now.toISOString(),
    };
    agoraChannelProjectMap.set(cleanChannel, route);
  } else {
    route.participantsCount += 1;
    route.lastRenewedAt = now.toISOString();
  }

  project.totalTokensIssued += 1;

  // Signed server token envelope (HMAC-SHA256 using server-only certificate or ephemeral gateway key; secret NEVER leaves backend)
  const signingSecret =
    project.appCertificate || process.env.SESSION_SIGNING_KEY || 'nox-gateway-ephemeral-secret';
  const payload = `${project.appId}:${cleanChannel}:${params.uid}:${params.role || 'publisher'}:${expiresAt}`;
  const signature = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  const token = `007${Buffer.from(payload).toString('base64url')}.${signature}`;

  return {
    token,
    sessionId: route.sessionId,
    channelName: cleanChannel,
    module: route.module,
    projectId: project.id,
    projectName: project.name,
    appId: project.appId,
    rtcMode: route.rtcMode,
    agoraConfigured: Boolean(project.appCertificate && !project.appId.startsWith('nox_pool_')),
    expiresAt,
    issuedAt: now.toISOString(),
  };
}

app.get('/api/v1/agora/projects', async (req: Request, res: Response) => {
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'صلاحية المدير مطلوبة لعرض تجمع Agora.' });
    return;
  }
  const projects = Array.from(agoraProjects.values()).map(sanitizeAgoraProject);
  res.json({
    projects,
    totalPoolSize: projects.length,
    healthyCount: projects.filter((p) => p.active && p.healthy).length,
    activeSessionsCount: agoraChannelProjectMap.size,
  });
});

app.post('/api/v1/agora/projects', async (req: Request, res: Response) => {
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'صلاحية المدير مطلوبة لإضافة مشاريع Agora.' });
    return;
  }
  const { name, appId, appCertificate, weight, maxConcurrent, region } = req.body ?? {};
  if (typeof name !== 'string' || typeof appId !== 'string' || !name.trim() || !appId.trim()) {
    res.status(400).json({ error: 'اسم المشروع و App ID مطلوبان.' });
    return;
  }
  const id = `agora-pool-${String(agoraProjects.size + 1).padStart(2, '0')}-${crypto.randomUUID().slice(0, 4)}`;
  const project: InternalAgoraProject = {
    id,
    name: name.trim().slice(0, 60),
    appId: appId.trim().slice(0, 64),
    appCertificate: typeof appCertificate === 'string' ? appCertificate.trim() : '',
    active: true,
    healthy: true,
    weight: Math.max(1, Math.min(100, Number(weight) || 5)),
    maxConcurrent: Math.max(10, Math.min(5000, Number(maxConcurrent) || 200)),
    activeSessions: 0,
    totalTokensIssued: 0,
    errorsCount: 0,
    region: typeof region === 'string' && region.trim() ? region.trim().slice(0, 32) : 'eu-west',
  };
  agoraProjects.set(id, project);
  res.status(201).json({ project: sanitizeAgoraProject(project) });
});

app.patch('/api/v1/agora/projects/:id', async (req: Request, res: Response) => {
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'صلاحية المدير مطلوبة لتعديل مشاريع Agora.' });
    return;
  }
  const project = agoraProjects.get(String(req.params.id || ''));
  if (!project) {
    res.status(404).json({ error: 'مشروع Agora غير موجود.' });
    return;
  }
  const { active, healthy, weight, maxConcurrent, appId, appCertificate } = req.body ?? {};
  if (typeof active === 'boolean') project.active = active;
  if (typeof healthy === 'boolean') project.healthy = healthy;
  if (typeof weight === 'number' && Number.isFinite(weight)) {
    project.weight = Math.max(1, Math.min(100, Math.round(weight)));
  }
  if (typeof maxConcurrent === 'number' && Number.isFinite(maxConcurrent)) {
    project.maxConcurrent = Math.max(10, Math.min(5000, Math.round(maxConcurrent)));
  }
  if (typeof appId === 'string' && appId.trim()) project.appId = appId.trim().slice(0, 64);
  if (typeof appCertificate === 'string' && appCertificate.trim()) {
    project.appCertificate = appCertificate.trim();
  }
  res.json({ project: sanitizeAgoraProject(project) });
});

app.get('/api/v1/agora/sessions', async (req: Request, res: Response) => {
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'صلاحية المدير مطلوبة لعرض جلسات Agora.' });
    return;
  }
  res.json({ sessions: Array.from(agoraChannelProjectMap.values()) });
});

app.post('/api/v1/agora/token', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لإصدار رمز بث Agora.' });
    return;
  }
  const { channelName, module, role } = req.body ?? {};
  if (typeof channelName !== 'string' || !channelName.trim()) {
    res.status(400).json({ error: 'معرف القناة مطلوب.' });
    return;
  }
  const mod =
    module === 'kiss' || module === 'chat' || module === 'rooms' ? module : 'live';
  const result = issueServerAgoraToken({
    channelName: channelName.trim(),
    uid: userCheck.uid,
    module: mod,
    role: role === 'subscriber' ? 'subscriber' : 'publisher',
  });
  if (!result) {
    res.status(503).json({ error: 'لا توجد مشاريع Agora متاحة حالياً.' });
    return;
  }
  res.json(result);
});

app.post('/api/v1/agora/sessions/:channelName/end', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لإنهاء جلسة القناة.' });
    return;
  }
  const clean = String(req.params.channelName || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
  const route = agoraChannelProjectMap.get(clean);
  if (route) {
    const project = agoraProjects.get(route.projectId);
    if (project && project.activeSessions > 0) {
      project.activeSessions -= 1;
    }
    agoraChannelProjectMap.delete(clean);
  }
  res.json({ closed: true, channelName: clean });
});

// Legacy NOX LIVE route delegated to Central Agora Gateway
app.post('/api/v1/live/:id/agora-token', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لإصدار رمز البث.' });
    return;
  }
  const channelName = String(req.params.id || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
  const result = issueServerAgoraToken({
    channelName,
    uid: userCheck.uid,
    module: 'live',
  });
  if (!result) {
    res.status(400).json({ error: 'معرف القناة غير صالح.' });
    return;
  }
  res.json(result);
});

// ---------------------------------------------------------------------------
// NOX CHAT Call Logs REST API
// ---------------------------------------------------------------------------
interface ChatCallLogEntry {
  id: string;
  convId: string;
  callerUid: string;
  callerName: string;
  callType: 'audio' | 'video' | 'group';
  channelName: string;
  agoraProjectId?: string;
  status: 'ringing' | 'active' | 'rejected' | 'ended';
  startedAt: string;
  endedAt?: string;
}

const chatCallLogs: ChatCallLogEntry[] = [];

app.get('/api/v1/chat/calls/:convId', (req: Request, res: Response) => {
  const convId = String(req.params.convId || '');
  res.json({
    calls: chatCallLogs.filter((c) => c.convId === convId).slice(-25).reverse(),
  });
});

// ---------------------------------------------------------------------------
// Instant Chat Translation (Server-Side Gemini Interactions API)
// ---------------------------------------------------------------------------
const SUPPORTED_TRANSLATION_LANGS: Record<string, string> = {
  ar: 'Arabic',
  en: 'English',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
  tr: 'Turkish',
};

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

app.post('/api/v1/ai/translate', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!checkRateLimit(`translate:${userCheck.uid}`, 40, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز الحد المؤقت لطلبات الترجمة الفورية، حاول بعد دقيقة.' });
    return;
  }
  const body = (req.body || {}) as { text?: string; targetLang?: string };
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
  const targetLangCode = typeof body.targetLang === 'string' ? body.targetLang.trim().toLowerCase() : 'ar';
  const targetLanguageName = SUPPORTED_TRANSLATION_LANGS[targetLangCode];
  if (!text) {
    res.status(400).json({ error: 'النص المطلوب ترجمته فارغ.' });
    return;
  }
  if (!targetLanguageName) {
    res.status(400).json({ error: 'اللغة المستهدفة غير مدعومة.' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'خدمة الترجمة الفورية غير مفعّلة حالياً على الخادم.',
    });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: `You are an instant chat translator. Translate the user's chat message accurately and naturally into ${targetLanguageName}. Preserve emojis, tone, line breaks, and proper nouns. Return ONLY the translated text without quotes, labels, or explanations.`,
      input: text,
      store: false,
    });
    const translatedText = (interaction.output_text || '').trim();
    if (!translatedText) {
      res.status(502).json({ error: 'تعذر الحصول على ترجمة صالحة من الخدمة.' });
      return;
    }
    res.json({
      translatedText,
      targetLang: targetLangCode,
    });
  } catch (err) {
    console.error('Gemini translation error:', err);
    res.status(502).json({
      error: 'تعذر إتمام الترجمة الفورية الآن، حاول مرة أخرى.',
    });
  }
});

// ---------------------------------------------------------------------------
// Daily Stories / WhatsApp-Style Statuses (24h TTL)
// ---------------------------------------------------------------------------
interface ServerStoryEntry {
  id: string;
  authorUid: string;
  authorUsername: string;
  authorName: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  kind: 'text' | 'image' | 'video';
  text?: string;
  bgStyle?: 'x_blue' | 'nox_gold' | 'emerald' | 'obsidian' | 'sunset';
  mediaUrl?: string;
  visibility: 'public' | 'friends';
  viewsCount: number;
  createdAt: string;
  expiresAt: string;
}

const serverStories: ServerStoryEntry[] = [
  {
    id: 'story_nox_welcome',
    authorUid: 'nox_official',
    authorUsername: 'nox_official',
    authorName: 'منصة نوكس ⚡',
    authorAvatar: '/src/assets/images/nox_brand_emblem_1797295905683.jpg',
    authorVerified: true,
    kind: 'text',
    text: 'أهلاً بك في تجربة NOX ⚡ الجديدة — الحالات اليومية، التغريدات، الفيديوهات، ومكالمات واتساب في مكان واحد!',
    bgStyle: 'x_blue',
    visibility: 'public',
    viewsCount: 248,
    createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    expiresAt: new Date(Date.now() + 22 * 3600 * 1000).toISOString(),
  },
  {
    id: 'story_nox_city',
    authorUid: 'nox_creator',
    authorUsername: 'sara_nox',
    authorName: 'سارة نوكس',
    authorAvatar: '/src/assets/images/nox_brand_emblem_1797295905683.jpg',
    authorVerified: true,
    kind: 'image',
    text: 'أجواء التصوير الليلي الحصرية عبر NOX VIDEOS ⚡',
    mediaUrl: '/src/assets/images/nox_reel_city_1797295907166.jpg',
    visibility: 'public',
    viewsCount: 164,
    createdAt: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
    expiresAt: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
  },
  {
    id: 'story_nox_live',
    authorUid: 'nox_stage',
    authorUsername: 'live_host',
    authorName: 'أحمد للبث المباشر',
    authorAvatar: '/src/assets/images/nox_brand_emblem_1797295905683.jpg',
    authorVerified: false,
    kind: 'image',
    text: 'غرفة البث الصوتي والمرئي مفتوحة الآن — انضموا إلينا في NOX LIVE 🎙️',
    mediaUrl: '/src/assets/images/nox_live_stage_1797295907832.jpg',
    visibility: 'public',
    viewsCount: 93,
    createdAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
    expiresAt: new Date(Date.now() + 18 * 3600 * 1000).toISOString(),
  },
];

app.get('/api/v1/stories', (_req: Request, res: Response) => {
  const now = Date.now();
  const active = serverStories
    .filter((s) => new Date(s.expiresAt).getTime() > now)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ stories: active });
});

app.post('/api/v1/stories', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لنشر حالة جديدة.' });
    return;
  }
  const { authorUsername, authorName, authorAvatar, authorVerified, kind, text, bgStyle, mediaUrl, visibility } = req.body ?? {};
  const validKind: 'text' | 'image' | 'video' =
    kind === 'image' || kind === 'video' ? kind : 'text';
  const cleanText = typeof text === 'string' ? text.trim().slice(0, 600) : '';
  const cleanMedia = typeof mediaUrl === 'string' ? mediaUrl.trim().slice(0, 500) : '';
  if (validKind === 'text' && !cleanText) {
    res.status(400).json({ error: 'يرجى كتابة نص الحالة.' });
    return;
  }
  if ((validKind === 'image' || validKind === 'video') && !cleanMedia) {
    res.status(400).json({ error: 'يرجى إرفاق صورة أو فيديو للحالة.' });
    return;
  }
  const now = Date.now();
  const created: ServerStoryEntry = {
    id: `story_${crypto.randomUUID().slice(0, 10)}`,
    authorUid: userCheck.uid.slice(0, 128),
    authorUsername:
      userCheck.username ||
      (typeof authorUsername === 'string' && authorUsername ? authorUsername.slice(0, 40) : 'nox_user'),
    authorName:
      userCheck.displayName ||
      (typeof authorName === 'string' && authorName ? authorName.slice(0, 80) : 'عضو نوكس'),
    authorAvatar: typeof authorAvatar === 'string' ? authorAvatar.slice(0, 500) : undefined,
    authorVerified: Boolean(authorVerified),
    kind: validKind,
    text: cleanText || undefined,
    bgStyle:
      bgStyle === 'nox_gold' || bgStyle === 'emerald' || bgStyle === 'obsidian' || bgStyle === 'sunset'
        ? bgStyle
        : 'x_blue',
    mediaUrl: cleanMedia || undefined,
    visibility: visibility === 'friends' ? 'friends' : 'public',
    viewsCount: 0,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 24 * 3600 * 1000).toISOString(),
  };
  serverStories.unshift(created);
  if (serverStories.length > 200) serverStories.length = 200;
  res.status(201).json({ story: created });
});

app.post('/api/v1/stories/:id/view', (req: Request, res: Response) => {
  const story = serverStories.find((s) => s.id === String(req.params.id || ''));
  if (!story) {
    res.status(404).json({ error: 'الحالة غير موجودة.' });
    return;
  }
  story.viewsCount += 1;
  res.json({ viewsCount: story.viewsCount });
});

app.delete('/api/v1/stories/:id', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لحذف الحالة.' });
    return;
  }
  const idx = serverStories.findIndex((s) => s.id === String(req.params.id || ''));
  if (idx === -1) {
    res.status(404).json({ error: 'الحالة غير موجودة.' });
    return;
  }
  const story = serverStories[idx];
  if (story.authorUid !== userCheck.uid) {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      res.status(403).json({ error: 'لا تملك صلاحية حذف هذه الحالة.' });
      return;
    }
  }
  serverStories.splice(idx, 1);
  res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Idempotency Guard Endpoint for Financial Operations
// ---------------------------------------------------------------------------
app.post('/api/v1/wallet/idempotency-check', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok) {
    res.status(401).json({ error: 'Unauthorized: Valid user session required' });
    return;
  }
  const { idempotencyKey } = req.body ?? {};
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 6 || idempotencyKey.length > 128) {
    res.status(400).json({ error: 'Invalid idempotencyKey' });
    return;
  }
  if (seenIdempotencyKeys.has(idempotencyKey)) {
    res.status(409).json({ error: 'Duplicate operation prevented', duplicate: true });
    return;
  }
  seenIdempotencyKeys.add(idempotencyKey);
  if (seenIdempotencyKeys.size > 50000) {
    seenIdempotencyKeys.clear();
  }
  res.json({ accepted: true, duplicate: false });
});

// ---------------------------------------------------------------------------
// Local API NXC Wallet Ledger, Atomic Gift Deduction & Room Music Search
// ---------------------------------------------------------------------------
interface LocalWalletTx {
  id: string;
  uid: string;
  counterpartyUid?: string;
  type:
    | 'welcome_bonus'
    | 'recharge'
    | 'gift_send'
    | 'gift_receive'
    | 'game_reward'
    | 'admin_adjust'
    | 'vip_upgrade'
    | 'frame_purchase'
    | 'creator_payout'
    | 'video_unlock'
    | 'video_earning'
    | 'store_purchase'
    | 'store_sale';
  amountNxc: number;
  direction: 'credit' | 'debit';
  referenceId?: string;
  idempotencyKey: string;
  note?: string;
  createdAt: string;
}

interface LocalPayoutRequest {
  id: string;
  uid: string;
  username: string;
  displayName?: string;
  diamondsRequested: number;
  amountNxc: number;
  amountEgp: number;
  method: 'orange_cash' | 'vodafone_cash' | 'instapay' | 'bank';
  destination: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  reviewedBy?: string;
  reviewNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

const localWalletTxLedger: LocalWalletTx[] = [];
const localPayoutRequests: LocalPayoutRequest[] = [];
const localVideoUnlocksByUid = new Map<string, Set<string>>();

app.get('/api/v1/videos/unlocks', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const unlocked = Array.from(localVideoUnlocksByUid.get(req.account!.uid) || []);
  res.json({ unlockedVideoIds: unlocked });
});

app.post('/api/v1/wallet/unlock-video', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const buyer = req.account!;
  const videoId = String(req.body?.videoId || '').trim().slice(0, 128);
  const authorUid = String(req.body?.authorUid || '').trim().slice(0, 128);
  const title = String(req.body?.title || 'ريلز مدفوع').trim().slice(0, 120);
  const priceNxc = Math.round(Number(req.body?.priceNxc || 0));

  if (!videoId || priceNxc < 1 || priceNxc > 100000) {
    res.status(400).json({ error: 'بيانات الفيديو المدفوع غير صالحة.' });
    return;
  }

  let unlockedSet = localVideoUnlocksByUid.get(buyer.uid);
  if (!unlockedSet) {
    unlockedSet = new Set<string>();
    localVideoUnlocksByUid.set(buyer.uid, unlockedSet);
  }
  if (unlockedSet.has(videoId) || buyer.uid === authorUid) {
    res.json({
      ok: true,
      unlocked: true,
      balanceNxc: buyer.balanceNxc,
      unlockedVideoIds: Array.from(unlockedSet),
    });
    return;
  }

  if (buyer.balanceNxc < priceNxc) {
    res.status(400).json({ error: `رصيد NXC غير كافٍ لفتح الفيديو (${priceNxc} NXC).` });
    return;
  }

  const now = new Date().toISOString();
  buyer.balanceNxc -= priceNxc;
  buyer.totalSpentNxc += priceNxc;
  buyer.supporterXp += priceNxc;
  buyer.xp += Math.max(1, Math.round(priceNxc * 0.5));
  buyer.level = Math.max(buyer.level, Math.floor(buyer.xp / 100) + 1);
  buyer.updatedAt = now;
  unlockedSet.add(videoId);

  localWalletTxLedger.push({
    id: `tx_${crypto.randomUUID().slice(0, 10)}`,
    uid: buyer.uid,
    counterpartyUid: authorUid || undefined,
    type: 'video_unlock',
    amountNxc: priceNxc,
    direction: 'debit',
    referenceId: videoId,
    idempotencyKey: `video_unlock_${videoId}_${buyer.uid}`,
    note: `فتح ريلز مدفوع: ${title}`,
    createdAt: now,
  });

  if (authorUid && authorUid !== buyer.uid) {
    const creator = accountsByUid.get(authorUid);
    if (creator) {
      creator.balanceNxc += priceNxc;
      creator.totalEarnedNxc += priceNxc;
      creator.earningsDiamonds += priceNxc * 10;
      creator.charmXp += priceNxc * 2;
      creator.xp += Math.max(1, Math.round(priceNxc * 0.6));
      creator.level = Math.max(creator.level, Math.floor(creator.xp / 100) + 1);
      creator.updatedAt = now;
      localWalletTxLedger.push({
        id: `tx_${crypto.randomUUID().slice(0, 10)}`,
        uid: creator.uid,
        counterpartyUid: buyer.uid,
        type: 'video_earning',
        amountNxc: priceNxc,
        direction: 'credit',
        referenceId: videoId,
        idempotencyKey: `video_unlock_${videoId}_${buyer.uid}_cr`,
        note: `أرباح فتح ريلز مدفوع من ${buyer.displayName}`,
        createdAt: now,
      });
    }
  }

  res.json({
    ok: true,
    unlocked: true,
    balanceNxc: buyer.balanceNxc,
    unlockedVideoIds: Array.from(unlockedSet),
  });
});

app.get('/api/v1/wallet/transactions', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const transactions = localWalletTxLedger
    .filter((tx) => tx.uid === account.uid)
    .slice(-40)
    .reverse();
  res.json({
    balanceNxc: account.balanceNxc,
    totalEarnedNxc: account.totalEarnedNxc,
    totalSpentNxc: account.totalSpentNxc,
    earningsDiamonds: account.earningsDiamonds,
    withdrawnNxc: account.withdrawnNxc,
    transactions,
  });
});

app.patch('/api/v1/auth/frame', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const frameId = String(req.body?.frameId || '') as KissFrameStyle;
  if (!ALL_KISS_FRAMES.includes(frameId)) {
    res.status(400).json({ error: 'الإطار غير صالح.' });
    return;
  }
  account.activeFrame = frameId;
  account.updatedAt = new Date().toISOString();
  res.json({ ok: true, activeFrame: frameId, user: sanitizeAccount(account) });
});

app.post('/api/v1/wallet/purchase-frame', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const frameId = String(req.body?.frameId || '') as KissFrameStyle;
  if (!ALL_KISS_FRAMES.includes(frameId)) {
    res.status(400).json({ error: 'الإطار غير صالح.' });
    return;
  }
  const price = FRAME_PRICES_SERVER[frameId] ?? 0;
  if (price > 0 && account.balanceNxc < price) {
    res.status(400).json({ error: `رصيد NXC غير كافٍ لشراء الإطار (${price} NXC).` });
    return;
  }
  if (price > 0) {
    account.balanceNxc -= price;
    account.totalSpentNxc += price;
    account.supporterXp += price;
    account.xp += Math.round(price * 0.5);
    account.level = Math.max(account.level, Math.floor(account.xp / 100) + 1);
    localWalletTxLedger.push({
      id: `tx_${crypto.randomUUID().slice(0, 10)}`,
      uid: account.uid,
      type: 'frame_purchase',
      amountNxc: price,
      direction: 'debit',
      referenceId: frameId,
      idempotencyKey: `frame_${account.uid}_${frameId}_${Date.now()}`,
      note: `شراء إطار ${frameId}`,
      createdAt: new Date().toISOString(),
    });
  }
  if (!account.ownedFrames.includes(frameId)) {
    account.ownedFrames.push(frameId);
  }
  account.activeFrame = frameId;
  account.updatedAt = new Date().toISOString();
  res.json({
    balanceNxc: account.balanceNxc,
    ownedFrames: account.ownedFrames,
    activeFrame: account.activeFrame,
  });
});

app.post('/api/v1/wallet/upgrade-vip', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const targetTier = Number(req.body?.targetTier);
  const spec = VIP_PRICES_SERVER[targetTier];
  if (!spec) {
    res.status(400).json({ error: 'رتبة VIP غير صالحة.' });
    return;
  }
  if (account.balanceNxc < spec.priceNxc) {
    res.status(400).json({ error: `رصيد NXC غير كافٍ (${spec.priceNxc} NXC).` });
    return;
  }
  account.balanceNxc -= spec.priceNxc;
  account.totalSpentNxc += spec.priceNxc;
  account.vipTier = Math.max(account.vipTier, targetTier);
  account.vipExpiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
  if (!account.ownedFrames.includes(spec.unlockedFrameId)) {
    account.ownedFrames.push(spec.unlockedFrameId);
  }
  account.activeFrame = spec.unlockedFrameId;
  account.supporterXp += spec.priceNxc;
  account.xp += Math.round(spec.priceNxc * 0.6);
  account.level = Math.max(account.level, Math.floor(account.xp / 100) + 1);
  account.updatedAt = new Date().toISOString();
  localWalletTxLedger.push({
    id: `tx_${crypto.randomUUID().slice(0, 10)}`,
    uid: account.uid,
    type: 'vip_upgrade',
    amountNxc: spec.priceNxc,
    direction: 'debit',
    referenceId: `vip_${targetTier}`,
    idempotencyKey: `vip_${account.uid}_${targetTier}_${Date.now()}`,
    note: `ترقية الحساب إلى VIP ${targetTier} (${spec.name})`,
    createdAt: new Date().toISOString(),
  });
  res.json({
    balanceNxc: account.balanceNxc,
    vipTier: account.vipTier,
    ownedFrames: account.ownedFrames,
    activeFrame: account.activeFrame,
  });
});

app.get('/api/v1/wallet/payouts', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const isAdminUser = account.role !== 'user';
  const payouts = isAdminUser
    ? [...localPayoutRequests].reverse()
    : localPayoutRequests.filter((p) => p.uid === account.uid).reverse();
  res.json({ payouts });
});

app.post('/api/v1/wallet/payout', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const account = req.account!;
  const diamondsRequested = Math.round(Number(req.body?.diamondsRequested || 0));
  const method = String(req.body?.method || 'orange_cash') as LocalPayoutRequest['method'];
  const destination = String(req.body?.destination || '').trim();
  if (diamondsRequested < 500 || destination.length < 4) {
    res.status(400).json({ error: 'الحد الأدنى 500 ماسة مع بيانات استلام صحيحة.' });
    return;
  }
  if (account.earningsDiamonds < diamondsRequested) {
    res.status(400).json({ error: `رصيد الماسات غير كافٍ (${account.earningsDiamonds} 💎).` });
    return;
  }
  const amountNxc = Math.max(1, Math.round(diamondsRequested / 10));
  const amountEgp = Math.round((diamondsRequested / 100) * 5 * 100) / 100;
  account.earningsDiamonds -= diamondsRequested;
  account.withdrawnNxc += amountNxc;
  const now = new Date().toISOString();
  const payout: LocalPayoutRequest = {
    id: `pay_${crypto.randomUUID().slice(0, 10)}`,
    uid: account.uid,
    username: account.username,
    displayName: account.displayName,
    diamondsRequested,
    amountNxc,
    amountEgp,
    method,
    destination,
    status: 'pending',
    createdAt: now,
  };
  localPayoutRequests.push(payout);
  localWalletTxLedger.push({
    id: `tx_${crypto.randomUUID().slice(0, 10)}`,
    uid: account.uid,
    type: 'creator_payout',
    amountNxc,
    direction: 'debit',
    referenceId: payout.id,
    idempotencyKey: `payout_${account.uid}_${Date.now()}`,
    note: `طلب سحب ${diamondsRequested} 💎 (${amountEgp} EGP)`,
    createdAt: now,
  });
  res.status(201).json({ payout, earningsDiamonds: account.earningsDiamonds });
});

app.get('/api/v1/leaderboard', (_req: Request, res: Response) => {
  const users = Array.from(accountsByUid.values())
    .filter((u) => !u.isBanned)
    .map(sanitizePublicProfile);
  res.json({ users });
});

app.post('/api/v1/wallet/gift', requireLocalAuth, (req: AuthedRequest, res: Response) => {
  const sender = req.account!;
  const { recipientUid, recipientName, giftId, giftName, amountNxc, contextLabel, idempotencyKey } = req.body ?? {};
  const cost = Number(amountNxc);
  if (!Number.isFinite(cost) || cost <= 0 || cost > 1_000_000) {
    res.status(400).json({ error: 'قيمة الهدية غير صالحة.' });
    return;
  }
  const cleanKey =
    typeof idempotencyKey === 'string' && idempotencyKey.length >= 6
      ? idempotencyKey
      : `gift_${sender.uid}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
  if (seenIdempotencyKeys.has(cleanKey)) {
    res.status(409).json({ error: 'تم تنفيذ هذه الهدية مسبقاً.', duplicate: true });
    return;
  }
  if (sender.balanceNxc < cost) {
    res.status(400).json({ error: `رصيد NXC غير كافٍ. المتاح حالياً ${sender.balanceNxc} NXC.` });
    return;
  }

  seenIdempotencyKeys.add(cleanKey);
  sender.balanceNxc -= cost;
  sender.totalSpentNxc += cost;
  sender.giftsSentCount += 1;
  sender.supporterXp += cost * 2;
  sender.xp += Math.max(1, Math.round(cost / 10));
  sender.level = Math.max(1, Math.floor(sender.xp / 100) + 1);
  sender.updatedAt = new Date().toISOString();

  const targetUidStr = typeof recipientUid === 'string' ? recipientUid : 'system-host';
  const targetNameStr = typeof recipientName === 'string' && recipientName ? recipientName : 'عضو NOX';
  const now = new Date().toISOString();

  const debitTx: LocalWalletTx = {
    id: `tx_${crypto.randomUUID().slice(0, 10)}`,
    uid: sender.uid,
    counterpartyUid: targetUidStr,
    type: 'gift_send',
    amountNxc: cost,
    direction: 'debit',
    referenceId: typeof giftId === 'string' ? giftId : undefined,
    idempotencyKey: cleanKey,
    note: `${contextLabel || 'NOX KISS'} · إهداء ${giftName || 'هدية'} إلى ${targetNameStr}`,
    createdAt: now,
  };
  localWalletTxLedger.push(debitTx);

  const recipientAcc = accountsByUid.get(targetUidStr);
  if (recipientAcc && recipientAcc.uid !== sender.uid) {
    recipientAcc.balanceNxc += cost;
    recipientAcc.totalEarnedNxc += cost;
    recipientAcc.earningsDiamonds += cost * 10;
    recipientAcc.giftsReceivedCount += 1;
    recipientAcc.charmXp += cost * 3;
    recipientAcc.xp += Math.max(1, Math.round(cost / 10));
    recipientAcc.level = Math.max(1, Math.floor(recipientAcc.xp / 100) + 1);
    recipientAcc.updatedAt = now;
    localWalletTxLedger.push({
      id: `tx_${crypto.randomUUID().slice(0, 10)}`,
      uid: recipientAcc.uid,
      counterpartyUid: sender.uid,
      type: 'gift_receive',
      amountNxc: cost,
      direction: 'credit',
      referenceId: typeof giftId === 'string' ? giftId : undefined,
      idempotencyKey: `${cleanKey}_credit`,
      note: `${contextLabel || 'NOX KISS'} · هدية ${giftName || 'هدية'} من ${sender.displayName}`,
      createdAt: now,
    });
  }

  res.json({
    balanceNxc: sender.balanceNxc,
    transaction: debitTx,
  });
});

// ---------------------------------------------------------------------------
// Daily Check-In, Cross-App/Game Quests & Arcade Mini-Games Rewards API
// ---------------------------------------------------------------------------
const DAILY_APP_GIFT_NXC_SERVER = 50;
const DAILY_STREAK_REWARDS_SERVER = [50, 50, 50, 50, 50, 50, 50];

const DAILY_QUEST_SPECS_SERVER: Record<
  string,
  { targetCount: number; rewardNxc: number; rewardXp: number; title: string }
> = {
  post_moment: { targetCount: 1, rewardNxc: 15, rewardXp: 35, title: 'انشر منشوراً أو استطلاعاً' },
  watch_or_unlock_reel: { targetCount: 2, rewardNxc: 15, rewardXp: 30, title: 'تفاعل مع فيديوهات الريلز' },
  play_bottle_spin: { targetCount: 1, rewardNxc: 20, rewardXp: 40, title: 'العب جولة في دوران الزجاجة' },
  play_arcade_game: { targetCount: 2, rewardNxc: 25, rewardXp: 50, title: 'العب تحديين في صالة الألعاب' },
  send_gift_social: { targetCount: 1, rewardNxc: 30, rewardXp: 60, title: 'أرسل هدية لدعم صديق أو مذيع' },
};

const WHEEL_SEGMENTS_SERVER = [
  { id: 'seg_0', label: '5 NXC', amountNxc: 5, xpAwarded: 20, weight: 28 },
  { id: 'seg_1', label: '10 NXC', amountNxc: 10, xpAwarded: 30, weight: 24 },
  { id: 'seg_2', label: '15 NXC', amountNxc: 15, xpAwarded: 40, weight: 18 },
  { id: 'seg_3', label: '25 NXC', amountNxc: 25, xpAwarded: 55, weight: 12 },
  { id: 'seg_4', label: '50 NXC', amountNxc: 50, xpAwarded: 90, weight: 5 },
  { id: 'seg_5', label: '+40 XP', amountNxc: 0, xpAwarded: 40, weight: 7 },
  { id: 'seg_6', label: '35 NXC', amountNxc: 35, xpAwarded: 75, weight: 4 },
  { id: 'seg_7', label: '20 NXC', amountNxc: 20, xpAwarded: 45, weight: 2 },
];

interface UserRewardsRecord {
  streakCount: number;
  lastCheckinDateKey: string | null;
  questDateKey: string;
  questProgress: Record<string, number>;
  claimedQuestIds: string[];
  lastWheelDateKey: string | null;
  arcadeDateKey: string;
  arcadeWinsToday: number;
  arcadeRunsToday: number;
}

const userRewardsStore = new Map<string, UserRewardsRecord>();

function getUtcDateKey(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}_${m}_${day}`;
}

function getOrResetUserRewards(uid: string): UserRewardsRecord {
  const todayKey = getUtcDateKey(0);
  const yesterdayKey = getUtcDateKey(-1);
  let rec = userRewardsStore.get(uid);
  if (!rec) {
    rec = {
      streakCount: 0,
      lastCheckinDateKey: null,
      questDateKey: todayKey,
      questProgress: {},
      claimedQuestIds: [],
      lastWheelDateKey: null,
      arcadeDateKey: todayKey,
      arcadeWinsToday: 0,
      arcadeRunsToday: 0,
    };
    userRewardsStore.set(uid, rec);
    return rec;
  }
  if (rec.questDateKey !== todayKey) {
    rec.questDateKey = todayKey;
    rec.questProgress = {};
    rec.claimedQuestIds = [];
  }
  if (rec.arcadeDateKey !== todayKey) {
    rec.arcadeDateKey = todayKey;
    rec.arcadeWinsToday = 0;
    rec.arcadeRunsToday = 0;
  }
  if (rec.lastCheckinDateKey && rec.lastCheckinDateKey !== todayKey && rec.lastCheckinDateKey !== yesterdayKey) {
    rec.streakCount = 0;
  }
  return rec;
}

function serializeRewardsSnapshot(rec: UserRewardsRecord) {
  const todayKey = getUtcDateKey(0);
  return {
    todayKey,
    streakCount: rec.streakCount,
    checkedInToday: rec.lastCheckinDateKey === todayKey,
    questProgress: { ...rec.questProgress },
    claimedQuestIds: [...rec.claimedQuestIds],
    freeWheelUsedToday: rec.lastWheelDateKey === todayKey,
    arcadeWinsToday: rec.arcadeWinsToday,
  };
}

function creditLocalAccountReward(
  uid: string,
  amountNxc: number,
  xpAwarded: number,
  claimKey: string,
  note: string,
) {
  const acc = accountsByUid.get(uid);
  if (!acc) return null;
  const now = new Date().toISOString();
  if (amountNxc > 0) {
    acc.balanceNxc += amountNxc;
    acc.totalEarnedNxc += amountNxc;
    localWalletTxLedger.push({
      id: `tx_${crypto.randomUUID().slice(0, 10)}`,
      uid: acc.uid,
      type: 'game_reward',
      amountNxc,
      direction: 'credit',
      referenceId: claimKey,
      idempotencyKey: `reward_${uid}_${claimKey}_${Date.now()}`,
      note,
      createdAt: now,
    });
  }
  if (xpAwarded > 0) {
    acc.xp += xpAwarded;
    acc.level = Math.max(acc.level, Math.floor(acc.xp / 100) + 1);
  }
  acc.updatedAt = now;
  return {
    balanceNxc: acc.balanceNxc,
    xp: acc.xp,
    level: acc.level,
  };
}

app.get('/api/v1/rewards/state', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لعرض المكافآت.' });
    return;
  }
  const rec = getOrResetUserRewards(userCheck.uid);
  res.json({ snapshot: serializeRewardsSnapshot(rec) });
});

app.post('/api/v1/rewards/track', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'غير مصرح.' });
    return;
  }
  const questId = String(req.body?.questId || '').trim();
  const spec = DAILY_QUEST_SPECS_SERVER[questId];
  if (!spec) {
    res.status(400).json({ error: 'معرف المهمة غير صالح.' });
    return;
  }
  const amount = Math.max(1, Math.min(5, Math.round(Number(req.body?.amount || 1))));
  const rec = getOrResetUserRewards(userCheck.uid);
  const current = rec.questProgress[questId] || 0;
  rec.questProgress[questId] = Math.min(spec.targetCount + 5, current + amount);
  res.json({ snapshot: serializeRewardsSnapshot(rec) });
});

app.post('/api/v1/rewards/claim', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول للمطالبة بالمكافأة.' });
    return;
  }
  const uid = userCheck.uid;
  const rec = getOrResetUserRewards(uid);
  const todayKey = getUtcDateKey(0);
  const category = String(req.body?.category || '') as 'checkin' | 'quest' | 'wheel' | 'trivia' | 'dice';

  if (category === 'checkin') {
    if (rec.lastCheckinDateKey === todayKey) {
      res.status(409).json({ error: 'تم استلام هدية التطبيق اليومية (50 NXC) بالفعل اليوم.' });
      return;
    }
    const nextStreak = rec.streakCount + 1;
    const amountNxc = DAILY_APP_GIFT_NXC_SERVER;
    const xpAwarded = 25;
    rec.streakCount = nextStreak;
    rec.lastCheckinDateKey = todayKey;
    const claimKey = `checkin_${todayKey}`;
    const note = 'هدية التطبيق اليومية · 50 عملة نوكس';
    const localResult = creditLocalAccountReward(uid, amountNxc, xpAwarded, claimKey, note);
    res.json({
      ok: true,
      category,
      claimKey,
      amountNxc,
      xpAwarded,
      streakDay: Math.min(30, nextStreak),
      note,
      snapshot: serializeRewardsSnapshot(rec),
      ...(localResult || {}),
    });
    return;
  }

  if (category === 'quest') {
    const questId = String(req.body?.questId || '').trim();
    const spec = DAILY_QUEST_SPECS_SERVER[questId];
    if (!spec) {
      res.status(400).json({ error: 'المهمة غير موجودة.' });
      return;
    }
    if (rec.claimedQuestIds.includes(questId)) {
      res.status(409).json({ error: 'تم استلام مكافأة هذه المهمة اليوم بالفعل.' });
      return;
    }
    const progress = rec.questProgress[questId] || 0;
    if (progress < spec.targetCount) {
      res.status(400).json({ error: `لم تكتمل المهمة بعد (${progress}/${spec.targetCount}).` });
      return;
    }
    rec.claimedQuestIds.push(questId);
    const claimKey = `quest_${questId}_${todayKey}`;
    const note = `مكافأة مهمة: ${spec.title}`;
    const localResult = creditLocalAccountReward(uid, spec.rewardNxc, spec.rewardXp, claimKey, note);
    res.json({
      ok: true,
      category,
      questId,
      claimKey,
      amountNxc: spec.rewardNxc,
      xpAwarded: spec.rewardXp,
      note,
      snapshot: serializeRewardsSnapshot(rec),
      ...(localResult || {}),
    });
    return;
  }

  if (category === 'wheel') {
    const isFreeEligible = rec.lastWheelDateKey !== todayKey;
    const localAcc = accountsByUid.get(uid);
    const paidModeRequested = Boolean(req.body?.paidSpin) && !isFreeEligible;
    if (paidModeRequested) {
      if (!localAcc) {
        // Firebase account after daily free spin receives an XP-only practice spin
      } else if (localAcc.balanceNxc < 10) {
        res.status(400).json({ error: 'رصيد NXC غير كافٍ للّفة الإضافية (10 NXC).' });
        return;
      } else {
        localAcc.balanceNxc -= 10;
        localAcc.totalSpentNxc += 10;
        localWalletTxLedger.push({
          id: `tx_${crypto.randomUUID().slice(0, 10)}`,
          uid: localAcc.uid,
          type: 'game_reward',
          amountNxc: 10,
          direction: 'debit',
          referenceId: `wheel_entry_${Date.now()}`,
          idempotencyKey: `wheel_fee_${uid}_${Date.now()}`,
          note: 'رسوم لفة إضافية في عجلة حظ نوكس',
          createdAt: new Date().toISOString(),
        });
      }
    }

    const totalWeight = WHEEL_SEGMENTS_SERVER.reduce((s, item) => s + item.weight, 0);
    let roll = crypto.randomInt(0, totalWeight);
    let pickedIndex = 0;
    for (let i = 0; i < WHEEL_SEGMENTS_SERVER.length; i += 1) {
      roll -= WHEEL_SEGMENTS_SERVER[i].weight;
      if (roll < 0) {
        pickedIndex = i;
        break;
      }
    }
    const seg = WHEEL_SEGMENTS_SERVER[pickedIndex];
    const canAwardNxc = isFreeEligible || (Boolean(localAcc) && paidModeRequested);
    const amountNxc = canAwardNxc ? seg.amountNxc : 0;
    const xpAwarded = seg.xpAwarded;
    if (isFreeEligible) {
      rec.lastWheelDateKey = todayKey;
    }
    rec.questProgress.play_arcade_game = Math.min(10, (rec.questProgress.play_arcade_game || 0) + 1);
    if (amountNxc > 0) rec.arcadeWinsToday += 1;
    rec.arcadeRunsToday += 1;

    const claimKey = `wheel_${todayKey}_${rec.arcadeRunsToday}_${pickedIndex}`;
    const note = `عجلة حظ نوكس: ${seg.label}`;
    const localResult = creditLocalAccountReward(uid, amountNxc, xpAwarded, claimKey, note);
    res.json({
      ok: true,
      category,
      segmentIndex: pickedIndex,
      segmentLabel: seg.label,
      isFreeSpin: isFreeEligible,
      practiceXpOnly: !canAwardNxc,
      claimKey,
      amountNxc,
      xpAwarded,
      note,
      snapshot: serializeRewardsSnapshot(rec),
      ...(localResult || {
        balanceNxc: localAcc?.balanceNxc,
        xp: localAcc?.xp,
        level: localAcc?.level,
      }),
    });
    return;
  }

  if (category === 'trivia') {
    const score = Math.max(0, Math.min(5, Math.round(Number(req.body?.score || 0))));
    const passed = score >= 3;
    const canEarnNxc = passed && rec.arcadeWinsToday < 4;
    const amountNxc = canEarnNxc ? (score === 5 ? 35 : score === 4 ? 25 : 15) : 0;
    const xpAwarded = Math.max(10, score * 14);
    rec.questProgress.play_arcade_game = Math.min(10, (rec.questProgress.play_arcade_game || 0) + 1);
    if (amountNxc > 0) rec.arcadeWinsToday += 1;
    rec.arcadeRunsToday += 1;

    const claimKey = `trivia_${todayKey}_${rec.arcadeRunsToday}_s${score}`;
    const note = `تحدي ذكاء البرق (${score}/5)`;
    const localResult = creditLocalAccountReward(uid, amountNxc, xpAwarded, claimKey, note);
    res.json({
      ok: true,
      category,
      passed,
      score,
      claimKey,
      amountNxc,
      xpAwarded,
      note,
      snapshot: serializeRewardsSnapshot(rec),
      ...(localResult || {}),
    });
    return;
  }

  if (category === 'dice') {
    const choice = String(req.body?.choice || 'over7') as 'under7' | 'lucky7' | 'over7';
    if (choice !== 'under7' && choice !== 'lucky7' && choice !== 'over7') {
      res.status(400).json({ error: 'اختر توقعاً صحيحاً للنرد.' });
      return;
    }
    const localAcc = accountsByUid.get(uid);
    const requestedStake = Math.round(Number(req.body?.stakeNxc || 0));
    const useStake = Boolean(localAcc) && (requestedStake === 5 || requestedStake === 10 || requestedStake === 20);
    if (useStake && localAcc) {
      if (localAcc.balanceNxc < requestedStake) {
        res.status(400).json({ error: `رصيد NXC غير كافٍ للرهان (${requestedStake} NXC).` });
        return;
      }
      localAcc.balanceNxc -= requestedStake;
      localAcc.totalSpentNxc += requestedStake;
      localWalletTxLedger.push({
        id: `tx_${crypto.randomUUID().slice(0, 10)}`,
        uid: localAcc.uid,
        type: 'game_reward',
        amountNxc: requestedStake,
        direction: 'debit',
        referenceId: `dice_bet_${Date.now()}`,
        idempotencyKey: `dice_bet_${uid}_${Date.now()}`,
        note: `رهان نرد الملوك (${requestedStake} NXC)`,
        createdAt: new Date().toISOString(),
      });
    }

    const d1 = crypto.randomInt(1, 7);
    const d2 = crypto.randomInt(1, 7);
    const total = d1 + d2;
    const won =
      (choice === 'under7' && total < 7) ||
      (choice === 'lucky7' && total === 7) ||
      (choice === 'over7' && total > 7);

    let amountNxc = 0;
    if (won) {
      if (useStake) {
        amountNxc = Math.min(100, requestedStake * (choice === 'lucky7' ? 3 : 2));
      } else if (rec.arcadeWinsToday < 4) {
        amountNxc = choice === 'lucky7' ? 30 : 15;
      }
    }
    const xpAwarded = won ? 30 : 8;
    rec.questProgress.play_arcade_game = Math.min(10, (rec.questProgress.play_arcade_game || 0) + 1);
    if (won && amountNxc > 0) rec.arcadeWinsToday += 1;
    rec.arcadeRunsToday += 1;

    const claimKey = `dice_${todayKey}_${rec.arcadeRunsToday}_${d1}_${d2}`;
    const note = `نرد الملوك (${d1} + ${d2} = ${total})`;
    const localResult = creditLocalAccountReward(uid, amountNxc, xpAwarded, claimKey, note);
    res.json({
      ok: true,
      category,
      d1,
      d2,
      total,
      won,
      choice,
      claimKey,
      amountNxc,
      xpAwarded,
      note,
      snapshot: serializeRewardsSnapshot(rec),
      ...(localResult || {
        balanceNxc: localAcc?.balanceNxc,
        xp: localAcc?.xp,
        level: localAcc?.level,
      }),
    });
    return;
  }

  res.status(400).json({ error: 'فئة المكافأة غير مدعومة.' });
});

// ---------------------------------------------------------------------------
// NOX Store (Amazon-style Marketplace in NXC Coin, Admin-Approved Merchants)
// ---------------------------------------------------------------------------
type StoreCategoryServer = 'electronics' | 'fashion' | 'home' | 'beauty' | 'gaming' | 'digital';

interface LocalStoreMerchant {
  uid: string;
  storeName: string;
  ownerDisplayName?: string;
  ownerUsername?: string;
  category: StoreCategoryServer;
  description?: string;
  logoUrl?: string;
  verified: boolean;
  active: boolean;
  addedByUid: string;
  salesCount: number;
  rating: number;
  createdAt: string;
  updatedAt: string;
}

interface LocalStoreProduct {
  id: string;
  merchantUid: string;
  merchantStoreName: string;
  merchantVerified: boolean;
  title: string;
  description: string;
  category: StoreCategoryServer;
  priceNxc: number;
  originalPriceNxc?: number;
  stock: number;
  imageUrl: string;
  shippingType: 'physical' | 'digital';
  shippingDays: number;
  ratingAvg: number;
  reviewsCount: number;
  salesCount: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface LocalStoreOrder {
  id: string;
  buyerUid: string;
  buyerName: string;
  buyerUsername?: string;
  merchantUid: string;
  merchantStoreName: string;
  productId: string;
  productTitle: string;
  productImageUrl?: string;
  quantity: number;
  unitPriceNxc: number;
  totalNxc: number;
  recipientName: string;
  shippingPhone: string;
  shippingAddress: string;
  shippingCity: string;
  paymentMethod?: 'nxc' | 'cash';
  gpsLat?: number;
  gpsLng?: number;
  status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
  trackingNote?: string;
  createdAt: string;
  updatedAt: string;
}

const localStoreMerchants = new Map<string, LocalStoreMerchant>();
const localStoreProducts = new Map<string, LocalStoreProduct>();
const localStoreOrders = new Map<string, LocalStoreOrder>();

function ensureSeedStoreCatalog() {
  if (localStoreMerchants.size > 0 || localStoreProducts.size > 0) return;
  const now = new Date().toISOString();
  const flagshipUid = 'nox_official_store';
  localStoreMerchants.set(flagshipUid, {
    uid: flagshipUid,
    storeName: 'متجر نوكس الرسمي · NOX Flagship',
    ownerDisplayName: 'إدارة نوكس',
    ownerUsername: 'nox_market',
    category: 'electronics',
    description: 'المتجر المعتمد لإلكترونيات الفئة الرائدة والإكسسوارات الحصرية بعملة نوكس.',
    logoUrl: '/src/assets/images/nox_brand_emblem_1797295905683.jpg',
    verified: true,
    active: true,
    addedByUid: 'system_admin',
    salesCount: 42,
    rating: 4.9,
    createdAt: now,
    updatedAt: now,
  });

  const seededProducts: LocalStoreProduct[] = [
    {
      id: 'prod_nox_headphones',
      merchantUid: flagshipUid,
      merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
      merchantVerified: true,
      title: 'سماعة رأس لاسلكية برو بعزل ضوضاء ذهبية — NOX Studio ANC',
      description: 'صوت محيطي فائق النقاء، بطارية تدوم 48 ساعة، لمسات معدنية ذهبية وتصميم مريح للأذن.',
      category: 'electronics',
      priceNxc: 450,
      originalPriceNxc: 580,
      stock: 25,
      imageUrl: '/src/assets/images/store_headphones_pro_1797557141270.jpg',
      shippingType: 'physical',
      shippingDays: 2,
      ratingAvg: 4.9,
      reviewsCount: 38,
      salesCount: 19,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_nox_smartwatch',
      merchantUid: flagshipUid,
      merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
      merchantVerified: true,
      title: 'ساعة ذكية تيتانيوم المقاومة للماء مع زجاج ياقوتي — NOX Titan',
      description: 'تتبع دقيق للنبض والرياضة، شاشة AMOLED ساطعة وإطار من التيتانيوم المصقول.',
      category: 'electronics',
      priceNxc: 680,
      originalPriceNxc: 820,
      stock: 18,
      imageUrl: '/src/assets/images/store_smartwatch_titan_1797557140663.jpg',
      shippingType: 'physical',
      shippingDays: 2,
      ratingAvg: 4.8,
      reviewsCount: 24,
      salesCount: 14,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_nox_fragrance',
      merchantUid: flagshipUid,
      merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
      merchantVerified: true,
      title: 'عطر العنبر والعود الملكي الفاخر 100 مل — Lumin Amber',
      description: 'تركيبة شرقية دافئة من العنبر المدخن والخشب النادر بثبات يدوم طوال اليوم.',
      category: 'beauty',
      priceNxc: 320,
      originalPriceNxc: 400,
      stock: 30,
      imageUrl: '/src/assets/images/store_oud_fragrance_1797557141508.jpg',
      shippingType: 'physical',
      shippingDays: 3,
      ratingAvg: 4.9,
      reviewsCount: 52,
      salesCount: 31,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_nox_sneaker',
      merchantUid: flagshipUid,
      merchantStoreName: 'متجر نوكس الرسمي · NOX Flagship',
      merchantVerified: true,
      title: 'حذاء رياضي جلد طبيعي إصدار محدود — NOX Urban Low',
      description: 'تصميم عصري مريح من الجلد الطبيعي الفاخر مناسب للإطلالات اليومية الراقية.',
      category: 'fashion',
      priceNxc: 520,
      originalPriceNxc: 650,
      stock: 14,
      imageUrl: '/src/assets/images/store_sneaker_edition_1797557139519.jpg',
      shippingType: 'physical',
      shippingDays: 3,
      ratingAvg: 4.7,
      reviewsCount: 19,
      salesCount: 11,
      active: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
  for (const p of seededProducts) {
    localStoreProducts.set(p.id, p);
  }
}

app.get('/api/v1/store/merchants', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const adminCheck = await verifyAdminRequest(req);
  const all = Array.from(localStoreMerchants.values());
  const merchants = adminCheck.ok ? all : all.filter((m) => m.active);
  res.json({ merchants });
});

app.post('/api/v1/store/merchants', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok || !adminCheck.uid) {
    res.status(403).json({ error: 'إضافة واعتماد التجار صلاحية حصرية لإدارة التطبيق فقط.' });
    return;
  }
  const targetUid = String(req.body?.uid || '').trim();
  const storeName = String(req.body?.storeName || '').trim().slice(0, 80);
  if (!targetUid || storeName.length < 2) {
    res.status(400).json({ error: 'يرجى تحديد حساب التاجر واسم المتجر (حرفان على الأقل).' });
    return;
  }
  const category = (['electronics', 'fashion', 'home', 'beauty', 'gaming', 'digital'].includes(req.body?.category)
    ? req.body.category
    : 'electronics') as StoreCategoryServer;
  const existing = localStoreMerchants.get(targetUid);
  const linkedAcc = accountsByUid.get(targetUid);
  const now = new Date().toISOString();
  const record: LocalStoreMerchant = {
    uid: targetUid,
    storeName,
    ownerDisplayName: String(req.body?.ownerDisplayName || linkedAcc?.displayName || existing?.ownerDisplayName || '').slice(0, 80) || undefined,
    ownerUsername: String(req.body?.ownerUsername || linkedAcc?.username || existing?.ownerUsername || '').slice(0, 40) || undefined,
    category,
    description: typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 400) : existing?.description,
    logoUrl: typeof req.body?.logoUrl === 'string' ? req.body.logoUrl.trim().slice(0, 500) : existing?.logoUrl || linkedAcc?.avatarUrl,
    verified: typeof req.body?.verified === 'boolean' ? req.body.verified : true,
    active: typeof req.body?.active === 'boolean' ? req.body.active : true,
    addedByUid: existing?.addedByUid || adminCheck.uid,
    salesCount: existing?.salesCount ?? 0,
    rating: existing?.rating ?? 5,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  localStoreMerchants.set(targetUid, record);
  res.json({ merchant: record });
});

app.patch('/api/v1/store/merchants/:merchantUid', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'صلاحية الإدارة مطلوبة لتعديل حالة التاجر.' });
    return;
  }
  const merchant = localStoreMerchants.get(req.params.merchantUid);
  if (!merchant) {
    res.status(404).json({ error: 'التاجر غير موجود.' });
    return;
  }
  if (typeof req.body?.active === 'boolean') merchant.active = req.body.active;
  if (typeof req.body?.verified === 'boolean') merchant.verified = req.body.verified;
  if (typeof req.body?.storeName === 'string' && req.body.storeName.trim().length >= 2) {
    merchant.storeName = req.body.storeName.trim().slice(0, 80);
  }
  merchant.updatedAt = new Date().toISOString();
  res.json({ merchant });
});

app.delete('/api/v1/store/merchants/:merchantUid', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'صلاحية الإدارة مطلوبة لحذف التاجر.' });
    return;
  }
  localStoreMerchants.delete(req.params.merchantUid);
  for (const prod of localStoreProducts.values()) {
    if (prod.merchantUid === req.params.merchantUid) {
      prod.active = false;
    }
  }
  res.json({ ok: true });
});

app.get('/api/v1/store/products', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const includeInactive = req.query.includeInactive === '1';
  const list = Array.from(localStoreProducts.values())
    .filter((p) => includeInactive || p.active)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json({ products: list });
});

app.post('/api/v1/store/products', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const userCheck = await verifyAnyUserRequest(req);
  const adminCheck = await verifyAdminRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول أولاً.' });
    return;
  }
  const targetMerchantUid =
    adminCheck.ok && typeof req.body?.merchantUid === 'string' && req.body.merchantUid.trim()
      ? req.body.merchantUid.trim()
      : userCheck.uid;
  const merchant = localStoreMerchants.get(targetMerchantUid);
  if (!adminCheck.ok && (!merchant || !merchant.active)) {
    res.status(403).json({ error: 'عذراً، نشر المنتجات متاح للتجار المعتمدين من إدارة التطبيق فقط.' });
    return;
  }

  const title = String(req.body?.title || '').trim().slice(0, 140);
  const description = String(req.body?.description || '').trim().slice(0, 1200);
  const priceNxc = Math.max(1, Math.round(Number(req.body?.priceNxc || 0)));
  const originalPriceNxc = req.body?.originalPriceNxc ? Math.round(Number(req.body.originalPriceNxc)) : undefined;
  const stock = Math.max(0, Math.min(100000, Math.round(Number(req.body?.stock ?? 10))));
  const imageUrl = String(req.body?.imageUrl || '/src/assets/images/store_headphones_pro_1797557141270.jpg').trim().slice(0, 500);
  const category = (['electronics', 'fashion', 'home', 'beauty', 'gaming', 'digital'].includes(req.body?.category)
    ? req.body.category
    : 'electronics') as StoreCategoryServer;
  const shippingType = req.body?.shippingType === 'digital' ? 'digital' : 'physical';
  const shippingDays = shippingType === 'digital' ? 0 : Math.max(1, Math.min(60, Math.round(Number(req.body?.shippingDays || 3))));

  if (title.length < 2 || description.length < 2 || !Number.isFinite(priceNxc) || priceNxc < 1) {
    res.status(400).json({ error: 'يرجى إدخال اسم المنتج والوصف وسعر صحيح بعملة نوكس (NXC).' });
    return;
  }

  const now = new Date().toISOString();
  const id = `prod_${crypto.randomUUID().slice(0, 10)}`;
  const product: LocalStoreProduct = {
    id,
    merchantUid: targetMerchantUid,
    merchantStoreName: merchant?.storeName || String(req.body?.merchantStoreName || userCheck.displayName || 'متجر نوكس'),
    merchantVerified: merchant?.verified ?? true,
    title,
    description,
    category,
    priceNxc,
    ...(originalPriceNxc && originalPriceNxc > priceNxc ? { originalPriceNxc } : {}),
    stock,
    imageUrl,
    shippingType,
    shippingDays,
    ratingAvg: 5,
    reviewsCount: 0,
    salesCount: 0,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  localStoreProducts.set(id, product);
  res.json({ product });
});

app.patch('/api/v1/store/products/:productId', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const userCheck = await verifyAnyUserRequest(req);
  const adminCheck = await verifyAdminRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'غير مصرح.' });
    return;
  }
  const prod = localStoreProducts.get(req.params.productId);
  if (!prod) {
    res.status(404).json({ error: 'المنتج غير موجود.' });
    return;
  }
  if (!adminCheck.ok && prod.merchantUid !== userCheck.uid) {
    res.status(403).json({ error: 'لا تملك صلاحية تعديل هذا المنتج.' });
    return;
  }
  if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 2) prod.title = req.body.title.trim().slice(0, 140);
  if (typeof req.body?.description === 'string' && req.body.description.trim().length >= 2) prod.description = req.body.description.trim().slice(0, 1200);
  if (typeof req.body?.priceNxc === 'number' && req.body.priceNxc >= 1) prod.priceNxc = Math.round(req.body.priceNxc);
  if (typeof req.body?.stock === 'number' && req.body.stock >= 0) prod.stock = Math.round(req.body.stock);
  if (typeof req.body?.active === 'boolean') prod.active = req.body.active;
  prod.updatedAt = new Date().toISOString();
  res.json({ product: prod });
});

app.delete('/api/v1/store/products/:productId', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const userCheck = await verifyAnyUserRequest(req);
  const adminCheck = await verifyAdminRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'غير مصرح.' });
    return;
  }
  const prod = localStoreProducts.get(req.params.productId);
  if (!prod) {
    res.status(404).json({ error: 'المنتج غير موجود.' });
    return;
  }
  if (!adminCheck.ok && prod.merchantUid !== userCheck.uid) {
    res.status(403).json({ error: 'لا تملك صلاحية حذف هذا المنتج.' });
    return;
  }
  localStoreProducts.delete(req.params.productId);
  res.json({ ok: true });
});

app.get('/api/v1/store/orders', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const userCheck = await verifyAnyUserRequest(req);
  const adminCheck = await verifyAdminRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول.' });
    return;
  }
  const all = Array.from(localStoreOrders.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const filtered = adminCheck.ok
    ? all
    : all.filter((o) => o.buyerUid === userCheck.uid || o.merchantUid === userCheck.uid);
  res.json({ orders: filtered });
});

app.post('/api/v1/store/orders', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لإتمام الشراء بعملة نوكس.' });
    return;
  }
  const buyerAcc = accountsByUid.get(userCheck.uid);
  if (!buyerAcc) {
    res.status(404).json({ error: 'حساب المشتري غير موجود في السيرفر.' });
    return;
  }
  const productId = String(req.body?.productId || '').trim();
  const product = localStoreProducts.get(productId);
  if (!product || !product.active) {
    res.status(404).json({ error: 'المنتج غير متاح حالياً.' });
    return;
  }
  const quantity = Math.max(1, Math.min(50, Math.round(Number(req.body?.quantity || 1))));
  if (product.stock < quantity) {
    res.status(400).json({ error: `الكمية المتوفرة في المخزون هي ${product.stock} فقط.` });
    return;
  }
  const recipientName = String(req.body?.recipientName || buyerAcc.displayName || '').trim().slice(0, 80);
  const shippingPhone = String(req.body?.shippingPhone || '').trim().slice(0, 30);
  const shippingAddress = String(req.body?.shippingAddress || '').trim().slice(0, 300);
  const shippingCity = String(req.body?.shippingCity || '').trim().slice(0, 80);
  const paymentMethod = req.body?.paymentMethod === 'cash' ? 'cash' : 'nxc';
  const gpsLat = typeof req.body?.gpsLat === 'number' ? req.body.gpsLat : undefined;
  const gpsLng = typeof req.body?.gpsLng === 'number' ? req.body.gpsLng : undefined;

  if (recipientName.length < 2 || shippingPhone.length < 4 || shippingAddress.length < 3 || shippingCity.length < 2) {
    res.status(400).json({ error: 'يرجى إكمال بيانات المستلم والعنوان ورقم الهاتف لإتمام الطلب.' });
    return;
  }

  const totalNxc = product.priceNxc * quantity;
  if (paymentMethod === 'nxc' && buyerAcc.balanceNxc < totalNxc) {
    res.status(400).json({ error: `رصيدك غير كافٍ (${buyerAcc.balanceNxc} NXC) — المطلوب ${totalNxc} NXC.` });
    return;
  }

  const now = new Date().toISOString();
  const orderId = `ord_${crypto.randomUUID().slice(0, 10)}`;
  if (paymentMethod === 'nxc') {
    buyerAcc.balanceNxc -= totalNxc;
    buyerAcc.totalSpentNxc += totalNxc;
    buyerAcc.updatedAt = now;

    const orderIdTx = `ord_${crypto.randomUUID().slice(0, 10)}`;
    localWalletTxLedger.push({
      id: `tx_${crypto.randomUUID().slice(0, 10)}`,
      uid: buyerAcc.uid,
      counterpartyUid: product.merchantUid,
      type: 'store_purchase',
      amountNxc: totalNxc,
      direction: 'debit',
      referenceId: orderIdTx,
      idempotencyKey: `store_buy_${buyerAcc.uid}_${orderIdTx}`,
      note: `شراء من متجر نوكس: ${product.title} ×${quantity}`,
      createdAt: now,
    });

    const merchantAcc = accountsByUid.get(product.merchantUid);
    if (merchantAcc) {
      merchantAcc.balanceNxc += totalNxc;
      merchantAcc.totalEarnedNxc += totalNxc;
      merchantAcc.updatedAt = now;
      localWalletTxLedger.push({
        id: `tx_${crypto.randomUUID().slice(0, 10)}`,
        uid: merchantAcc.uid,
        counterpartyUid: buyerAcc.uid,
        type: 'store_sale',
        amountNxc: totalNxc,
        direction: 'credit',
        referenceId: orderIdTx,
        idempotencyKey: `store_sell_${merchantAcc.uid}_${orderIdTx}`,
        note: `مبيعات متجر نوكس: ${product.title} ×${quantity}`,
        createdAt: now,
      });
    }
  }

  product.stock -= quantity;
  product.salesCount += quantity;
  product.updatedAt = now;

  const merchantRec = localStoreMerchants.get(product.merchantUid);
  if (merchantRec) {
    merchantRec.salesCount += quantity;
    merchantRec.updatedAt = now;
  }

  const order: LocalStoreOrder = {
    id: orderId,
    buyerUid: buyerAcc.uid,
    buyerName: buyerAcc.displayName,
    buyerUsername: buyerAcc.username,
    merchantUid: product.merchantUid,
    merchantStoreName: product.merchantStoreName,
    productId: product.id,
    productTitle: product.title,
    productImageUrl: product.imageUrl,
    quantity,
    unitPriceNxc: product.priceNxc,
    totalNxc,
    recipientName,
    shippingPhone,
    shippingAddress,
    shippingCity,
    paymentMethod,
    ...(gpsLat !== undefined ? { gpsLat } : {}),
    ...(gpsLng !== undefined ? { gpsLng } : {}),
    status: product.shippingType === 'digital' ? 'delivered' : 'pending',
    trackingNote: paymentMethod === 'cash' ? 'الدفع كاش عند الاستلام (Cash on Delivery)' : (product.shippingType === 'digital' ? 'تم التسليم الرقمي الفوري' : 'تم تأكيد الطلب بعملة نوكس'),
    createdAt: now,
    updatedAt: now,
  };
  localStoreOrders.set(orderId, order);

  res.json({
    order,
    product,
    balanceNxc: buyerAcc.balanceNxc,
  });
});

app.patch('/api/v1/store/orders/:orderId', async (req: Request, res: Response) => {
  ensureSeedStoreCatalog();
  const userCheck = await verifyAnyUserRequest(req);
  const adminCheck = await verifyAdminRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'غير مصرح.' });
    return;
  }
  const order = localStoreOrders.get(req.params.orderId);
  if (!order) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (!adminCheck.ok && order.merchantUid !== userCheck.uid) {
    res.status(403).json({ error: 'صلاحية التاجر أو المدير مطلوبة لتحديث حالة الطلب.' });
    return;
  }
  const nextStatus = String(req.body?.status || '') as LocalStoreOrder['status'];
  if (!['pending', 'processing', 'shipped', 'delivered', 'cancelled'].includes(nextStatus)) {
    res.status(400).json({ error: 'حالة الطلب غير صالحة.' });
    return;
  }
  order.status = nextStatus;
  if (typeof req.body?.trackingNote === 'string') {
    order.trackingNote = req.body.trackingNote.trim().slice(0, 240);
  }
  order.updatedAt = new Date().toISOString();
  res.json({ order });
});

// ---------------------------------------------------------------------------
// World Languages Batch Translation Helper (Optional Server-Side Gemini Assist)
// ---------------------------------------------------------------------------
app.post('/api/v1/i18n/translate', async (req: Request, res: Response) => {
  const targetLang = String(req.body?.targetLang || 'en').trim().slice(0, 16);
  const targetLangName = String(req.body?.targetLangName || targetLang).trim().slice(0, 64);
  const phrases = req.body?.phrases as Record<string, string> | undefined;
  if (!phrases || typeof phrases !== 'object') {
    res.status(400).json({ error: 'Missing phrases object' });
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.json({ translations: null });
    return;
  }
  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey });
    const entries = Object.entries(phrases).slice(0, 120);
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Translate the JSON values accurately into ${targetLangName} (${targetLang}) for a social network, live streaming, gaming, and e-commerce app named NOX. Preserve placeholders like {n} or {amount} and emojis. Return ONLY valid JSON mapping the exact same keys to translated strings.\n\n${JSON.stringify(Object.fromEntries(entries))}`,
      config: { responseMimeType: 'application/json' },
    });
    const text = response.text || '{}';
    const parsed = JSON.parse(text) as Record<string, string>;
    res.json({ translations: parsed });
  } catch {
    res.json({ translations: null });
  }
});

app.get('/api/v1/nox/music/search', async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    res.json({ tracks: DEFAULT_ROOM_MUSIC_TRACKS });
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const itunesRes = await fetch(
      `https://itunes.apple.com/search?media=music&limit=10&term=${encodeURIComponent(q)}`,
      { signal: controller.signal },
    );
    clearTimeout(timer);
    if (!itunesRes.ok) throw new Error('Music API unavailable');
    const json = (await itunesRes.json()) as { results?: any[] };
    const tracks: RoomMusicTrack[] = (json.results || [])
      .filter((r) => typeof r.previewUrl === 'string' && r.previewUrl.length > 0)
      .slice(0, 10)
      .map((r) => {
        const secs = Math.max(15, Math.round((Number(r.trackTimeMillis) || 30000) / 1000));
        const mins = Math.floor(secs / 60).toString().padStart(2, '0');
        const rem = (secs % 60).toString().padStart(2, '0');
        return {
          id: `itunes_${r.trackId || crypto.randomUUID().slice(0, 6)}`,
          title: String(r.trackName || q),
          artist: String(r.artistName || 'Artist'),
          duration: `${mins}:${rem}`,
          durationSec: 30,
          sourceType: 'itunes_preview' as const,
          mediaRef: String(r.previewUrl),
          artworkUrl: typeof r.artworkUrl100 === 'string' ? r.artworkUrl100 : undefined,
        };
      });
    res.json({
      tracks: tracks.length > 0 ? tracks : DEFAULT_ROOM_MUSIC_TRACKS,
    });
  } catch {
    const lower = q.toLowerCase();
    const filtered = DEFAULT_ROOM_MUSIC_TRACKS.filter(
      (t) => t.title.toLowerCase().includes(lower) || t.artist.toLowerCase().includes(lower),
    );
    res.json({
      tracks: filtered.length > 0 ? filtered : DEFAULT_ROOM_MUSIC_TRACKS,
    });
  }
});

// ---------------------------------------------------------------------------
// NOX KISS Room REST API (Bottle Spin + Arcade, 100 Rooms x 10 Players)
// ---------------------------------------------------------------------------
const FIREBASE_ADMIN_BOOTSTRAP_EMAIL = 'mhmn330025@gmail.com';
let cachedFirebaseCfg: { apiKey?: string; projectId?: string; firestoreDatabaseId?: string } | null = null;
function getFirebaseAppletConfig() {
  if (cachedFirebaseCfg) return cachedFirebaseCfg;
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8');
    cachedFirebaseCfg = JSON.parse(raw);
  } catch {
    cachedFirebaseCfg = {};
  }
  return cachedFirebaseCfg!;
}

async function verifyAnyUserRequest(
  req: Request,
): Promise<{ ok: boolean; uid?: string; displayName?: string; username?: string }> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return { ok: false };
  }
  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken) return { ok: false };

  const localSess = sessionsByTokenHash.get(hashToken(rawToken));
  if (localSess) {
    const acc = accountsByUid.get(localSess.uid);
    if (acc && !acc.isBanned) {
      return {
        ok: true,
        uid: acc.uid,
        displayName: acc.displayName,
        username: acc.username,
      };
    }
    return { ok: false };
  }

  const fbCfg = getFirebaseAppletConfig();
  if (!fbCfg.apiKey) return { ok: false };
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbCfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: rawToken }),
      },
    );
    if (!lookupRes.ok) return { ok: false };
    const lookupData = (await lookupRes.json()) as {
      users?: { localId?: string; email?: string; displayName?: string }[];
    };
    const fbUser = lookupData.users?.[0];
    if (!fbUser?.localId) return { ok: false };
    return {
      ok: true,
      uid: fbUser.localId,
      displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'عضو نوكس',
    };
  } catch {
    return { ok: false };
  }
}

async function verifyAdminRequest(req: Request): Promise<{ ok: boolean; uid?: string; displayName?: string }> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return { ok: false };
  }
  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken) return { ok: false };

  // 1. Check local_api session token
  const localSess = sessionsByTokenHash.get(hashToken(rawToken));
  if (localSess) {
    const acc = accountsByUid.get(localSess.uid);
    if (acc && !acc.isBanned && acc.role !== 'user') {
      return { ok: true, uid: acc.uid, displayName: acc.displayName };
    }
    return { ok: false };
  }

  // 2. Verify Firebase ID Token via Identity Toolkit + Bootstrap Email / admins/{uid}
  const fbCfg = getFirebaseAppletConfig();
  if (!fbCfg.apiKey) return { ok: false };
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbCfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: rawToken }),
      },
    );
    if (!lookupRes.ok) return { ok: false };
    const lookupData = (await lookupRes.json()) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean; displayName?: string }[];
    };
    const fbUser = lookupData.users?.[0];
    if (!fbUser?.localId) return { ok: false };

    if (fbUser.email === FIREBASE_ADMIN_BOOTSTRAP_EMAIL && fbUser.emailVerified) {
      return { ok: true, uid: fbUser.localId, displayName: fbUser.displayName || 'مدير NOX' };
    }

    if (fbCfg.projectId && fbCfg.firestoreDatabaseId) {
      const adminDocRes = await fetch(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(fbCfg.projectId)}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/admins/${encodeURIComponent(fbUser.localId)}`,
        { headers: { Authorization: `Bearer ${rawToken}` } },
      );
      if (adminDocRes.ok) {
        const docJson = (await adminDocRes.json()) as {
          fields?: { active?: { booleanValue?: boolean } };
        };
        if (docJson.fields?.active?.booleanValue === true) {
          return { ok: true, uid: fbUser.localId, displayName: fbUser.displayName || 'مدير NOX' };
        }
      }
    }
  } catch {
    return { ok: false };
  }
  return { ok: false };
}

type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
};

function decodeFirestoreRestValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || 'nullValue' in val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => decodeFirestoreRestValue(item));
  }
  if ('mapValue' in val) {
    return decodeFirestoreRestFields(val.mapValue?.fields);
  }
  return undefined;
}

function decodeFirestoreRestFields(
  fields: Record<string, FirestoreRestValue> | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    const decoded = decodeFirestoreRestValue(v);
    if (decoded !== undefined) out[k] = decoded;
  }
  return out;
}

async function fetchFirestoreRestDoc(
  projectId: string,
  databaseId: string,
  docPath: string,
  rawToken: string,
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${docPath}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${rawToken}` },
  });
  if (!resp.ok) {
    return { status: resp.status, data: null };
  }
  const json = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
  return { status: resp.status, data: decodeFirestoreRestFields(json.fields) };
}

app.post('/api/v1/firebase/profile-fallback', async (req: Request, res: Response) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer token' });
    return;
  }
  const rawToken = header.slice('Bearer '.length).trim();
  const fbCfg = getFirebaseAppletConfig();
  if (!fbCfg.apiKey || !fbCfg.projectId || !fbCfg.firestoreDatabaseId) {
    res.status(503).json({ error: 'Firebase configuration missing' });
    return;
  }

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbCfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: rawToken }),
      },
    );
    if (!lookupRes.ok) {
      res.status(401).json({ error: 'Invalid Firebase token' });
      return;
    }
    const lookupData = (await lookupRes.json()) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean; displayName?: string }[];
    };
    const fbUser = lookupData.users?.[0];
    if (!fbUser?.localId) {
      res.status(401).json({ error: 'Firebase user not found' });
      return;
    }

    const uid = fbUser.localId;
    let isAdmin = fbUser.email === FIREBASE_ADMIN_BOOTSTRAP_EMAIL && Boolean(fbUser.emailVerified);

    const [pubRes, privRes, walletRes, adminRes] = await Promise.all([
      fetchFirestoreRestDoc(fbCfg.projectId, fbCfg.firestoreDatabaseId, `users_public/${encodeURIComponent(uid)}`, rawToken),
      fetchFirestoreRestDoc(fbCfg.projectId, fbCfg.firestoreDatabaseId, `users_private/${encodeURIComponent(uid)}`, rawToken),
      fetchFirestoreRestDoc(fbCfg.projectId, fbCfg.firestoreDatabaseId, `wallets/${encodeURIComponent(uid)}`, rawToken),
      isAdmin
        ? Promise.resolve({ status: 200, data: { active: true } as Record<string, unknown> })
        : fetchFirestoreRestDoc(fbCfg.projectId, fbCfg.firestoreDatabaseId, `admins/${encodeURIComponent(uid)}`, rawToken),
    ]);

    if (adminRes.data?.active === true) {
      isAdmin = true;
    }

    if (!pubRes.data) {
      res.json({ ok: true, found: false, isAdmin });
      return;
    }

    const pub = pubRes.data;
    const priv = privRes.data;
    const needsOnboarding = !pub.noxId || !priv?.birthDate || !priv?.gender;

    res.json({
      ok: true,
      found: true,
      isAdmin,
      needsOnboarding,
      profile: pub,
      privateSettings: priv,
      wallet: walletRes.data,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Firestore REST unreachable' });
  }
});

app.get('/api/v1/kiss/rooms', (_req: Request, res: Response) => {
  const rooms = Array.from(kissRooms.values()).map(serializeKissRoom);
  res.json({ rooms, maxRooms: MAX_KISS_ROOMS, maxPlayersPerRoom: MAX_PLAYERS_PER_ROOM });
});

app.post('/api/v1/kiss/rooms', async (req: Request, res: Response) => {
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'عذراً، إنشاء غرف اللعب مسموح لمدير التطبيق فقط.' });
    return;
  }
  if (kissRooms.size >= MAX_KISS_ROOMS) {
    res.status(429).json({ error: `تم الوصول للحد الأقصى للغرف (${MAX_KISS_ROOMS} غرفة).` });
    return;
  }
  const { title, visibility, backgroundPreset, maxPlayers } = req.body ?? {};
  if (typeof title !== 'string' || title.trim().length < 2) {
    res.status(400).json({ error: 'يرجى إدخال عنوان للغرفة.' });
    return;
  }
  const clampedMaxPlayers = Math.max(
    2,
    Math.min(MAX_PLAYERS_PER_ROOM, Math.round(Number(maxPlayers) || MAX_PLAYERS_PER_ROOM)),
  );
  const validVis =
    visibility === 'private' || visibility === 'invite' || visibility === 'host'
      ? visibility
      : 'public';
  const id = `room-${crypto.randomUUID().slice(0, 8)}`;
  const room: KissRoom = {
    id,
    title: title.trim().slice(0, 80),
    gameType: 'bottle_spin',
    visibility: validVis,
    inviteCode: validVis === 'invite' ? crypto.randomBytes(3).toString('hex').toUpperCase() : undefined,
    hostUid: adminCheck.uid || 'system-host',
    hostName: adminCheck.displayName || 'مدير NOX',
    moderators: new Set(),
    backgroundPreset: typeof backgroundPreset === 'string' && backgroundPreset ? backgroundPreset : 'party_carnival',
    pinnedMessageId: null,
    status: 'waiting',
    maxPlayers: clampedMaxPlayers,
    roundNumber: 1,
    kissCount: 0,
    passCount: 0,
    lastOutcome: null,
    targetAngleDeg: 0,
    spinPhase: 'idle',
    roundExpiresAt: null,
    activeTurnUid: null,
    activePair: null,
    pairConsent: null,
    pkBattle: createEmptyKissPkBattle(),
    partyChallenge: null,
    musicState: {
      trackIndex: 0,
      isPlaying: false,
      volume: 75,
      positionSec: 0,
      controlPermission: 'everyone',
      queue: DEFAULT_ROOM_MUSIC_TRACKS.map((t) => ({ ...t })),
    },
    lastGiftBroadcast: null,
    lastPairKey: null,
    kickedUids: new Set(),
    currentQuestionIndex: 0,
    lastSpinResult: null,
    players: new Map(),
    roomChat: [],
    eventsLog: [
      { id: crypto.randomUUID(), text: `تم إنشاء غرفة دوران الزجاجة: ${title.trim()}`, createdAt: new Date().toISOString() },
    ],
    createdAt: new Date().toISOString(),
  };
  kissRooms.set(id, room);
  broadcastRoomState(room);
  res.status(201).json({ room: serializeKissRoom(room) });
});

app.delete('/api/v1/kiss/rooms/:id', async (req: Request, res: Response) => {
  const adminCheck = await verifyAdminRequest(req);
  if (!adminCheck.ok) {
    res.status(403).json({ error: 'عذراً، حذف الغرف متاح لمدير التطبيق فقط.' });
    return;
  }
  const roomId = String(req.params.id || '');
  const room = kissRooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'الغرفة غير موجودة.' });
    return;
  }
  for (const client of wsClients) {
    if (client.kissRoomId === roomId && client.ws.readyState === WebSocket.OPEN) {
      client.kissRoomId = null;
      client.ws.send(JSON.stringify({ event: 'kiss:kicked', roomId, reason: 'تم إغلاق الغرفة بواسطة مدير التطبيق.' }));
    }
  }
  kissRooms.delete(roomId);
  res.json({ ok: true, deletedId: roomId });
});

// ---------------------------------------------------------------------------
// NOX SUPER LIVE Real-Time Room Store, Live Lock & PK/Gift Engine
// ---------------------------------------------------------------------------
type LiveLockType = 'open' | 'pin' | 'ticket';
type LiveCategory = 'chat' | 'music' | 'games' | 'vip';

interface ServerLiveViewer {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  level: number;
  totalSentNxc: number;
  joinedAt: string;
}

interface ServerLiveGuest {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  seatNumber: number;
  status: 'requested' | 'on_stage' | 'muted' | 'removed';
  micOn: boolean;
  camOn: boolean;
  updatedAt: string;
}

interface ServerLiveComment {
  id: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  authorLevel: number;
  content: string;
  kind: 'chat' | 'gift' | 'system' | 'entrance';
  giftName?: string;
  giftIconKey?: string;
  giftAmountNxc?: number;
  comboCount?: number;
  createdAt: string;
}

interface ServerLivePkState {
  active: boolean;
  status: 'idle' | 'active' | 'resolved';
  hostScore: number;
  opponentUid?: string | null;
  opponentName: string;
  opponentAvatar?: string;
  opponentScore: number;
  endsAt: string | null;
  durationSec: number;
  winnerSide: 'host' | 'opponent' | 'draw' | null;
  penaltyText: string | null;
  penaltyCompleted: boolean;
}

function createEmptyLivePkState(): ServerLivePkState {
  return {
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
  };
}

interface ServerLiveRoom {
  id: string;
  hostUid: string;
  hostName: string;
  hostUsername: string;
  hostAvatar?: string;
  hostLevel: number;
  title: string;
  mode: 'solo' | 'group';
  category: LiveCategory;
  status: 'live' | 'ended';
  channelName: string;
  coverUrl?: string;
  lockType: LiveLockType;
  isLocked: boolean;
  pinHash?: string;
  ticketPriceNxc: number;
  unlockedUids: Set<string>;
  likesCount: number;
  maxSeats: number;
  viewerCount: number;
  totalGiftsNxc: number;
  pkState: ServerLivePkState;
  viewers: Map<string, ServerLiveViewer>;
  supporterTotals: Map<string, { uid: string; displayName: string; avatarUrl?: string; level: number; totalNxc: number }>;
  guests: Map<string, ServerLiveGuest>;
  comments: ServerLiveComment[];
  createdAt: string;
}

const liveRoomsMap = new Map<string, ServerLiveRoom>();

function hashLivePin(roomId: string, pinCode: string): string {
  return crypto.createHash('sha256').update(`nox_live_pin:${roomId}:${pinCode.trim()}`).digest('hex');
}

function getLiveTopSupporters(room: ServerLiveRoom) {
  return Array.from(room.supporterTotals.values())
    .sort((a, b) => b.totalNxc - a.totalNxc)
    .slice(0, 10);
}

function serializeServerLiveRoom(room: ServerLiveRoom, viewerUid?: string) {
  const hasAccess =
    !room.isLocked ||
    room.lockType === 'open' ||
    (Boolean(viewerUid) && (room.hostUid === viewerUid || room.unlockedUids.has(viewerUid!)));
  return {
    id: room.id,
    hostUid: room.hostUid,
    hostName: room.hostName,
    hostUsername: room.hostUsername,
    hostAvatar: room.hostAvatar,
    hostLevel: room.hostLevel,
    title: room.title,
    mode: room.mode,
    category: room.category,
    status: room.status,
    channelName: room.channelName,
    coverUrl: room.coverUrl,
    lockType: room.lockType,
    isLocked: room.isLocked,
    ticketPriceNxc: room.ticketPriceNxc,
    hasAccess,
    likesCount: room.likesCount,
    maxSeats: room.maxSeats,
    pkEnabled: room.pkState.active,
    pkHostScore: room.pkState.hostScore,
    pkOpponentScore: room.pkState.opponentScore,
    pkOpponentName: room.pkState.opponentName,
    pkState: room.pkState,
    viewerCount: Math.max(room.viewerCount, room.viewers.size || 1),
    totalGiftsNxc: room.totalGiftsNxc,
    topSupporters: getLiveTopSupporters(room),
    viewersList: Array.from(room.viewers.values()).slice(0, 30),
    guestsList: Array.from(room.guests.values()),
    createdAt: room.createdAt,
  };
}

app.get('/api/v1/live/sessions', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  const viewerUid = userCheck.ok ? userCheck.uid : undefined;
  const sessions = Array.from(liveRoomsMap.values())
    .filter((r) => r.status === 'live')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => serializeServerLiveRoom(r, viewerUid));
  res.json({ sessions });
});

app.post('/api/v1/live/sessions', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لبدء البث المباشر.' });
    return;
  }
  const {
    id,
    title,
    mode,
    category,
    channelName,
    coverUrl,
    hostAvatar,
    hostLevel,
    lockType,
    pinCode,
    ticketPriceNxc,
    maxSeats,
  } = req.body ?? {};
  const cleanTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 160) : 'بث مباشر على NOX ⚡';
  const roomId =
    typeof id === 'string' && /^[a-zA-Z0-9_\-]{3,128}$/.test(id.trim())
      ? id.trim()
      : `live_${crypto.randomUUID().slice(0, 10)}`;

  const existing = liveRoomsMap.get(roomId);
  if (existing) {
    res.json({ session: serializeServerLiveRoom(existing, userCheck.uid) });
    return;
  }

  const validMode: 'solo' | 'group' = mode === 'solo' ? 'solo' : 'group';
  const validCat: LiveCategory =
    category === 'music' || category === 'games' || category === 'vip' ? category : 'chat';
  const validLock: LiveLockType =
    lockType === 'pin' || lockType === 'ticket' ? lockType : 'open';
  const cleanPin = typeof pinCode === 'string' ? pinCode.trim().slice(0, 12) : '';
  const cleanTicket = validLock === 'ticket' ? Math.max(1, Math.min(100000, Math.round(Number(ticketPriceNxc) || 25))) : 0;
  const isLocked = validLock === 'pin' ? cleanPin.length >= 4 : validLock === 'ticket';

  const room: ServerLiveRoom = {
    id: roomId,
    hostUid: userCheck.uid,
    hostName: userCheck.displayName || 'مضيف NOX',
    hostUsername: userCheck.username || 'nox_host',
    hostAvatar: typeof hostAvatar === 'string' && hostAvatar.trim() ? hostAvatar.slice(0, 500) : undefined,
    hostLevel: Math.max(1, Math.min(500, Math.round(Number(hostLevel) || 1))),
    title: cleanTitle,
    mode: validMode,
    category: validCat,
    status: 'live',
    channelName:
      typeof channelName === 'string' && channelName.trim()
        ? channelName.trim().slice(0, 128)
        : `nox_live_${userCheck.uid.slice(0, 8)}_${Date.now().toString(36)}`,
    coverUrl:
      typeof coverUrl === 'string' && coverUrl.trim()
        ? coverUrl.slice(0, 500)
        : '/src/assets/images/nox_live_stage_1797295907832.jpg',
    lockType: isLocked ? validLock : 'open',
    isLocked,
    pinHash: isLocked && validLock === 'pin' ? hashLivePin(roomId, cleanPin) : undefined,
    ticketPriceNxc: cleanTicket,
    unlockedUids: new Set([userCheck.uid]),
    likesCount: 0,
    maxSeats: validMode === 'group' ? Math.min(8, Math.max(2, Math.round(Number(maxSeats) || 6))) : 1,
    viewerCount: 1,
    totalGiftsNxc: 0,
    pkState: createEmptyLivePkState(),
    viewers: new Map(),
    supporterTotals: new Map(),
    guests: new Map(),
    comments: [
      {
        id: `sys_${crypto.randomUUID().slice(0, 8)}`,
        authorUid: 'system',
        authorName: 'NOX LIVE',
        authorLevel: 99,
        content: isLocked
          ? validLock === 'pin'
            ? 'بدأ البث في الوضع المقفل برمز سري 🔐'
            : `بدأ البث بنظام تذكرة الدخول (${cleanTicket} NXC) 🎟️`
          : 'مرحباً بكم في البث المباشر على سوبر لايف NOX ⚡',
        kind: 'system',
        createdAt: new Date().toISOString(),
      },
    ],
    createdAt: new Date().toISOString(),
  };

  liveRoomsMap.set(roomId, room);
  res.status(201).json({ session: serializeServerLiveRoom(room, userCheck.uid) });
});

app.get('/api/v1/live/:id', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  const room = liveRoomsMap.get(String(req.params.id || ''));
  if (!room) {
    res.status(404).json({ error: 'جلسة البث غير موجودة.' });
    return;
  }
  const serialized = serializeServerLiveRoom(room, userCheck.ok ? userCheck.uid : undefined);
  res.json({
    session: serialized,
    comments: serialized.hasAccess ? room.comments.slice(-60) : [],
  });
});

app.post('/api/v1/live/:id/lock', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول للتحكم في قفل البث.' });
    return;
  }
  const roomId = String(req.params.id || '');
  const room = liveRoomsMap.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'جلسة البث غير موجودة.' });
    return;
  }
  if (room.hostUid !== userCheck.uid) {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      res.status(403).json({ error: 'قفل البث متاح للمضيف فقط.' });
      return;
    }
  }

  const { lockType, pinCode, ticketPriceNxc, resetAccess } = req.body ?? {};
  const nextType: LiveLockType = lockType === 'pin' || lockType === 'ticket' ? lockType : 'open';

  if (nextType === 'pin') {
    const cleanPin = typeof pinCode === 'string' ? pinCode.trim() : '';
    if (cleanPin.length < 4 || cleanPin.length > 12) {
      res.status(400).json({ error: 'يرجى إدخال رمز سري مكون من 4 إلى 12 خانة لقفل البث.' });
      return;
    }
    room.lockType = 'pin';
    room.isLocked = true;
    room.pinHash = hashLivePin(room.id, cleanPin);
    room.ticketPriceNxc = 0;
    if (resetAccess !== false) {
      room.unlockedUids = new Set([room.hostUid]);
    }
  } else if (nextType === 'ticket') {
    const price = Math.max(1, Math.min(100000, Math.round(Number(ticketPriceNxc) || 25)));
    room.lockType = 'ticket';
    room.isLocked = true;
    room.pinHash = undefined;
    room.ticketPriceNxc = price;
    if (resetAccess !== false) {
      room.unlockedUids = new Set([room.hostUid]);
    }
  } else {
    room.lockType = 'open';
    room.isLocked = false;
    room.pinHash = undefined;
    room.ticketPriceNxc = 0;
  }

  const noticeText = room.isLocked
    ? room.lockType === 'pin'
      ? 'قام المضيف بتفعيل قفل البث برمز سري 🔐'
      : `قام المضيف بتفعيل قفل التذكرة (${room.ticketPriceNxc} NXC) 🎟️`
    : 'قام المضيف بفتح البث للجميع 🔓';

  const sysMsg: ServerLiveComment = {
    id: `sys_${crypto.randomUUID().slice(0, 8)}`,
    authorUid: 'system',
    authorName: 'NOX LIVE',
    authorLevel: 99,
    content: noticeText,
    kind: 'system',
    createdAt: new Date().toISOString(),
  };
  room.comments.push(sysMsg);
  if (room.comments.length > 100) room.comments.shift();

  broadcastToLive(room.id, {
    event: 'live:lock_changed',
    sessionId: room.id,
    lockType: room.lockType,
    isLocked: room.isLocked,
    ticketPriceNxc: room.ticketPriceNxc,
    unlockedUids: Array.from(room.unlockedUids),
    systemComment: sysMsg,
  });

  res.json({ session: serializeServerLiveRoom(room, userCheck.uid) });
});

app.post('/api/v1/live/:id/unlock', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لفتح البث المقفل.' });
    return;
  }
  const roomId = String(req.params.id || '');
  const room = liveRoomsMap.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'جلسة البث غير موجودة.' });
    return;
  }
  if (!room.isLocked || room.lockType === 'open' || room.hostUid === userCheck.uid || room.unlockedUids.has(userCheck.uid)) {
    room.unlockedUids.add(userCheck.uid);
    res.json({ unlocked: true, session: serializeServerLiveRoom(room, userCheck.uid) });
    return;
  }

  const { pinCode, idempotencyKey, firebaseTicketPaid } = req.body ?? {};
  if (room.lockType === 'pin') {
    const cleanPin = typeof pinCode === 'string' ? pinCode.trim() : '';
    if (!cleanPin || hashLivePin(room.id, cleanPin) !== room.pinHash) {
      res.status(403).json({ error: 'الرمز السري غير صحيح. حاول مرة أخرى.' });
      return;
    }
    room.unlockedUids.add(userCheck.uid);
    res.json({ unlocked: true, session: serializeServerLiveRoom(room, userCheck.uid) });
    return;
  }

  // Ticket unlock
  const ticketCost = Math.max(1, room.ticketPriceNxc);
  const localViewer = accountsByUid.get(userCheck.uid);
  let nextBalance: number | undefined;

  if (localViewer) {
    const cleanKey =
      typeof idempotencyKey === 'string' && idempotencyKey.length >= 6
        ? idempotencyKey
        : `live_ticket_${room.id}_${userCheck.uid}_${Date.now()}`;
    if (seenIdempotencyKeys.has(cleanKey)) {
      res.status(409).json({ error: 'تم معالجة هذه التذكرة مسبقاً.' });
      return;
    }
    if (localViewer.balanceNxc < ticketCost) {
      res.status(400).json({ error: `رصيد NXC غير كافٍ لشراء تذكرة الدخول (${ticketCost} NXC).` });
      return;
    }
    seenIdempotencyKeys.add(cleanKey);
    localViewer.balanceNxc -= ticketCost;
    localViewer.updatedAt = new Date().toISOString();
    nextBalance = localViewer.balanceNxc;
    localWalletTxLedger.push({
      id: `tx_${crypto.randomUUID().slice(0, 10)}`,
      uid: localViewer.uid,
      counterpartyUid: room.hostUid,
      type: 'gift_send',
      amountNxc: ticketCost,
      direction: 'debit',
      referenceId: room.id,
      idempotencyKey: cleanKey,
      note: `تذكرة دخول بث: ${room.title}`,
      createdAt: new Date().toISOString(),
    });
    const hostAcc = accountsByUid.get(room.hostUid);
    if (hostAcc && hostAcc.uid !== localViewer.uid) {
      hostAcc.balanceNxc += ticketCost;
      hostAcc.updatedAt = new Date().toISOString();
      localWalletTxLedger.push({
        id: `tx_${crypto.randomUUID().slice(0, 10)}`,
        uid: hostAcc.uid,
        counterpartyUid: localViewer.uid,
        type: 'gift_receive',
        amountNxc: ticketCost,
        direction: 'credit',
        referenceId: room.id,
        idempotencyKey: `${cleanKey}_host`,
        note: `تذكرة دخول بث من ${localViewer.displayName}`,
        createdAt: new Date().toISOString(),
      });
    }
  } else if (!firebaseTicketPaid) {
    res.status(402).json({ error: `يتطلب هذا البث تذكرة دخول بقيمة ${ticketCost} NXC.` });
    return;
  }

  room.unlockedUids.add(userCheck.uid);
  room.totalGiftsNxc += ticketCost;
  const prevSup = room.supporterTotals.get(userCheck.uid);
  room.supporterTotals.set(userCheck.uid, {
    uid: userCheck.uid,
    displayName: userCheck.displayName || 'مشاهد',
    level: prevSup?.level || 1,
    totalNxc: (prevSup?.totalNxc || 0) + ticketCost,
  });

  broadcastToLive(room.id, {
    event: 'live:ticket_unlocked',
    sessionId: room.id,
    uid: userCheck.uid,
    displayName: userCheck.displayName || 'مشاهد',
    amountNxc: ticketCost,
    totalGiftsNxc: room.totalGiftsNxc,
    topSupporters: getLiveTopSupporters(room),
  });

  res.json({
    unlocked: true,
    balanceNxc: nextBalance,
    session: serializeServerLiveRoom(room, userCheck.uid),
  });
});

app.post('/api/v1/live/:id/end', async (req: Request, res: Response) => {
  const userCheck = await verifyAnyUserRequest(req);
  if (!userCheck.ok || !userCheck.uid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول لإنهاء البث.' });
    return;
  }
  const room = liveRoomsMap.get(String(req.params.id || ''));
  if (!room) {
    res.json({ ended: true });
    return;
  }
  if (room.hostUid !== userCheck.uid) {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      res.status(403).json({ error: 'إنهاء البث متاح للمضيف فقط.' });
      return;
    }
  }
  room.status = 'ended';
  broadcastToLive(room.id, { event: 'live:ended', sessionId: room.id });
  res.json({ ended: true, sessionId: room.id });
});

// ---------------------------------------------------------------------------
// HTTP Server + WebSocket Real-Time Engine (/ws)
// ---------------------------------------------------------------------------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface WsClientMeta {
  ws: WebSocket;
  uid: string;
  displayName: string;
  username: string;
  level: number;
  avatarUrl?: string;
  kissRoomId: string | null;
  liveSessionId: string | null;
  chatConvId: string | null;
}

const wsClients = new Set<WsClientMeta>();
const processedWsEvents = new Set<string>();

function broadcastRoomState(room: KissRoom) {
  const payload = JSON.stringify({
    event: 'kiss:room_state',
    room: serializeKissRoom(room),
  });
  for (const client of wsClients) {
    if (client.kissRoomId === room.id && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

const kissPkTimers = new Map<string, NodeJS.Timeout>();
const livePkTimers = new Map<string, NodeJS.Timeout>();

function resolveKissPkBattle(room: KissRoom, reason: 'timeout' | 'manual' = 'timeout') {
  const timer = kissPkTimers.get(room.id);
  if (timer) {
    clearTimeout(timer);
    kissPkTimers.delete(room.id);
  }
  const pk = room.pkBattle;
  if (!pk || pk.status !== 'active') return;

  pk.active = false;
  pk.status = 'resolved';
  if (pk.redScore > pk.blueScore) {
    pk.winnerSide = 'red';
  } else if (pk.blueScore > pk.redScore) {
    pk.winnerSide = 'blue';
  } else {
    pk.winnerSide = 'draw';
  }

  if (pk.winnerSide === 'draw') {
    pk.penaltyText = 'تعادل ناري! كلا المتنافسين يرسلان تحية وتصفيق لبعضهما 🤝🔥';
  } else if (!pk.penaltyText) {
    pk.penaltyText = pickRandomPkPenalty();
  }

  const winnerPlayer =
    pk.winnerSide === 'red'
      ? room.players.get(pk.redUid)
      : pk.winnerSide === 'blue'
      ? room.players.get(pk.blueUid)
      : null;
  if (winnerPlayer) {
    winnerPlayer.score += 50;
  }

  const nowIso = new Date().toISOString();
  const winnerLabel =
    pk.winnerSide === 'red'
      ? `🔴 ${pk.redName}`
      : pk.winnerSide === 'blue'
      ? `🔵 ${pk.blueName}`
      : 'تعادل';
  const loserLabel =
    pk.winnerSide === 'red'
      ? pk.blueName
      : pk.winnerSide === 'blue'
      ? pk.redName
      : null;

  const summaryText =
    pk.winnerSide === 'draw'
      ? `⚖️ انتهى تحدي الـ PK بالتعادل (${pk.redScore.toLocaleString()} - ${pk.blueScore.toLocaleString()} NXC)!`
      : `🏆 فاز ${winnerLabel} بتحدي الـ PK (${pk.redScore.toLocaleString()} مقابل ${pk.blueScore.toLocaleString()} NXC)${reason === 'manual' ? '!' : ' بانتهاء الوقت!'} 😅 الحكم على ${loserLabel}: ${pk.penaltyText}`;

  room.eventsLog.push({ id: crypto.randomUUID(), text: summaryText, createdAt: nowIso });
  room.roomChat.push({
    id: crypto.randomUUID(),
    uid: 'system-host',
    senderName: 'حكم PK ⚔️',
    senderLevel: 99,
    msgType: 'system',
    text: summaryText,
    createdAt: nowIso,
  });

  for (const client of wsClients) {
    if (client.kissRoomId === room.id && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify({ event: 'kiss:pk_resolved', roomId: room.id, pkBattle: pk }));
    }
  }
  broadcastRoomState(room);
}

function resolveLivePkBattle(room: ServerLiveRoom, reason: 'timeout' | 'manual' = 'timeout') {
  const timer = livePkTimers.get(room.id);
  if (timer) {
    clearTimeout(timer);
    livePkTimers.delete(room.id);
  }
  const pk = room.pkState;
  if (!pk || pk.status !== 'active') return;

  pk.active = false;
  pk.status = 'resolved';
  if (pk.hostScore > pk.opponentScore) {
    pk.winnerSide = 'host';
  } else if (pk.opponentScore > pk.hostScore) {
    pk.winnerSide = 'opponent';
  } else {
    pk.winnerSide = 'draw';
  }

  if (pk.winnerSide === 'draw') {
    pk.penaltyText = 'تعادل مشتعل! كلا الطرفين يرسلان قلباً لبعضهما على الهواء 🤝🔥';
  } else if (!pk.penaltyText) {
    pk.penaltyText = pickRandomPkPenalty();
  }

  const winnerName =
    pk.winnerSide === 'host'
      ? room.hostName
      : pk.winnerSide === 'opponent'
      ? pk.opponentName
      : 'تعادل';
  const loserName =
    pk.winnerSide === 'host'
      ? pk.opponentName
      : pk.winnerSide === 'opponent'
      ? room.hostName
      : null;

  const sysContent =
    pk.winnerSide === 'draw'
      ? `⚖️ انتهى تحدي الـ PK بالتعادل (${pk.hostScore.toLocaleString()} - ${pk.opponentScore.toLocaleString()} NXC)!`
      : `🏆 فاز "${winnerName}" في تحدي الـ PK (${pk.hostScore.toLocaleString()} مقابل ${pk.opponentScore.toLocaleString()} NXC)${reason === 'manual' ? '' : ' بانتهاء الوقت'}! 😅 الحكم على ${loserName}: ${pk.penaltyText}`;

  const sysComment: ServerLiveComment = {
    id: `lpk_${crypto.randomUUID().slice(0, 10)}`,
    authorUid: 'system',
    authorName: 'حكم PK ⚔️',
    authorLevel: 99,
    content: sysContent,
    kind: 'system',
    createdAt: new Date().toISOString(),
  };
  room.comments.push(sysComment);
  if (room.comments.length > 100) room.comments.shift();

  broadcastToLive(room.id, {
    event: 'live:comment',
    sessionId: room.id,
    comment: sysComment,
  });
  broadcastToLive(room.id, {
    event: 'live:pk_changed',
    sessionId: room.id,
    pkState: room.pkState,
  });
}

function broadcastToLive(sessionId: string, data: Record<string, unknown>) {
  const payload = JSON.stringify(data);
  for (const client of wsClients) {
    if (client.liveSessionId === sessionId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function broadcastToChat(convId: string, data: Record<string, unknown>) {
  const payload = JSON.stringify(data);
  for (const client of wsClients) {
    if (client.chatConvId === convId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

wss.on('connection', (ws) => {
  const meta: WsClientMeta = {
    ws,
    uid: '',
    displayName: 'زائر',
    username: 'guest',
    level: 1,
    kissRoomId: null,
    liveSessionId: null,
    chatConvId: null,
  };
  wsClients.add(meta);

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    const eventId = typeof msg.eventId === 'string' ? msg.eventId : '';
    if (eventId) {
      if (processedWsEvents.has(eventId)) return; // Prevent duplicate sensitive event execution
      processedWsEvents.add(eventId);
      if (processedWsEvents.size > 20000) processedWsEvents.clear();
    }

    const type = String(msg.type || '');
    if (type === 'auth:identify') {
      meta.uid = String(msg.uid || '').slice(0, 128);
      meta.displayName = String(msg.displayName || 'مستخدم').slice(0, 80);
      meta.username = String(msg.username || 'user').slice(0, 40);
      meta.level = Number(msg.level || 1) || 1;
      meta.avatarUrl = typeof msg.avatarUrl === 'string' && msg.avatarUrl.trim() ? msg.avatarUrl.slice(0, 250000) : undefined;
      if (meta.kissRoomId && meta.uid) {
        const activeRoom = kissRooms.get(meta.kissRoomId);
        const seated = activeRoom?.players.get(meta.uid);
        if (activeRoom && seated) {
          seated.displayName = meta.displayName;
          seated.username = meta.username;
          seated.level = meta.level;
          if (meta.avatarUrl) seated.avatarUrl = meta.avatarUrl;
          broadcastRoomState(activeRoom);
        }
      }
      ws.send(JSON.stringify({ event: 'auth:identified', uid: meta.uid }));
      return;
    }

    // NOX KISS Room Events (Bottle Spin + Arcade + Live Player Cards)
    if (type === 'kiss:join') {
      if (!meta.uid) return;
      const roomId = String(msg.roomId || '');
      const room = kissRooms.get(roomId);
      if (!room) {
        ws.send(JSON.stringify({ event: 'kiss:error', error: 'الغرفة غير موجودة.' }));
        return;
      }
      const registeredAcc = accountsByUid.get(meta.uid);
      const isAdultServer = registeredAcc ? registeredAcc.calculatedAge >= 18 : Boolean(msg.ageVerified18);
      if (room.gameType === 'bottle_spin' && (!isAdultServer || !msg.ageVerified18)) {
        ws.send(
          JSON.stringify({
            event: 'kiss:error',
            error: 'عذراً، غرف دوران الزجاجة (18+) مخصصة للبالغين فقط بناءً على العمر المسجل.',
          }),
        );
        return;
      }
      if (room.kickedUids.has(meta.uid)) {
        ws.send(JSON.stringify({ event: 'kiss:error', error: 'تم إخراجك من هذه الغرفة بواسطة المضيف.' }));
        return;
      }
      if (room.visibility === 'invite' && room.inviteCode && msg.inviteCode !== room.inviteCode && room.hostUid !== meta.uid) {
        ws.send(JSON.stringify({ event: 'kiss:error', error: 'هذه الغرفة مخصصة بالدعوة — أدخل رمز الدعوة الصحيح.' }));
        return;
      }
      if (!room.players.has(meta.uid) && room.players.size >= room.maxPlayers) {
        ws.send(JSON.stringify({ event: 'kiss:error', error: 'الغرفة ممتلئة (10/10 لاعبين) — يمنع دخول اللاعب الحادي عشر.' }));
        return;
      }

      if (meta.kissRoomId && meta.kissRoomId !== roomId) {
        const prev = kissRooms.get(meta.kissRoomId);
        if (prev) {
          prev.players.delete(meta.uid);
          broadcastRoomState(prev);
        }
      }
      meta.kissRoomId = roomId;

      const gender: 'male' | 'female' =
        registeredAcc?.gender ?? (msg.gender === 'female' ? 'female' : 'male');
      const hiddenIdentity = Boolean(msg.hiddenIdentity);
      const ageVerified18 = isAdultServer && Boolean(msg.ageVerified18);
      const avatarUrl =
        (typeof msg.avatarUrl === 'string' && msg.avatarUrl.trim() ? msg.avatarUrl.slice(0, 250000) : undefined) ||
        meta.avatarUrl ||
        registeredAcc?.avatarUrl;

      const requestedFrame = ALL_KISS_FRAMES.includes(msg.frameStyle as KissFrameStyle)
        ? (msg.frameStyle as KissFrameStyle)
        : registeredAcc?.activeFrame;

      const existingPlayer = room.players.get(meta.uid);
      if (existingPlayer) {
        existingPlayer.connected = true;
        existingPlayer.state = room.status === 'playing' ? 'Playing' : 'Active';
        existingPlayer.gender = gender;
        existingPlayer.hiddenIdentity = hiddenIdentity;
        existingPlayer.ageVerified18 = ageVerified18 || existingPlayer.ageVerified18;
        existingPlayer.displayName = meta.displayName || existingPlayer.displayName;
        if (requestedFrame) existingPlayer.frameStyle = requestedFrame;
        if (avatarUrl) existingPlayer.avatarUrl = avatarUrl;
      } else {
        const takenSeats = new Set(Array.from(room.players.values()).map((p) => p.seat));
        let seat = 1;
        while (takenSeats.has(seat) && seat <= room.maxPlayers) seat += 1;
        room.players.set(meta.uid, {
          uid: meta.uid,
          displayName: meta.displayName,
          username: meta.username,
          gender,
          seat,
          score: 0,
          level: registeredAcc?.level ?? meta.level ?? 1,
          giftsReceived: 0,
          frameStyle: requestedFrame || (gender === 'female' ? 'neon_rose' : 'sapphire_crown'),
          ready: true,
          connected: true,
          state: 'Active',
          camOn: false,
          micOn: false,
          hiddenIdentity,
          revealedToPair: false,
          ageVerified18,
          avatarUrl,
        });
        if (room.hostUid === 'system-host' || !room.players.has(room.hostUid)) {
          room.hostUid = meta.uid;
          room.hostName = meta.displayName;
        }
        room.eventsLog.push({
          id: crypto.randomUUID(),
          text: `انضم ${hiddenIdentity ? `لاعب مقنع #${seat}` : meta.displayName} (${gender === 'male' ? 'ولد' : 'بنت'}) إلى المقعد #${seat}`,
          createdAt: new Date().toISOString(),
        });
      }
      if (!room.activeTurnUid || !room.players.has(room.activeTurnUid)) {
        room.activeTurnUid = getNextTurnUid(room);
      }
      broadcastRoomState(room);
      return;
    }

    if (type === 'kiss:leave' && meta.kissRoomId) {
      const room = kissRooms.get(meta.kissRoomId);
      if (room && meta.uid) {
        room.players.delete(meta.uid);
        if (room.activePair && (room.activePair.actorUid === meta.uid || room.activePair.targetUid === meta.uid)) {
          room.pairConsent = null;
          room.activePair = null;
          room.roundExpiresAt = null;
        }
        if (room.activeTurnUid === meta.uid) {
          room.activeTurnUid = getNextTurnUid(room);
        }
        room.eventsLog.push({
          id: crypto.randomUUID(),
          text: `غادر ${meta.displayName} الغرفة (Left)`,
          createdAt: new Date().toISOString(),
        });
        if (room.hostUid === meta.uid && room.players.size > 0) {
          const nextHost = Array.from(room.players.values())[0];
          room.hostUid = nextHost.uid;
          room.hostName = nextHost.displayName;
        }
        broadcastRoomState(room);
      }
      meta.kissRoomId = null;
      return;
    }

    if (type === 'kiss:action' && meta.kissRoomId && meta.uid) {
      const room = kissRooms.get(meta.kissRoomId);
      if (!room || !room.players.has(meta.uid)) return;
      const action = String(msg.action || '');
      const player = room.players.get(meta.uid)!;
      const isHost = room.hostUid === meta.uid;
      const isMod = isHost || room.moderators.has(meta.uid);

      if (action === 'toggle_media') {
        if (typeof msg.camOn === 'boolean') player.camOn = msg.camOn;
        if (typeof msg.micOn === 'boolean') player.micOn = msg.micOn;
      } else if (action === 'toggle_hidden_identity') {
        player.hiddenIdentity = Boolean(msg.hiddenIdentity);
      } else if (action === 'player_state') {
        if (msg.state === 'Away' || msg.state === 'Active') {
          player.state = msg.state;
          if (msg.state === 'Away' && room.activeTurnUid === player.uid) {
            room.activeTurnUid = getNextTurnUid(room, player.uid);
          }
        }
      } else if (action === 'frame_select') {
        const style = String(msg.frameStyle || '') as KissFrameStyle;
        if (ALL_KISS_FRAMES.includes(style)) {
          player.frameStyle = style;
        }
      } else if (action === 'card_emote') {
        const emote = String(msg.emote || '').slice(0, 24);
        if (emote) {
          const payload = JSON.stringify({
            event: 'kiss:card_emote',
            roomId: room.id,
            userId: player.uid,
            emote,
          });
          for (const client of wsClients) {
            if (client.kissRoomId === room.id && client.ws.readyState === WebSocket.OPEN) {
              client.ws.send(payload);
            }
          }
        }
        return;
      } else if (action === 'music_control') {
        const canControlMusic = room.musicState.controlPermission === 'everyone' || isMod;
        if (!canControlMusic) {
          ws.send(JSON.stringify({ event: 'kiss:error', error: 'تحكم الموسيقى مقصور حالياً على المضيف والمشرفين.' }));
          return;
        }
        const queueLen = Math.max(1, room.musicState.queue.length);
        let nextIdx = room.musicState.trackIndex;
        if (msg.nextTrack) nextIdx = (room.musicState.trackIndex + 1) % queueLen;
        else if (msg.prevTrack) nextIdx = (room.musicState.trackIndex - 1 + queueLen) % queueLen;
        else if (typeof msg.trackIndex === 'number' && msg.trackIndex >= 0) {
          nextIdx = msg.trackIndex % queueLen;
        }
        const nextPlay =
          typeof msg.isPlaying === 'boolean' ? msg.isPlaying : room.musicState.isPlaying;
        const nextVol =
          typeof msg.volume === 'number' ? Math.max(0, Math.min(100, Math.round(msg.volume))) : room.musicState.volume;
        const nextPos =
          typeof msg.positionSec === 'number'
            ? Math.max(0, Math.round(msg.positionSec))
            : nextIdx !== room.musicState.trackIndex
            ? 0
            : room.musicState.positionSec;
        const nextPerm =
          isHost && (msg.controlPermission === 'host_only' || msg.controlPermission === 'everyone')
            ? msg.controlPermission
            : room.musicState.controlPermission;

        room.musicState = {
          ...room.musicState,
          trackIndex: nextIdx,
          isPlaying: nextPlay,
          volume: nextVol,
          positionSec: nextPos,
          controlPermission: nextPerm,
          updatedBy: player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName,
        };
      } else if (action === 'music_queue_add') {
        const canControlMusic = room.musicState.controlPermission === 'everyone' || isMod;
        if (!canControlMusic) {
          ws.send(JSON.stringify({ event: 'kiss:error', error: 'إضافة الأغاني مقصورة حالياً على المضيف والمشرفين.' }));
          return;
        }
        const rawTrack = (msg.track || {}) as Record<string, unknown>;
        const title = String(rawTrack.title || '').trim().slice(0, 90);
        const mediaRef = String(rawTrack.mediaRef || '').trim().slice(0, 500);
        if (!title || !mediaRef) return;
        const sourceType =
          rawTrack.sourceType === 'youtube' || rawTrack.sourceType === 'itunes_preview'
            ? rawTrack.sourceType
            : 'synth';
        const newTrack: RoomMusicTrack = {
          id: `trk_${crypto.randomUUID().slice(0, 8)}`,
          title,
          artist: String(rawTrack.artist || 'NOX Music').slice(0, 60),
          duration: String(rawTrack.duration || '03:00').slice(0, 12),
          durationSec: Number(rawTrack.durationSec) > 0 ? Number(rawTrack.durationSec) : 180,
          sourceType,
          mediaRef,
          artworkUrl: typeof rawTrack.artworkUrl === 'string' ? rawTrack.artworkUrl.slice(0, 500) : undefined,
          addedByName: player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName,
        };
        if (room.musicState.queue.length >= 30) {
          room.musicState.queue.shift();
        }
        room.musicState.queue.push(newTrack);
        if (msg.playNow) {
          room.musicState.trackIndex = room.musicState.queue.length - 1;
          room.musicState.isPlaying = true;
          room.musicState.positionSec = 0;
        }
        room.musicState.updatedBy = newTrack.addedByName;
      } else if (action === 'music_queue_remove') {
        const canControlMusic = room.musicState.controlPermission === 'everyone' || isMod;
        if (!canControlMusic || room.musicState.queue.length <= 1) return;
        const trackId = String(msg.trackId || '');
        const idx = room.musicState.queue.findIndex((t) => t.id === trackId);
        if (idx >= 0) {
          room.musicState.queue.splice(idx, 1);
          if (room.musicState.trackIndex >= room.musicState.queue.length) {
            room.musicState.trackIndex = 0;
          }
        }
      } else if (action === 'room_chat') {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 300) : '';
        if (text) {
          room.roomChat.push({
            id: crypto.randomUUID(),
            uid: player.uid,
            senderName: player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName,
            senderLevel: player.level,
            senderAvatar: player.hiddenIdentity ? undefined : player.avatarUrl,
            senderGender: player.gender,
            isRoomHost: isHost || room.moderators.has(player.uid),
            msgType: 'chat',
            text,
            createdAt: new Date().toISOString(),
          });
        }
      } else if (action === 'pin_message' && isMod) {
        const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
        room.pinnedMessageId = messageId && room.pinnedMessageId !== messageId ? messageId : null;
      } else if (action === 'delete_message') {
        const messageId = String(msg.messageId || '');
        const idx = room.roomChat.findIndex((m) => m.id === messageId);
        if (idx >= 0 && (isMod || room.roomChat[idx].uid === meta.uid)) {
          room.roomChat.splice(idx, 1);
          if (room.pinnedMessageId === messageId) room.pinnedMessageId = null;
        }
      } else if (action === 'room_settings' && isHost) {
        if (typeof msg.title === 'string' && msg.title.trim().length >= 2) {
          room.title = msg.title.trim().slice(0, 80);
        }
        if (typeof msg.backgroundPreset === 'string' && msg.backgroundPreset) {
          room.backgroundPreset = msg.backgroundPreset.slice(0, 40);
        }
        if (typeof msg.backgroundUrl === 'string') {
          room.backgroundUrl = msg.backgroundUrl ? msg.backgroundUrl.slice(0, 2_200_000) : undefined;
        }
        room.eventsLog.push({
          id: crypto.randomUUID(),
          text: `🎨 قام المضيف بتحديث إعدادات وخلفية الغرفة`,
          createdAt: new Date().toISOString(),
        });
      } else if (action === 'host_toggle_mod' && isHost) {
        const targetUid = String(msg.targetUid || '');
        if (targetUid && targetUid !== room.hostUid && room.players.has(targetUid)) {
          if (room.moderators.has(targetUid)) {
            room.moderators.delete(targetUid);
            room.players.get(targetUid)!.isModerator = false;
          } else {
            room.moderators.add(targetUid);
            room.players.get(targetUid)!.isModerator = true;
          }
        }
      } else if (action === 'private_whisper') {
        const targetUid = String(msg.targetUid || '');
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 300) : '';
        if (targetUid && text && room.players.has(targetUid)) {
          const whisperPayload = JSON.stringify({
            event: 'kiss:whisper',
            roomId: room.id,
            whisper: {
              id: crypto.randomUUID(),
              senderUid: player.uid,
              targetUid,
              senderName: player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName,
              senderAvatar: player.hiddenIdentity ? undefined : player.avatarUrl,
              text,
              createdAt: new Date().toISOString(),
            },
          });
          for (const client of wsClients) {
            if (
              client.kissRoomId === room.id &&
              (client.uid === player.uid || client.uid === targetUid) &&
              client.ws.readyState === WebSocket.OPEN
            ) {
              client.ws.send(whisperPayload);
            }
          }
        }
        return;
      } else if ((action === 'host_kick' || action === 'host_ban') && isMod) {
        const targetUid = String(msg.targetUid || '');
        const kicked = room.players.get(targetUid);
        if (kicked && targetUid !== meta.uid && targetUid !== room.hostUid) {
          kicked.state = 'Kicked';
          room.players.delete(targetUid);
          room.kickedUids.add(targetUid);
          if (room.activePair && (room.activePair.actorUid === targetUid || room.activePair.targetUid === targetUid)) {
            room.activePair = null;
            room.pairConsent = null;
            room.spinPhase = 'idle';
          }
          if (room.activeTurnUid === targetUid) {
            room.activeTurnUid = getNextTurnUid(room);
          }
          const verb = action === 'host_ban' ? 'بحظر' : 'بإخراج';
          room.eventsLog.push({
            id: crypto.randomUUID(),
            text: `قام ${isHost ? 'المضيف' : 'المشرف'} ${verb} ${kicked.displayName}`,
            createdAt: new Date().toISOString(),
          });
          for (const client of wsClients) {
            if (client.kissRoomId === room.id && client.uid === targetUid && client.ws.readyState === WebSocket.OPEN) {
              client.kissRoomId = null;
              client.ws.send(JSON.stringify({ event: 'kiss:kicked', roomId: room.id, reason: 'تم إبعادك من الغرفة.' }));
            }
          }
        }
      } else if (action === 'spin_bottle' && room.gameType === 'bottle_spin') {
        if (room.activePair && !room.activePair.kissSent) {
          ws.send(JSON.stringify({ event: 'kiss:error', error: 'هناك جولة جارية حالياً — أكمل الاختيار أو التمرير أولاً.' }));
          return;
        }
        const turnPlayer = room.activeTurnUid ? room.players.get(room.activeTurnUid) : undefined;
        const turnPlayerEligible = Boolean(
          turnPlayer && turnPlayer.connected && turnPlayer.state !== 'Away' && turnPlayer.state !== 'Disconnected' && turnPlayer.state !== 'Kicked',
        );
        const actorUid = turnPlayerEligible && turnPlayer ? turnPlayer.uid : player.uid;
        if (turnPlayerEligible && turnPlayer && meta.uid !== turnPlayer.uid && !isMod) {
          ws.send(
            JSON.stringify({
              event: 'kiss:error',
              error: `الدور الآن على ${turnPlayer.hiddenIdentity ? `لاعب #${turnPlayer.seat}` : turnPlayer.displayName} لتدوير الزجاجة.`,
            }),
          );
          return;
        }

        const pair = selectOppositeGenderPair(room, actorUid);
        if (!pair) {
          ws.send(
            JSON.stringify({
              event: 'kiss:error',
              error: 'يتطلب دوران الزجاجة وجود لاعبين متصلين على الأقل في الغرفة.',
            }),
          );
          return;
        }
        room.status = 'playing';
        room.roundNumber += 1;
        room.activeTurnUid = pair.actor.uid;
        room.spinPhase = 'awaiting_decision';
        room.lastOutcome = null;
        const sortedSeats = Array.from(room.players.values()).sort((a, b) => a.seat - b.seat);
        const targetSlotIdx = Math.max(0, sortedSeats.findIndex((p) => p.uid === pair.target.uid));
        const slotAngle = getBottleSlotAngleDeg(targetSlotIdx);
        room.targetAngleDeg = Math.ceil((room.targetAngleDeg + 1) / 360) * 360 + 1440 + slotAngle;
        const challengePrompt = CHALLENGE_PROMPTS[crypto.randomInt(0, CHALLENGE_PROMPTS.length)];
        room.activePair = {
          actorUid: pair.actor.uid,
          targetUid: pair.target.uid,
          kissSent: false,
          actorKissAgreed: false,
          targetKissAgreed: false,
          passed: false,
          challengePrompt,
          challengeAccepted: false,
        };
        room.lastPairKey = `${pair.actor.uid}:${pair.target.uid}`;
        room.roundExpiresAt = new Date(Date.now() + 30 * 1000).toISOString();
        room.pairConsent = {
          actorAudio: false,
          actorVideo: false,
          targetAudio: false,
          targetVideo: false,
          actorReveal: !pair.actor.hiddenIdentity,
          targetReveal: !pair.target.hiddenIdentity,
          callActive: false,
          channelName: null,
        };
        for (const p of room.players.values()) {
          if (p.connected && p.state !== 'Away') {
            p.state = p.uid === pair.actor.uid || p.uid === pair.target.uid ? 'Playing' : 'Active';
          }
        }
        const actorLabel = pair.actor.hiddenIdentity ? `لاعب #${pair.actor.seat}` : pair.actor.displayName;
        const targetLabel = pair.target.hiddenIdentity ? `لاعب #${pair.target.seat}` : pair.target.displayName;
        const actorTag = pair.actor.gender === 'male' ? '♂' : '♀';
        const targetTag = pair.target.gender === 'male' ? '♂' : '♀';
        const sysText = pair.matchedOppositeGender
          ? `🍾 دارت الزجاجة! ${actorTag} ${actorLabel} ⇄ ${targetTag} ${targetLabel}`
          : `🍾 دارت الزجاجة! ${actorLabel} ⇄ ${targetLabel} (بانتظار انضمام جنس مقابل)`;
        room.eventsLog.push({ id: crypto.randomUUID(), text: sysText, createdAt: new Date().toISOString() });
        room.roomChat.push({
          id: crypto.randomUUID(),
          uid: 'system-host',
          senderName: 'NOX KISS ⚡',
          senderLevel: 99,
          msgType: 'system',
          text: sysText,
          createdAt: new Date().toISOString(),
        });
      } else if (action === 'virtual_kiss' && room.activePair) {
        const isActor = meta.uid === room.activePair.actorUid;
        const isTarget = meta.uid === room.activePair.targetUid;
        if (isActor || isTarget) {
          if (isActor) room.activePair.actorKissAgreed = true;
          if (isTarget) room.activePair.targetKissAgreed = true;
          if (room.activePair.actorKissAgreed && room.activePair.targetKissAgreed && !room.activePair.kissSent) {
            room.activePair.kissSent = true;
            room.spinPhase = 'resolved';
            room.lastOutcome = 'kiss';
            room.kissCount += 1;
            const actor = room.players.get(room.activePair.actorUid);
            const target = room.players.get(room.activePair.targetUid);
            if (actor) actor.score += 15;
            if (target) target.score += 15;
            const sysText = `💋 تمت القبلة الافتراضية بموافقة الطرفين في الجولة #${room.roundNumber} (+15 XP)`;
            room.eventsLog.push({ id: crypto.randomUUID(), text: sysText, createdAt: new Date().toISOString() });
            room.roomChat.push({
              id: crypto.randomUUID(),
              uid: 'system-host',
              senderName: 'NOX KISS ⚡',
              senderLevel: 99,
              msgType: 'system',
              text: sysText,
              createdAt: new Date().toISOString(),
            });
            for (const client of wsClients) {
              if (client.kissRoomId === room.id && client.ws.readyState === WebSocket.OPEN) {
                client.ws.send(
                  JSON.stringify({
                    event: 'kiss:spin_resolved',
                    roomId: room.id,
                    outcome: 'kiss',
                    actorUid: room.activePair.actorUid,
                    targetUid: room.activePair.targetUid,
                  }),
                );
              }
            }
          } else if (!room.activePair.kissSent) {
            room.eventsLog.push({
              id: crypto.randomUUID(),
              text: `💗 وافق ${player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName} على القبلة — بانتظار موافقة الطرف الآخر`,
              createdAt: new Date().toISOString(),
            });
          }
        }
      } else if (action === 'accept_challenge' && room.activePair) {
        if (meta.uid === room.activePair.actorUid || meta.uid === room.activePair.targetUid) {
          if (!room.activePair.challengeAccepted) {
            room.activePair.challengeAccepted = true;
            player.score += 10;
            room.eventsLog.push({
              id: crypto.randomUUID(),
              text: `⚡ قبل ${player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName} التحدي (+10 XP)`,
              createdAt: new Date().toISOString(),
            });
          }
        }
      } else if (action === 'end_round' && room.activePair) {
        if (
          meta.uid === room.activePair.actorUid ||
          meta.uid === room.activePair.targetUid ||
          isMod
        ) {
          const prevTargetUid = room.activePair.targetUid;
          const prevActorUid = room.activePair.actorUid;
          room.activePair = null;
          room.pairConsent = null;
          room.roundExpiresAt = null;
          room.spinPhase = 'idle';
          room.status = 'waiting';
          for (const p of room.players.values()) {
            if (p.state === 'Playing') p.state = 'Active';
          }
          const targetPlayer = room.players.get(prevTargetUid);
          room.activeTurnUid =
            targetPlayer && targetPlayer.connected && targetPlayer.state !== 'Away'
              ? prevTargetUid
              : getNextTurnUid(room, prevActorUid);
          const nextTurnPlayer = room.activeTurnUid ? room.players.get(room.activeTurnUid) : null;
          room.eventsLog.push({
            id: crypto.randomUUID(),
            text: `⏹️ انتهت الجولة #${room.roundNumber}${
              nextTurnPlayer ? ` — الدور الآن على ${nextTurnPlayer.hiddenIdentity ? `لاعب #${nextTurnPlayer.seat}` : nextTurnPlayer.displayName}` : ''
            }`,
            createdAt: new Date().toISOString(),
          });
        }
      } else if (action === 'pass_turn' && room.activePair) {
        if (meta.uid === room.activePair.actorUid || meta.uid === room.activePair.targetUid) {
          const actorUid = room.activePair.actorUid;
          const targetUid = room.activePair.targetUid;
          room.passCount += 1;
          room.lastOutcome = 'pass';
          room.spinPhase = 'resolved';
          room.pairConsent = null;
          room.roundExpiresAt = null;
          room.activePair = null;
          room.status = 'waiting';
          for (const p of room.players.values()) {
            if (p.state === 'Playing') p.state = 'Active';
          }
          const targetPlayer = room.players.get(targetUid);
          room.activeTurnUid =
            targetPlayer && targetPlayer.connected && targetPlayer.state !== 'Away'
              ? targetUid
              : getNextTurnUid(room, actorUid);
          room.eventsLog.push({
            id: crypto.randomUUID(),
            text: `⏭️ اختار ${player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName} التمرير / الرفض — بدون أي خصم NXC.`,
            createdAt: new Date().toISOString(),
          });
          for (const client of wsClients) {
            if (client.kissRoomId === room.id && client.ws.readyState === WebSocket.OPEN) {
              client.ws.send(
                JSON.stringify({
                  event: 'kiss:spin_resolved',
                  roomId: room.id,
                  outcome: 'pass',
                  actorUid,
                  targetUid,
                }),
              );
            }
          }
        }
      } else if (action === 'consent_update' && room.activePair && room.pairConsent) {
        const isActor = meta.uid === room.activePair.actorUid;
        const isTarget = meta.uid === room.activePair.targetUid;
        if (isActor || isTarget) {
          if (typeof msg.audio === 'boolean') {
            if (isActor) room.pairConsent.actorAudio = msg.audio;
            else room.pairConsent.targetAudio = msg.audio;
          }
          if (typeof msg.video === 'boolean') {
            if (isActor) room.pairConsent.actorVideo = msg.video;
            else room.pairConsent.targetVideo = msg.video;
          }
          if (typeof msg.reveal === 'boolean') {
            if (isActor) room.pairConsent.actorReveal = msg.reveal;
            else room.pairConsent.targetReveal = msg.reveal;
          }
          if (msg.endCall === true) {
            room.pairConsent.actorAudio = false;
            room.pairConsent.actorVideo = false;
            room.pairConsent.targetAudio = false;
            room.pairConsent.targetVideo = false;
            room.pairConsent.callActive = false;
            room.pairConsent.channelName = null;
            room.eventsLog.push({
              id: crypto.randomUUID(),
              text: `📵 أنهى ${player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName} اتصال الجولة.`,
              createdAt: new Date().toISOString(),
            });
          } else {
            const bothAudio = room.pairConsent.actorAudio && room.pairConsent.targetAudio;
            const bothVideo = room.pairConsent.actorVideo && room.pairConsent.targetVideo;
            const prevActive = room.pairConsent.callActive;
            room.pairConsent.callActive = bothAudio || bothVideo;
            if (room.pairConsent.callActive && !room.pairConsent.channelName) {
              room.pairConsent.channelName = `kiss_${room.id}_r${room.roundNumber}`;
            }
            if (!prevActive && room.pairConsent.callActive) {
              room.eventsLog.push({
                id: crypto.randomUUID(),
                text: `📞 تم تفعيل الاتصال المتبادل بموافقة الطرفين (${bothVideo ? 'فيديو' : ''}${bothVideo && bothAudio ? ' + ' : ''}${bothAudio ? 'صوت' : ''}) عبر Agora`,
                createdAt: new Date().toISOString(),
              });
            }
          }
        }
      } else if (action === 'pk_start') {
        const canLaunchPk =
          isMod ||
          room.hostUid === 'system-host' ||
          String(msg.redUid || '') === meta.uid ||
          String(msg.blueUid || '') === meta.uid;
        if (!canLaunchPk) {
          ws.send(JSON.stringify({ event: 'kiss:error', error: 'بدء تحدي PK متاح للمضيف أو المتنافسين فقط.' }));
          return;
        }
        if (room.pkBattle?.status === 'active') {
          ws.send(JSON.stringify({ event: 'kiss:error', error: 'يوجد تحدي PK نشط حالياً في الغرفة.' }));
          return;
        }
        const seatedPlayers = Array.from(room.players.values())
          .filter((p) => p.connected && p.state !== 'Kicked')
          .sort((a, b) => a.seat - b.seat);
        const requestedRedUid = String(msg.redUid || meta.uid);
        const redPlayer = room.players.get(requestedRedUid) || seatedPlayers[0] || player;
        const requestedBlueUid = String(msg.blueUid || '');
        const bluePlayer =
          (requestedBlueUid && requestedBlueUid !== redPlayer.uid ? room.players.get(requestedBlueUid) : undefined) ||
          seatedPlayers.find((p) => p.uid !== redPlayer.uid);

        if (!redPlayer || !bluePlayer || redPlayer.uid === bluePlayer.uid) {
          ws.send(
            JSON.stringify({
              event: 'kiss:error',
              error: 'يتطلب تحدي الـ PK وجود لاعبين مختلفين في الغرفة لبدء المواجهة.',
            }),
          );
          return;
        }

        const rawDuration = Number(msg.durationSec);
        const durationSec = rawDuration === 60 || rawDuration === 300 ? rawDuration : 180;
        const customPenalty = typeof msg.penaltyText === 'string' ? msg.penaltyText.trim().slice(0, 160) : '';
        const penaltyText = customPenalty || pickRandomPkPenalty();
        const redLabel = redPlayer.hiddenIdentity ? `مقنع #${redPlayer.seat}` : redPlayer.displayName;
        const blueLabel = bluePlayer.hiddenIdentity ? `مقنع #${bluePlayer.seat}` : bluePlayer.displayName;
        const now = Date.now();

        const oldTimer = kissPkTimers.get(room.id);
        if (oldTimer) clearTimeout(oldTimer);

        room.pkBattle = {
          active: true,
          status: 'active',
          redUid: redPlayer.uid,
          redName: redLabel,
          redAvatar: redPlayer.hiddenIdentity ? undefined : redPlayer.avatarUrl,
          redLevel: redPlayer.level,
          redScore: 0,
          blueUid: bluePlayer.uid,
          blueName: blueLabel,
          blueAvatar: bluePlayer.hiddenIdentity ? undefined : bluePlayer.avatarUrl,
          blueLevel: bluePlayer.level,
          blueScore: 0,
          startedAt: new Date(now).toISOString(),
          endsAt: new Date(now + durationSec * 1000).toISOString(),
          durationSec,
          winnerSide: null,
          penaltyText,
          penaltyCompleted: false,
        };

        const timer = setTimeout(() => resolveKissPkBattle(room, 'timeout'), durationSec * 1000);
        kissPkTimers.set(room.id, timer);

        const mins = Math.round(durationSec / 60);
        const startText = `⚔️ بدأ تحدي PK مباشر لمدة ${mins} دقيقة: 🔴 ${redLabel} ضد 🔵 ${blueLabel} · الحكم على الخاسر: ${penaltyText}`;
        room.eventsLog.push({ id: crypto.randomUUID(), text: startText, createdAt: new Date().toISOString() });
        room.roomChat.push({
          id: crypto.randomUUID(),
          uid: 'system-host',
          senderName: 'حكم PK ⚔️',
          senderLevel: 99,
          msgType: 'system',
          text: startText,
          createdAt: new Date().toISOString(),
        });
      } else if (action === 'pk_end') {
        const pk = room.pkBattle;
        if (
          pk?.status === 'active' &&
          (isMod || room.hostUid === 'system-host' || meta.uid === pk.redUid || meta.uid === pk.blueUid)
        ) {
          resolveKissPkBattle(room, 'manual');
          return;
        }
      } else if (action === 'pk_penalty_done') {
        const pk = room.pkBattle;
        if (pk?.status === 'resolved' && !pk.penaltyCompleted) {
          pk.penaltyCompleted = true;
          const actorLabel = player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName;
          const doneMsg = `😂 تم تأكيد تنفيذ الحكم الفكاهي بواسطة ${actorLabel}: "${pk.penaltyText}"!`;
          room.eventsLog.push({ id: crypto.randomUUID(), text: doneMsg, createdAt: new Date().toISOString() });
          room.roomChat.push({
            id: crypto.randomUUID(),
            uid: player.uid,
            senderName: actorLabel,
            senderLevel: player.level,
            senderAvatar: player.hiddenIdentity ? undefined : player.avatarUrl,
            msgType: 'system',
            text: doneMsg,
            createdAt: new Date().toISOString(),
          });
        }
      } else if (action === 'pk_clear') {
        const oldTimer = kissPkTimers.get(room.id);
        if (oldTimer) {
          clearTimeout(oldTimer);
          kissPkTimers.delete(room.id);
        }
        room.pkBattle = createEmptyKissPkBattle();
      } else if (action === 'send_gift_event') {
        const giftName = String(msg.giftName || 'هدية نوكس').slice(0, 60);
        const amountNxc = Number(msg.amountNxc || 0);
        const targetName = String(msg.targetName || room.hostName).slice(0, 60);
        const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
        const iconKey = typeof msg.iconKey === 'string' ? msg.iconKey.slice(0, 32) : 'gift';
        if (targetUid && room.players.has(targetUid)) {
          room.players.get(targetUid)!.giftsReceived += amountNxc;
        }
        if (room.pkBattle?.status === 'active') {
          if (room.pkBattle.endsAt && Date.now() >= new Date(room.pkBattle.endsAt).getTime()) {
            resolveKissPkBattle(room, 'timeout');
          } else if (targetUid && targetUid === room.pkBattle.redUid) {
            room.pkBattle.redScore += amountNxc;
          } else if (targetUid && targetUid === room.pkBattle.blueUid) {
            room.pkBattle.blueScore += amountNxc;
          }
        }
        const senderLabel = player.hiddenIdentity ? `لاعب #${player.seat}` : player.displayName;
        const createdAt = new Date().toISOString();
        const giftEvt = {
          id: crypto.randomUUID(),
          senderName: senderLabel,
          giftName,
          amountNxc,
          targetName,
          iconKey,
          createdAt,
        };
        room.lastGiftBroadcast = giftEvt;
        const giftText = `🎁 أرسل ${senderLabel} "${giftName}" (${amountNxc} NXC) إلى ${targetName}`;
        room.eventsLog.push({
          id: crypto.randomUUID(),
          text: giftText,
          createdAt,
        });
        room.roomChat.push({
          id: crypto.randomUUID(),
          uid: player.uid,
          senderName: senderLabel,
          senderLevel: player.level,
          senderAvatar: player.hiddenIdentity ? undefined : player.avatarUrl,
          senderGender: player.gender,
          msgType: 'gift',
          text: giftText,
          createdAt,
        });
        for (const client of wsClients) {
          if (client.kissRoomId === room.id && client.ws.readyState === WebSocket.OPEN) {
            client.ws.send(JSON.stringify({ event: 'kiss:gift_burst', roomId: room.id, giftEvent: giftEvt }));
          }
        }
      } else if (action === 'draw_challenge') {
        const reqKind = msg.kind === 'truth' || msg.kind === 'dare' ? msg.kind : undefined;
        const pool = reqKind
          ? PARTY_CHALLENGES_DECK.filter((c) => c.kind === reqKind)
          : PARTY_CHALLENGES_DECK;
        const picked = pool[crypto.randomInt(0, pool.length)];
        const targetUid =
          room.activePair?.targetUid ||
          room.activeTurnUid ||
          player.uid;
        const targetPlayer = room.players.get(targetUid) || player;
        const targetLabel = targetPlayer.hiddenIdentity
          ? `لاعب #${targetPlayer.seat}`
          : targetPlayer.displayName;
        room.partyChallenge = {
          id: crypto.randomUUID(),
          kind: picked.kind,
          prompt: picked.prompt,
          assignedUid: targetPlayer.uid,
          assignedName: targetLabel,
          completed: false,
          updatedAt: new Date().toISOString(),
        };
        const kindLabel = picked.kind === 'truth' ? 'صراحة 🎭' : 'تحدي 🔥';
        const text = `🃏 بطاقة ${kindLabel} موجهة إلى ${targetLabel}: "${picked.prompt}"`;
        room.eventsLog.push({ id: crypto.randomUUID(), text, createdAt: new Date().toISOString() });
        room.roomChat.push({
          id: crypto.randomUUID(),
          uid: 'system-host',
          senderName: 'بطاقة الحفلة 🃏',
          senderLevel: 99,
          msgType: 'system',
          text,
          createdAt: new Date().toISOString(),
        });
      } else if (action === 'complete_challenge' && room.partyChallenge && !room.partyChallenge.completed) {
        room.partyChallenge.completed = true;
        room.partyChallenge.updatedAt = new Date().toISOString();
        const finisher =
          (room.partyChallenge.assignedUid && room.players.get(room.partyChallenge.assignedUid)) || player;
        finisher.score += 15;
        const finisherLabel = finisher.hiddenIdentity ? `لاعب #${finisher.seat}` : finisher.displayName;
        const text = `✅ أنجز ${finisherLabel} بطاقة الصراحة والتحدي وحصل على +15 نقطة غرفة!`;
        room.eventsLog.push({ id: crypto.randomUUID(), text, createdAt: new Date().toISOString() });
        room.roomChat.push({
          id: crypto.randomUUID(),
          uid: finisher.uid,
          senderName: finisherLabel,
          senderLevel: finisher.level,
          senderAvatar: finisher.hiddenIdentity ? undefined : finisher.avatarUrl,
          msgType: 'system',
          text,
          createdAt: new Date().toISOString(),
        });
      } else if (action === 'clear_challenge') {
        room.partyChallenge = null;
      } else if (action === 'start_round' && isHost) {
        room.status = 'playing';
        room.roundNumber += 1;
        room.eventsLog.push({
          id: crypto.randomUUID(),
          text: `بدأ المضيف الجولة #${room.roundNumber}`,
          createdAt: new Date().toISOString(),
        });
      }
      broadcastRoomState(room);
      return;
    }

    // NOX CHAT Real-Time Events (Typing, Messages, Agora Calls)
    if (type === 'chat:subscribe') {
      meta.chatConvId = String(msg.convId || '').slice(0, 128);
      return;
    }

    if (type === 'chat:typing' && meta.chatConvId && meta.uid) {
      broadcastToChat(meta.chatConvId, {
        event: 'chat:typing',
        convId: meta.chatConvId,
        uid: meta.uid,
        displayName: meta.displayName,
        isTyping: Boolean(msg.isTyping),
      });
      return;
    }

    if (type === 'chat:message' && meta.chatConvId && meta.uid) {
      broadcastToChat(meta.chatConvId, {
        event: 'chat:message',
        convId: meta.chatConvId,
        message: msg.message,
      });
      return;
    }

    if (type === 'chat:message_edit' && meta.chatConvId && meta.uid) {
      const messageId = String(msg.messageId || '').slice(0, 128);
      const content = String(msg.content || '').trim().slice(0, 2000);
      const editedAt = String(msg.editedAt || new Date().toISOString());
      if (messageId && content) {
        broadcastToChat(meta.chatConvId, {
          event: 'chat:message_edited',
          convId: meta.chatConvId,
          messageId,
          senderUid: meta.uid,
          content,
          editedAt,
        });
      }
      return;
    }

    if (type === 'chat:message_view_once' && meta.chatConvId && meta.uid) {
      const messageId = String(msg.messageId || '').slice(0, 128);
      const viewedOnceAt = String(msg.viewedOnceAt || new Date().toISOString());
      if (messageId) {
        broadcastToChat(meta.chatConvId, {
          event: 'chat:message_viewed',
          convId: meta.chatConvId,
          messageId,
          viewedOnceBy: meta.uid,
          viewedOnceAt,
        });
      }
      return;
    }

    if (type === 'chat:call_invite' && meta.chatConvId && meta.uid) {
      const callType = msg.callType === 'video' || msg.callType === 'group' ? msg.callType : 'audio';
      const channelName = `chat_${meta.chatConvId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 32)}_${Date.now().toString(36)}`;
      const agoraRes = issueServerAgoraToken({
        channelName,
        uid: meta.uid,
        module: 'chat',
      });
      const callRecord: ChatCallLogEntry = {
        id: `call_${crypto.randomUUID().slice(0, 8)}`,
        convId: meta.chatConvId,
        callerUid: meta.uid,
        callerName: meta.displayName,
        callType,
        channelName,
        agoraProjectId: agoraRes?.projectId,
        status: 'ringing',
        startedAt: new Date().toISOString(),
      };
      chatCallLogs.push(callRecord);
      broadcastToChat(meta.chatConvId, {
        event: 'chat:call_invite',
        convId: meta.chatConvId,
        call: callRecord,
        agora: agoraRes,
      });
      return;
    }

    if (type === 'chat:call_accept' && meta.chatConvId && meta.uid) {
      const callId = String(msg.callId || '');
      const rec = chatCallLogs.find((c) => c.id === callId);
      if (rec) rec.status = 'active';
      broadcastToChat(meta.chatConvId, {
        event: 'chat:call_accept',
        convId: meta.chatConvId,
        callId,
        uid: meta.uid,
        displayName: meta.displayName,
      });
      return;
    }

    if (type === 'chat:call_reject' && meta.chatConvId && meta.uid) {
      const callId = String(msg.callId || '');
      const rec = chatCallLogs.find((c) => c.id === callId);
      if (rec) {
        rec.status = 'rejected';
        rec.endedAt = new Date().toISOString();
      }
      broadcastToChat(meta.chatConvId, {
        event: 'chat:call_reject',
        convId: meta.chatConvId,
        callId,
        uid: meta.uid,
        displayName: meta.displayName,
      });
      return;
    }

    if (type === 'chat:call_end' && meta.chatConvId && meta.uid) {
      const callId = String(msg.callId || '');
      const rec = chatCallLogs.find((c) => c.id === callId);
      if (rec) {
        rec.status = 'ended';
        rec.endedAt = new Date().toISOString();
      }
      broadcastToChat(meta.chatConvId, {
        event: 'chat:call_end',
        convId: meta.chatConvId,
        callId,
        uid: meta.uid,
      });
      return;
    }

    // NOX SUPER LIVE Real-Time Events (Stage, Lock, PK, Hearts, Comments & Super Gifts)
    if (type === 'live:join') {
      const sessionId = String(msg.sessionId || '').slice(0, 128);
      if (!sessionId) return;
      meta.liveSessionId = sessionId;

      let room = liveRoomsMap.get(sessionId);
      if (!room && typeof msg.hostUid === 'string' && msg.hostUid) {
        room = {
          id: sessionId,
          hostUid: String(msg.hostUid).slice(0, 128),
          hostName: String(msg.hostName || 'مضيف NOX').slice(0, 80),
          hostUsername: String(msg.hostUsername || 'nox_host').slice(0, 40),
          hostAvatar: typeof msg.hostAvatar === 'string' ? msg.hostAvatar.slice(0, 500) : undefined,
          hostLevel: Math.max(1, Number(msg.hostLevel) || 1),
          title: String(msg.title || 'بث مباشر على NOX ⚡').slice(0, 160),
          mode: msg.mode === 'solo' ? 'solo' : 'group',
          category: 'chat',
          status: 'live',
          channelName: String(msg.channelName || `nox_live_${sessionId}`).slice(0, 128),
          coverUrl: typeof msg.coverUrl === 'string' ? msg.coverUrl.slice(0, 500) : undefined,
          lockType: msg.lockType === 'pin' || msg.lockType === 'ticket' ? msg.lockType : 'open',
          isLocked: Boolean(msg.isLocked),
          ticketPriceNxc: Math.max(0, Number(msg.ticketPriceNxc) || 0),
          unlockedUids: new Set([String(msg.hostUid)]),
          likesCount: Math.max(0, Number(msg.likesCount) || 0),
          maxSeats: Math.max(1, Math.min(8, Number(msg.maxSeats) || 6)),
          viewerCount: 1,
          totalGiftsNxc: Math.max(0, Number(msg.totalGiftsNxc) || 0),
          pkState: createEmptyLivePkState(),
          viewers: new Map(),
          supporterTotals: new Map(),
          guests: new Map(),
          comments: [],
          createdAt: new Date().toISOString(),
        };
        liveRoomsMap.set(sessionId, room);
      }

      if (room && meta.uid) {
        room.viewers.set(meta.uid, {
          uid: meta.uid,
          displayName: meta.displayName,
          username: meta.username,
          avatarUrl: meta.avatarUrl,
          level: meta.level,
          totalSentNxc: room.supporterTotals.get(meta.uid)?.totalNxc || 0,
          joinedAt: new Date().toISOString(),
        });
        room.viewerCount = Math.max(1, room.viewers.size);
        const serialized = serializeServerLiveRoom(room, meta.uid);
        ws.send(
          JSON.stringify({
            event: 'live:room_sync',
            sessionId,
            session: serialized,
            comments: serialized.hasAccess ? room.comments.slice(-60) : [],
          }),
        );
      }

      broadcastToLive(sessionId, {
        event: 'live:viewer_joined',
        sessionId,
        uid: meta.uid,
        displayName: meta.displayName,
        avatarUrl: meta.avatarUrl,
        level: meta.level,
        viewerCount: room ? room.viewerCount : 1,
        viewersList: room ? Array.from(room.viewers.values()).slice(0, 30) : [],
      });
      return;
    }

    if (type === 'live:leave' && meta.liveSessionId) {
      const room = liveRoomsMap.get(meta.liveSessionId);
      if (room && meta.uid) {
        room.viewers.delete(meta.uid);
        room.viewerCount = Math.max(1, room.viewers.size);
        broadcastToLive(meta.liveSessionId, {
          event: 'live:viewers_updated',
          sessionId: meta.liveSessionId,
          viewerCount: room.viewerCount,
          viewersList: Array.from(room.viewers.values()).slice(0, 30),
        });
      }
      meta.liveSessionId = null;
      return;
    }

    if (type === 'live:comment' && meta.liveSessionId && meta.uid) {
      const content = String(msg.content || '').trim().slice(0, 500);
      if (!content) return;
      const room = liveRoomsMap.get(meta.liveSessionId);
      const comment: ServerLiveComment = {
        id: `lc_${crypto.randomUUID().slice(0, 10)}`,
        authorUid: meta.uid,
        authorName: meta.displayName,
        authorAvatar: meta.avatarUrl,
        authorLevel: meta.level || 1,
        content,
        kind: 'chat',
        createdAt: new Date().toISOString(),
      };
      if (room) {
        room.comments.push(comment);
        if (room.comments.length > 100) room.comments.shift();
      }
      broadcastToLive(meta.liveSessionId, {
        event: 'live:comment',
        sessionId: meta.liveSessionId,
        comment,
      });
      return;
    }

    if (type === 'live:heart' && meta.liveSessionId && meta.uid) {
      const room = liveRoomsMap.get(meta.liveSessionId);
      if (room) room.likesCount += 1;
      broadcastToLive(meta.liveSessionId, {
        event: 'live:heart_burst',
        sessionId: meta.liveSessionId,
        uid: meta.uid,
        colorIndex: Number(msg.colorIndex || 0) % 6,
        likesCount: room ? room.likesCount : Number(msg.likesCount || 1),
      });
      return;
    }

    if (type === 'live:gift_burst' && meta.liveSessionId && meta.uid) {
      const room = liveRoomsMap.get(meta.liveSessionId);
      const giftName = String(msg.giftName || 'هدية البرق').slice(0, 60);
      const iconKey = String(msg.iconKey || 'gift').slice(0, 40);
      const amountNxc = Math.max(1, Number(msg.amountNxc || 0));
      const quantity = Math.max(1, Math.min(999, Number(msg.quantity || 1)));
      const comboCount = Math.max(1, Math.min(999, Number(msg.comboCount || 1)));
      const targetUid = String(msg.targetUid || (room?.hostUid ?? '')).slice(0, 128);
      const targetName = String(msg.targetName || (room?.hostName ?? 'المضيف')).slice(0, 80);
      const pkSide = msg.pkSide === 'opponent' ? 'opponent' : 'host';
      const tier = amountNxc >= 1000 ? 'legendary' : amountNxc >= 150 ? 'vip' : 'standard';

      if (room) {
        room.totalGiftsNxc += amountNxc;
        const prev = room.supporterTotals.get(meta.uid);
        room.supporterTotals.set(meta.uid, {
          uid: meta.uid,
          displayName: meta.displayName,
          avatarUrl: meta.avatarUrl,
          level: meta.level || 1,
          totalNxc: (prev?.totalNxc || 0) + amountNxc,
        });
        if (room.pkState.status === 'active') {
          if (room.pkState.endsAt && Date.now() >= new Date(room.pkState.endsAt).getTime()) {
            resolveLivePkBattle(room, 'timeout');
          } else {
            const isOpponentSide =
              pkSide === 'opponent' ||
              Boolean(room.pkState.opponentUid && targetUid === room.pkState.opponentUid);
            if (isOpponentSide) {
              room.pkState.opponentScore += amountNxc;
            } else {
              room.pkState.hostScore += amountNxc;
            }
          }
        }
        const giftComment: ServerLiveComment = {
          id: `lg_${crypto.randomUUID().slice(0, 10)}`,
          authorUid: meta.uid,
          authorName: meta.displayName,
          authorAvatar: meta.avatarUrl,
          authorLevel: meta.level || 1,
          content: `أرسل ${giftName} ×${quantity} إلى ${targetName} (${amountNxc} NXC)`,
          kind: 'gift',
          giftName,
          giftIconKey: iconKey,
          giftAmountNxc: amountNxc,
          comboCount,
          createdAt: new Date().toISOString(),
        };
        room.comments.push(giftComment);
        if (room.comments.length > 100) room.comments.shift();
      }

      broadcastToLive(meta.liveSessionId, {
        event: 'live:gift_burst',
        sessionId: meta.liveSessionId,
        giftId: String(msg.giftId || ''),
        senderUid: meta.uid,
        senderName: meta.displayName,
        senderAvatar: meta.avatarUrl,
        senderLevel: meta.level || 1,
        targetUid,
        targetName,
        giftName,
        iconKey,
        amountNxc,
        quantity,
        comboCount,
        tier,
        totalGiftsNxc: room ? room.totalGiftsNxc : amountNxc,
        topSupporters: room ? getLiveTopSupporters(room) : [],
        pkState: room ? room.pkState : undefined,
      });
      return;
    }

    if (type === 'live:pk_action' && meta.liveSessionId && meta.uid) {
      const room = liveRoomsMap.get(meta.liveSessionId);
      if (!room) return;
      const action = String(msg.action || 'toggle');
      const isHost = room.hostUid === meta.uid;

      if (action === 'penalty_done') {
        if (room.pkState.status === 'resolved' && !room.pkState.penaltyCompleted) {
          room.pkState.penaltyCompleted = true;
          const sysComment: ServerLiveComment = {
            id: `lpkd_${crypto.randomUUID().slice(0, 8)}`,
            authorUid: meta.uid,
            authorName: meta.displayName,
            authorLevel: meta.level || 1,
            content: `😂 تم تأكيد تنفيذ الحكم الفكاهي: "${room.pkState.penaltyText}"!`,
            kind: 'system',
            createdAt: new Date().toISOString(),
          };
          room.comments.push(sysComment);
          if (room.comments.length > 100) room.comments.shift();
          broadcastToLive(meta.liveSessionId, {
            event: 'live:comment',
            sessionId: meta.liveSessionId,
            comment: sysComment,
          });
          broadcastToLive(meta.liveSessionId, {
            event: 'live:pk_changed',
            sessionId: meta.liveSessionId,
            pkState: room.pkState,
          });
        }
        return;
      }

      if (!isHost) return;

      if (action === 'start' || (action === 'toggle' && room.pkState.status !== 'active')) {
        const rawDuration = Number(msg.durationSec);
        const durationSec = rawDuration === 60 || rawDuration === 300 ? rawDuration : 180;
        const customPenalty = typeof msg.penaltyText === 'string' ? msg.penaltyText.trim().slice(0, 160) : '';
        const penaltyText = customPenalty || pickRandomPkPenalty();
        const opponentUid = typeof msg.opponentUid === 'string' && msg.opponentUid ? msg.opponentUid.slice(0, 128) : null;
        const opponentName = String(msg.opponentName || 'فريق الضيوف ⚡').slice(0, 60);
        const opponentAvatar = typeof msg.opponentAvatar === 'string' ? msg.opponentAvatar.slice(0, 500) : undefined;

        const oldTimer = livePkTimers.get(room.id);
        if (oldTimer) clearTimeout(oldTimer);

        room.pkState = {
          active: true,
          status: 'active',
          hostScore: 0,
          opponentUid,
          opponentName,
          opponentAvatar,
          opponentScore: 0,
          endsAt: new Date(Date.now() + durationSec * 1000).toISOString(),
          durationSec,
          winnerSide: null,
          penaltyText,
          penaltyCompleted: false,
        };

        const timer = setTimeout(() => resolveLivePkBattle(room, 'timeout'), durationSec * 1000);
        livePkTimers.set(room.id, timer);

        const sysComment: ServerLiveComment = {
          id: `lpks_${crypto.randomUUID().slice(0, 8)}`,
          authorUid: 'system',
          authorName: 'حكم PK ⚔️',
          authorLevel: 99,
          content: `⚔️ بدأ تحدي PK المباشر (${Math.round(durationSec / 60)} د): 🔴 ${room.hostName} ضد 🔵 ${opponentName} · الحكم: ${penaltyText}`,
          kind: 'system',
          createdAt: new Date().toISOString(),
        };
        room.comments.push(sysComment);
        if (room.comments.length > 100) room.comments.shift();
        broadcastToLive(meta.liveSessionId, {
          event: 'live:comment',
          sessionId: meta.liveSessionId,
          comment: sysComment,
        });
      } else if (action === 'reset') {
        const durationSec = room.pkState.durationSec || 180;
        room.pkState.active = true;
        room.pkState.status = 'active';
        room.pkState.hostScore = 0;
        room.pkState.opponentScore = 0;
        room.pkState.winnerSide = null;
        room.pkState.penaltyCompleted = false;
        room.pkState.endsAt = new Date(Date.now() + durationSec * 1000).toISOString();
        const oldTimer = livePkTimers.get(room.id);
        if (oldTimer) clearTimeout(oldTimer);
        const timer = setTimeout(() => resolveLivePkBattle(room, 'timeout'), durationSec * 1000);
        livePkTimers.set(room.id, timer);
      } else if (action === 'clear') {
        const oldTimer = livePkTimers.get(room.id);
        if (oldTimer) {
          clearTimeout(oldTimer);
          livePkTimers.delete(room.id);
        }
        room.pkState = createEmptyLivePkState();
      } else {
        resolveLivePkBattle(room, 'manual');
        return;
      }

      broadcastToLive(meta.liveSessionId, {
        event: 'live:pk_changed',
        sessionId: meta.liveSessionId,
        pkState: room.pkState,
      });
      return;
    }

    if (type === 'live:guest_action' && meta.liveSessionId && meta.uid) {
      const room = liveRoomsMap.get(meta.liveSessionId);
      if (!room) return;
      const targetUid = String(msg.guestUid || meta.uid).slice(0, 128);
      const isHost = room.hostUid === meta.uid;
      if (!isHost && targetUid !== meta.uid) return;

      const status =
        msg.status === 'on_stage' || msg.status === 'muted' || msg.status === 'removed'
          ? msg.status
          : 'requested';
      if (!isHost && status === 'on_stage') return;

      const existing = room.guests.get(targetUid);
      const activeSeats = Array.from(room.guests.values()).filter((g) => g.status === 'on_stage' || g.status === 'muted');
      const seatNumber =
        existing?.seatNumber ||
        Math.min(room.maxSeats, Math.max(1, Number(msg.seatNumber) || activeSeats.length + 1));

      if (status === 'removed') {
        room.guests.delete(targetUid);
      } else {
        room.guests.set(targetUid, {
          uid: targetUid,
          displayName: String(msg.displayName || existing?.displayName || meta.displayName).slice(0, 80),
          avatarUrl: typeof msg.avatarUrl === 'string' ? msg.avatarUrl.slice(0, 500) : existing?.avatarUrl,
          seatNumber,
          status,
          micOn: typeof msg.micOn === 'boolean' ? msg.micOn : status === 'on_stage',
          camOn: typeof msg.camOn === 'boolean' ? msg.camOn : existing?.camOn ?? false,
          updatedAt: new Date().toISOString(),
        });
      }

      broadcastToLive(meta.liveSessionId, {
        event: 'live:guests_changed',
        sessionId: meta.liveSessionId,
        guestsList: Array.from(room.guests.values()),
      });
    }
  });

  ws.on('close', () => {
    if (meta.liveSessionId && meta.uid) {
      const liveRoom = liveRoomsMap.get(meta.liveSessionId);
      if (liveRoom) {
        liveRoom.viewers.delete(meta.uid);
        liveRoom.viewerCount = Math.max(1, liveRoom.viewers.size);
        broadcastToLive(meta.liveSessionId, {
          event: 'live:viewers_updated',
          sessionId: meta.liveSessionId,
          viewerCount: liveRoom.viewerCount,
          viewersList: Array.from(liveRoom.viewers.values()).slice(0, 30),
        });
      }
    }
    if (meta.kissRoomId && meta.uid) {
      const room = kissRooms.get(meta.kissRoomId);
      const player = room?.players.get(meta.uid);
      if (room && player) {
        player.connected = false;
        player.state = 'Disconnected';
        if (room.activeTurnUid === player.uid) {
          room.activeTurnUid = getNextTurnUid(room, player.uid);
        }
        broadcastRoomState(room);
      }
    }
    wsClients.delete(meta);
  });
});

// ---------------------------------------------------------------------------
// Project Download Endpoint
// ---------------------------------------------------------------------------
app.get('/download/nox_project.zip', (_req: Request, res: Response) => {
  const filePath = '/app/nox_project_complete.zip';
  if (fs.existsSync(filePath)) {
    res.download(filePath, 'nox_project_complete.zip');
  } else {
    res.status(404).json({ error: 'ملف المشروع غير موجود حالياً.' });
  }
});

// ---------------------------------------------------------------------------
// Frontend Hosting (Vite in Dev, Static Dist in Production)
// ---------------------------------------------------------------------------
async function bootstrap() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NOX Platform server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap();
