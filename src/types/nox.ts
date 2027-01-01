export const NOX_ASSETS = {
  emblem: '/src/assets/images/nox_brand_emblem_1797295905683.jpg',
  cover: '/src/assets/images/nox_creator_cover_1797295907431.jpg',
  reelCity: '/src/assets/images/nox_reel_city_1797295907166.jpg',
  reelStudio: '/src/assets/images/nox_reel_studio_1797295908120.jpg',
  liveStage: '/src/assets/images/nox_live_stage_1797295907832.jpg',
  kissArena: '/src/assets/images/nox_kiss_arena_1797295907886.jpg',
  kissPalaceBackdrop: '/src/assets/images/kiss_palace_backdrop_1797301600136.jpg',
  kissEgyptBanner: '/src/assets/images/kiss_egypt_banner_1797301600990.jpg',
  storeHero: '/src/assets/images/nox_store_hero_1797557141051.jpg',
  storeHeadphones: '/src/assets/images/store_headphones_pro_1797557141270.jpg',
  storeSmartwatch: '/src/assets/images/store_smartwatch_titan_1797557140663.jpg',
  storeFragrance: '/src/assets/images/store_oud_fragrance_1797557141508.jpg',
  storeSneaker: '/src/assets/images/store_sneaker_edition_1797557139519.jpg',
} as const;

export type NoxModuleKey =
  | 'home'
  | 'videos'
  | 'posts'
  | 'chat'
  | 'live'
  | 'kiss'
  | 'store'
  | 'wallet'
  | 'profile'
  | 'admin';

export type AdminRole =
  | 'super_admin'
  | 'admin'
  | 'financial_admin'
  | 'content_moderator'
  | 'live_moderator'
  | 'game_moderator'
  | 'support_agent';

export type NoxGender = 'male' | 'female';

