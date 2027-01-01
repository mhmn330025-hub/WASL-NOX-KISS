import type { KissFrameStyle, NoxUserPublic } from '../types/nox';

export interface NoxFrameCatalogItem {
  id: KissFrameStyle;
  name: string;
  badge: string;
  tierLabel: string;
  description: string;
  priceNxc: number;
  minLevel: number;
  minVip: number;
  ringClass: string;
  cardBorderClass: string;
  glowColor: string;
  emblem: string;
}

export interface NoxVipTierSpec {
  tier: number;
  name: string;
  englishName: string;
  priceNxc: number;
  durationDays: number;
  xpMultiplier: number;
  badgeGradient: string;
  borderColor: string;
  textColor: string;
  unlockedFrameId?: KissFrameStyle;
  perks: string[];
}

export interface LevelProgressInfo {
  level: number;
  xp: number;
  currentLevelFloorXp: number;
  nextLevelXp: number;
  remainingXp: number;
  progressPct: number;
  tierName: string;
  tierColorClass: string;
  tierBadgeBg: string;
}

export const DIAMOND_PER_NXC = 10; // 1 NXC gift = 10 Diamonds
export const EGP_PER_100_DIAMONDS = 5; // 100 Diamonds = 5 EGP creator payout value
export const MIN_PAYOUT_DIAMONDS = 500; // Minimum 500 Diamonds (= 25 EGP) to cash out

export const BASE_FREE_FRAMES: KissFrameStyle[] = [
  'royal_gold',
  'neon_rose',
  'sapphire_crown',
  'vip_crystal',
];

