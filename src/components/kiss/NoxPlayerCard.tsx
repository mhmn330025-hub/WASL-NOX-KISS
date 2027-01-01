import { useEffect, useRef, useState, type FC } from 'react';
import { Crown, Gift, Heart, MessageCircle, Mic, MicOff, Shield, Video } from 'lucide-react';
import { NOX_ASSETS, type NoxKissPlayer } from '../../types/nox';

interface NoxPlayerCardProps {
  member: NoxKissPlayer;
  isSelf: boolean;
  isHost: boolean;
  isTurnOwner?: boolean;
  isSpinner: boolean;
  isTarget: boolean;
  isKissCelebration: boolean;
  pkSide?: 'red' | 'blue' | null;
  pkScore?: number;
  speechBubble?: string | null;
  liveEmote?: string | null;
  localStream?: MediaStream | null;
  compact?: boolean;
  onSelect: () => void;
  onQuickGift: () => void;
  onQuickPrivateChat: () => void;
}

const EMOTE_ICONS: Record<string, string> = {
  wave: '👋',
  dance: '💃',
  wink: '😉',
  kiss_blow: '💋',
  cheers: '🥂',
  heart_eyes: '😍',
  laugh: '😄',
};

export const NoxPlayerCard: FC<NoxPlayerCardProps> = ({
  member,
  isSelf,
  isHost,
  isTurnOwner = false,
  isSpinner,
  isTarget,
  isKissCelebration,
  pkSide = null,
  pkScore,
  speechBubble,
  liveEmote,
  localStream,
  compact = false,
  onSelect,
  onQuickGift,
  onQuickPrivateChat,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [member.avatarUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (isSelf && member.camOn && localStream) {
      el.srcObject = localStream;
    } else {
      el.srcObject = null;
    }
  }, [isSelf, member.camOn, localStream]);

  const showRealName = !member.hiddenIdentity || isSelf || member.revealedToPair;
  const displayName = showRealName ? member.displayName : `مقنع #${member.seat}`;
  const resolvedAvatarSrc = !imgError && member.avatarUrl ? member.avatarUrl : NOX_ASSETS.emblem;

  const isSpeaking = member.connected && member.micOn;
  const badgeNumber = member.giftsReceived > 0 ? member.giftsReceived : member.level || 1;

  // Classic Kiss Me card aura directly over oak wood
  const frameClass = isKissCelebration
    ? 'ring-[3px] ring-rose-400 shadow-[0_0_20px_5px_rgba(244,63,94,0.85)]'
    : pkSide === 'red'
    ? 'ring-[3px] ring-rose-500 shadow-[0_0_16px_3px_rgba(244,63,94,0.8)]'
    : pkSide === 'blue'
    ? 'ring-[3px] ring-sky-400 shadow-[0_0_16px_3px_rgba(56,189,248,0.8)]'
    : isTurnOwner || isSpeaking
    ? 'ring-[3px] ring-emerald-400 shadow-[0_0_16px_4px_rgba(74,222,128,0.88)]'
    : isSpinner || isTarget
    ? member.gender === 'female'
      ? 'ring-[3px] ring-pink-400 shadow-[0_0_16px_4px_rgba(244,114,182,0.85)]'
      : 'ring-[3px] ring-emerald-400 shadow-[0_0_16px_4px_rgba(74,222,128,0.85)]'
    : 'shadow-[0_4px_10px_rgba(0,0,0,0.34)] ring-1 ring-white/25';

  return (
    <div className="relative group w-full h-full select-none flex items-center justify-center">
      {/* Live Speech Bubble */}
      {speechBubble && (
        <div className="pointer-events-none absolute -top-7 inset-x-0 z-30 flex justify-center px-0.5">
          <div className="max-w-full truncate px-2 py-0.5 rounded-lg bg-white text-[10px] font-bold text-slate-900 shadow-lg border border-purple-300">
            {speechBubble}
          </div>
        </div>
      )}

      {/* Live Floating Emote */}
      {liveEmote && (
        <div className="pointer-events-none absolute -top-5 end-0 z-30 text-xl animate-bounce drop-shadow-md">
          {EMOTE_ICONS[liveEmote] || '✨'}
        </div>
      )}

      {/* Iconic Red Kiss-Lips Count / Level Badge (Top-Start overhanging corner like screenshot) */}
      <div
        className="pointer-events-none absolute -top-1.5 -start-1.5 z-20 flex items-center justify-center w-7 h-5 sm:w-8 sm:h-6 drop-shadow-[0_2px_3px_rgba(0,0,0,0.45)]"
        title={member.giftsReceived > 0 ? `الهدايا: ${member.giftsReceived}` : `المستوى: ${member.level}`}
      >
        <svg viewBox="0 0 40 28" className="w-full h-full" aria-hidden="true">
          <path
            d="M2,15 C7,6 14,4 20,9 C26,4 33,6 38,15 C32,24 25,26 20,24 C15,26 8,24 2,15 Z"
            fill="#F4516C"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <path
            d="M6,15 Q20,17 34,15"
            fill="none"
            stroke="#C81E42"
            strokeWidth="1"
            opacity="0.55"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[9px] sm:text-[10px] font-black font-mono-num text-white leading-none pt-0.5 drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]">
          {badgeNumber}
        </span>
      </div>

      {/* Charming Top-End Corner Accessory (Crown for Host, Shield for Mod, Halo for High Level) */}
      {(isHost || member.isModerator || member.level >= 5) && (
        <div
          className="pointer-events-none absolute -top-2 -end-1.5 z-20 drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)] rotate-12"
          title={isHost ? 'مضيف الغرفة' : member.isModerator ? 'مشرف' : `مستوى ${member.level}`}
        >
          {isHost ? (
            <span className="inline-flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-gradient-to-br from-amber-300 to-amber-500 border border-white/80">
              <Crown className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-950 fill-amber-100" />
            </span>
          ) : member.isModerator ? (
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-gradient-to-br from-purple-500 to-indigo-600 border border-white/80">
              <Shield className="w-3 h-3 text-white" />
            </span>
          ) : (
            <svg viewBox="0 0 28 16" className="w-6 h-4" aria-hidden="true">
              <ellipse cx="14" cy="8" rx="10" ry="4" fill="none" stroke="#FDE047" strokeWidth="2.8" />
              <ellipse cx="14" cy="8" rx="10" ry="4" fill="none" stroke="#FFFFFF" strokeWidth="1" opacity="0.7" />
            </svg>
          )}
        </div>
      )}

      {/* Portrait Photo Card */}
      <button
        type="button"
        onClick={onSelect}
        className={`relative w-full h-full rounded-[10px] overflow-hidden bg-slate-800 transition-transform duration-150 active:scale-95 cursor-pointer block ${frameClass}`}
      >
        {/* Live Camera Stream when ON, otherwise crisp portrait avatar */}
        {isSelf && member.camOn && localStream ? (
          <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
        ) : (
          <img
            src={resolvedAvatarSrc}
            alt={displayName}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className={`w-full h-full object-cover transition-transform duration-200 group-hover:scale-105 ${
              member.hiddenIdentity && !isSelf && !member.revealedToPair ? 'blur-sm scale-105 opacity-80' : ''
            }`}
          />
        )}

        {/* Masquerade Disguise Overlay for Hidden Identity */}
        {member.hiddenIdentity && !isSelf && !member.revealedToPair && (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-purple-950/55 backdrop-blur-[2px]">
            <span className="text-xl drop-shadow">🎭</span>
            <span className="text-[8px] font-black text-amber-200 bg-black/75 px-1.5 py-0.5 rounded-full mt-0.5">
              سري
            </span>
          </div>
        )}
        {member.hiddenIdentity && isSelf && (
          <div className="absolute top-1 end-1 z-10 pointer-events-none px-1 py-0.5 rounded bg-purple-900/90 text-[8px] font-black text-amber-200">
            🎭
          </div>
        )}

        {/* Subtle Bottom Contrast Scrim for Name */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

        {/* Dynamic Center Callout (Kiss Celebration / PK) */}
        {isKissCelebration ? (
          <div className="absolute inset-x-0.5 top-1/2 -translate-y-1/2 z-20 flex justify-center pointer-events-none">
            <span className="px-2 py-0.5 rounded-full bg-rose-500 border border-white text-[9px] font-black text-white inline-flex items-center gap-0.5 shadow-lg animate-bounce">
              <Heart className="w-2.5 h-2.5 fill-white" />
              <span>KISS</span>
            </span>
          </div>
        ) : pkSide ? (
          <div className="absolute top-1/2 -translate-y-1/2 inset-x-0.5 z-20 flex justify-center pointer-events-none">
            <span
              className={`px-1.5 py-0.5 rounded-full text-[8px] font-black shadow text-white border border-white/80 ${
                pkSide === 'red' ? 'bg-rose-600' : 'bg-sky-600'
              }`}
            >
              PK{typeof pkScore === 'number' ? ` ${pkScore}` : ''}
            </span>
          </div>
        ) : null}

        {/* Active Mic / Cam Corner Dots (only shown when active to keep photo super clean) */}
        {(member.micOn || member.camOn) && (
          <div className="pointer-events-none absolute top-1.5 start-6 z-10 flex items-center gap-0.5">
            {member.micOn && (
              <span className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow border border-white">
                <Mic className="w-2.5 h-2.5 animate-pulse" />
              </span>
            )}
            {member.camOn && (
              <span className="w-4 h-4 rounded-full bg-sky-500 text-white flex items-center justify-center shadow border border-white">
                <Video className="w-2.5 h-2.5" />
              </span>
            )}
          </div>
        )}
        {!member.micOn && isSelf && (
          <span className="pointer-events-none absolute top-1.5 end-1 z-10 w-3.5 h-3.5 rounded-full bg-black/55 text-white/80 flex items-center justify-center">
            <MicOff className="w-2 h-2" />
          </span>
        )}

        {/* Centered White Player Name at Bottom Edge */}
        <div className="absolute bottom-0.5 inset-x-1 z-10 flex items-center justify-center pointer-events-none">
          <span className="text-[9px] sm:text-[10px] font-bold text-white truncate max-w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] leading-tight">
            {displayName}
          </span>
        </div>
      </button>

      {/* Quick Hover Action Buttons (Gift & Private Chat) */}
      {!isSelf && !compact && (
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity absolute top-6 end-1 z-30 flex flex-col gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickPrivateChat();
            }}
            title="محادثة خاصة"
            className="w-6 h-6 rounded-full bg-[#6441A5] hover:brightness-110 border border-white flex items-center justify-center text-white shadow cursor-pointer"
          >
            <MessageCircle className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickGift();
            }}
            title="إرسال هدية"
            className="w-6 h-6 rounded-full bg-rose-500 hover:brightness-110 border border-white flex items-center justify-center text-white shadow cursor-pointer"
          >
            <Gift className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};
