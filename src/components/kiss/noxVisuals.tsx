import type { CSSProperties, FC } from 'react';
import {
  BadgeCheck,
  Crown,
  Diamond,
  Flame,
  Flower2,
  Gem,
  Gift,
  Heart,
  Plane,
  Car,
  Sparkles,
  Star,
} from 'lucide-react';
import { NOX_ASSETS, type KissFrameStyle } from '../../types/nox';
import { getFrameSpec, getLevelTierMeta, getVipSpec } from '../../lib/noxProgression';
import { NoxBottle3D } from './NoxBottle3D';
import woodTableTexture from '../../assets/images/wood_table_texture_1798699917456.jpg';

export interface NoxBackgroundPresetOption {
  id: string;
  nameAr: string;
  nameEn: string;
}

export const BACKGROUND_PRESETS: NoxBackgroundPresetOption[] = [
  { id: 'classic_wood', nameAr: 'طاولة الخشب الكلاسيكية 🍾', nameEn: 'Classic Wood Table' },
  { id: 'party_carnival', nameAr: 'كرنفال الألوان المرح 🎉', nameEn: 'Party Carnival' },
  { id: 'candy_pop', nameAr: 'كاندي بوب 🍬', nameEn: 'Candy Pop' },
  { id: 'sunset_fiesta', nameAr: 'غروب الفرح 🪩', nameEn: 'Sunset Fiesta' },
  { id: 'tropical_lagoon', nameAr: 'شاطئ نوكس المرح 🌴', nameEn: 'NOX Night Beach' },
  { id: 'velvet_rose', nameAr: 'مخمل الورد الملكي 🌹', nameEn: 'Velvet Rose' },
  { id: 'royal_palace', nameAr: 'قصر نوكس الملكي 👑', nameEn: 'NOX Royal Palace' },
  { id: 'obsidian_gold', nameAr: 'الأوبسيديان الذهبي ✨', nameEn: 'Obsidian Gold' },
  { id: 'egypt_treasures', nameAr: 'كنوز مصر الذهبية 🏺', nameEn: 'Treasures of Egypt' },
];

