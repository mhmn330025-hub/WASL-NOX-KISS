import { useState, useEffect, useCallback, type FormEvent } from 'react';
import {
  Plus,
  X,
  ChevronRight,
  ChevronLeft,
  Eye,
  Trash2,
  Send,
  Type,
  Image as ImageIcon,
  Film,
  BadgeCheck,
  Heart,
  Zap,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type NoxSessionUser,
  type NoxStory,
} from '../types/nox';
import {
  fetchActiveStories,
  createStory,
  markStoryViewed,
  deleteStory,
  uploadMediaFile,
  getClientAuthToken,
} from '../services/noxData';

interface StoriesBarProps {
  session: NoxSessionUser;
  variant?: 'strip' | 'whatsapp_list';
  onReplyToStory?: (story: NoxStory, replyText: string) => void;
}

const BG_STYLES: Record<NonNullable<NoxStory['bgStyle']>, { label: string; className: string }> = {
  x_blue: {
    label: 'أزرق X',
    className: 'bg-gradient-to-br from-[#1D9BF0] via-[#0F4C81] to-[#000000]',
  },
  nox_gold: {
    label: 'برق نوكس',
    className: 'bg-gradient-to-br from-[#F59E0B] via-[#92400E] to-[#000000]',
  },
  emerald: {
    label: 'زمردي',
    className: 'bg-gradient-to-br from-[#005C4B] via-[#064E3B] to-[#000000]',
  },
  obsidian: {
    label: 'داكن كلاسيكي',
    className: 'bg-gradient-to-br from-[#16181C] via-[#0A0C0E] to-[#000000]',
  },
  sunset: {
    label: 'غروب',
    className: 'bg-gradient-to-br from-[#E11D48] via-[#7C2D12] to-[#000000]',
  },
};

function formatRelativeArabic(iso: string): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const hrs = Math.floor(diffMin / 60);
  return `منذ ${hrs} س`;
}

