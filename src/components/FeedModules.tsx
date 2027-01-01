import { useState, useEffect, type FormEvent } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Repeat2,
  Bookmark,
  Image as ImageIcon,
  Send,
  Flag,
  Trash2,
  Zap,
  Users,
  Search,
  Gift,
  BadgeCheck,
  UserPlus,
  Radio,
  Quote,
  BarChart3,
  Plus,
  X,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type NoxDailyRewardsSnapshot,
  type NoxModuleKey,
  type NoxPost,
  type NoxComment,
  type NoxSessionUser,
  type NoxUserPublic,
  type NoxGiftItem,
  type NoxStory,
} from '../types/nox';
import {
  fetchPostsFeed,
  getCachedPostsFeed,
  createPost,
  reactToPost,
  repostPost,
  fetchPostComments,
  addPostComment,
  deletePost,
  uploadMediaFile,
  submitReport,
  followUser,
  sendFriendRequest,
  sendGiftAtomic,
  fetchMyPostPollVote,
  votePostPollAtomic,
  type RewardClaimOutcome,
} from '../services/noxData';
import { StoriesBar } from './StoriesBar';
import { NoxLevelVerificationBadge } from './kiss/noxVisuals';
import { DailyMissionsWidget } from './DailyMissionsWidget';

interface FeedModulesProps {
  mode: 'home' | 'posts';
  session: NoxSessionUser;
  usersDirectory: NoxUserPublic[];
  gifts: NoxGiftItem[];
  rewardsSnapshot: NoxDailyRewardsSnapshot;
  onRefreshWallet: () => void;
  onNavigateModule: (module: NoxModuleKey) => void;
  onOpenUserChat: (user: NoxUserPublic, initialMessage?: string) => void;
  onOpenMissionsModal: () => void;
  onRewardApplied: (outcome: RewardClaimOutcome) => void;
  onRewardsRefresh: () => void;
  onInspectMember: (member: NoxUserPublic) => void;
}

