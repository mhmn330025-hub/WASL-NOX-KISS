import { useState, type FC } from 'react';
import { Coins, Crown, Gift, Plus, Send, Sparkles, X } from 'lucide-react';
import type { NoxGiftItem, NoxKissPlayer, NoxSessionUser } from '../../types/nox';
import { sendGiftAtomic } from '../../services/noxData';
import { AvatarWithFrame, NoxGiftArtwork, NoxLevelVerificationBadge } from './noxVisuals';
import { playGiftSound } from '../../lib/noxSound';

interface NoxGiftModalProps {
  session: NoxSessionUser;
  players: NoxKissPlayer[];
  hostUid: string;
  hostName: string;
  gifts: NoxGiftItem[];
  walletBalanceNxc: number;
  initialTargetUid: string | null;
  onRefreshWallet?: () => void;
  onOpenWalletTab: () => void;
  onGiftSent: (payload: {
    giftName: string;
    amountNxc: number;
    targetName: string;
    targetUid: string;
    iconKey: string;
  }) => void;
  onClose: () => void;
}

const PREVIEW_GIFTS: NoxGiftItem[] = [
  ['gift_bolt', 'شرارة البرق', 10, 'zap', 15],
  ['gift_heart', 'قلب المحبة', 20, 'heart', 30],
  ['gift_rose', 'وردة حمراء', 30, 'flower-2', 45],
  ['gift_crown', 'تاج نوكس', 50, 'crown', 75],
  ['gift_star', 'نجمة لامعة', 75, 'star', 110],
  ['gift_coffee', 'فنجان السعادة', 100, 'coffee', 150],
  ['gift_rocket', 'صاروخ البث', 150, 'rocket', 220],
  ['gift_balloons', 'بالونات فرح', 200, 'balloon', 300],
  ['gift_music', 'نغمة حب', 250, 'music', 375],
  ['gift_teddy', 'دبدوب لطيف', 300, 'toy-brick', 450],
  ['gift_sun', 'شمس مشرقة', 400, 'sun', 600],
  ['gift_diamond', 'ماسة القمة', 500, 'gem', 750],
  ['gift_moon', 'قمر مضيء', 750, 'moon', 1100],
  ['gift_fire', 'لهيب أسطوري', 1000, 'flame', 1500],
  ['gift_butterfly', 'فراشة ملونة', 1500, 'bug', 2250],
  ['gift_cake', 'كعكة احتفال', 2000, 'cake', 3000],
  ['gift_unicorn', 'حصان سحري', 2500, 'sparkles', 3750],
  ['gift_car', 'سيارة فاخرة', 3000, 'car-front', 4500],
  ['gift_yacht', 'يخت الأحلام', 4000, 'ship', 6000],
  ['gift_castle', 'قلعة الملوك', 5000, 'castle', 7500],
  ['gift_eagle', 'نسر ذهبي', 7500, 'bird', 11000],
  ['gift_dragon', 'تنين ناري', 10000, 'dragon', 15000],
  ['gift_treasure', 'كنز ثمين', 12500, 'treasure-chest', 18750],
  ['gift_supercar', 'سيارة خارقة', 15000, 'car', 22500],
  ['gift_planet', 'كوكب مضيء', 20000, 'earth', 30000],
  ['gift_galaxy', 'مجرة كاملة', 25000, 'orbit', 37500],
  ['gift_phoenix', 'طائر العنقاء', 30000, 'flame-kindling', 45000],
  ['gift_diamond_ring', 'خاتم ألماس', 35000, 'gem', 52500],
  ['gift_emerald', 'زمردة نادرة', 40000, 'gem', 60000],
  ['gift_private_jet', 'طائرة خاصة', 50000, 'plane', 75000],
  ['gift_palace', 'قصر ملكي', 60000, 'landmark', 90000],
  ['gift_gold_train', 'قطار الذهب', 75000, 'train-front', 112500],
  ['gift_world', 'العالم بين يديك', 90000, 'globe', 135000],
  ['gift_supernova', 'سوبر نوفا', 100000, 'sun-dim', 150000],
  ['gift_space_station', 'محطة فضائية', 125000, 'satellite', 187500],
  ['gift_royal_fleet', 'أسطول الملوك', 150000, 'sailboat', 225000],
  ['gift_crystal_tower', 'برج الكريستال', 175000, 'tower-control', 262500],
  ['gift_golden_throne', 'العرش الذهبي', 200000, 'armchair', 300000],
  ['gift_meteor_rain', 'مطر الشهب', 225000, 'cloud-lightning', 337500],
  ['gift_infinity', 'رمز اللانهاية', 250000, 'infinity', 375000],
  ['gift_royal_crown', 'التاج الإمبراطوري', 275000, 'crown', 412500],
  ['gift_ocean_kingdom', 'مملكة البحار', 300000, 'waves', 450000],
  ['gift_sky_city', 'مدينة السماء', 325000, 'cloud', 487500],
  ['gift_time_portal', 'بوابة الزمن', 350000, 'clock', 525000],
  ['gift_golden_phoenix', 'العنقاء الذهبية', 375000, 'feather', 562500],
  ['gift_cosmic_diamond', 'ألماسة كونية', 400000, 'gem', 600000],
  ['gift_mythic_dragon', 'التنين الأسطوري', 425000, 'drumstick', 637500],
  ['gift_galactic_crown', 'تاج المجرة', 450000, 'crown', 675000],
  ['gift_universe', 'الكون كله', 475000, 'stars', 712500],
  ['gift_nox_legend', 'أسطورة نوكس', 500000, 'trophy', 750000],
].map(([id, name, priceNxc, iconKey, xpValue]) => ({
  id: String(id), name: String(name), priceNxc: Number(priceNxc), iconKey: String(iconKey),
  xpValue: Number(xpValue), active: true, updatedAt: '',
}));

