import { useState } from 'react';
import {
  Gift,
  MessageCircle,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type NoxGiftItem,
  type NoxSessionUser,
  type NoxUserPublic,
} from '../types/nox';
import {
  AvatarWithFrame,
  NoxGiftArtwork,
  NoxLevelBadge,
  NoxLevelVerificationBadge,
  NoxVipBadge,
} from './kiss/noxVisuals';
import {
  followUser,
  sendFriendRequest,
  sendGiftAtomic,
} from '../services/noxData';

interface MemberProfileModalProps {
  member: NoxUserPublic;
  session: NoxSessionUser;
  gifts: NoxGiftItem[];
  onClose: () => void;
  onOpenChat: (member: NoxUserPublic) => void;
  onRefreshWallet: () => void;
  onGiftSentSuccess?: () => void;
}

export function MemberProfileModal({
  member,
  session,
  gifts,
  onClose,
  onOpenChat,
  onRefreshWallet,
  onGiftSentSuccess,
}: MemberProfileModalProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [friendSent, setFriendSent] = useState(false);
  const [showGiftPicker, setShowGiftPicker] = useState(false);
  const [sendingGift, setSendingGift] = useState(false);

  const isMe = member.uid === session.uid;

  const handleFollow = async () => {
    try {
      await followUser(session.profile, member.uid, session.token);
      setFollowing(true);
      setStatusMsg(`تمت متابعة ${member.displayName} بنجاح ⚡`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'تعذر تنفيذ المتابعة.');
    }
  };

  const handleFriend = async () => {
    try {
      await sendFriendRequest(session, member);
      setFriendSent(true);
      setStatusMsg(`تم إرسال طلب صداقة إلى ${member.displayName}.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'تعذر إرسال طلب الصداقة.');
    }
  };

  const handleSendGift = async (gift: NoxGiftItem) => {
    if (sendingGift) return;
    setSendingGift(true);
    try {
      await sendGiftAtomic({
        sender: session.profile,
        recipientUid: member.uid,
        recipientName: member.displayName,
        gift,
        contextLabel: 'NOX PROFILE',
        authMode: session.authMode,
        token: session.token,
      });
      onRefreshWallet();
      onGiftSentSuccess?.();
      setStatusMsg(`تم إرسال "${gift.name}" (${gift.priceNxc} NXC) إلى ${member.displayName} 🎁`);
      setShowGiftPicker(false);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'تعذر إرسال الهدية.');
    } finally {
      setSendingGift(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl overflow-hidden shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cover Banner */}
        <div className="relative h-28 bg-gradient-to-br from-[#2a1045] via-[#41175e] to-[#1a1038]">
          {member.coverUrl && (
            <img
              src={member.coverUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-80"
            />
          )}
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 left-3 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Profile Identity */}
        <div className="px-5 pb-5 -mt-10 relative space-y-4">
          <div className="flex items-end justify-between gap-3">
            <AvatarWithFrame
              src={member.avatarUrl || NOX_ASSETS.emblem}
              name={member.displayName}
              level={member.level}
              size="lg"
              gender={member.gender}
            />
            <div className="flex flex-wrap items-center gap-1.5 pt-10">
              <NoxVipBadge vipTier={member.vipTier} />
              <NoxLevelBadge level={member.level} showTier />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-lg font-extrabold text-[var(--nox-text)]">{member.displayName}</h3>
              <NoxLevelVerificationBadge level={member.level} size="md" />
            </div>
            <div className="text-xs text-[var(--nox-muted)] font-mono-num flex flex-wrap items-center gap-1.5">
              <span>@{member.username}</span>
              {member.noxId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#E1306C] font-bold">ID: {member.noxId}</span>
                </>
              )}
              {member.showGender && member.gender && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{member.gender === 'male' ? 'ذكر' : 'أنثى'}</span>
                </>
              )}
            </div>
            {member.bio && (
              <p className="text-xs text-[var(--nox-text)]/90 pt-1 leading-relaxed">{member.bio}</p>
            )}
          </div>

          {/* Unboxed Numeric Summary Row */}
          <div className="py-3 border-y border-[var(--nox-border)] grid grid-cols-4 text-center gap-2">
            <div>
              <div className="text-sm font-mono-num font-extrabold text-[var(--nox-text)]">
                {member.followersCount || 0}
              </div>
              <div className="text-[11px] text-[var(--nox-muted)]">المتابعون</div>
            </div>
            <div>
              <div className="text-sm font-mono-num font-extrabold text-[var(--nox-text)]">
                {member.friendsCount || 0}
              </div>
              <div className="text-[11px] text-[var(--nox-muted)]">الأصدقاء</div>
            </div>
            <div>
              <div className="text-sm font-mono-num font-extrabold text-amber-500">
                {member.supporterXp || 0}
              </div>
              <div className="text-[11px] text-[var(--nox-muted)]">نقاط الدعم</div>
            </div>
            <div>
              <div className="text-sm font-mono-num font-extrabold text-[#E1306C]">
                {member.charmXp || 0}
              </div>
              <div className="text-[11px] text-[var(--nox-muted)]">الكاريزما</div>
            </div>
          </div>

          {statusMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs font-semibold text-emerald-600 dark:text-emerald-300 flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {!isMe && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={following}
                  onClick={handleFollow}
                  className="min-h-[42px] px-3 rounded-xl bg-nox-gradient text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <UserCheck className="w-4 h-4" />
                  {following ? 'متابَع' : 'متابعة'}
                </button>
                <button
                  type="button"
                  disabled={friendSent}
                  onClick={handleFriend}
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-[var(--nox-text)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-4 h-4" />
                  {friendSent ? 'تم الطلب' : 'صداقة'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenChat(member);
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#0095F6] text-[#0095F6] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  مراسلة
                </button>
                <button
                  type="button"
                  onClick={() => setShowGiftPicker((v) => !v)}
                  className="min-h-[42px] px-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-600 dark:text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Gift className="w-4 h-4" />
                  إهداء
                </button>
              </div>

              {showGiftPicker && (
                <div className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-2">
                  <div className="text-[11px] font-bold text-[var(--nox-muted)]">اختر هدية لإرسالها فوراً:</div>
                  <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                    {gifts.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        disabled={sendingGift}
                        onClick={() => handleSendGift(g)}
                        className="p-2 rounded-xl bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-amber-400 text-center space-y-1 cursor-pointer"
                      >
                        <NoxGiftArtwork iconKey={g.iconKey} className="w-5 h-5 mx-auto" />
                        <div className="text-[11px] font-bold text-[var(--nox-text)] truncate">{g.name}</div>
                        <div className="text-[10px] font-mono-num font-bold text-amber-500">{g.priceNxc} NXC</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
