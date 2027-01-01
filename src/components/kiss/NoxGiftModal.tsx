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

const FALLBACK_GIFTS: NoxGiftItem[] = [
  { id: 'g-rose', name: 'وردة ملكية', iconKey: 'rose', priceNxc: 10, xpValue: 10, active: true, updatedAt: '' },
  { id: 'g-heart', name: 'قلب نابض', iconKey: 'heart', priceNxc: 50, xpValue: 50, active: true, updatedAt: '' },
  { id: 'g-crown', name: 'تاج نوكس', iconKey: 'crown', priceNxc: 100, xpValue: 100, active: true, updatedAt: '' },
  { id: 'g-diamond', name: 'ألماسة VIP', iconKey: 'diamond', priceNxc: 500, xpValue: 500, active: true, updatedAt: '' },
  { id: 'g-car', name: 'سيارة فاخرة', iconKey: 'car', priceNxc: 1000, xpValue: 1000, active: true, updatedAt: '' },
  { id: 'g-plane', name: 'طائرة خاصة', iconKey: 'plane', priceNxc: 5000, xpValue: 5000, active: true, updatedAt: '' },
];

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
  const catalog = gifts.length > 0 ? gifts : FALLBACK_GIFTS;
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
            disabled={sending || !selectedGift}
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