export const NoxGiftModal: FC<NoxGiftModalProps> = ({
  session,
  players,
  hostUid,
  hostName,
  gifts,
  walletBalanceNxc,
  initialTargetUid,
  onRefreshWallet,
  onOpenWalletTab,
  onGiftSent,
  onClose,
}) => {
  const catalogReady = gifts.length === 50;
  const catalog = catalogReady ? gifts : PREVIEW_GIFTS;
  const recipients = players.filter((p) => p.uid !== session.uid);
  const [targetUid, setTargetUid] = useState<string>(
    initialTargetUid && players.some((p) => p.uid === initialTargetUid)
      ? initialTargetUid
      : recipients[0]?.uid || hostUid,
  );
  const [selectedGiftId, setSelectedGiftId] = useState<string>(catalog[0]?.id || '');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const selectedGift = catalog.find((g) => g.id === selectedGiftId) || catalog[0];
  const selectedPlayer = players.find((p) => p.uid === targetUid) || null;
  const targetName = selectedPlayer
    ? selectedPlayer.hiddenIdentity
      ? `مقنع #${selectedPlayer.seat}`
      : selectedPlayer.displayName
    : hostName;

  const topSupporters = [...players]
    .filter((p) => p.giftsReceived > 0 || p.score > 0)
    .sort((a, b) => b.giftsReceived - a.giftsReceived || b.score - a.score)
    .slice(0, 4);

  const handleSend = async () => {
    if (!selectedGift || sending) return;
    if (!catalogReady) {
      setErr('كتالوج الهدايا قيد التجهيز. يمكنك استعراض الهدايا الخمسين، لكن الإرسال سيتاح بعد تفعيل الكتالوج الأساسي.');
      return;
    }
    setErr(null);
    if (walletBalanceNxc < selectedGift.priceNxc) {
      setErr(`رصيد NXC غير كافٍ لإرسال "${selectedGift.name}" (${selectedGift.priceNxc} NXC).`);
      return;
    }

    setSending(true);
    try {
      if (session.authMode === 'firebase') {
        await sendGiftAtomic({
          sender: session.profile,
          recipientUid: targetUid || hostUid,
          recipientName: targetName,
          gift: selectedGift,
          contextLabel: 'NOX KISS',
        });
      } else {
        const res = await fetch('/api/v1/wallet/gift', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
          },
          body: JSON.stringify({
            recipientUid: targetUid || hostUid,
            recipientName: targetName,
            giftId: selectedGift.id,
            giftName: selectedGift.name,
            amountNxc: selectedGift.priceNxc,
            contextLabel: 'NOX KISS',
            idempotencyKey: `kiss_gift_${session.uid}_${Date.now()}`,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر خصم رصيد الهدية.');
      }

      playGiftSound();
      onRefreshWallet?.();
      onGiftSent({
        giftName: selectedGift.name,
        amountNxc: selectedGift.priceNxc,
        targetName,
        targetUid: targetUid || hostUid,
        iconKey: selectedGift.iconKey,
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إرسال الهدية.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl nox-glass-panel nox-double-gold overflow-hidden shadow-2xl">
        {/* Header + NXC Wallet Balance */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 bg-black/45">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center">
              <Gift className="w-4 h-4 text-white" />
            </div>
            <div>
              <h4 className="font-display font-extrabold text-xs text-amber-200">إرسال هدية داخل الغرفة</h4>
              <p className="text-[10px] text-slate-400">تأثير مباشر على المسرح + تحديث رصيد NXC</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWalletTab();
              }}
              className="h-8 px-2.5 rounded-full bg-black/65 border border-[#D4AF37]/50 flex items-center gap-1.5 text-[11px] font-mono-num font-extrabold text-amber-300 cursor-pointer"
            >
              <Coins className="w-3.5 h-3.5" />
              <span>{walletBalanceNxc.toLocaleString()}</span>
              <Plus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {err && (
            <div className="rounded-xl bg-rose-950/90 border border-rose-500/60 px-3 py-2 text-[11px] font-bold text-rose-100">
              {err}
            </div>
          )}

          {/* Recipient Picker */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-300">المستلم:</label>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {recipients.length === 0 ? (
                <div className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-amber-200">
                  مضيف الغرفة: {hostName}
                </div>
              ) : (
                recipients.map((p) => {
                  const selected = targetUid === p.uid;
                  const label = p.hiddenIdentity ? `مقنع #${p.seat}` : p.displayName;
                  return (
                    <button
                      key={p.uid}
                      type="button"
                      onClick={() => setTargetUid(p.uid)}
                      className={`shrink-0 px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 text-[11px] font-bold cursor-pointer ${
                        selected
                          ? 'bg-purple-600/45 border-[#D4AF37] text-white'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <AvatarWithFrame src={p.avatarUrl} name={label} level={p.level} size="xs" gender={p.gender} hiddenIdentity={p.hiddenIdentity} />
                      <span className="max-w-[85px] truncate">{label}</span>
                      <NoxLevelVerificationBadge level={p.level} size="xs" />
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {!catalogReady && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-950/35 px-3 py-2 text-[11px] leading-5 text-amber-100">
              معاينة كتالوج الهدايا الخمسين — الإرسال غير مفعّل حتى تحميل الأسعار المعتمدة من قاعدة البيانات.
            </div>
          )}

          {/* Gift Grid */}
          <div className="grid grid-cols-3 gap-2">
            {catalog.map((g) => {
              const selected = selectedGift?.id === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGiftId(g.id)}
                  className={`p-3 rounded-2xl border transition-all flex flex-col items-center gap-1.5 cursor-pointer ${
                    selected
                      ? 'bg-gradient-to-b from-purple-900/65 to-amber-900/35 border-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.4)]'
                      : 'bg-white/5 border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-black/45 border border-white/10 flex items-center justify-center">
                    <NoxGiftArtwork iconKey={g.iconKey} color="#fbbf24" className="w-6 h-6" />
                  </div>
                  <div className="text-[11px] font-extrabold text-white truncate w-full text-center">{g.name}</div>
                  <div className="text-[10px] font-mono-num font-bold text-amber-300 flex items-center gap-0.5">
                    <Sparkles className="w-2.5 h-2.5" />
                    <span>{g.priceNxc.toLocaleString()} NXC</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Top Supporters in Room */}
          {topSupporters.length > 0 && (
            <div className="rounded-2xl bg-black/45 border border-white/10 p-3 space-y-2">
              <div className="text-[11px] font-extrabold text-amber-200 flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5 text-amber-300" />
                <span>أبرز الداعمين ومتلقي الهدايا في الغرفة</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {topSupporters.map((s) => (
                  <div key={s.uid} className="px-2.5 py-1.5 rounded-xl bg-white/5 flex items-center justify-between text-[11px]">
                    <span className="font-bold text-white truncate">{s.hiddenIdentity ? `مقنع #${s.seat}` : s.displayName}</span>
                    <span className="font-mono-num text-amber-300 shrink-0">🎁 {s.giftsReceived}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Send CTA */}
        <div className="p-4 border-t border-white/10 bg-black/55">
          <button
            type="button"
            disabled={sending || !selectedGift || !catalogReady}
            onClick={handleSend}
            className="w-full min-h-[44px] rounded-2xl nox-gold-cta text-xs font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer shadow-xl"
          >
            <Send className="w-4 h-4" />
            <span>
              {sending
                ? 'جاري إرسال الهدية...'
                : `إرسال "${selectedGift?.name}" (${selectedGift?.priceNxc} NXC) إلى ${targetName}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
