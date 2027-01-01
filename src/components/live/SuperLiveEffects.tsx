import { useEffect, useState, type FC, type FormEvent } from 'react';
import {
  Anchor,
  Car,
  Coins,
  Crown,
  Diamond,
  Flame,
  Flower2,
  Gem,
  Gift,
  Heart,
  KeyRound,
  Lock,
  LockOpen,
  Plane,
  Plus,
  Rocket,
  Send,
  Sparkles,
  Ticket,
  X,
  Zap,
} from 'lucide-react';
import type {
  NoxGiftItem,
  NoxLiveGuest,
  NoxLiveLockType,
  NoxLiveSession,
  NoxSessionUser,
} from '../../types/nox';
import { NOX_ASSETS } from '../../types/nox';
import { getClientAuthToken, sendGiftAtomic } from '../../services/noxData';
import { playGiftSound } from '../../lib/noxSound';

export type SuperGiftTier = 'popular' | 'vip' | 'luxury';

export interface SuperLiveGiftBurst {
  id: string;
  giftId: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  senderLevel: number;
  targetUid: string;
  targetName: string;
  giftName: string;
  iconKey: string;
  amountNxc: number;
  quantity: number;
  comboCount: number;
  tier: 'standard' | 'vip' | 'legendary';
  createdAt: number;
}

export interface FloatingHeartItem {
  id: string;
  colorIndex: number;
  offsetX: number;
}

export const SUPER_LIVE_PRESET_GIFTS: NoxGiftItem[] = [
  { id: 'sl_rose', name: 'وردة نوكس', iconKey: 'rose', priceNxc: 1, xpValue: 5, effectStyle: 'rose_bloom', active: true, updatedAt: '' },
  { id: 'sl_heart', name: 'قلب ناري', iconKey: 'heart', priceNxc: 5, xpValue: 10, effectStyle: 'heart_pulse', active: true, updatedAt: '' },
  { id: 'gift_bolt', name: 'شرارة البرق', iconKey: 'zap', priceNxc: 10, xpValue: 15, effectStyle: 'gold_spark', active: true, updatedAt: '' },
  { id: 'sl_kiss', name: 'قبلة لايف', iconKey: 'kiss', priceNxc: 25, xpValue: 40, effectStyle: 'kiss_glow', active: true, updatedAt: '' },
  { id: 'gift_crown', name: 'تاج نوكس', iconKey: 'crown', priceNxc: 50, xpValue: 75, effectStyle: 'royal_burst', active: true, updatedAt: '' },
  { id: 'gift_rocket', name: 'صاروخ البث', iconKey: 'rocket', priceNxc: 150, xpValue: 220, effectStyle: 'meteor_flare', active: true, updatedAt: '' },
  { id: 'gift_diamond', name: 'ماسة القمة', iconKey: 'diamond', priceNxc: 500, xpValue: 750, effectStyle: 'prism_nova', active: true, updatedAt: '' },
  { id: 'sl_car', name: 'سيارة سباق VIP', iconKey: 'car', priceNxc: 1000, xpValue: 1500, effectStyle: 'nitro_drift', active: true, updatedAt: '' },
  { id: 'sl_yacht', name: 'يخت السهرة', iconKey: 'yacht', priceNxc: 2500, xpValue: 3500, effectStyle: 'ocean_cruise', active: true, updatedAt: '' },
  { id: 'sl_plane', name: 'طائرة خاصة', iconKey: 'plane', priceNxc: 5000, xpValue: 7500, effectStyle: 'sky_entrance', active: true, updatedAt: '' },
];

