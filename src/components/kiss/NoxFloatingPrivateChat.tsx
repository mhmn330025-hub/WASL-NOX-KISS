import { useEffect, useRef, useState, type FC, type FormEvent } from 'react';
import { Lock, MessageCircle, Send, Shield, X } from 'lucide-react';
import type { NoxKissPlayer, NoxKissWhisperMessage } from '../../types/nox';
import { AvatarWithFrame, NoxLevelVerificationBadge } from './noxVisuals';

interface NoxFloatingPrivateChatProps {
  currentUserUid: string;
  players: NoxKissPlayer[];
  initialTargetUserId: string | null;
  whispers: NoxKissWhisperMessage[];
  onSendWhisper: (targetUid: string, text: string) => void;
  onClose: () => void;
}

const DM_EMOJIS = ['❤️', '🌹', '😍', '😉', '💋', '🔥', '👑', '✨'];

export const NoxFloatingPrivateChat: FC<NoxFloatingPrivateChatProps> = ({
  currentUserUid,
  players,
  initialTargetUserId,
  whispers,
  onSendWhisper,
  onClose,
}) => {
  const candidates = players.filter((p) => p.uid !== currentUserUid);
  const [targetUid, setTargetUid] = useState<string>(
    initialTargetUserId && candidates.some((c) => c.uid === initialTargetUserId)
      ? initialTargetUserId
      : candidates[0]?.uid || '',
  );
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialTargetUserId && candidates.some((c) => c.uid === initialTargetUserId)) {
      setTargetUid(initialTargetUserId);
    } else if (!targetUid && candidates[0]?.uid) {
      setTargetUid(candidates[0].uid);
    }
  }, [initialTargetUserId, candidates.length]);

  const activeTarget = candidates.find((p) => p.uid === targetUid) || null;
  const thread = whispers.filter(
    (w) =>
      activeTarget &&
      ((w.senderUid === currentUserUid && w.targetUid === activeTarget.uid) ||
        (w.senderUid === activeTarget.uid && w.targetUid === currentUserUid)),
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread.length, targetUid]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeTarget || !draft.trim()) return;
    onSendWhisper(activeTarget.uid, draft.trim());
    setDraft('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md h-[82vh] sm:h-[540px] rounded-t-3xl sm:rounded-3xl nox-glass-panel nox-double-gold flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-black/45">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-purple-600/35 border border-purple-400/50 flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4 text-purple-200" />
            </div>
            <div className="min-w-0">
              <h4 className="font-display font-extrabold text-xs text-white truncate flex items-center gap-1.5">
                <span className="truncate">
                  {activeTarget
                    ? `محادثة خاصة مع ${activeTarget.hiddenIdentity ? `مقنع #${activeTarget.seat}` : activeTarget.displayName}`
                    : 'الدردشة الخاصة داخل الغرفة'}
                </span>
                {activeTarget && <NoxLevelVerificationBadge level={activeTarget.level} size="xs" />}
              </h4>
              <p className="text-[10px] text-emerald-300 flex items-center gap-1">
                <Lock className="w-2.5 h-2.5" />
                <span>محادثة سرية مستقلة — لا تظهر لبقية أعضاء الغرفة</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Player Switcher Strip */}
        {candidates.length > 0 && (
          <div className="px-3 py-2 border-b border-white/10 flex items-center gap-2 overflow-x-auto no-scrollbar bg-black/25">
            {candidates.map((p) => {
              const selected = p.uid === activeTarget?.uid;
              const label = p.hiddenIdentity ? `مقنع #${p.seat}` : p.displayName;
              const unreadFor = whispers.filter((w) => w.senderUid === p.uid && w.targetUid === currentUserUid).length;
              return (
                <button
                  key={p.uid}
                  type="button"
                  onClick={() => setTargetUid(p.uid)}
                  className={`shrink-0 px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 text-[11px] font-bold cursor-pointer transition-all ${
                    selected
                      ? 'bg-purple-600/45 border-[#D4AF37] text-white'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <AvatarWithFrame
                    src={p.avatarUrl}
                    name={label}
                    level={p.level}
                    size="xs"
                    isOnline={p.connected}
                    gender={p.gender}
                    hiddenIdentity={p.hiddenIdentity}
                  />
                  <span className="max-w-[85px] truncate">{label}</span>
                  <NoxLevelVerificationBadge level={p.level} size="xs" />
                  {unreadFor > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-[9px] text-white font-mono-num">
                      {unreadFor}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {!activeTarget ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 gap-2">
              <Shield className="w-7 h-7 text-purple-300/60" />
              <span>لا يوجد لاعبون آخرون في الغرفة حالياً لبدء محادثة خاصة.</span>
            </div>
          ) : thread.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 gap-1.5 px-4">
              <MessageCircle className="w-7 h-7 text-purple-300/60" />
              <span className="text-slate-200 font-bold">ابدأ محادثة خاصة فورية</span>
              <span>جميع الرسائل هنا خاصة بينك وبين {activeTarget.hiddenIdentity ? `مقنع #${activeTarget.seat}` : activeTarget.displayName} فقط.</span>
            </div>
          ) : (
            thread.map((msg) => {
              const mine = msg.senderUid === currentUserUid;
              return (
                <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                      mine
                        ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-be-sm'
                        : 'bg-white/10 border border-white/15 text-slate-100 rounded-bs-sm'
                    }`}
                  >
                    <p className="break-words">{msg.text}</p>
                    <div className="text-[9px] text-white/65 mt-0.5 text-end font-mono-num">
                      {new Date(msg.createdAt).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Emoji Quick Picker + Input */}
        <div className="p-3 border-t border-white/10 bg-black/50 space-y-2">
          <div className="flex items-center justify-between gap-1">
            {DM_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setDraft((prev) => `${prev}${em}`)}
                className="flex-1 py-1 rounded-lg hover:bg-white/10 text-base cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!activeTarget}
              placeholder={activeTarget ? 'اكتب رسالة خاصة سرية...' : 'بانتظار دخول لاعب...'}
              className="flex-1 h-10 px-3.5 rounded-full bg-white/10 border border-white/15 text-xs text-white placeholder:text-slate-400 outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={!activeTarget || !draft.trim()}
              className="w-10 h-10 rounded-full nox-gold-cta flex items-center justify-center disabled:opacity-45 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