export function getNoxBackgroundStyle(
  preset?: string,
  customUrl?: string,
  worldType?: 'lounge' | 'beach',
): CSSProperties {
  if (customUrl && customUrl.trim()) {
    return {
      backgroundImage: `linear-gradient(180deg, rgba(16,8,34,0.55) 0%, rgba(22,10,45,0.68) 55%, rgba(10,5,20,0.88) 100%), url(${customUrl})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  const active = preset || (worldType === 'beach' ? 'tropical_lagoon' : 'classic_wood');
  if (active === 'classic_wood') {
    return {
      backgroundImage: `url(${woodTableTexture})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  if (active === 'party_carnival') {
    return {
      backgroundImage:
        'radial-gradient(circle at 16% 18%, rgba(244, 63, 94, 0.45), transparent 42%), radial-gradient(circle at 84% 16%, rgba(34, 211, 238, 0.36), transparent 42%), radial-gradient(circle at 50% 52%, rgba(251, 191, 36, 0.28), transparent 48%), radial-gradient(circle at 22% 85%, rgba(168, 85, 247, 0.42), transparent 45%), radial-gradient(circle at 82% 82%, rgba(236, 72, 153, 0.38), transparent 44%), linear-gradient(150deg, #251047 0%, #3b135c 45%, #1d1649 100%)',
    };
  }
  if (active === 'candy_pop') {
    return {
      backgroundImage:
        'radial-gradient(circle at 20% 20%, rgba(236, 72, 153, 0.48), transparent 44%), radial-gradient(circle at 82% 24%, rgba(52, 211, 153, 0.34), transparent 44%), radial-gradient(circle at 50% 65%, rgba(250, 204, 21, 0.26), transparent 48%), linear-gradient(155deg, #2e1042 0%, #4a154b 50%, #172347 100%)',
    };
  }
  if (active === 'sunset_fiesta') {
    return {
      backgroundImage:
        'radial-gradient(circle at 18% 18%, rgba(251, 146, 60, 0.48), transparent 44%), radial-gradient(circle at 82% 22%, rgba(244, 63, 94, 0.44), transparent 44%), radial-gradient(circle at 50% 78%, rgba(168, 85, 247, 0.38), transparent 48%), linear-gradient(155deg, #361334 0%, #4c173d 48%, #21103d 100%)',
    };
  }
  if (active === 'royal_palace') {
    return {
      backgroundImage: `linear-gradient(180deg, rgba(25,10,48,0.62) 0%, rgba(35,14,62,0.58) 50%, rgba(14,7,28,0.88) 100%), url(${NOX_ASSETS.kissPalaceBackdrop})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  if (active === 'egypt_treasures') {
    return {
      backgroundImage: `linear-gradient(180deg, rgba(28,14,10,0.64) 0%, rgba(44,20,14,0.6) 52%, rgba(14,8,22,0.9) 100%), url(${NOX_ASSETS.kissEgyptBanner})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  if (active === 'tropical_lagoon') {
    return {
      backgroundImage:
        'radial-gradient(circle at 20% 20%, rgba(16, 185, 129, 0.38), transparent 46%), radial-gradient(circle at 80% 25%, rgba(56, 189, 248, 0.36), transparent 48%), radial-gradient(circle at 50% 78%, rgba(251, 191, 36, 0.22), transparent 48%), linear-gradient(160deg, #092634 0%, #112447 55%, #110c2b 100%)',
    };
  }
  if (active === 'velvet_rose') {
    return {
      backgroundImage:
        'radial-gradient(circle at 25% 15%, rgba(236, 72, 153, 0.42), transparent 48%), radial-gradient(circle at 80% 70%, rgba(139, 92, 246, 0.38), transparent 50%), linear-gradient(160deg, #270b2f 0%, #230d3d 55%, #120822 100%)',
    };
  }
  return {
    backgroundImage:
      'radial-gradient(circle at 25% 18%, rgba(212, 175, 55, 0.28), transparent 46%), radial-gradient(circle at 80% 25%, rgba(139, 92, 246, 0.34), transparent 48%), linear-gradient(160deg, #170d30 0%, #110b24 55%, #090614 100%)',
  };
}

const PARTY_FLOATERS = [
  { top: '9%', left: '8%', symbol: '🎉', size: 'text-xl', delay: '0s', color: 'text-amber-300' },
  { top: '14%', left: '88%', symbol: '✨', size: 'text-lg', delay: '0.9s', color: 'text-cyan-300' },
  { top: '28%', left: '4%', symbol: '🎵', size: 'text-base', delay: '1.7s', color: 'text-pink-300' },
  { top: '24%', left: '92%', symbol: '💖', size: 'text-lg', delay: '2.3s', color: 'text-rose-300' },
  { top: '48%', left: '7%', symbol: '🌟', size: 'text-base', delay: '1.2s', color: 'text-yellow-200' },
  { top: '54%', left: '91%', symbol: '🎊', size: 'text-xl', delay: '0.4s', color: 'text-amber-200' },
  { top: '76%', left: '10%', symbol: '💫', size: 'text-lg', delay: '2.1s', color: 'text-sky-300' },
  { top: '82%', left: '86%', symbol: '🎶', size: 'text-base', delay: '1.4s', color: 'text-fuchsia-300' },
  { top: '88%', left: '48%', symbol: '🎈', size: 'text-lg', delay: '2.8s', color: 'text-rose-200' },
];

export const NoxPlayfulBackdrop: FC<{ preset?: string }> = ({ preset = 'party_carnival' }) => {
  const isWarm = preset === 'sunset_fiesta' || preset === 'egypt_treasures';
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-0 select-none" aria-hidden="true">
      {/* Cheerful drifting party spotlights */}
      <div
        className={`nox-spotlight-drift absolute -top-20 -start-16 w-72 h-72 rounded-full blur-3xl ${
          isWarm ? 'bg-amber-400/25' : 'bg-pink-500/25'
        }`}
      />
      <div
        className={`nox-spotlight-drift absolute top-1/3 -end-16 w-80 h-80 rounded-full blur-3xl ${
          isWarm ? 'bg-rose-500/22' : 'bg-cyan-400/20'
        }`}
        style={{ animationDelay: '2.5s' }}
      />
      <div
        className="nox-spotlight-drift absolute -bottom-24 start-1/3 w-72 h-72 rounded-full bg-amber-300/20 blur-3xl"
        style={{ animationDelay: '4s' }}
      />

      {/* Festive subtle confetti dots & party shapes */}
      {PARTY_FLOATERS.map((item, idx) => (
        <span
          key={idx}
          className={`nox-party-float absolute ${item.size} ${item.color} drop-shadow-[0_0_8px_rgba(255,255,255,0.45)]`}
          style={{ top: item.top, left: item.left, animationDelay: item.delay }}
        >
          {item.symbol}
        </span>
      ))}

      {/* Top festive bunting arc highlight */}
      <svg
        viewBox="0 0 1200 70"
        preserveAspectRatio="none"
        className="absolute top-0 inset-x-0 w-full h-12 opacity-45"
      >
        <path
          d="M0,12 Q150,55 300,14 T600,14 T900,14 T1200,12"
          fill="none"
          stroke="rgba(253,224,71,0.55)"
          strokeWidth="2"
          strokeDasharray="6 6"
        />
        {[80, 220, 380, 520, 680, 820, 980, 1120].map((cx, i) => (
          <circle
            key={cx}
            cx={cx}
            cy={24 + (i % 2) * 12}
            r="5"
            fill={['#fbbf24', '#ec4899', '#22d3ee', '#a855f7'][i % 4]}
          />
        ))}
      </svg>
    </div>
  );
};

export const NoxLevelBadge: FC<{ level: number; lang?: 'ar' | 'en'; showTier?: boolean }> = ({
  level,
  showTier = false,
}) => {
  const safeLevel = Math.max(1, level || 1);
  const tier = getLevelTierMeta(safeLevel);
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-gradient-to-r ${tier.tierBadgeBg} border text-[9px] font-mono-num font-extrabold text-amber-100 leading-none shrink-0 whitespace-nowrap`}
    >
      <Star className="w-2.5 h-2.5 text-amber-300 fill-amber-300" />
      <span>Lv.{safeLevel}</span>
      {showTier && <span className="ms-0.5 font-sans font-bold text-[8.5px]">{tier.tierName}</span>}
    </span>
  );
};

export const NoxVipBadge: FC<{ vipTier?: number }> = ({ vipTier }) => {
  const spec = getVipSpec(vipTier);
  if (!spec) return null;
  return (
    <span
      title={`${spec.name} (${spec.englishName})`}
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-gradient-to-r ${spec.badgeGradient} text-slate-950 text-[9px] font-mono-num font-black leading-none shrink-0 shadow-sm whitespace-nowrap`}
    >
      <Crown className="w-2.5 h-2.5 fill-slate-950" />
      <span>VIP {spec.tier}</span>
    </span>
  );
};

export const NoxGiftArtwork: FC<{ iconKey?: string; color?: string; className?: string }> = ({
  iconKey = 'gift',
  color = '#f472b6',
  className = 'w-6 h-6',
}) => {
  const k = iconKey.toLowerCase();
  if (k.includes('rose') || k.includes('flower')) return <Flower2 className={className} style={{ color }} />;
  if (k.includes('heart') || k.includes('kiss')) return <Heart className={className} style={{ color }} />;
  if (k.includes('crown') || k.includes('king')) return <Crown className={className} style={{ color }} />;
  if (k.includes('diamond') || k.includes('gem')) return <Diamond className={className} style={{ color }} />;
  if (k.includes('car') || k.includes('sport')) return <Car className={className} style={{ color }} />;
  if (k.includes('plane') || k.includes('jet') || k.includes('rocket')) return <Plane className={className} style={{ color }} />;
  if (k.includes('fire') || k.includes('flame')) return <Flame className={className} style={{ color }} />;
  if (k.includes('sparkle')) return <Sparkles className={className} style={{ color }} />;
  if (k.includes('gem')) return <Gem className={className} style={{ color }} />;
  return <Gift className={className} style={{ color }} />;
};

export interface NoxLevelVerificationBadgeProps {
  level?: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  showTooltip?: boolean;
}

export const NoxLevelVerificationBadge: FC<NoxLevelVerificationBadgeProps> = ({
  level = 1,
  size = 'sm',
  className = '',
  showTooltip = true,
}) => {
  const safeLevel = Math.max(1, level || 1);
  const tier = getLevelTierMeta(safeLevel);

  // Distinct Facebook-style verification badge colors for each level tier
  let sealFill = '#7C3AED'; // Bronze (Levels 1-6)
  let glowColor = 'rgba(124, 58, 237, 0.4)';

  if (safeLevel >= 60) {
    sealFill = '#D946EF'; // Mythic (Levels 60+)
    glowColor = 'rgba(217, 70, 239, 0.55)';
  } else if (safeLevel >= 40) {
    sealFill = '#E11D48'; // Imperial (Levels 40-59)
    glowColor = 'rgba(225, 29, 72, 0.55)';
  } else if (safeLevel >= 25) {
    sealFill = '#0095F6'; // Diamond / Meta Blue (Levels 25-39)
    glowColor = 'rgba(0, 149, 246, 0.55)';
  } else if (safeLevel >= 15) {
    sealFill = '#EAB308'; // Gold (Levels 15-24)
    glowColor = 'rgba(234, 179, 8, 0.55)';
  } else if (safeLevel >= 7) {
    sealFill = '#64748B'; // Silver (Levels 7-14)
    glowColor = 'rgba(100, 116, 139, 0.45)';
  }

  const dim =
    size === 'xs'
      ? 'w-3.5 h-3.5'
      : size === 'sm'
      ? 'w-4 h-4'
      : size === 'lg'
      ? 'w-5.5 h-5.5'
      : 'w-4.5 h-4.5';

  return (
    <span
      title={showTooltip ? `شارة توثيق مستوى ${safeLevel} · ${tier.tierName}` : undefined}
      className={`inline-flex items-center justify-center shrink-0 ${dim} ${className} select-none cursor-default`}
      style={{ filter: `drop-shadow(0 1px 2px ${glowColor})` }}
      aria-label={`موثق مستوى ${safeLevel}`}
    >
      <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
        {/* Facebook-style 8-point scalloped seal */}
        <path
          d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"
          fill={sealFill}
        />
        {/* Crisp white checkmark */}
        <path
          d="m9 12 2 2 4-4"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
};

export const AvatarWithFrame: FC<{
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  gender?: 'male' | 'female';
  hiddenIdentity?: boolean;
  vipTier?: number;
  level?: number;
}> = ({
  src,
  name,
  size = 'md',
  isOnline = true,
  gender = 'male',
  hiddenIdentity = false,
}) => {
  const dim =
    size === 'xs'
      ? 'w-7 h-7'
      : size === 'sm'
      ? 'w-9 h-9'
      : size === 'xl'
      ? 'w-24 h-24'
      : size === 'lg'
      ? 'w-16 h-16'
      : 'w-11 h-11';

  return (
    <div className={`relative shrink-0 ${dim}`}>
      <div className="w-full h-full rounded-full overflow-hidden border-2 border-[var(--nox-border)] bg-black relative shadow-sm">
        <img
          src={src || NOX_ASSETS.emblem}
          alt={name}
          referrerPolicy="no-referrer"
          onError={(e) => {
            if (e.currentTarget.src !== window.location.origin + NOX_ASSETS.emblem) {
              e.currentTarget.src = NOX_ASSETS.emblem;
            }
          }}
          className={`w-full h-full object-cover ${hiddenIdentity ? 'blur-sm opacity-80' : ''}`}
        />
      </div>
      {/* Verification badge is strictly rendered next to the name, NOT over the photo */}
      {isOnline && (
        <span
          className={`absolute top-0 start-0 w-2.5 h-2.5 rounded-full border border-black z-10 ${
            gender === 'female' ? 'bg-pink-500' : 'bg-emerald-400'
          }`}
        />
      )}
    </div>
  );
};

export const NoxCrystalBottle: FC<{
  angleDeg: number;
  isSpinning: boolean;
  compact?: boolean;
}> = ({ angleDeg, isSpinning, compact = false }) => {
  return (
    <div className="relative flex items-center justify-center select-none pointer-events-none shrink-0 overflow-visible">
      <div
        className={`absolute rounded-full bg-black/20 blur-md ${
          compact ? 'w-12 h-4 bottom-3' : 'w-16 h-5 bottom-4'
        }`}
      />
      <NoxBottle3D angleDeg={angleDeg} isSpinning={isSpinning} compact={compact} />
    </div>
  );
};

export interface NoxGiftBurstEvent {
  id: string;
  senderName: string;
  giftName: string;
  amountNxc: number;
  targetName: string;
  iconKey?: string;
}

export const NoxGiftStageOverlay: FC<{ event: NoxGiftBurstEvent | null }> = ({ event }) => {
  if (!event) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4 animate-bounce">
      <div className="rounded-3xl bg-gradient-to-r from-[#280D3E]/95 via-[#431559]/95 to-[#2D1808]/95 border-2 border-[#D4AF37] px-5 py-3 shadow-[0_0_45px_rgba(212,175,55,0.65)] flex items-center gap-3 max-w-md backdrop-blur-xl">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-300/30 to-pink-500/30 border border-amber-300/60 flex items-center justify-center shrink-0">
          <NoxGiftArtwork iconKey={event.iconKey || 'gift'} color="#fbbf24" className="w-7 h-7" />
        </div>
        <div className="min-w-0 text-start">
          <div className="text-xs font-extrabold text-amber-200 truncate">
            {event.senderName} ← {event.targetName}
          </div>
          <div className="text-sm font-black text-white truncate">
            أرسل "{event.giftName}"
          </div>
          <div className="text-[11px] font-mono-num font-extrabold text-amber-300">
            +{event.amountNxc.toLocaleString()} NXC
          </div>
        </div>
      </div>
    </div>
  );
};
