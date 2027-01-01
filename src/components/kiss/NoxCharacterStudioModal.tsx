import { useEffect, useRef, type FC } from 'react';
import { Eye, EyeOff, Mic, MicOff, ShieldCheck, Sparkles, Video, VideoOff, X } from 'lucide-react';
import { NOX_ASSETS, type KissFrameStyle, type NoxKissPlayer } from '../../types/nox';
import { FRAMES_CATALOG } from '../../lib/noxProgression';

interface NoxCharacterStudioModalProps {
  myPlayer: NoxKissPlayer | null;
  fallbackAvatarUrl?: string;
  localStream: MediaStream | null;
  onSelectFrame: (frame: KissFrameStyle) => void;
  onToggleHiddenIdentity: (hidden: boolean) => void;
  onToggleMedia: (nextCam: boolean, nextMic: boolean) => void;
  onClose: () => void;
}

export const NoxCharacterStudioModal: FC<NoxCharacterStudioModalProps> = ({
  myPlayer,
  fallbackAvatarUrl,
  localStream,
  onSelectFrame,
  onToggleHiddenIdentity,
  onToggleMedia,
  onClose,
}) => {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = previewVideoRef.current;
    if (!el) return;
    if (myPlayer?.camOn && localStream) {
      el.srcObject = localStream;
    } else {
      el.srcObject = null;
    }
  }, [myPlayer?.camOn, localStream]);

  const currentFrame = myPlayer?.frameStyle || 'royal_gold';
  const camOn = Boolean(myPlayer?.camOn);
  const micOn = Boolean(myPlayer?.micOn);
  const hidden = Boolean(myPlayer?.hiddenIdentity);
  const defaultAvatar = myPlayer?.avatarUrl || fallbackAvatarUrl || NOX_ASSETS.emblem;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl nox-glass-panel nox-double-gold p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#D4AF37]" />
            <h4 className="font-display font-extrabold text-sm text-amber-200">استوديو الكارت والكاميرا</h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Camera Preview or Default Profile Avatar when Video is OFF */}
        <div className="rounded-2xl bg-black/50 border border-white/10 p-3 flex items-center gap-3">
          <div className="relative w-20 h-20 rounded-2xl overflow-hidden border-2 border-[#D4AF37]/70 bg-black shrink-0 flex items-center justify-center">
            {camOn && localStream ? (
              <video ref={previewVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
            ) : (
              <>
                <img
                  src={defaultAvatar}
                  alt={myPlayer?.displayName || 'صورة الملف الشخصي'}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.src = NOX_ASSETS.emblem;
                  }}
                  className="w-full h-full object-cover"
                />
                <span
                  title="الفيديو متوقف — تظهر صورتك الشخصية"
                  className="absolute bottom-1 end-1 w-5 h-5 rounded-full bg-black/80 border border-white/25 flex items-center justify-center"
                >
                  <VideoOff className="w-3 h-3 text-slate-200" />
                </span>
              </>
            )}
          </div>
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>بث مباشر بموافقتك الصريحة فقط</span>
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              عند إيقاف الفيديو تظهر صورتك الشخصية الافتراضية تلقائياً. لا يتم التقاط أي صور ثابتة.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleMedia(!camOn, micOn)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  camOn ? 'bg-emerald-600 text-white' : 'bg-white/10 text-slate-200'
                }`}
              >
                {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                <span>{camOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleMedia(camOn, !micOn)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  micOn ? 'bg-emerald-600 text-white' : 'bg-white/10 text-slate-200'
                }`}
              >
                {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{micOn ? 'كتم المايك' : 'تشغيل المايك'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Hidden Identity Mask Toggle */}
        <button
          type="button"
          onClick={() => onToggleHiddenIdentity(!hidden)}
          className={`w-full p-3 rounded-2xl border flex items-center justify-between text-xs font-bold cursor-pointer ${
            hidden ? 'bg-purple-700/35 border-purple-400 text-purple-100' : 'bg-white/5 border-white/10 text-slate-200'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {hidden ? <EyeOff className="w-4 h-4 text-purple-300" /> : <Eye className="w-4 h-4 text-emerald-300" />}
            <span>وضع الهوية المقنعة داخل الغرفة</span>
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-black/50">
            {hidden ? 'مفعّل' : 'متاح للجميع'}
          </span>
        </button>

        {/* Luxury 2D Card Frames */}
        <div className="space-y-2">
          <div className="text-[11px] font-bold text-slate-300">اختر إطار الكارت الخاص بك:</div>
          <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pe-1">
            {FRAMES_CATALOG.map((f) => {
              const selected = currentFrame === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFrame(f.id)}
                  className={`p-2.5 rounded-2xl border-2 text-start cursor-pointer transition-all ${
                    selected ? `${f.cardBorderClass} bg-white/10` : 'border-white/10 bg-white/5 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10px] font-mono-num font-extrabold text-amber-300">
                    <span>{f.badge}</span>
                    <span>{f.emblem}</span>
                  </div>
                  <div className="text-xs font-bold text-white mt-0.5 truncate">{f.name}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