export const FRAMES_CATALOG: NoxFrameCatalogItem[] = [
  {
    id: 'royal_gold',
    name: 'الذهب الفرعوني',
    badge: 'GOLD',
    tierLabel: 'مجاني',
    description: 'إطار كلاسيكي لامع بإضاءة ذهبية دافئة.',
    priceNxc: 0,
    minLevel: 1,
    minVip: 0,
    ringClass: 'border-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.55)]',
    cardBorderClass: 'border-[#D4AF37] shadow-[0_0_16px_rgba(212,175,55,0.45)]',
    glowColor: '#F59E0B',
    emblem: '✨',
  },
  {
    id: 'neon_rose',
    name: 'الوردة الملكية',
    badge: 'ROSE',
    tierLabel: 'مجاني',
    description: 'توهج وردي نابض مستوحى من سهرات سوجو.',
    priceNxc: 0,
    minLevel: 1,
    minVip: 0,
    ringClass: 'border-pink-400 shadow-[0_0_16px_rgba(236,72,153,0.55)]',
    cardBorderClass: 'border-pink-400/90 shadow-[0_0_16px_rgba(236,72,153,0.45)]',
    glowColor: '#EC4899',
    emblem: '🌹',
  },
  {
    id: 'sapphire_crown',
    name: 'التاج الأزرق',
    badge: 'CROWN',
    tierLabel: 'مجاني',
    description: 'هالة ياقوتية صافية لحضور أنيق وواضح.',
    priceNxc: 0,
    minLevel: 1,
    minVip: 0,
    ringClass: 'border-sky-400 shadow-[0_0_16px_rgba(56,189,248,0.55)]',
    cardBorderClass: 'border-sky-400/90 shadow-[0_0_16px_rgba(56,189,248,0.45)]',
    glowColor: '#38BDF8',
    emblem: '💠',
  },
  {
    id: 'vip_crystal',
    name: 'كريستال VIP',
    badge: 'CRYSTAL',
    tierLabel: 'مجاني',
    description: 'إطار بنفسجي بلوري يعكس أضواء المسرح.',
    priceNxc: 0,
    minLevel: 1,
    minVip: 0,
    ringClass: 'border-violet-400 shadow-[0_0_16px_rgba(167,139,250,0.55)]',
    cardBorderClass: 'border-violet-400/90 shadow-[0_0_16px_rgba(167,139,250,0.45)]',
    glowColor: '#A78BFA',
    emblem: '🔮',
  },
  {
    id: 'emerald_crown',
    name: 'التاج الزمردي',
    badge: 'EMERALD',
    tierLabel: 'Lv.5+ أو 120 NXC',
    description: 'توهج زمردي فاخر مع شارة تاج خضراء.',
    priceNxc: 120,
    minLevel: 5,
    minVip: 1,
    ringClass: 'border-emerald-400 ring-2 ring-emerald-300/45 shadow-[0_0_20px_rgba(16,185,129,0.65)]',
    cardBorderClass: 'border-emerald-400 ring-1 ring-emerald-300/50 shadow-[0_0_18px_rgba(16,185,129,0.55)]',
    glowColor: '#10B981',
    emblem: '👑',
  },
  {
    id: 'phoenix_flame',
    name: 'لهب العنقاء',
    badge: 'PHOENIX',
    tierLabel: 'Lv.12+ أو 280 NXC',
    description: 'حلقة نارية متدرجة للداعمين النشطين.',
    priceNxc: 280,
    minLevel: 12,
    minVip: 2,
    ringClass: 'border-orange-400 ring-2 ring-rose-500/55 shadow-[0_0_22px_rgba(249,115,22,0.75)]',
    cardBorderClass: 'border-orange-400 ring-1 ring-rose-500/50 shadow-[0_0_20px_rgba(249,115,22,0.6)]',
    glowColor: '#F97316',
    emblem: '🔥',
  },
  {
    id: 'aurora_halo',
    name: 'هالة الشفق',
    badge: 'AURORA',
    tierLabel: 'VIP 3 أو 450 NXC',
    description: 'أطياف سماوية وبنفسجية متحركة مثل قاعات سوجو.',
    priceNxc: 450,
    minLevel: 20,
    minVip: 3,
    ringClass: 'border-cyan-300 ring-2 ring-fuchsia-400/60 shadow-[0_0_24px_rgba(34,211,238,0.75)]',
    cardBorderClass: 'border-cyan-300 ring-1 ring-fuchsia-400/55 shadow-[0_0_22px_rgba(34,211,238,0.65)]',
    glowColor: '#22D3EE',
    emblem: '🌌',
  },
  {
    id: 'sugo_imperial',
    name: 'الإمبراطور الملكي',
    badge: 'IMPERIAL',
    tierLabel: 'VIP 4 أو 750 NXC',
    description: 'تصميم ذهبي ملوكي بحواف مزدوجة وهيبة إمبراطورية.',
    priceNxc: 750,
    minLevel: 30,
    minVip: 4,
    ringClass: 'border-yellow-300 ring-2 ring-amber-500/75 shadow-[0_0_26px_rgba(250,204,21,0.8)]',
    cardBorderClass: 'border-yellow-300 ring-2 ring-amber-500/60 shadow-[0_0_24px_rgba(250,204,21,0.7)]',
    glowColor: '#FACC15',
    emblem: '⚜️',
  },
  {
    id: 'diamond_halo',
    name: 'تاج الألماس',
    badge: 'DIAMOND',
    tierLabel: 'VIP 5 أو 1200 NXC',
    description: 'بريق ماسي ناصع يبرز حسابك في البث والغرف.',
    priceNxc: 1200,
    minLevel: 45,
    minVip: 5,
    ringClass: 'border-sky-200 ring-2 ring-indigo-400/75 shadow-[0_0_28px_rgba(125,211,252,0.85)]',
    cardBorderClass: 'border-sky-200 ring-2 ring-indigo-400/65 shadow-[0_0_24px_rgba(125,211,252,0.75)]',
    glowColor: '#7DD3FC',
    emblem: '💎',
  },
  {
    id: 'celestial_nova',
    name: 'نوفا السماوية',
    badge: 'MYTHIC',
    tierLabel: 'VIP 7 أو 2000 NXC',
    description: 'أعلى إطار أسطوري في NOX بتوهج كوني متكامل.',
    priceNxc: 2000,
    minLevel: 60,
    minVip: 7,
    ringClass: 'border-fuchsia-300 ring-2 ring-amber-300/80 shadow-[0_0_30px_rgba(232,121,249,0.9)]',
    cardBorderClass: 'border-fuchsia-300 ring-2 ring-amber-300/70 shadow-[0_0_28px_rgba(232,121,249,0.8)]',
    glowColor: '#E879F9',
    emblem: '⚡',
  },
];