export function StoriesBar({ session, variant = 'strip', onReplyToStory }: StoriesBarProps) {
  const [stories, setStories] = useState<NoxStory[]>([]);
  const [viewedIds, setViewedIds] = useState<Set<string>>(new Set());
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [showComposer, setShowComposer] = useState(false);

  // Story composer state
  const [kind, setKind] = useState<NoxStory['kind']>('text');
  const [textDraft, setTextDraft] = useState('');
  const [bgStyle, setBgStyle] = useState<NonNullable<NoxStory['bgStyle']>>('x_blue');
  const [visibility, setVisibility] = useState<'public' | 'friends'>('public');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStories = useCallback(async () => {
    try {
      const [serverRes, firestoreList] = await Promise.all([
        fetch('/api/v1/stories')
          .then((r) => (r.ok ? r.json() : { stories: [] }))
          .then((d) => (d.stories || []) as NoxStory[])
          .catch(() => [] as NoxStory[]),
        session.authMode === 'firebase'
          ? fetchActiveStories().catch(() => [] as NoxStory[])
          : Promise.resolve([] as NoxStory[]),
      ]);

      const merged = [...firestoreList, ...serverRes].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      setStories(merged);
    } catch {
      // ignore load issues
    }
  }, [session.authMode]);

  useEffect(() => {
    loadStories();
  }, [loadStories]);

  const activeStory = viewerIndex !== null ? stories[viewerIndex] || null : null;

  const openStoryAt = async (idx: number) => {
    const s = stories[idx];
    if (!s) return;
    setViewerIndex(idx);
    setProgress(0);

    if (!viewedIds.has(s.id)) {
      setViewedIds((prev) => new Set(prev).add(s.id));
      setStories((prev) =>
        prev.map((item) => (item.id === s.id ? { ...item, viewsCount: item.viewsCount + 1 } : item)),
      );
      if (s.id.startsWith('story_')) {
        fetch(`/api/v1/stories/${encodeURIComponent(s.id)}/view`, { method: 'POST' }).catch(() => {});
      } else if (session.authMode === 'firebase') {
        markStoryViewed(s.id).catch(() => {});
      }
    }
  };

  // Auto-advance timer for active story
  useEffect(() => {
    if (viewerIndex === null || !activeStory) return;
    if (activeStory.kind === 'video') return; // video element drives completion via onEnded

    const durationMs = 6000;
    const stepMs = 100;
    const increment = (stepMs / durationMs) * 100;

    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev + increment >= 100) {
          if (viewerIndex + 1 < stories.length) {
            setTimeout(() => openStoryAt(viewerIndex + 1), 0);
          } else {
            setTimeout(() => setViewerIndex(null), 0);
          }
          return 100;
        }
        return prev + increment;
      });
    }, stepMs);

    return () => clearInterval(timer);
  }, [viewerIndex, activeStory?.id, stories.length]);

  const handleSelectFile = (file: File | null) => {
    setMediaFile(file);
    if (!file) {
      setMediaPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setMediaPreview(url);
    setKind(file.type.startsWith('video/') ? 'video' : 'image');
  };

  const handlePublishStory = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (kind === 'text' && !textDraft.trim()) {
      setErrorMsg('يرجى كتابة نص الحالة.');
      return;
    }
    if ((kind === 'image' || kind === 'video') && !mediaFile) {
      setErrorMsg('يرجى اختيار صورة أو فيديو للحالة.');
      return;
    }

    setSubmitting(true);
    try {
      let mediaUrl: string | undefined;
      if (mediaFile) {
        mediaUrl = await uploadMediaFile(mediaFile, session.uid, session.token);
      }

      if (session.authMode === 'firebase') {
        await createStory(session.profile, {
          kind,
          text: textDraft.trim() || undefined,
          bgStyle: kind === 'text' ? bgStyle : undefined,
          mediaUrl,
          visibility,
        });
      } else {
        const token = await getClientAuthToken(session.token);
        const res = await fetch('/api/v1/stories', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            authorUid: session.uid,
            authorUsername: session.profile.username,
            authorName: session.profile.displayName,
            authorAvatar: session.profile.avatarUrl,
            authorVerified: session.profile.verified,
            kind,
            text: textDraft.trim() || undefined,
            bgStyle: kind === 'text' ? bgStyle : undefined,
            mediaUrl,
            visibility,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر نشر الحالة.');
      }

      setTextDraft('');
      setMediaFile(null);
      setMediaPreview(null);
      setShowComposer(false);
      await loadStories();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء نشر الحالة.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteActiveStory = async () => {
    if (!activeStory) return;
    const target = activeStory;
    setViewerIndex(null);
    setStories((prev) => prev.filter((s) => s.id !== target.id));
    if (target.id.startsWith('story_')) {
      const token = await getClientAuthToken(session.token);
      await fetch(`/api/v1/stories/${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      }).catch(() => {});
    } else if (session.authMode === 'firebase') {
      await deleteStory(target.id).catch(() => {});
    }
  };

  const handleReplySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeStory || !replyText.trim()) return;
    const text = replyText.trim();
    setReplyText('');
    onReplyToStory?.(activeStory, text);
    setViewerIndex(null);
  };

  const myStories = stories.filter((s) => s.authorUid === session.uid);

  return (
    <>
      {variant === 'strip' ? (
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-3.5 shadow-sm">
          <div className="flex items-center justify-between mb-2.5 px-1">
            <h2 className="text-xs font-bold text-[var(--nox-text)]">الحالات اليومية (Stories)</h2>
            <span className="text-[11px] text-[var(--nox-muted)] tabular-nums">{stories.length} حالة نشطة · 24 ساعة</span>
          </div>
          <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar pb-1">
            {/* Add My Story Ring */}
            <button
              type="button"
              onClick={() => setShowComposer(true)}
              className="flex flex-col items-center gap-1.5 shrink-0 w-16 cursor-pointer group"
            >
              <div className="relative w-14 h-14 rounded-full p-0.5 border-2 border-dashed border-[#E1306C] group-hover:border-[#833AB4] transition-colors">
                <img
                  src={session.profile.avatarUrl || NOX_ASSETS.emblem}
                  alt="حالتي"
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover"
                />
                <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 rounded-full bg-nox-gradient text-white border-2 border-[var(--nox-surface)] flex items-center justify-center shadow-sm">
                  <Plus className="w-3 h-3" />
                </span>
              </div>
              <span className="text-[11px] font-medium text-[var(--nox-text)] truncate w-full text-center">
                {myStories.length > 0 ? 'أضف حالة' : 'حالتي'}
              </span>
            </button>

            {/* Active Story Rings */}
            {stories.map((story, idx) => {
              const seen = viewedIds.has(story.id);
              return (
                <button
                  key={story.id}
                  type="button"
                  onClick={() => openStoryAt(idx)}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-16 cursor-pointer group"
                >
                  <div
                    className={`w-14 h-14 rounded-full transition-transform group-hover:scale-105 ${
                      seen ? 'p-[2.5px] bg-[var(--nox-border)]' : 'ring-nox-gradient'
                    }`}
                  >
                    <div className="w-full h-full rounded-full bg-[var(--nox-surface)] p-0.5 overflow-hidden">
                      {story.kind === 'image' && story.mediaUrl ? (
                        <img
                          src={story.mediaUrl}
                          alt={story.authorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <img
                          src={story.authorAvatar || NOX_ASSETS.emblem}
                          alt={story.authorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover"
                        />
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--nox-text)] truncate w-full text-center">
                    {story.authorName}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* WhatsApp-style Statuses List inside NOX CHAT */
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowComposer(true)}
            className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-right cursor-pointer transition-colors"
          >
            <div className="relative w-11 h-11 rounded-full shrink-0">
              <img
                src={session.profile.avatarUrl || NOX_ASSETS.emblem}
                alt="حالتي"
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover"
              />
              <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 rounded-full bg-nox-gradient text-white border-2 border-[var(--nox-bg)] flex items-center justify-center">
                <Plus className="w-3 h-3" />
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[var(--nox-text)]">حالتي (My Status)</div>
              <div className="text-[11px] text-[var(--nox-muted)]">اضغط لإضافة صورة أو فيديو أو نص خلال 24 ساعة</div>
            </div>
          </button>

          <div className="space-y-1.5 max-h-[340px] overflow-y-auto">
            {stories.length === 0 ? (
              <p className="text-xs text-[var(--nox-muted)] text-center py-6">لا توجد حالات منشورة حالياً.</p>
            ) : (
              stories.map((story, idx) => {
                const seen = viewedIds.has(story.id);
                return (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => openStoryAt(idx)}
                    className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C]/60 text-right cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-full shrink-0 ${
                          seen ? 'p-[2px] bg-[var(--nox-border)]' : 'ring-nox-gradient'
                        }`}
                      >
                        <img
                          src={story.mediaUrl && story.kind === 'image' ? story.mediaUrl : story.authorAvatar || NOX_ASSETS.emblem}
                          alt={story.authorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover border border-[var(--nox-bg)]"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--nox-text)] truncate flex items-center gap-1">
                          {story.authorName}
                          {story.authorVerified && <BadgeCheck className="w-3.5 h-3.5 text-[#0095F6] shrink-0" />}
                        </div>
                        <div className="text-[11px] text-[var(--nox-muted)] truncate">
                          {formatRelativeArabic(story.createdAt)} · {story.kind === 'text' ? 'حالة نصية' : story.kind === 'video' ? 'فيديو' : 'صورة'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-[var(--nox-muted)] font-mono-num shrink-0 flex items-center gap-1">
                      <Eye className="w-3 h-3" />
                      {story.viewsCount}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Story Creator Modal */}
      {showComposer && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handlePublishStory}
            className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--nox-border)]">
              <h3 className="text-sm font-bold text-[var(--nox-text)]">إضافة حالة يومية (24 ساعة)</h3>
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Kind Switcher */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'text', label: 'حالة نصية', icon: Type },
                { id: 'image', label: 'صورة', icon: ImageIcon },
                { id: 'video', label: 'فيديو', icon: Film },
              ].map((item) => {
                const Icon = item.icon;
                const active = kind === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setKind(item.id as NoxStory['kind'])}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-nox-gradient border-transparent text-white shadow-sm'
                        : 'bg-[var(--nox-bg)] border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            {kind === 'text' ? (
              <div className="space-y-3">
                <div className={`rounded-2xl p-6 min-h-[160px] flex items-center justify-center border border-[var(--nox-border)] ${BG_STYLES[bgStyle].className}`}>
                  <textarea
                    rows={3}
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    placeholder="شارك لحظتك أو فكرتك اليومية..."
                    className="w-full bg-transparent text-center text-base font-bold text-white placeholder:text-white/60 outline-none resize-none"
                  />
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {(Object.keys(BG_STYLES) as NonNullable<NoxStory['bgStyle']>[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setBgStyle(key)}
                      className={`px-3 py-1.5 rounded-xl border text-[11px] whitespace-nowrap cursor-pointer ${
                        bgStyle === key
                          ? 'border-[#E1306C] text-[var(--nox-text)] bg-[#E1306C]/15 font-semibold'
                          : 'border-[var(--nox-border)] text-[var(--nox-muted)] bg-[var(--nox-bg)]'
                      }`}
                    >
                      {BG_STYLES[key].label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block rounded-2xl border border-dashed border-[var(--nox-border)] hover:border-[#E1306C] bg-[var(--nox-bg)] p-4 text-center cursor-pointer transition-colors">
                  {mediaPreview ? (
                    kind === 'video' ? (
                      <video src={mediaPreview} controls className="w-full max-h-52 rounded-xl mx-auto" />
                    ) : (
                      <img src={mediaPreview} alt="معاينة" className="w-full max-h-52 object-cover rounded-xl mx-auto" />
                    )
                  ) : (
                    <div className="py-8 text-xs text-[var(--nox-muted)] space-y-2">
                      {kind === 'video' ? <Film className="w-7 h-7 mx-auto text-[#E1306C]" /> : <ImageIcon className="w-7 h-7 mx-auto text-[#E1306C]" />}
                      <div>اضغط لاختيار {kind === 'video' ? 'فيديو قصير MP4/WebM' : 'صورة الحالة'}</div>
                    </div>
                  )}
                  <input
                    type="file"
                    accept={kind === 'video' ? 'video/mp4,video/webm' : 'image/*'}
                    className="hidden"
                    onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
                  />
                </label>

                <input
                  type="text"
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="تعليق اختياري على الحالة..."
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-xl px-3.5 py-2.5 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'friends')}
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              >
                <option value="public">عام للجميع</option>
                <option value="friends">الأصدقاء فقط</option>
              </select>

              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl bg-nox-gradient hover:opacity-95 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting ? 'جارٍ النشر...' : 'نشر الحالة'}
              </button>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300">
                {errorMsg}
              </div>
            )}
          </form>
        </div>
      )}

      {/* Full-Screen Interactive Story Viewer (Dark Media Stage) */}
      {viewerIndex !== null && activeStory && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-0 sm:p-4">
          <div className="relative w-full max-w-[420px] h-full sm:h-[85vh] sm:rounded-3xl overflow-hidden border border-white/15 bg-black flex flex-col">
            {/* Progress Bars */}
            <div className="absolute top-3 right-3 left-3 z-20 flex items-center gap-1">
              {stories.map((s, idx) => (
                <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="h-full bg-nox-gradient transition-all duration-100"
                    style={{
                      width:
                        idx < viewerIndex
                          ? '100%'
                          : idx === viewerIndex
                            ? `${activeStory.kind === 'video' ? 100 : progress}%`
                            : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Header */}
            <div className="absolute top-6 right-3 left-3 z-20 flex items-center justify-between gap-2 bg-black/55 backdrop-blur-md rounded-2xl px-3 py-2 border border-white/15">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={activeStory.authorAvatar || NOX_ASSETS.emblem}
                  alt={activeStory.authorName}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover border border-white/25 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate flex items-center gap-1">
                    {activeStory.authorName}
                    {activeStory.authorVerified && <BadgeCheck className="w-3.5 h-3.5 text-[#0095F6] shrink-0" />}
                  </div>
                  <div className="text-[10px] text-white/75 flex items-center gap-1.5 tabular-nums">
                    <span>@{activeStory.authorUsername}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeArabic(activeStory.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Eye className="w-3 h-3" /> {activeStory.viewsCount}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {(activeStory.authorUid === session.uid || session.isAdmin) && (
                  <button
                    type="button"
                    onClick={handleDeleteActiveStory}
                    className="p-2 text-red-400 hover:text-red-300 cursor-pointer"
                    title="حذف الحالة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewerIndex(null)}
                  className="p-2 text-white/80 hover:text-white cursor-pointer"
                  title="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Story Canvas */}
            <div className="flex-1 relative flex items-center justify-center">
              {activeStory.kind === 'text' && (
                <div
                  className={`w-full h-full flex items-center justify-center p-8 text-center ${
                    BG_STYLES[activeStory.bgStyle || 'x_blue'].className
                  }`}
                >
                  <p className="text-xl sm:text-2xl font-bold text-white leading-relaxed">
                    {activeStory.text}
                  </p>
                </div>
              )}

              {activeStory.kind === 'image' && activeStory.mediaUrl && (
                <>
                  <img
                    src={activeStory.mediaUrl}
                    alt={activeStory.authorName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {activeStory.text && (
                    <div className="absolute bottom-20 right-4 left-4 p-3 rounded-xl bg-black/65 backdrop-blur-md text-xs text-white text-center">
                      {activeStory.text}
                    </div>
                  )}
                </>
              )}

              {activeStory.kind === 'video' && activeStory.mediaUrl && (
                <>
                  <video
                    key={activeStory.id}
                    src={activeStory.mediaUrl}
                    autoPlay
                    playsInline
                    controls
                    onEnded={() => {
                      if (viewerIndex + 1 < stories.length) openStoryAt(viewerIndex + 1);
                      else setViewerIndex(null);
                    }}
                    className="w-full h-full object-cover"
                  />
                  {activeStory.text && (
                    <div className="absolute bottom-24 right-4 left-4 p-3 rounded-xl bg-black/65 backdrop-blur-md text-xs text-white text-center pointer-events-none">
                      {activeStory.text}
                    </div>
                  )}
                </>
              )}

              {/* Navigation Prev/Next Buttons */}
              {viewerIndex > 0 && (
                <button
                  type="button"
                  onClick={() => openStoryAt(viewerIndex - 1)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/55 border border-white/20 text-white flex items-center justify-center cursor-pointer"
                  title="الحالة السابقة"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
              {viewerIndex + 1 < stories.length && (
                <button
                  type="button"
                  onClick={() => openStoryAt(viewerIndex + 1)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/55 border border-white/20 text-white flex items-center justify-center cursor-pointer"
                  title="الحالة التالية"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Bottom WhatsApp-style Reply & Quick Reaction */}
            <form
              onSubmit={handleReplySubmit}
              className="z-20 p-3 bg-black/90 border-t border-white/15 flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => onReplyToStory?.(activeStory, '❤️ أعجبتني حالتك!')}
                className="w-10 h-10 rounded-full bg-white/10 border border-white/15 text-pink-400 flex items-center justify-center shrink-0 cursor-pointer"
                title="تفاعل قلب"
              >
                <Heart className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onReplyToStory?.(activeStory, '⚡ برقية إعجاب من نوكس!')}
                className="w-10 h-10 rounded-full bg-white/10 border border-white/15 text-amber-400 flex items-center justify-center shrink-0 cursor-pointer"
                title="تفاعل البرق"
              >
                <Zap className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={`رد على حالة ${activeStory.authorName}...`}
                className="flex-1 bg-white/10 border border-white/15 focus:border-[#E1306C] rounded-full px-4 py-2 text-xs text-white placeholder:text-white/60 outline-none"
              />
              <button
                type="submit"
                className="w-10 h-10 rounded-full bg-nox-gradient text-white flex items-center justify-center shrink-0 cursor-pointer"
                title="إرسال الرد"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