export function FeedModules({
  mode,
  session,
  usersDirectory,
  gifts,
  rewardsSnapshot,
  onRefreshWallet,
  onNavigateModule,
  onOpenUserChat,
  onOpenMissionsModal,
  onRewardApplied,
  onRewardsRefresh,
  onInspectMember,
}: FeedModulesProps) {
  const [posts, setPosts] = useState<NoxPost[]>(() => getCachedPostsFeed(mode) || []);
  const [loading, setLoading] = useState(() => !getCachedPostsFeed(mode));
  const [sortBy, setSortBy] = useState<'latest' | 'trending'>('latest');
  const [searchQuery, setSearchQuery] = useState('');
  const [content, setContent] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'friends' | 'private'>('public');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [showPollComposer, setShowPollComposer] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsDraft, setPollOptionsDraft] = useState<string[]>(['', '']);
  const [myPollVotes, setMyPollVotes] = useState<Record<string, number>>({});
  const [votingPostId, setVotingPostId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [quoteTarget, setQuoteTarget] = useState<NoxPost | null>(null);
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [commentsMap, setCommentsMap] = useState<Record<string, NoxComment[]>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [repostedIds, setRepostedIds] = useState<Set<string>>(new Set());
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [giftModalPost, setGiftModalPost] = useState<NoxPost | null>(null);

  const loadFeed = async () => {
    const cached = getCachedPostsFeed(mode);
    if (cached) {
      setPosts(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      if (session.authMode === 'firebase') {
        const list = await fetchPostsFeed(mode);
        setPosts(list);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed();
  }, [mode, session.uid]);

  useEffect(() => {
    let active = true;
    const pollPosts = posts.filter((p) => p.pollQuestion && p.pollOptions && p.pollOptions.length >= 2);
    if (pollPosts.length === 0) return;
    Promise.all(
      pollPosts.slice(0, 15).map(async (p) => {
        const idx = await fetchMyPostPollVote(p.id, session.uid);
        return [p.id, idx] as const;
      }),
    ).then((entries) => {
      if (!active) return;
      const next: Record<string, number> = {};
      for (const [id, idx] of entries) {
        if (idx !== null) next[id] = idx;
      }
      if (Object.keys(next).length > 0) {
        setMyPollVotes((prev) => ({ ...prev, ...next }));
      }
    });
    return () => {
      active = false;
    };
  }, [posts, session.uid]);

  const handleOpenPostAuthor = (post: NoxPost) => {
    const matched = usersDirectory.find((u) => u.uid === post.authorUid);
    if (matched) {
      onInspectMember(matched);
      return;
    }
    onInspectMember({
      uid: post.authorUid,
      username: post.authorUsername,
      displayName: post.authorName,
      avatarUrl: post.authorAvatar || NOX_ASSETS.emblem,
      level: post.authorUid === session.uid ? session.profile.level : 1,
      xp: 0,
      verified: Boolean(post.authorVerified),
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      giftsReceivedCount: 0,
      giftsSentCount: 0,
      isBanned: false,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
    });
  };

  const handleVotePoll = async (post: NoxPost, optionIndex: number) => {
    if (votingPostId === post.id || myPollVotes[post.id] !== undefined) return;
    setVotingPostId(post.id);
    const prevCounts = post.pollCounts || (post.pollOptions || []).map(() => 0);
    const optimisticCounts = [...prevCounts];
    optimisticCounts[optionIndex] = (optimisticCounts[optionIndex] || 0) + 1;
    setMyPollVotes((prev) => ({ ...prev, [post.id]: optionIndex }));
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, pollCounts: optimisticCounts } : p)),
    );

    try {
      if (session.authMode === 'firebase' && !post.id.startsWith('local_')) {
        const syncedCounts = await votePostPollAtomic(post.id, optionIndex, session.uid);
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, pollCounts: syncedCounts } : p)),
        );
      } else {
        localStorage.setItem(`nox_poll_vote_${session.uid}_${post.id}`, String(optionIndex));
      }
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'تعذر تسجيل تصويتك.');
    } finally {
      setVotingPostId(null);
    }
  };

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    const cleanPollQuestion = showPollComposer ? pollQuestion.trim() : '';
    const cleanPollOptions = showPollComposer
      ? pollOptionsDraft.map((o) => o.trim()).filter(Boolean).slice(0, 4)
      : [];
    if (showPollComposer && cleanPollQuestion && cleanPollOptions.length < 2) {
      setStatusBanner('يرجى إدخال خيارين على الأقل للاستطلاع.');
      return;
    }

    setSubmitting(true);
    setStatusBanner(null);
    try {
      let mediaUrl: string | undefined;
      let mediaType: 'none' | 'image' | 'video' = 'none';
      if (mediaFile) {
        mediaUrl = await uploadMediaFile(mediaFile, session.uid, session.token);
        mediaType = mediaFile.type.startsWith('video/') ? 'video' : 'image';
      }
      const tags = Array.from(new Set(content.match(/#[\w\u0600-\u06FF]+/g) || [])).slice(0, 10);

      if (session.authMode === 'firebase') {
        await createPost(session.profile, {
          module: mode,
          content,
          mediaUrl,
          mediaType,
          visibility,
          hashtags: tags,
          quotePost: quoteTarget,
          ...(cleanPollQuestion && cleanPollOptions.length >= 2
            ? { pollQuestion: cleanPollQuestion, pollOptions: cleanPollOptions }
            : {}),
        });
        await loadFeed();
      } else {
        const hasPoll = Boolean(cleanPollQuestion && cleanPollOptions.length >= 2);
        const localPost: NoxPost = {
          id: `local_${Date.now()}`,
          authorUid: session.uid,
          authorUsername: session.profile.username,
          authorName: session.profile.displayName,
          authorAvatar: session.profile.avatarUrl,
          authorVerified: session.profile.verified,
          module: mode,
          content: content.trim(),
          mediaUrl,
          mediaType,
          hashtags: tags,
          visibility,
          quotePostId: quoteTarget?.id,
          quoteAuthorName: quoteTarget?.authorName,
          quoteContent: quoteTarget?.content,
          ...(hasPoll
            ? {
                pollQuestion: cleanPollQuestion,
                pollOptions: cleanPollOptions,
                pollCounts: cleanPollOptions.map(() => 0),
              }
            : {}),
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setPosts((prev) => [localPost, ...prev]);
      }

      setContent('');
      setMediaFile(null);
      setQuoteTarget(null);
      setShowPollComposer(false);
      setPollQuestion('');
      setPollOptionsDraft(['', '']);
      setStatusBanner('تم نشر التغريدة بنجاح ⚡');
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'تعذر نشر المنشور.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReact = async (post: NoxPost, type: 'like' | 'love' | 'bolt') => {
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, likesCount: p.likesCount + 1 } : p)),
    );
    if (session.authMode === 'firebase') {
      try {
        await reactToPost(post, session.profile, type);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleRepost = async (post: NoxPost) => {
    if (repostedIds.has(post.id)) return;
    setRepostedIds((prev) => new Set(prev).add(post.id));
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, sharesCount: p.sharesCount + 1 } : p)),
    );
    setStatusBanner(`تمت إعادة نشر منشور ${post.authorName}`);
    if (session.authMode === 'firebase') {
      try {
        await repostPost(post.id);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleToggleComments = async (postId: string) => {
    if (openCommentsId === postId) {
      setOpenCommentsId(null);
      return;
    }
    setOpenCommentsId(postId);
    if (session.authMode === 'firebase' && !commentsMap[postId]) {
      try {
        const list = await fetchPostComments(postId);
        setCommentsMap((prev) => ({ ...prev, [postId]: list }));
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleAddComment = async (post: NoxPost) => {
    if (!commentDraft.trim()) return;
    const text = commentDraft.trim();
    setCommentDraft('');
    const optimistic: NoxComment = {
      id: `c_${Date.now()}`,
      authorUid: session.uid,
      authorName: session.profile.displayName,
      authorUsername: session.profile.username,
      content: text,
      createdAt: new Date().toISOString(),
    };
    setCommentsMap((prev) => ({
      ...prev,
      [post.id]: [...(prev[post.id] || []), optimistic],
    }));
    setPosts((prev) =>
      prev.map((p) => (p.id === post.id ? { ...p, commentsCount: p.commentsCount + 1 } : p)),
    );
    if (session.authMode === 'firebase') {
      try {
        await addPostComment(post, session.profile, text);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleSendPostGift = async (gift: NoxGiftItem) => {
    if (!giftModalPost) return;
    try {
      await sendGiftAtomic({
        sender: session.profile,
        recipientUid: giftModalPost.authorUid,
        recipientName: giftModalPost.authorName,
        gift,
        contextLabel: mode === 'home' ? 'NOX HOME' : 'NOX POSTS',
        authMode: session.authMode,
        token: session.token,
      });
      onRefreshWallet();
      setStatusBanner(`تم إرسال هدية ${gift.name} (${gift.priceNxc} NXC) إلى ${giftModalPost.authorName}.`);
      setGiftModalPost(null);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'تعذر إرسال الهدية.');
    }
  };

  const handleReport = async (postId: string) => {
    const reason = 'محتوى مخالف لسياسات منصة NOX';
    if (session.authMode === 'firebase') {
      await submitReport(session.uid, 'post', postId, reason);
    }
    setStatusBanner('تم إرسال البلاغ لفريق المراجعة.');
  };

  const handleDelete = async (postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    if (session.authMode === 'firebase') {
      await deletePost(postId);
    }
  };

  const handleReplyFromStory = (story: NoxStory, replyText: string) => {
    const partner = usersDirectory.find((u) => u.uid === story.authorUid) || {
      uid: story.authorUid,
      username: story.authorUsername,
      displayName: story.authorName,
      avatarUrl: story.authorAvatar || NOX_ASSETS.emblem,
      level: 1,
      xp: 0,
      verified: Boolean(story.authorVerified),
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      giftsReceivedCount: 0,
      giftsSentCount: 0,
      isBanned: false,
      createdAt: story.createdAt,
      updatedAt: story.createdAt,
    };
    onOpenUserChat(partner, `رداً على حالتك: "${replyText}"`);
  };

  const filteredPosts = posts
    .filter((p) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        p.content.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.authorUsername.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (sortBy === 'trending') {
        return b.likesCount + b.commentsCount * 2 + b.sharesCount - (a.likesCount + a.commentsCount * 2 + a.sharesCount);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

  const trendingTags = Array.from(
    new Set(posts.flatMap((p) => p.hashtags || [])),
  ).slice(0, 6);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Central Social Feed Column */}
      <div className="lg:col-span-8 space-y-4">
        {/* Daily Stories Bar */}
        <StoriesBar
          session={session}
          variant="strip"
          onReplyToStory={handleReplyFromStory}
        />

        {/* Timeline Tabs */}
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl overflow-hidden shadow-sm">
          <div className="grid grid-cols-2 border-b border-[var(--nox-border)]">
            <button
              type="button"
              onClick={() => setSortBy('latest')}
              className={`py-3 text-sm font-bold text-center relative cursor-pointer transition-colors hover:bg-[var(--nox-surface-elevated)] ${
                sortBy === 'latest' ? 'text-[var(--nox-text)]' : 'text-[var(--nox-muted)]'
              }`}
            >
              {mode === 'home' ? 'لك · أحدث المنشورات' : 'التغريدات السريعة'}
              {sortBy === 'latest' && (
                <span className="absolute bottom-0 right-1/2 translate-x-1/2 w-16 h-1 rounded-full bg-nox-gradient" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setSortBy('trending')}
              className={`py-3 text-sm font-bold text-center relative cursor-pointer transition-colors hover:bg-[var(--nox-surface-elevated)] ${
                sortBy === 'trending' ? 'text-[var(--nox-text)]' : 'text-[var(--nox-muted)]'
              }`}
            >
              المقترح والرائج 🔥
              {sortBy === 'trending' && (
                <span className="absolute bottom-0 right-1/2 translate-x-1/2 w-16 h-1 rounded-full bg-nox-gradient" />
              )}
            </button>
          </div>

          {/* Inline Post Composer */}
          <form onSubmit={handlePublish} className="p-4 border-b border-[var(--nox-border)] space-y-3 bg-[var(--nox-bg)]">
            {quoteTarget && (
              <div className="p-3 rounded-xl bg-[var(--nox-surface)] border border-[#E1306C]/40 flex items-start justify-between gap-3">
                <div className="text-xs text-[var(--nox-text)]">
                  <span className="text-[#E1306C] font-semibold">اقتباس من {quoteTarget.authorName}: </span>
                  <span className="line-clamp-1">{quoteTarget.content}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setQuoteTarget(null)}
                  className="text-xs text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            )}

            <div className="flex items-start gap-3">
              <img
                src={session.profile.avatarUrl || NOX_ASSETS.emblem}
                alt={session.profile.displayName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-[var(--nox-border)] shrink-0"
              />
              <div className="flex-1 space-y-3">
                <textarea
                  rows={2}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={
                    mode === 'home'
                      ? `ماذا يحدث الآن يا ${session.profile.displayName}؟ أضف #وسماً أو استطلاعاً...`
                      : 'غرد بأفكارك السريعة أو اقتبس منشوراً مع #وسم...'
                  }
                  className="w-full bg-transparent text-sm text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none resize-none py-1"
                />

                {showPollComposer && (
                  <div className="p-3 rounded-2xl bg-[var(--nox-surface)] border border-[var(--nox-border)] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0095F6] flex items-center gap-1.5">
                        <BarChart3 className="w-3.5 h-3.5" />
                        استطلاع رأي تفاعلي
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowPollComposer(false)}
                        className="text-xs text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
                      >
                        إزالة
                      </button>
                    </div>
                    <input
                      type="text"
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                      placeholder="اكتب سؤال التصويت..."
                      maxLength={180}
                      className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#0095F6] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                    />
                    <div className="space-y-1.5">
                      {pollOptionsDraft.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setPollOptionsDraft((prev) =>
                                prev.map((v, i) => (i === idx ? e.target.value : v)),
                              )
                            }
                            placeholder={`الخيار ${idx + 1}`}
                            maxLength={80}
                            className="flex-1 bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-xl px-3 py-1.5 text-xs text-[var(--nox-text)] outline-none"
                          />
                          {pollOptionsDraft.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPollOptionsDraft((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 text-[var(--nox-muted)] hover:text-red-500 cursor-pointer"
                              title="حذف الخيار"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      {pollOptionsDraft.length < 4 && (
                        <button
                          type="button"
                          onClick={() => setPollOptionsDraft((prev) => [...prev, ''])}
                          className="text-[11px] font-bold text-[#0095F6] inline-flex items-center gap-1 hover:underline cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          إضافة خيار جديد (حتى 4)
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--nox-border)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] hover:border-[#E1306C] text-xs text-[#E1306C] font-medium cursor-pointer transition-colors">
                      <ImageIcon className="w-4 h-4" />
                      <span className="max-w-[120px] truncate">{mediaFile ? mediaFile.name : 'صورة / فيديو'}</span>
                      <input
                        type="file"
                        accept="image/*,video/mp4,video/webm"
                        className="hidden"
                        onChange={(e) => setMediaFile(e.target.files?.[0] || null)}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowPollComposer((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
                        showPollComposer
                          ? 'bg-[#0095F6]/15 border-[#0095F6] text-[#0095F6]'
                          : 'bg-[var(--nox-surface-elevated)] border-[var(--nox-border)] text-[#0095F6] hover:border-[#0095F6]'
                      }`}
                    >
                      <BarChart3 className="w-4 h-4" />
                      <span>استطلاع</span>
                    </button>

                    <select
                      value={visibility}
                      onChange={(e) => setVisibility(e.target.value as 'public' | 'friends' | 'private')}
                      className="bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] rounded-full px-3 py-1.5 text-xs text-[var(--nox-text)] outline-none"
                    >
                      <option value="public">عام للجميع</option>
                      <option value="friends">الأصدقاء</option>
                      <option value="private">خاص بي</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !content.trim()}
                    className="px-5 py-2 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-opacity cursor-pointer disabled:opacity-45 whitespace-nowrap shadow-sm"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {submitting ? 'جارٍ النشر...' : 'نشر'}
                  </button>
                </div>
              </div>
            </div>
          </form>

          {/* Feed Search Filter */}
          <div className="px-4 py-2.5 border-b border-[var(--nox-border)] bg-[var(--nox-surface)]">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--nox-muted)] absolute right-3.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث في المنشورات، التغريدات، أو #الوسوم..."
                className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full pr-10 pl-4 py-2 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
              />
            </div>
          </div>

          {statusBanner && (
            <div className="px-4 py-3 bg-[#E1306C]/10 border-b border-[#E1306C]/30 text-xs text-[var(--nox-text)] flex items-center justify-between">
              <span>{statusBanner}</span>
              <button type="button" onClick={() => setStatusBanner(null)} className="text-[#E1306C] font-semibold cursor-pointer">
                إغلاق
              </button>
            </div>
          )}

          {/* Feed Stream */}
          {loading ? (
            <div className="p-4 space-y-4 bg-[var(--nox-bg)]">
              {[1, 2].map((i) => (
                <div key={i} className="h-36 bg-[var(--nox-surface-elevated)] border border-[var(--nox-border)] rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="p-12 text-center space-y-2 bg-[var(--nox-bg)]">
              <Zap className="w-8 h-8 text-[#E1306C] mx-auto" />
              <h3 className="text-base font-bold text-[var(--nox-text)]">لا توجد منشورات بعد</h3>
              <p className="text-xs text-[var(--nox-muted)]">انشر أول تغريدة أو شارك حالة يومية ليراها الجميع.</p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--nox-border)] bg-[var(--nox-bg)]">
              {filteredPosts.map((post) => (
                <article key={post.id} className="p-4 sm:p-5 space-y-3 hover:bg-[var(--nox-surface)] transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => handleOpenPostAuthor(post)}
                      className="flex items-center gap-3 min-w-0 text-right cursor-pointer group"
                    >
                      <img
                        src={post.authorAvatar || NOX_ASSETS.emblem}
                        alt={post.authorName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-[var(--nox-border)] shrink-0 group-hover:border-[#E1306C] transition-colors"
                      />
                      <div className="min-w-0">
                        {(() => {
                          const authorLevel =
                            usersDirectory.find((u) => u.uid === post.authorUid)?.level ||
                            (post.authorUid === session.uid ? session.profile.level : 1);
                          return (
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-sm text-[var(--nox-text)] group-hover:text-[#E1306C] transition-colors truncate">
                                {post.authorName}
                              </span>
                              <NoxLevelVerificationBadge level={authorLevel} size="xs" />
                            </div>
                          );
                        })()}
                        <div className="text-xs text-[var(--nox-muted)] flex items-center gap-1.5 flex-wrap">
                          <span>@{post.authorUsername}</span>
                          <span aria-hidden="true">·</span>
                          <span>{new Date(post.createdAt).toLocaleString('ar-EG')}</span>
                          <span aria-hidden="true">·</span>
                          <span>{post.visibility === 'public' ? 'عام' : post.visibility === 'friends' ? 'أصدقاء' : 'خاص'}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {post.authorUid !== session.uid && (
                        <button
                          type="button"
                          onClick={() => setGiftModalPost(post)}
                          title="إرسال هدية NXC"
                          className="p-2 rounded-full text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                        >
                          <Gift className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleReport(post.id)}
                        title="إبلاغ"
                        className="p-2 rounded-full text-[var(--nox-muted)] hover:text-red-500 cursor-pointer"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                      {(post.authorUid === session.uid || session.isAdmin) && (
                        <button
                          type="button"
                          onClick={() => handleDelete(post.id)}
                          title="حذف"
                          className="p-2 rounded-full text-[var(--nox-muted)] hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-[var(--nox-text)] leading-relaxed whitespace-pre-wrap">{post.content}</p>

                  {post.quoteContent && (
                    <div className="p-3.5 rounded-2xl bg-[var(--nox-surface)] border border-[var(--nox-border)] text-xs space-y-1">
                      <div className="font-bold text-[#E1306C]">{post.quoteAuthorName}</div>
                      <div className="text-[var(--nox-text)] opacity-90">{post.quoteContent}</div>
                    </div>
                  )}

                  {post.mediaUrl && post.mediaType === 'image' && (
                    <img
                      src={post.mediaUrl}
                      alt="مرفق المنشور"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-96 object-cover rounded-2xl border border-[var(--nox-border)]"
                    />
                  )}
                  {post.mediaUrl && post.mediaType === 'video' && (
                    <video
                      src={post.mediaUrl}
                      controls
                      className="w-full max-h-96 rounded-2xl border border-[var(--nox-border)] bg-black"
                    />
                  )}

                  {post.pollQuestion && post.pollOptions && post.pollOptions.length >= 2 && (() => {
                    const counts = post.pollCounts || post.pollOptions.map(() => 0);
                    const totalVotes = counts.reduce((s, n) => s + n, 0);
                    const myVote = myPollVotes[post.id];
                    const hasVoted = myVote !== undefined;
                    return (
                      <div className="p-3.5 rounded-2xl bg-[var(--nox-surface)] border border-[var(--nox-border)] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-extrabold text-[var(--nox-text)] flex items-center gap-1.5">
                            <BarChart3 className="w-3.5 h-3.5 text-[#0095F6] shrink-0" />
                            <span>{post.pollQuestion}</span>
                          </div>
                          <span className="text-[11px] font-mono-num text-[var(--nox-muted)] shrink-0">
                            {totalVotes} صوت
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {post.pollOptions.map((opt, idx) => {
                            const votes = counts[idx] || 0;
                            const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                            const isPicked = myVote === idx;
                            return (
                              <button
                                key={idx}
                                type="button"
                                disabled={hasVoted || votingPostId === post.id}
                                onClick={() => handleVotePoll(post, idx)}
                                className={`relative w-full text-right rounded-xl border overflow-hidden px-3 py-2 text-xs transition-all ${
                                  isPicked
                                    ? 'border-[#0095F6] font-bold text-[var(--nox-text)]'
                                    : 'border-[var(--nox-border)] text-[var(--nox-text)] hover:border-[#E1306C]'
                                } ${hasVoted ? 'cursor-default' : 'cursor-pointer'}`}
                              >
                                {hasVoted && (
                                  <span
                                    className={`absolute inset-y-0 right-0 transition-all duration-500 ${
                                      isPicked ? 'bg-[#0095F6]/20' : 'bg-[var(--nox-surface-elevated)]'
                                    }`}
                                    style={{ width: `${pct}%` }}
                                  />
                                )}
                                <span className="relative z-10 flex items-center justify-between gap-2">
                                  <span className="truncate">
                                    {opt} {isPicked ? '✓' : ''}
                                  </span>
                                  {hasVoted && (
                                    <span className="font-mono-num font-bold text-[11px] shrink-0">{pct}%</span>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {post.hashtags && post.hashtags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#0095F6] font-medium">
                      {post.hashtags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setSearchQuery(tag)}
                          className="hover:underline cursor-pointer"
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Engagement Row */}
                  <div className="pt-2 flex items-center justify-between text-xs text-[var(--nox-muted)]">
                    <div className="flex items-center gap-4 sm:gap-6 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleToggleComments(post.id)}
                        className="inline-flex items-center gap-1.5 hover:text-[#0095F6] cursor-pointer tabular-nums"
                        title="التعليقات"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>{post.commentsCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRepost(post)}
                        className={`inline-flex items-center gap-1.5 cursor-pointer tabular-nums ${
                          repostedIds.has(post.id) ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'hover:text-emerald-500'
                        }`}
                        title="إعادة نشر"
                      >
                        <Repeat2 className="w-4 h-4" />
                        <span>{post.sharesCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleReact(post, 'bolt')}
                        className="inline-flex items-center gap-1.5 hover:text-[#E1306C] cursor-pointer tabular-nums"
                        title="إعجاب"
                      >
                        <Heart className="w-4 h-4" />
                        <span>{post.likesCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setQuoteTarget(post)}
                        className="inline-flex items-center gap-1.5 hover:text-[#E1306C] cursor-pointer"
                        title="اقتباس"
                      >
                        <Quote className="w-3.5 h-3.5" />
                        <span>اقتباس</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(post.content);
                          setStatusBanner('تم نسخ نص المنشور للمشاركة.');
                        }}
                        className="inline-flex items-center gap-1.5 hover:text-[var(--nox-text)] cursor-pointer"
                        title="مشاركة"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setSavedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(post.id)) next.delete(post.id);
                          else next.add(post.id);
                          return next;
                        })
                      }
                      className={`cursor-pointer ${savedIds.has(post.id) ? 'text-[#E1306C]' : 'hover:text-[var(--nox-text)]'}`}
                      title="حفظ"
                    >
                      <Bookmark className="w-4 h-4" />
                    </button>
                  </div>

                  {openCommentsId === post.id && (
                    <div className="pt-3 border-t border-[var(--nox-border)] space-y-3">
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {(commentsMap[post.id] || []).map((c) => {
                          const cLevel =
                            usersDirectory.find((u) => u.uid === c.authorUid)?.level ||
                            (c.authorUid === session.uid ? session.profile.level : 1);
                          return (
                            <div key={c.id} className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-xl p-3 text-xs space-y-1">
                              <div className="flex items-center justify-between text-[var(--nox-muted)]">
                                <span className="font-bold text-[var(--nox-text)] flex items-center gap-1">
                                  <span>{c.authorName}</span>
                                  <NoxLevelVerificationBadge level={cLevel} size="xs" />
                                </span>
                                <span>@{c.authorUsername}</span>
                              </div>
                              <p className="text-[var(--nox-text)] opacity-90">{c.content}</p>
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          placeholder="أضف ردك..."
                          className="flex-1 bg-[var(--nox-surface)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full px-4 py-2 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddComment(post)}
                          className="px-4 py-2 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer whitespace-nowrap"
                        >
                          رد
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right Discovery Sidebar (Daily Quests + SUGO Lobby + Creators + Hashtags) */}
      <aside className="lg:col-span-4 space-y-4">
        <DailyMissionsWidget
          session={session}
          snapshot={rewardsSnapshot}
          variant="sidebar"
          onOpenModal={onOpenMissionsModal}
          onNavigateModule={onNavigateModule}
          onRewardApplied={onRewardApplied}
        />

        {/* SUGO-Inspired Active Live Spotlight */}
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#E1306C]" />
              البث المباشر (SUGO Lobby)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateModule('live')}
            className="w-full p-3.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#0095F6] text-right flex items-center justify-between gap-3 cursor-pointer transition-colors"
          >
            <div className="space-y-1">
              <div className="text-xs font-bold text-[var(--nox-text)]">NOX LIVE المباشر</div>
              <div className="text-[11px] text-[var(--nox-muted)]">بث صوتي ومرئي وتفاعل فوري بالهدايا</div>
            </div>
            <Radio className="w-5 h-5 text-[#0095F6] shrink-0" />
          </button>
        </div>

        {/* Who to Follow / Add Friend / Direct Chat Creators (Privacy-safe, zero PII) */}
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0095F6]" />
              مبدعو منصة NOX
            </h2>
            <span className="text-xs text-[var(--nox-muted)] tabular-nums">{usersDirectory.length} حساب</span>
          </div>
          <div className="divide-y divide-[var(--nox-border)]">
            {usersDirectory
              .filter((u) => u.uid !== session.uid)
              .slice(0, 5)
              .map((u) => (
                <div key={u.uid} className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-0">
                  <button
                    type="button"
                    onClick={() => onInspectMember(u)}
                    className="flex items-center gap-2.5 min-w-0 text-right cursor-pointer group"
                  >
                    <img
                      src={u.avatarUrl || NOX_ASSETS.emblem}
                      alt={u.displayName}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-[var(--nox-border)] group-hover:border-[#E1306C] shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--nox-text)] group-hover:text-[#E1306C] truncate flex items-center gap-1">
                        <span className="truncate">{u.displayName}</span>
                        <NoxLevelVerificationBadge level={u.level} size="xs" />
                      </div>
                      <div className="text-[11px] text-[var(--nox-muted)] truncate font-mono-num">
                        {u.noxId ? `ID: ${u.noxId}` : `@${u.username}`} · مستوى {u.level}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await followUser(session.profile, u.uid, session.token);
                          setStatusBanner(`تمت متابعة ${u.displayName}`);
                        } catch (err) {
                          setStatusBanner(err instanceof Error ? err.message : 'تعذر تنفيذ المتابعة.');
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-full bg-nox-gradient text-white font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                      title="متابعة"
                    >
                      <UserPlus className="w-3 h-3" />
                      متابعة
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await sendFriendRequest(session, u);
                          setStatusBanner(`تم إرسال طلب صداقة إلى ${u.displayName}`);
                        } catch (err) {
                          setStatusBanner(err instanceof Error ? err.message : 'تعذر إرسال طلب الصداقة.');
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-[var(--nox-text)] font-semibold text-[11px] cursor-pointer"
                      title="إضافة صديق"
                    >
                      صداقة
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenUserChat(u)}
                      className="p-1.5 rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[#0095F6] hover:border-[#0095F6] cursor-pointer"
                      title="مراسلة"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            {usersDirectory.filter((u) => u.uid !== session.uid).length === 0 && (
              <p className="text-xs text-[var(--nox-muted)] py-2">سيظهر الأعضاء الآخرون هنا فور انضمامهم.</p>
            )}
          </div>
        </div>

        {/* Trending Hashtags */}
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-4 space-y-3 shadow-sm">
          <h2 className="text-sm font-bold text-[var(--nox-text)]">ماذا يحدث · الوسوم الرائجة</h2>
          {trendingTags.length > 0 ? (
            <div className="space-y-1.5">
              {trendingTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSearchQuery(tag)}
                  className="w-full text-right py-2 px-3 rounded-xl bg-[var(--nox-bg)] hover:border-[#0095F6] border border-[var(--nox-border)] text-xs font-semibold text-[#0095F6] cursor-pointer"
                >
                  {tag}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--nox-muted)]">أضف وسماً مثل #نوكس في منشورك ليظهر في القائمة الرائجة.</p>
          )}
        </div>
      </aside>

      {/* Send Gift Modal */}
      {giftModalPost && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--nox-text)]">إرسال هدية إلى {giftModalPost.authorName}</h3>
              <button
                type="button"
                onClick={() => setGiftModalPost(null)}
                className="text-xs text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
              >
                إغلاق
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {gifts.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleSendPostGift(g)}
                  className="p-3.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-right space-y-1 cursor-pointer transition-colors"
                >
                  <div className="text-sm font-semibold text-[var(--nox-text)]">{g.name}</div>
                  <div className="text-xs text-amber-600 dark:text-amber-400 font-mono-num">{g.priceNxc} NXC</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