export interface NoxUserPublic {
  uid: string;
  noxId?: string;
  username: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string;
  coverUrl?: string;
  level: number;
  xp: number;
  activeFrame?: KissFrameStyle;
  ownedFrames?: KissFrameStyle[];
  vipTier?: number;
  vipExpiresAt?: string;
  supporterXp?: number;
  charmXp?: number;
  verified: boolean;
  showGender?: boolean;
  gender?: NoxGender;
  isAdult?: boolean;
  followersCount: number;
  followingCount: number;
  friendsCount: number;
  giftsReceivedCount: number;
  giftsSentCount: number;
  isBanned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NoxUserPrivate {
  uid: string;
  noxId?: string;
  email?: string;
  phone?: string;
  birthDate?: string;
  calculatedAge?: number;
  gender?: NoxGender;
  allowPhoneSearch?: boolean;
  showGender?: boolean;
  noxIdLastChangedAt?: string;
  privacyComments: 'everyone' | 'friends' | 'nobody';
  privacyMessages: 'everyone' | 'friends' | 'nobody';
  privacyGifts: 'public' | 'private';
  notifyFollow?: boolean;
  notifyGift?: boolean;
  notifyLive?: boolean;
  notifyRecharge?: boolean;
  updatedAt: string;
}

export interface NoxFriendRequest {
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

export interface NoxPost {
  id: string;
  authorUid: string;
  authorUsername: string;
  authorName: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  module: 'home' | 'posts';
  content: string;
  mediaUrl?: string;
  mediaType: 'none' | 'image' | 'video';
  hashtags?: string[];
  visibility: 'public' | 'friends' | 'private';
  pollQuestion?: string;
  pollOptions?: string[];
  pollCounts?: number[];
  quotePostId?: string;
  quoteAuthorName?: string;
  quoteContent?: string;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NoxComment {
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  content: string;
  createdAt: string;
}

export interface NoxVideo {
  id: string;
  authorUid: string;
  authorUsername: string;
  authorName: string;
  authorAvatar?: string;
  title: string;
  description?: string;
  posterUrl: string;
  videoUrl?: string;
  soundTitle?: string;
  hashtags?: string[];
  visibility: 'public' | 'friends' | 'private';
  durationSec?: number;
  isPaid?: boolean;
  priceNxc?: number;
  unlocksCount?: number;
  likesCount: number;
  commentsCount: number;
  viewsCount: number;
  createdAt: string;
}

export interface NoxStory {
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

export interface NoxConversation {
  id: string;
  type: 'direct' | 'group';
  title: string;
  createdBy: string;
  lastMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NoxMessage {
  id: string;
  senderUid: string;
  senderName: string;
  kind: 'text' | 'image' | 'audio' | 'post_share' | 'gift';
  content: string;
  attachmentUrl?: string;
  replyToId?: string;
  readByCount?: number;
  viewOnce?: boolean;
  viewedOnceBy?: string;
  viewedOnceAt?: string;
  editedAt?: string;
  createdAt: string;
}

export type NoxLiveLockType = 'open' | 'pin' | 'ticket';
export type NoxLiveCategory = 'chat' | 'music' | 'games' | 'vip';

export interface NoxLivePkState {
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

export interface NoxLiveSession {
  id: string;
  hostUid: string;
  hostName: string;
  hostUsername: string;
  hostAvatar?: string;
  hostLevel?: number;
  title: string;
  mode: 'solo' | 'group';
  category?: NoxLiveCategory;
  status: 'live' | 'ended';
  channelName: string;
  coverUrl?: string;
  lockType?: NoxLiveLockType;
  isLocked?: boolean;
  ticketPriceNxc?: number;
  likesCount?: number;
  maxSeats?: number;
  pkEnabled?: boolean;
  pkHostScore?: number;
  pkOpponentName?: string;
  pkOpponentScore?: number;
  pkState?: NoxLivePkState;
  hasAccess?: boolean;
  viewerCount: number;
  totalGiftsNxc: number;
  createdAt: string;
}

export interface NoxLiveComment {
  id: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  authorLevel?: number;
  content: string;
  kind: 'chat' | 'gift' | 'system' | 'entrance';
  giftName?: string;
  giftIconKey?: string;
  giftAmountNxc?: number;
  comboCount?: number;
  createdAt: string;
}

export interface NoxLiveGuest {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  seatNumber?: number;
  status: 'requested' | 'on_stage' | 'muted' | 'removed';
  micOn: boolean;
  camOn: boolean;
  updatedAt: string;
}

export type KissPlayerState =
  | 'Waiting'
  | 'Active'
  | 'Playing'
  | 'Disconnected'
  | 'Away'
  | 'Left'
  | 'Kicked';

export type KissFrameStyle =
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

export interface NoxKissPlayer {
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

export interface NoxKissPair {
  actorUid: string;
  targetUid: string;
  kissSent: boolean;
  actorKissAgreed: boolean;
  targetKissAgreed: boolean;
  passed: boolean;
  challengePrompt?: string;
  challengeAccepted?: boolean;
}

export interface NoxKissPairConsent {
  actorAudio: boolean;
  actorVideo: boolean;
  targetAudio: boolean;
  targetVideo: boolean;
  actorReveal: boolean;
  targetReveal: boolean;
  callActive: boolean;
  channelName: string | null;
}

export interface NoxKissChatMessage {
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
}

export interface NoxKissWhisperMessage {
  id: string;
  senderUid: string;
  targetUid: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  createdAt: string;
}

export interface NoxRoomMusicTrack {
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

export interface NoxPkBattleState {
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

export interface NoxKissRoom {
  id: string;
  title: string;
  gameType: 'bottle_spin';
  visibility: 'public' | 'private' | 'invite' | 'host';
  inviteCode?: string;
  hostUid: string;
  hostName: string;
  moderators?: string[];
  backgroundPreset?: string;
  backgroundUrl?: string;
  pinnedMessageId?: string | null;
  status: 'waiting' | 'playing' | 'ended';
  maxPlayers: number;
  playerCount: number;
  roundNumber: number;
  kissCount?: number;
  passCount?: number;
  lastOutcome?: 'kiss' | 'pass' | null;
  targetAngleDeg?: number;
  spinPhase?: 'idle' | 'spinning' | 'awaiting_decision' | 'resolved';
  roundExpiresAt: string | null;
  activeTurnUid: string | null;
  activePair: NoxKissPair | null;
  pairConsent: NoxKissPairConsent | null;
  pkBattle?: NoxPkBattleState | null;
  musicState: {
    trackIndex: number;
    isPlaying: boolean;
    volume?: number;
    positionSec?: number;
    controlPermission?: 'host_only' | 'everyone';
    queue?: NoxRoomMusicTrack[];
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
  currentQuestion?: {
    id: string;
    prompt: string;
    options: string[];
  } | null;
  partyChallenge?: {
    id: string;
    kind: 'truth' | 'dare';
    prompt: string;
    assignedUid?: string;
    assignedName?: string;
    completed: boolean;
    updatedAt: string;
  } | null;
  lastSpinResult?: number | null;
  players: NoxKissPlayer[];
  roomChat: NoxKissChatMessage[];
  eventsLog: { id: string; text: string; createdAt: string }[];
  createdAt: string;
}

export interface AgoraPoolProject {
  id: string;
  name: string;
  appId: string;
  hasCertificate: boolean;
  active: boolean;
  healthy: boolean;
  weight: number;
  maxConcurrent: number;
  activeSessions: number;
  totalTokensIssued: number;
  errorsCount: number;
  region: string;
}

export interface AgoraSessionRoute {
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

export interface ChatCallRecord {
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

export interface NoxWallet {
  uid: string;
  balanceNxc: number;
  totalEarnedNxc: number;
  totalSpentNxc: number;
  earningsDiamonds?: number;
  withdrawnNxc?: number;
  updatedAt: string;
}

export interface NoxWalletTx {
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

export interface NoxPayoutRequest {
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

export interface NoxGiftItem {
  id: string;
  name: string;
  iconKey: string;
  priceNxc: number;
  xpValue: number;
  effectStyle?: string;
  active: boolean;
  updatedAt: string;
}

export interface NoxPackage {
  id: string;
  title: string;
  amountNxc: number;
  bonusNxc: number;
  priceEgp: number;
  active: boolean;
  updatedAt: string;
}

export interface NoxRechargeRequest {
  id: string;
  uid: string;
  username: string;
  amountNxc: number;
  amountEgp: number;
  transferReference: string;
  senderPhone: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface NoxNotification {
  id: string;
  recipientUid: string;
  actorUid?: string;
  actorName?: string;
  type: 'follow' | 'friend_request' | 'friend_accept' | 'like' | 'comment' | 'gift' | 'live' | 'recharge' | 'admin';
  title: string;
  body?: string;
  targetModule?: string;
  targetId?: string;
  read: boolean;
  createdAt: string;
}

export interface NoxReport {
  id: string;
  reporterUid: string;
  targetType: 'user' | 'post' | 'video' | 'message' | 'live' | 'game';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolvedBy?: string;
  createdAt: string;
}

export interface NoxAuditLog {
  id: string;
  adminUid: string;
  adminEmail?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: string;
  createdAt: string;
}

export interface NoxSystemSettings {
  id: string;
  orangeCashNumber: string;
  orangeCashInstructions?: string;
  liveEnabled: boolean;
  gamesMaxRooms: number;
  gamesMaxPlayersPerRoom: number;
  updatedBy?: string;
  updatedAt: string;
}

export type NoxRewardCategory = 'checkin' | 'quest' | 'wheel' | 'trivia' | 'dice';

export type NoxQuestId =
  | 'post_moment'
  | 'watch_or_unlock_reel'
  | 'play_bottle_spin'
  | 'play_arcade_game'
  | 'send_gift_social';

export interface NoxDailyQuestSpec {
  id: NoxQuestId;
  title: string;
  description: string;
  targetCount: number;
  rewardNxc: number;
  rewardXp: number;
  targetModule: NoxModuleKey;
}

export interface NoxRewardClaim {
  id: string;
  uid: string;
  category: NoxRewardCategory;
  claimKey: string;
  amountNxc: number;
  xpAwarded: number;
  streakDay?: number;
  note?: string;
  createdAt: string;
}

export interface NoxDailyRewardsSnapshot {
  todayKey: string;
  streakCount: number;
  checkedInToday: boolean;
  questProgress: Record<string, number>;
  claimedQuestIds: string[];
  freeWheelUsedToday: boolean;
  arcadeWinsToday: number;
}

export type NoxStoreCategory =
  | 'electronics'
  | 'fashion'
  | 'home'
  | 'beauty'
  | 'gaming'
  | 'digital'
  | 'other';

export type NoxStoreOrderStatus =
  | 'pending'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface NoxStoreMerchant {
  uid: string;
  storeName: string;
  ownerDisplayName?: string;
  ownerUsername?: string;
  category: NoxStoreCategory;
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

export interface NoxStoreProduct {
  id: string;
  merchantUid: string;
  merchantStoreName: string;
  merchantVerified: boolean;
  title: string;
  description: string;
  category: NoxStoreCategory;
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

export interface NoxStoreOrder {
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
  status: NoxStoreOrderStatus;
  trackingNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NoxSessionUser {
  authMode: 'firebase' | 'local_api';
  token?: string;
  uid: string;
  email?: string | null;
  phone?: string | null;
  gender?: NoxGender;
  calculatedAge?: number;
  birthDate?: string;
  allowPhoneSearch?: boolean;
  showGender?: boolean;
  noxIdLastChangedAt?: string;
  needsOnboarding?: boolean;
  isAdmin: boolean;
  profile: NoxUserPublic;
}