export const VIP_TIERS: NoxVipTierSpec[] = [
  {
    tier: 1,
    name: 'فارس نوكس',
    englishName: 'VIP 1 Knight',
    priceNxc: 150,
    durationDays: 30,
    xpMultiplier: 1.1,
    badgeGradient: 'from-amber-700 via-amber-500 to-amber-300',
    borderColor: 'border-amber-500/50',
    textColor: 'text-amber-300',
    unlockedFrameId: 'emerald_crown',
    perks: ['شارة VIP 1 بجانب الاسم', 'مضاعفة XP بنسبة +10%', 'فتح إطار التاج الزمردي'],
  },
  {
    tier: 2,
    name: 'نبيل نوكس',
    englishName: 'VIP 2 Baron',
    priceNxc: 400,
    durationDays: 30,
    xpMultiplier: 1.2,
    badgeGradient: 'from-slate-500 via-slate-300 to-white',
    borderColor: 'border-slate-300/60',
    textColor: 'text-slate-100',
    unlockedFrameId: 'phoenix_flame',
    perks: ['شارة VIP 2 الفضية', 'مضاعفة XP بنسبة +20%', 'فتح إطار لهب العنقاء + تأثير دخول'],
  },
  {
    tier: 3,
    name: 'أمير القمة',
    englishName: 'VIP 3 Prince',
    priceNxc: 900,
    durationDays: 30,
    xpMultiplier: 1.35,
    badgeGradient: 'from-cyan-500 via-sky-400 to-fuchsia-400',
    borderColor: 'border-cyan-400/60',
    textColor: 'text-cyan-200',
    unlockedFrameId: 'aurora_halo',
    perks: ['شارة VIP 3 المضيئة', 'مضاعفة XP بنسبة +35%', 'فتح إطار هالة الشفق + أولوية الداعمين'],
  },
  {
    tier: 4,
    name: 'سلطان البث',
    englishName: 'VIP 4 Sultan',
    priceNxc: 1800,
    durationDays: 30,
    xpMultiplier: 1.5,
    badgeGradient: 'from-yellow-500 via-amber-300 to-orange-500',
    borderColor: 'border-yellow-400/70',
    textColor: 'text-yellow-200',
    unlockedFrameId: 'sugo_imperial',
    perks: ['شارة VIP 4 الذهبية الملكية', 'مضاعفة XP بنسبة +50%', 'فتح إطار الإمبراطور الملكي'],
  },
  {
    tier: 5,
    name: 'إمبراطور سوجو',
    englishName: 'VIP 5 Emperor',
    priceNxc: 3500,
    durationDays: 30,
    xpMultiplier: 1.75,
    badgeGradient: 'from-sky-400 via-indigo-400 to-cyan-200',
    borderColor: 'border-sky-300/75',
    textColor: 'text-sky-200',
    unlockedFrameId: 'diamond_halo',
    perks: ['شارة VIP 5 الماسية', 'مضاعفة XP بنسبة +75%', 'فتح إطار تاج الألماس + دخولية ملكية'],
  },
  {
    tier: 6,
    name: 'أسطورة نوكس',
    englishName: 'VIP 6 Legend',
    priceNxc: 6500,
    durationDays: 30,
    xpMultiplier: 2.0,
    badgeGradient: 'from-rose-500 via-fuchsia-500 to-amber-300',
    borderColor: 'border-fuchsia-400/80',
    textColor: 'text-fuchsia-200',
    unlockedFrameId: 'diamond_halo',
    perks: ['شارة VIP 6 الأسطورية', 'مضاعفة XP x2', 'دعم مالي مخصص وسريع للأرباح'],
  },
  {
    tier: 7,
    name: 'تاج السماء',
    englishName: 'VIP 7 Celestial',
    priceNxc: 12000,
    durationDays: 30,
    xpMultiplier: 2.5,
    badgeGradient: 'from-fuchsia-400 via-amber-300 to-cyan-300',
    borderColor: 'border-amber-300/90',
    textColor: 'text-amber-100',
    unlockedFrameId: 'celestial_nova',
    perks: ['أعلى رتبة VIP 7 في NOX', 'مضاعفة XP x2.5', 'فتح إطار نوفا السماوية وكل الإطارات'],
  },
];

export function getFrameSpec(frameId?: string | null): NoxFrameCatalogItem {
  return FRAMES_CATALOG.find((f) => f.id === frameId) || FRAMES_CATALOG[0];
}

export function getVipSpec(vipTier?: number): NoxVipTierSpec | null {
  if (!vipTier || vipTier < 1) return null;
  return VIP_TIERS.find((v) => v.tier === vipTier) || VIP_TIERS[VIP_TIERS.length - 1];
}