export function mergeSuperLiveGifts(catalog: NoxGiftItem[]): NoxGiftItem[] {
  const byId = new Map<string, NoxGiftItem>();
  const seenNames = new Set<string>();
  for (const item of catalog) {
    if (!item.active) continue;
    byId.set(item.id, item);
    seenNames.add(item.name.trim());
  }
  for (const preset of SUPER_LIVE_PRESET_GIFTS) {
    if (!byId.has(preset.id) && !seenNames.has(preset.name.trim())) {
      byId.set(preset.id, preset);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.priceNxc - b.priceNxc);
}

export function getSuperGiftTier(priceNxc: number): SuperGiftTier {
  if (priceNxc >= 500) return 'luxury';
  if (priceNxc >= 50) return 'vip';
  return 'popular';
}

export const SuperGiftArtwork: FC<{ iconKey?: string; className?: string }> = ({
  iconKey = 'gift',
  className = 'w-7 h-7',
}) => {
  const k = iconKey.toLowerCase();
  if (k.includes('rose') || k.includes('flower')) return <Flower2 className={`${className} text-rose-400`} />;
  if (k.includes('heart') || k.includes('kiss')) return <Heart className={`${className} text-pink-400 fill-pink-500/40`} />;
  if (k.includes('zap') || k.includes('bolt')) return <Zap className={`${className} text-amber-300 fill-amber-300/30`} />;
  if (k.includes('crown') || k.includes('king')) return <Crown className={`${className} text-amber-400 fill-amber-400/25`} />;
  if (k.includes('rocket')) return <Rocket className={`${className} text-orange-400`} />;
  if (k.includes('diamond')) return <Diamond className={`${className} text-cyan-300 fill-cyan-300/25`} />;
  if (k.includes('gem')) return <Gem className={`${className} text-violet-300`} />;
  if (k.includes('car')) return <Car className={`${className} text-red-400`} />;
  if (k.includes('yacht') || k.includes('ship')) return <Anchor className={`${className} text-sky-300`} />;
  if (k.includes('plane') || k.includes('jet')) return <Plane className={`${className} text-amber-200`} />;
  if (k.includes('fire') || k.includes('flame')) return <Flame className={`${className} text-orange-500`} />;
  return <Gift className={`${className} text-[#FCAF45]`} />;
};

const HEART_COLORS = [
  'text-rose-500 fill-rose-500',
  'text-pink-400 fill-pink-400',
  'text-amber-400 fill-amber-400',
  'text-fuchsia-400 fill-fuchsia-400',
  'text-cyan-400 fill-cyan-400',
  'text-orange-400 fill-orange-400',
];

export const FloatingHeartsLayer: FC<{ hearts: FloatingHeartItem[] }> = ({ hearts }) => {
  if (hearts.length === 0) return null;
  return (
    <div className="pointer-events-none absolute bottom-20 end-3 w-24 h-64 overflow-hidden z-20" aria-hidden="true">
      {hearts.map((h) => (
        <div
          key={h.id}
          className="absolute bottom-0 animate-bounce opacity-90 transition-transform duration-1000"
          style={{
            insetInlineEnd: `${10 + h.offsetX}px`,
            transform: `translate3d(0, -140px, 0) scale(1.1)`,
          }}
        >
          <Heart className={`w-6 h-6 drop-shadow-[0_2px_8px_rgba(225,48,108,0.65)] ${HEART_COLORS[h.colorIndex % HEART_COLORS.length]}`} />
        </div>
      ))}
    </div>
  );
};

export const SuperGiftStageOverlay: FC<{
  comboQueue: SuperLiveGiftBurst[];
  showcaseBurst: SuperLiveGiftBurst | null;
}> = ({ comboQueue, showcaseBurst }) => {
  return (
    <>
      {/* Super Live Combo Gift Banners (Top-Center/Start) */}
      {comboQueue.length > 0 && (
        <div className="pointer-events-none absolute top-20 start-3 end-3 sm:end-auto sm:w-80 z-30 space-y-2">
          {comboQueue.slice(-2).map((b) => (
            <div
              key={b.id}
              className="nox-animate-enter rounded-full bg-gradient-to-r from-[#833AB4]/90 via-[#E1306C]/90 to-black/75 border border-amber-300/60 px-3 py-1.5 backdrop-blur-md shadow-[0_8px_28px_rgba(225,48,108,0.45)] flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={b.senderAvatar || NOX_ASSETS.emblem}
                  alt={b.senderName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-amber-300 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-white truncate">{b.senderName}</div>
                  <div className="text-[10px] text-amber-200 truncate">
                    أرسل {b.giftName} إلى {b.targetName}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="w-8 h-8 rounded-full bg-black/50 border border-white/20 flex items-center justify-center">
                  <SuperGiftArtwork iconKey={b.iconKey} className="w-5 h-5" />
                </div>
                <div className="font-display font-black text-base italic text-amber-300 drop-shadow-[0_0_8px_rgba(252,175,69,0.85)] tabular-nums">
                  x{b.comboCount > 1 ? b.comboCount : b.quantity}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full-Stage VIP / Legendary Gift Animation (>= 150 NXC) */}
      {showcaseBurst && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4">
          <div className="relative nox-animate-enter rounded-3xl bg-gradient-to-b from-[#230B38]/95 via-[#3B0F4C]/95 to-black/95 border-2 border-[#FCAF45] px-7 py-6 text-center shadow-[0_0_70px_rgba(252,175,69,0.55)] max-w-sm w-full backdrop-blur-xl">
            <div className="absolute -top-6 inset-x-0 flex justify-center">
              <div className="w-16 h-16 rounded-2xl bg-nox-gradient p-0.5 shadow-[0_0_30px_rgba(225,48,108,0.8)] animate-bounce">
                <div className="w-full h-full rounded-2xl bg-[#12061E] flex items-center justify-center">
                  <SuperGiftArtwork iconKey={showcaseBurst.iconKey} className="w-9 h-9" />
                </div>
              </div>
            </div>
            <div className="mt-8 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#FCAF45]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{showcaseBurst.tier === 'legendary' ? 'هدية أسطورية VIP' : 'تأثير البث المباشر'}</span>
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <div className="text-lg font-black text-white">{showcaseBurst.giftName}</div>
              <div className="text-xs text-slate-200">
                <span className="font-bold text-amber-300">{showcaseBurst.senderName}</span>
                <span className="mx-1.5 text-white/60">←</span>
                <span className="font-bold text-pink-300">{showcaseBurst.targetName}</span>
              </div>
              <div className="pt-1 font-mono-num text-sm font-black text-amber-300">
                +{showcaseBurst.amountNxc.toLocaleString()} NXC · x{showcaseBurst.comboCount}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

interface SuperGiftDrawerProps {
  open: boolean;
  session: NoxSessionUser;
  liveSession: NoxLiveSession;
  gifts: NoxGiftItem[];
  guests: NoxLiveGuest[];
  walletBalanceNxc: number;
  initialTargetUid?: string | null;
  pkOpponentOption?: { uid: string; name: string } | null;
  onOpenWallet?: () => void;
  onRefreshWallet: () => void;
  onSendSuccess: (payload: {
    gift: NoxGiftItem;
    quantity: number;
    comboCount: number;
    totalCost: number;
    targetUid: string;
    targetName: string;
    pkSide?: 'host' | 'opponent';
    nextBalance?: number;
  }) => void;
  onClose: () => void;
}

export const SuperGiftDrawer: FC<SuperGiftDrawerProps> = ({
  open,
  session,
  liveSession,
  gifts,
  guests,
  walletBalanceNxc,
  initialTargetUid = null,
  pkOpponentOption = null,
  onOpenWallet,
  onRefreshWallet,
  onSendSuccess,
  onClose,
}) => {
  const catalog = mergeSuperLiveGifts(gifts);
  const [tierTab, setTierTab] = useState<'all' | SuperGiftTier>('all');
  const [selectedGiftId, setSelectedGiftId] = useState<string>(catalog[0]?.id || 'sl_rose');
  const [quantity, setQuantity] = useState<number>(1);
  const [targetUid, setTargetUid] = useState<string>(initialTargetUid || liveSession.hostUid);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastComboState, setLastComboState] = useState<{ giftId: string; count: number; expiresAt: number } | null>(null);

  useEffect(() => {
    if (open) {
      setTargetUid(initialTargetUid || liveSession.hostUid);
    }
  }, [open, initialTargetUid, liveSession.hostUid]);

  if (!open) return null;

  const filteredGifts = catalog.filter((g) =>
    tierTab === 'all' ? true : getSuperGiftTier(g.priceNxc) === tierTab,
  );
  const selectedGift = catalog.find((g) => g.id === selectedGiftId) || filteredGifts[0] || catalog[0];
  const stageGuests = guests.filter((g) => g.status === 'on_stage' && g.uid !== liveSession.hostUid);
  const targetGuest = stageGuests.find((g) => g.uid === targetUid);
  const isVirtualPkOpponent = Boolean(pkOpponentOption && targetUid === pkOpponentOption.uid && !targetGuest && targetUid !== liveSession.hostUid);
  const targetName = targetGuest
    ? targetGuest.displayName
    : isVirtualPkOpponent
    ? pkOpponentOption!.name
    : liveSession.hostName;
  const pkSide: 'host' | 'opponent' = targetUid === liveSession.hostUid ? 'host' : 'opponent';
  const actualWalletRecipientUid = isVirtualPkOpponent ? liveSession.hostUid : (targetUid || liveSession.hostUid);
  const totalCost = (selectedGift?.priceNxc || 0) * quantity;

  const handleSend = async () => {
    if (!selectedGift || sending) return;
    setErrorMsg(null);
    if (walletBalanceNxc < totalCost) {
      setErrorMsg(`رصيد NXC غير كافٍ (${walletBalanceNxc.toLocaleString()} NXC متاح، المطلوب ${totalCost.toLocaleString()} NXC).`);
      return;
    }

    setSending(true);
    try {
      const scaledGift: NoxGiftItem = {
        ...selectedGift,
        name: quantity > 1 ? `${selectedGift.name} ×${quantity}` : selectedGift.name,
        priceNxc: totalCost,
        xpValue: selectedGift.xpValue * quantity,
      };
      let nextBalance: number | undefined;

      if (session.authMode === 'firebase') {
        await sendGiftAtomic({
          sender: session.profile,
          recipientUid: actualWalletRecipientUid,
          recipientName: targetName,
          gift: scaledGift,
          contextLabel: 'NOX SUPER LIVE',
          liveSessionId: liveSession.id,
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
            recipientUid: actualWalletRecipientUid,
            recipientName: targetName,
            giftId: selectedGift.id,
            giftName: scaledGift.name,
            amountNxc: totalCost,
            contextLabel: 'NOX SUPER LIVE',
            idempotencyKey: `sl_gift_${session.uid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر خصم رصيد الهدية.');
        if (typeof data.balanceNxc === 'number') nextBalance = data.balanceNxc;
      }

      const now = Date.now();
      const nextCombo =
        lastComboState && lastComboState.giftId === selectedGift.id && lastComboState.expiresAt > now
          ? lastComboState.count + quantity
          : quantity;
      setLastComboState({ giftId: selectedGift.id, count: nextCombo, expiresAt: now + 4500 });

      playGiftSound();
      onRefreshWallet();
      onSendSuccess({
        gift: selectedGift,
        quantity,
        comboCount: nextCombo,
        totalCost,
        targetUid: targetUid || liveSession.hostUid,
        targetName,
        pkSide,
        nextBalance,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال الهدية.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end justify-center" onClick={onClose}>
      <div
        className="w-full max-w-xl rounded-t-3xl bg-[#100A1C]/95 border-t border-x border-white/15 text-white shadow-2xl overflow-hidden nox-animate-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Handle & Header */}
        <div className="px-4 pt-2.5 pb-3 border-b border-white/10 space-y-2.5">
          <div className="w-10 h-1 bg-white/25 rounded-full mx-auto" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#FCAF45]" />
              <span className="text-xs font-extrabold">هدايا البث المباشر</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWallet?.();
                }}
                className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/45 text-[11px] font-mono-num font-extrabold text-amber-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5" />
                <span>{walletBalanceNxc.toLocaleString()}</span>
                <Plus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Recipient Selector */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px]">
            <span className="text-white/60 shrink-0">إلى:</span>
            <button
              type="button"
              onClick={() => setTargetUid(liveSession.hostUid)}
              className={`px-2.5 py-1 rounded-full border shrink-0 cursor-pointer transition-colors ${
                targetUid === liveSession.hostUid
                  ? 'bg-nox-gradient border-transparent text-white font-bold'
                  : 'bg-white/5 border-white/15 text-white/75'
              }`}
            >
              المضيف · {liveSession.hostName}
            </button>
            {stageGuests.map((g) => (
              <button
                key={g.uid}
                type="button"
                onClick={() => setTargetUid(g.uid)}
                className={`px-2.5 py-1 rounded-full border shrink-0 cursor-pointer transition-colors ${
                  targetUid === g.uid
                    ? 'bg-nox-gradient border-transparent text-white font-bold'
                    : 'bg-white/5 border-white/15 text-white/75'
                }`}
              >
                الضيف · {g.displayName}
              </button>
            ))}
            {pkOpponentOption && !stageGuests.some((g) => g.uid === pkOpponentOption.uid) && (
              <button
                type="button"
                onClick={() => setTargetUid(pkOpponentOption.uid)}
                className={`px-2.5 py-1 rounded-full border shrink-0 cursor-pointer transition-colors ${
                  targetUid === pkOpponentOption.uid
                    ? 'bg-gradient-to-r from-sky-500 to-blue-600 border-transparent text-white font-bold'
                    : 'bg-sky-500/15 border-sky-400/35 text-sky-200'
                }`}
              >
                🔵 PK · {pkOpponentOption.name}
              </button>
            )}
          </div>

          {/* Gift Tier Tabs */}
          <div className="flex items-center gap-1.5">
            {[
              { id: 'all', label: 'الكل' },
              { id: 'popular', label: 'شعبية' },
              { id: 'vip', label: 'VIP فاخرة' },
              { id: 'luxury', label: 'أسطورية 👑' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTierTab(tab.id as typeof tierTab)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                  tierTab === tab.id
                    ? 'bg-white text-black'
                    : 'bg-white/10 text-white/75 hover:bg-white/15'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/50 text-[11px] font-bold text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Gift Grid */}
        <div className="p-3 grid grid-cols-4 gap-2 max-h-60 overflow-y-auto">
          {filteredGifts.map((g) => {
            const selected = selectedGift?.id === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGiftId(g.id)}
                className={`p-2 rounded-2xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                  selected
                    ? 'bg-gradient-to-b from-[#E1306C]/35 to-[#833AB4]/35 border-[#FCAF45] shadow-[0_0_18px_rgba(252,175,69,0.35)] scale-[1.02]'
                    : 'bg-white/5 border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-black/40 flex items-center justify-center">
                  <SuperGiftArtwork iconKey={g.iconKey} className="w-6 h-6" />
                </div>
                <div className="text-[11px] font-bold text-white truncate w-full text-center">{g.name}</div>
                <div className="text-[10px] font-mono-num font-bold text-amber-300">
                  {g.priceNxc.toLocaleString()} NXC
                </div>
              </button>
            );
          })}
        </div>

        {/* Combo Multipliers & Send Bar */}
        <div className="px-4 py-3 border-t border-white/10 bg-black/45 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {[1, 5, 10, 66].map((qty) => (
              <button
                key={qty}
                type="button"
                onClick={() => setQuantity(qty)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono-num font-extrabold cursor-pointer transition-colors ${
                  quantity === qty
                    ? 'bg-amber-400 text-black'
                    : 'bg-white/10 text-white/80 hover:bg-white/20'
                }`}
              >
                x{qty}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={sending || !selectedGift}
            onClick={handleSend}
            className="flex-1 min-w-[170px] h-10 px-4 rounded-full bg-nox-gradient hover:opacity-95 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 shadow-lg"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {sending
                ? 'جاري الإرسال...'
                : `إرسال (${totalCost.toLocaleString()} NXC)`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const LiveLockGateOverlay: FC<{
  liveSession: NoxLiveSession;
  walletBalanceNxc: number;
  session: NoxSessionUser;
  onUnlocked: (nextBalance?: number) => void;
  onLeave: () => void;
  onOpenWallet?: () => void;
}> = ({ liveSession, walletBalanceNxc, session, onUnlocked, onLeave, onOpenWallet }) => {
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const lockType = liveSession.lockType === 'ticket' ? 'ticket' : 'pin';
  const ticketCost = Math.max(1, liveSession.ticketPriceNxc || 25);

  const handlePinUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const token = await getClientAuthToken(session.token);
      const res = await fetch(`/api/v1/live/${encodeURIComponent(liveSession.id)}/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ pinCode: pinInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'الرمز السري غير صحيح.');
      onUnlocked();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر فتح قفل البث.');
    } finally {
      setBusy(false);
    }
  };

  const handleTicketUnlock = async () => {
    if (busy) return;
    setErr(null);
    if (walletBalanceNxc < ticketCost) {
      setErr(`رصيدك الحالي ${walletBalanceNxc.toLocaleString()} NXC غير كافٍ للتذكرة (${ticketCost} NXC).`);
      return;
    }
    setBusy(true);
    try {
      const idemKey = `ticket_${liveSession.id}_${session.uid}_${Date.now()}`;
      let firebaseTicketPaid = false;

      if (session.authMode === 'firebase') {
        await sendGiftAtomic({
          sender: session.profile,
          recipientUid: liveSession.hostUid,
          recipientName: liveSession.hostName,
          gift: {
            id: `ticket_${liveSession.id}`,
            name: 'تذكرة دخول بث مقفل',
            iconKey: 'ticket',
            priceNxc: ticketCost,
            xpValue: Math.max(10, ticketCost),
            active: true,
            updatedAt: '',
          },
          contextLabel: 'تذكرة دخول البث المباشر',
          liveSessionId: liveSession.id,
        });
        firebaseTicketPaid = true;
      }

      const token = await getClientAuthToken(session.token);
      const res = await fetch(`/api/v1/live/${encodeURIComponent(liveSession.id)}/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ idempotencyKey: idemKey, firebaseTicketPaid }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر فتح تذكرة الدخول.');
      onUnlocked(typeof data.balanceNxc === 'number' ? data.balanceNxc : undefined);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر شراء التذكرة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="absolute inset-0 z-40 bg-black/85 backdrop-blur-2xl flex items-center justify-center p-5 text-white">
      <div className="w-full max-w-sm rounded-3xl bg-[#140D22]/95 border border-white/15 p-6 text-center space-y-4 shadow-2xl">
        <div className="relative w-20 h-20 mx-auto">
          <img
            src={liveSession.hostAvatar || liveSession.coverUrl || NOX_ASSETS.emblem}
            alt={liveSession.hostName}
            referrerPolicy="no-referrer"
            className="w-20 h-20 rounded-full object-cover border-2 border-[#E1306C]"
          />
          <div className="absolute -bottom-1 -end-1 w-8 h-8 rounded-full bg-nox-gradient flex items-center justify-center shadow-lg">
            <Lock className="w-4 h-4 text-white" />
          </div>
        </div>

        <div className="space-y-1">
          <h3 className="text-base font-extrabold">{liveSession.title}</h3>
          <p className="text-xs text-white/70">
            {lockType === 'ticket'
              ? `هذا البث مقفل بتذكرة VIP خاصة بالمضيف ${liveSession.hostName}`
              : `قام المضيف ${liveSession.hostName} بقفل هذا البث برمز سري`}
          </p>
        </div>

        {err && (
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-[11px] font-bold text-rose-200">
            {err}
          </div>
        )}

        {lockType === 'pin' ? (
          <form onSubmit={handlePinUnlock} className="space-y-3">
            <div className="relative">
              <KeyRound className="w-4 h-4 text-white/45 absolute top-3 start-3.5" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={12}
                required
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="أدخل رمز دخول البث (PIN)..."
                className="w-full bg-black/50 border border-white/20 focus:border-[#E1306C] rounded-2xl ps-10 pe-4 py-2.5 text-sm text-center tracking-widest outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-full bg-nox-gradient text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'جاري التحقق...' : 'فتح البث والدخول'}
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-white/5 border border-amber-400/30 p-3 flex items-center justify-between text-xs">
              <span className="text-white/75 flex items-center gap-1.5">
                <Ticket className="w-4 h-4 text-amber-300" />
                سعر تذكرة الدخول:
              </span>
              <span className="font-mono-num font-black text-amber-300">{ticketCost.toLocaleString()} NXC</span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleTicketUnlock}
              className="w-full h-11 rounded-full bg-nox-gradient text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'جاري فتح البث...' : `دفع ${ticketCost.toLocaleString()} NXC ودخول البث`}
            </button>
            {walletBalanceNxc < ticketCost && onOpenWallet && (
              <button
                type="button"
                onClick={onOpenWallet}
                className="w-full py-2 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-bold cursor-pointer"
              >
                شحن رصيد NXC من المحفظة
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onLeave}
          className="w-full py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs text-white/80 cursor-pointer"
        >
          الخروج من البث
        </button>
      </div>
    </div>
  );
};

export const HostLockModal: FC<{
  open: boolean;
  currentLockType: NoxLiveLockType;
  currentIsLocked: boolean;
  currentTicketPrice: number;
  onSaveLock: (payload: { lockType: NoxLiveLockType; pinCode?: string; ticketPriceNxc?: number }) => Promise<void>;
  onClose: () => void;
}> = ({ open, currentLockType, currentIsLocked, currentTicketPrice, onSaveLock, onClose }) => {
  const [mode, setMode] = useState<NoxLiveLockType>(currentIsLocked ? currentLockType : 'pin');
  const [pinCode, setPinCode] = useState('');
  const [ticketPrice, setTicketPrice] = useState<number>(currentTicketPrice || 25);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (mode === 'pin' && pinCode.trim().length < 4) {
      setErr('أدخل رمزاً سرياً لا يقل عن 4 أرقام أو أحرف.');
      return;
    }
    setSaving(true);
    try {
      await onSaveLock({
        lockType: mode,
        pinCode: mode === 'pin' ? pinCode.trim() : undefined,
        ticketPriceNxc: mode === 'ticket' ? Math.max(1, ticketPrice) : 0,
      });
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر تحديث قفل البث.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#130C21] border border-white/15 p-5 text-white space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#E1306C]" />
            <h3 className="text-sm font-extrabold">إعدادات قفل اللايف (Super Live Lock)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          {[
            { id: 'open', label: 'بث مفتوح', icon: LockOpen },
            { id: 'pin', label: 'برقم سري', icon: KeyRound },
            { id: 'ticket', label: 'بتذكرة NXC', icon: Ticket },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id as NoxLiveLockType)}
                className={`p-3 rounded-2xl border flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-nox-gradient border-transparent text-white font-bold'
                    : 'bg-white/5 border-white/15 text-white/75'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {mode === 'pin' && (
          <div className="space-y-1.5">
            <label className="text-[11px] text-white/75 font-semibold">الرمز السري للدخول (4 - 12 خانة):</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              value={pinCode}
              onChange={(e) => setPinCode(e.target.value)}
              placeholder="مثال: 1234"
              className="w-full bg-black/50 border border-white/20 focus:border-[#E1306C] rounded-2xl px-4 py-2.5 text-sm text-center tracking-widest outline-none"
            />
          </div>
        )}

        {mode === 'ticket' && (
          <div className="space-y-2">
            <label className="text-[11px] text-white/75 font-semibold">سعر تذكرة الدخول بعملة NXC:</label>
            <div className="flex flex-wrap gap-1.5">
              {[10, 25, 50, 100, 250].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setTicketPrice(val)}
                  className={`px-3 py-1.5 rounded-full text-xs font-mono-num font-bold cursor-pointer ${
                    ticketPrice === val ? 'bg-amber-400 text-black' : 'bg-white/10 text-white'
                  }`}
                >
                  {val} NXC
                </button>
              ))}
            </div>
            <input
              type="number"
              min={1}
              max={100000}
              value={ticketPrice}
              onChange={(e) => setTicketPrice(Math.max(1, Number(e.target.value) || 1))}
              className="w-full bg-black/50 border border-white/20 focus:border-[#E1306C] rounded-2xl px-4 py-2 text-xs font-mono-num outline-none"
            />
          </div>
        )}

        {err && (
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-[11px] font-bold text-rose-200">
            {err}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full h-11 rounded-full bg-nox-gradient text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
        >
          {saving
            ? 'جاري الحفظ...'
            : mode === 'open'
              ? 'إلغاء القفل وفتح البث للجميع 🔓'
              : 'تفعيل قفل البث فوراً 🔐'}
        </button>
      </form>
    </div>
  );
};