export function getLevelTierMeta(level: number): {
  tierName: string;
  tierColorClass: string;
  tierBadgeBg: string;
} {
  if (level >= 60) {
    return {
      tierName: 'أسطوري ⚡',
      tierColorClass: 'text-fuchsia-300',
      tierBadgeBg: 'from-fuchsia-700 via-purple-700 to-amber-500 border-amber-300/75',
    };
  }
  if (level >= 40) {
    return {
      tierName: 'إمبراطوري 👑',
      tierColorClass: 'text-amber-300',
      tierBadgeBg: 'from-amber-600 via-rose-600 to-purple-800 border-amber-300/70',
    };
  }
  if (level >= 25) {
    return {
      tierName: 'ماسي 💎',
      tierColorClass: 'text-cyan-300',
      tierBadgeBg: 'from-sky-600 via-cyan-600 to-indigo-800 border-cyan-300/65',
    };
  }
  if (level >= 15) {
    return {
      tierName: 'ذهبي ✨',
      tierColorClass: 'text-yellow-300',
      tierBadgeBg: 'from-amber-600 to-yellow-700 border-yellow-300/60',
    };
  }
  if (level >= 7) {
    return {
      tierName: 'فضي 🛡️',
      tierColorClass: 'text-slate-200',
      tierBadgeBg: 'from-slate-600 to-slate-800 border-slate-300/50',
    };
  }
  return {
    tierName: 'برونزي 🌱',
    tierColorClass: 'text-amber-200',
    tierBadgeBg: 'from-[#581C87]/90 to-[#311056]/90 border-[#D4AF37]/50',
  };
}

/**
 * Progressive Sugo-style XP curve:
 * Each level requires slightly more XP than the last.
 * Level 1 = 0 XP, Level 2 = 100 XP, Level 3 = 240 XP, ...
 */
export function xpRequiredForLevel(level: number): number {
  if (level <= 1) return 0;
  let total = 0;
  for (let i = 1; i < level; i++) {
    total += 100 + (i - 1) * 40;
  }
  return total;
}

export function calculateLevelFromProgressXp(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp || 0));
  let lvl = 1;
  while (lvl < 200 && safeXp >= xpRequiredForLevel(lvl + 1)) {
    lvl += 1;
  }
  return lvl;
}

export function getXpProgress(xp: number): LevelProgressInfo {
  const safeXp = Math.max(0, Math.floor(xp || 0));
  const level = calculateLevelFromProgressXp(safeXp);
  const currentLevelFloorXp = xpRequiredForLevel(level);
  const nextLevelXp = xpRequiredForLevel(level + 1);
  const span = Math.max(1, nextLevelXp - currentLevelFloorXp);
  const gainedInLevel = safeXp - currentLevelFloorXp;
  const progressPct = Math.min(100, Math.max(0, Math.round((gainedInLevel / span) * 100)));
  const remainingXp = Math.max(0, nextLevelXp - safeXp);
  const meta = getLevelTierMeta(level);
  return {
    level,
    xp: safeXp,
    currentLevelFloorXp,
    nextLevelXp,
    remainingXp,
    progressPct,
    ...meta,
  };
}

export function getWealthStats(user: NoxUserPublic) {
  const supporterXp = Math.max(user.supporterXp || 0, (user.giftsSentCount || 0) * 25);
  return getXpProgress(supporterXp);
}

export function getCharmStats(user: NoxUserPublic) {
  const charmXp = Math.max(
    user.charmXp || 0,
    (user.giftsReceivedCount || 0) * 30 + (user.followersCount || 0) * 5,
  );
  return getXpProgress(charmXp);
}

export function isFrameUnlockedForUser(frame: NoxFrameCatalogItem, user: NoxUserPublic): boolean {
  if (frame.priceNxc === 0) return true;
  if (user.ownedFrames?.includes(frame.id)) return true;
  const vipTier = user.vipTier || 0;
  if (vipTier >= 7) return true;
  if (frame.minVip > 0 && vipTier >= frame.minVip) return true;
  if (user.level >= frame.minLevel && frame.minLevel > 1) return true;
  return false;
}

export function calculateDiamondsFromNxc(nxcAmount: number): number {
  return Math.max(0, Math.round(nxcAmount * DIAMOND_PER_NXC));
}

export function calculateEgpFromDiamonds(diamonds: number): number {
  return Math.round((Math.max(0, diamonds) / 100) * EGP_PER_100_DIAMONDS * 100) / 100;
}
