import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type FormEvent,
} from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Music2,
  Plus,
  ChevronUp,
  ChevronDown,
  Gift,
  Upload,
  Play,
  Pause,
  Volume2,
  VolumeX,
  X,
  Send,
  BadgeCheck,
  ListVideo,
  Check,
  Radio,
  Sparkles,
  Lock,
  Unlock,
  Coins,
  Swords,
  Users,
  Flame,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type NoxVideo,
  type NoxComment,
  type NoxSessionUser,
  type NoxGiftItem,
  type NoxLiveCategory,
  type NoxLiveSession,
} from '../types/nox';
import {
  fetchVideosFeed,
  fetchMyUnlockedVideoIds,
  unlockPaidVideoAtomic,
  createVideo,
  likeVideo,
  fetchVideoComments,
  addVideoComment,
  uploadMediaFile,
  sendGiftAtomic,
  followUser,
  fetchLiveSessions,
} from '../services/noxData';
import { LiveModule } from './LiveModule';

interface VideosModuleProps {
  session: NoxSessionUser;
  gifts: NoxGiftItem[];
  walletBalanceNxc?: number;
  onRefreshWallet: () => void;
  onOpenWallet?: () => void;
  onRewardsRefresh?: () => void;
  initialTab?: 'for_you' | 'following' | 'live';
}

type TikTokSlideItem =
  | { id: string; kind: 'video'; video: NoxVideo }
  | { id: string; kind: 'live'; live: NoxLiveSession };

const LIVE_CATEGORY_LABELS: Record<NoxLiveCategory, string> = {
  chat: 'دردشة وسهر',
  music: 'غناء وطرب',
  games: 'ألعاب وتحديات',
  vip: 'سهرات VIP',
};

const DEFAULT_SHOWCASE_VIDEOS: NoxVideo[] = [
  {
    id: 'showcase_1',
    authorUid: 'nox_official',
    authorUsername: 'nox_studio',
    authorName: 'استوديو نوكس',
    authorAvatar: NOX_ASSETS.emblem,
    title: 'جولة مسائية في شوارع المدينة الحديثة',
    description: 'لقطات عمودية بدقة عالية ومؤثرات صوتية نقية داخل NOX VIDEOS.',
    posterUrl: NOX_ASSETS.reelCity,
    soundTitle: 'إيقاع المدينة الليلي — NOX Sound',
    hashtags: ['#نوكس', '#تصوير_ليلي'],
    visibility: 'public',
    durationSec: 28,
    likesCount: 142,
    commentsCount: 2,
    viewsCount: 1240,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'showcase_2',
    authorUid: 'nox_creator',
    authorUsername: 'sara_audio',
    authorName: 'سارة للبودكاست',
    authorAvatar: NOX_ASSETS.emblem,
    title: 'كواليس تسجيل البودكاست وإضاءة الاستوديو',
    description: 'كيف تجهز مساحة التصوير لصناعة فيديوهات قصيرة احترافية.',
    posterUrl: NOX_ASSETS.reelStudio,
    soundTitle: 'نغمة الاستوديو الدافئة',
    hashtags: ['#بودكاست', '#صناعة_المحتوى'],
    visibility: 'public',
    durationSec: 45,
    likesCount: 98,
    commentsCount: 1,
    viewsCount: 890,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'showcase_3',
    authorUid: 'nox_live_crew',
    authorUsername: 'nox_vibes',
    authorName: 'ليالي نوكس',
    authorAvatar: NOX_ASSETS.emblem,
    title: 'أجواء السهرات المباشرة والموسيقى الحية ⚡',
    description: 'مرر للأعلى والأسفل للتنقل السلس بين المقاطع مثل تيك توك تماماً.',
    posterUrl: NOX_ASSETS.liveStage,
    soundTitle: 'NOX Night Mix — DJ Kareem',
    hashtags: ['#ريلز', '#تفاعل', '#نوكس'],
    visibility: 'public',
    durationSec: 32,
    likesCount: 264,
    commentsCount: 1,
    viewsCount: 3150,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'showcase_4',
    authorUid: 'nox_vip_creator',
    authorUsername: 'vip_exclusive',
    authorName: 'كواليس VIP الحصرية',
    authorAvatar: NOX_ASSETS.emblem,
    title: 'جلسة تصوير وكواليس خاصة للأعضاء الداعمين 👑',
    description: 'محتوى حصري مقفول — يفتح مباشرة بعد الدفع بعملة NXC.',
    posterUrl: NOX_ASSETS.kissPalaceBackdrop,
    soundTitle: 'VIP Golden Beats — NOX Exclusive',
    hashtags: ['#حصري', '#VIP', '#نوكس'],
    visibility: 'public',
    durationSec: 40,
    isPaid: true,
    priceNxc: 25,
    unlocksCount: 18,
    likesCount: 412,
    commentsCount: 0,
    viewsCount: 2840,
    createdAt: new Date().toISOString(),
  },
];

const INITIAL_SHOWCASE_COMMENTS: Record<string, NoxComment[]> = {
  showcase_1: [
    {
      id: 'sc_c1',
      authorUid: 'nox_fan_1',
      authorName: 'عمر خالد',
      authorUsername: 'omar_k',
      content: 'إضاءة ليلية ممتازة وجودة تصوير احترافية!',
      createdAt: new Date(Date.now() - 25 * 60000).toISOString(),
    },
    {
      id: 'sc_c2',
      authorUid: 'nox_fan_2',
      authorName: 'ليلى حسن',
      authorUsername: 'laila_h',
      content: 'المؤثرات الصوتية متناسقة جداً مع المشهد ⚡',
      createdAt: new Date(Date.now() - 10 * 60000).toISOString(),
    },
  ],
  showcase_2: [
    {
      id: 'sc_c3',
      authorUid: 'nox_fan_3',
      authorName: 'طارق منصور',
      authorUsername: 'tarek_m',
      content: 'محتوى مفيد جداً لصناع البودكاست العرب.',
      createdAt: new Date(Date.now() - 15 * 60000).toISOString(),
    },
  ],
  showcase_3: [
    {
      id: 'sc_c4',
      authorUid: 'nox_fan_4',
      authorName: 'نور القمر',
      authorUsername: 'noor_q',
      content: 'التنقل السريع بين الريلز صار رائع جداً 🔥',
      createdAt: new Date(Date.now() - 8 * 60000).toISOString(),
    },
  ],
};

function formatCompactCount(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

export function VideosModule({
  session,
  gifts,
  walletBalanceNxc,
  onRefreshWallet,
  onOpenWallet,
  onRewardsRefresh,
  initialTab = 'for_you',
}: VideosModuleProps) {
  const [videos, setVideos] = useState<NoxVideo[]>(DEFAULT_SHOWCASE_VIDEOS);
  const [liveSessions, setLiveSessions] = useState<NoxLiveSession[]>([]);
  const [feedTab, setFeedTab] = useState<'for_you' | 'following' | 'live'>(initialTab);
  const [liveFilter, setLiveFilter] = useState<'all' | 'group' | 'solo' | 'pk' | 'locked'>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [showUpload, setShowUpload] = useState(false);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const [showPlaylistDrawer, setShowPlaylistDrawer] = useState(false);
  const [overlayLiveSession, setOverlayLiveSession] = useState<NoxLiveSession | null>(null);
  const [overlayStartLive, setOverlayStartLive] = useState(false);
  const [autoplay] = useState(true);
  const [muted, setMuted] = useState(true);
  const [pausedIds, setPausedIds] = useState<Set<string>>(new Set());
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);

  // Upload state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [soundTitle, setSoundTitle] = useState('الصوت الأصلي — NOX Studio');
  const [trimRange, setTrimRange] = useState('00:00 - 00:30');
  const [isPaidReel, setIsPaidReel] = useState(false);
  const [paidPriceNxc, setPaidPriceNxc] = useState(25);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  // Paid Reels unlock tracking
  const [unlockedVideoIds, setUnlockedVideoIds] = useState<Set<string>>(new Set());
  const [unlockingId, setUnlockingId] = useState<string | null>(null);

  // Social interactions state
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [followedCreators, setFollowedCreators] = useState<Set<string>>(new Set());

  // TikTok Comments Drawer State
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsMap, setCommentsMap] = useState<Record<string, NoxComment[]>>(INITIAL_SHOWCASE_COMMENTS);
  const [commentDraft, setCommentDraft] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  const [showGiftTray, setShowGiftTray] = useState(false);

  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setFeedTab(initialTab);
    setActiveIndex(0);
  }, [initialTab]);

  const isVideoUnlocked = useCallback(
    (vid: NoxVideo): boolean => {
      const hasPaywall = Boolean(vid.isPaid && (vid.priceNxc || 0) > 0);
      if (!hasPaywall) return true;
      if (vid.authorUid === session.uid || session.isAdmin) return true;
      return unlockedVideoIds.has(vid.id);
    },
    [session.uid, session.isAdmin, unlockedVideoIds],
  );

  const loadUnlockedVideos = useCallback(async () => {
    const merged = new Set<string>();
    try {
      const raw = localStorage.getItem(`nox_showcase_unlocks_${session.uid}`);
      if (raw) {
        for (const id of JSON.parse(raw) as string[]) merged.add(id);
      }
    } catch {
      // ignore localStorage read failure
    }

    if (session.authMode === 'firebase') {
      try {
        const fsUnlocked = await fetchMyUnlockedVideoIds(session.uid);
        fsUnlocked.forEach((id) => merged.add(id));
      } catch {
        // non-fatal
      }
    } else if (session.token) {
      try {
        const res = await fetch('/api/v1/videos/unlocks', {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { unlockedVideoIds?: string[] };
          (data.unlockedVideoIds || []).forEach((id) => merged.add(id));
        }
      } catch {
        // non-fatal
      }
    }
    setUnlockedVideoIds(merged);
  }, [session.authMode, session.token, session.uid]);

  const loadVideos = async () => {
    if (session.authMode !== 'firebase') return;
    try {
      const list = await fetchVideosFeed();
      if (list.length > 0) {
        setVideos([...list, ...DEFAULT_SHOWCASE_VIDEOS]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const loadLiveSessions = useCallback(async () => {
    try {
      const serverRes = await fetch('/api/v1/live/sessions')
        .then((r) => (r.ok ? r.json() : { sessions: [] }))
        .catch(() => ({ sessions: [] }));
      const fsList =
        session.authMode === 'firebase' ? await fetchLiveSessions().catch(() => []) : [];
      const merged = new Map<string, NoxLiveSession>();
      for (const item of fsList) merged.set(item.id, item);
      for (const sItem of (serverRes.sessions || []) as NoxLiveSession[]) {
        const prev = merged.get(sItem.id);
        merged.set(sItem.id, prev ? { ...prev, ...sItem } : sItem);
      }
      setLiveSessions(
        Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      );
    } catch (err) {
      console.error(err);
    }
  }, [session.authMode]);

  useEffect(() => {
    loadVideos();
    void loadUnlockedVideos();
    void loadLiveSessions();
  }, [session.uid, loadLiveSessions, loadUnlockedVideos]);

  const liveByHostUid = new Map<string, NoxLiveSession>();
  for (const s of liveSessions) {
    if (!liveByHostUid.has(s.hostUid)) liveByHostUid.set(s.hostUid, s);
  }

  const filteredLiveSessions = liveSessions.filter((s) => {
    if (liveFilter === 'group') return s.mode === 'group';
    if (liveFilter === 'solo') return s.mode === 'solo';
    if (liveFilter === 'pk') return Boolean(s.pkEnabled);
    if (liveFilter === 'locked') return Boolean(s.isLocked);
    return true;
  });

  const displayedVideos =
    feedTab === 'following' && followedCreators.size > 0
      ? videos.filter((v) => followedCreators.has(v.authorUid) || v.authorUid === session.uid)
      : videos;

  const feedSlides: TikTokSlideItem[] = (() => {
    if (feedTab === 'live') {
      return filteredLiveSessions.map((live) => ({
        id: `live_${live.id}`,
        kind: 'live' as const,
        live,
      }));
    }
    if (feedTab === 'following') {
      const followedLive = liveSessions.filter((l) => followedCreators.has(l.hostUid));
      return [
        ...followedLive.map((live) => ({ id: `live_${live.id}`, kind: 'live' as const, live })),
        ...displayedVideos.map((video) => ({ id: `vid_${video.id}`, kind: 'video' as const, video })),
      ];
    }
    // In "لك" (For You), weave active LIVE streams naturally into the vertical TikTok feed
    const out: TikTokSlideItem[] = [];
    let liveIdx = 0;
    displayedVideos.forEach((video, i) => {
      out.push({ id: `vid_${video.id}`, kind: 'video', video });
      if ((i === 0 || (i > 0 && i % 2 === 0)) && liveIdx < liveSessions.length) {
        const live = liveSessions[liveIdx++];
        out.push({ id: `live_${live.id}`, kind: 'live', live });
      }
    });
    return out;
  })();

  const activeSlide = feedSlides[activeIndex] || feedSlides[0];
  const currentVideo = activeSlide?.kind === 'video' ? activeSlide.video : null;

  const scrollToIndex = useCallback(
    (idx: number) => {
      if (feedSlides.length === 0) return;
      const clamped = Math.max(0, Math.min(feedSlides.length - 1, idx));
      setActiveIndex(clamped);
      setCommentsOpen(false);
      setShowGiftTray(false);
      const slide = slideRefs.current[clamped];
      if (slide) {
        slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [feedSlides.length],
  );

  const goPrev = useCallback(() => scrollToIndex(activeIndex - 1), [activeIndex, scrollToIndex]);
  const goNext = useCallback(() => scrollToIndex(activeIndex + 1), [activeIndex, scrollToIndex]);

  // Observe which vertical snap slide is currently centered in viewport
  useEffect(() => {
    const root = feedScrollRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.index);
            if (!Number.isNaN(idx)) {
              setActiveIndex(idx);
              setProgressPct(0);
            }
          }
        }
      },
      { root, threshold: [0.6, 0.85] },
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [feedSlides.length, feedTab, liveFilter]);

  // Sync HTMLVideoElement play/pause for active slide (never play locked paid videos)
  useEffect(() => {
    feedSlides.forEach((slide, idx) => {
      if (slide.kind !== 'video') return;
      const v = slide.video;
      const el = videoRefs.current[v.id];
      if (!el) return;
      if (idx === activeIndex && autoplay && !pausedIds.has(v.id) && isVideoUnlocked(v)) {
        el.play().catch(() => {});
      } else {
        el.pause();
      }
    });
  }, [activeIndex, autoplay, pausedIds, feedSlides, isVideoUnlocked]);

  // Animated progress bar for active reel
  useEffect(() => {
    if (!currentVideo) return;
    if (pausedIds.has(currentVideo.id) || !isVideoUnlocked(currentVideo)) return;
    const durMs = Math.max(8000, (currentVideo.durationSec || 25) * 1000);
    const stepMs = 150;
    const inc = (stepMs / durMs) * 100;
    const timer = setInterval(() => {
      setProgressPct((p) => {
        const next = p + inc;
        if (next >= 100) return 0;
        return next;
      });
    }, stepMs);
    return () => clearInterval(timer);
  }, [currentVideo?.id, pausedIds, isVideoUnlocked]);

  // Keyboard ArrowUp / ArrowDown navigation for TikTok Reels
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goPrev, goNext]);

  const handleUnlockVideo = async (vid: NoxVideo) => {
    if (isVideoUnlocked(vid)) return;
    const price = Math.max(1, Math.round(vid.priceNxc || 0));
    setUnlockingId(vid.id);
    setBanner(null);
    try {
      if (session.authMode === 'firebase' && !vid.id.startsWith('showcase_') && !vid.id.startsWith('vid_')) {
        await unlockPaidVideoAtomic({ buyer: session.profile, video: vid });
        onRefreshWallet();
      } else if (session.authMode === 'local_api' && session.token) {
        const res = await fetch('/api/v1/wallet/unlock-video', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({
            videoId: vid.id,
            authorUid: vid.authorUid,
            title: vid.title,
            priceNxc: price,
          }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'تعذر فتح الفيديو المدفوع.');
        }
        onRefreshWallet();
      } else {
        // Showcase demo preview unlock for Firebase users
        const next = new Set(unlockedVideoIds);
        next.add(vid.id);
        try {
          localStorage.setItem(`nox_showcase_unlocks_${session.uid}`, JSON.stringify(Array.from(next)));
        } catch {
          // ignore
        }
      }

      setUnlockedVideoIds((prev) => new Set(prev).add(vid.id));
      setVideos((prev) =>
        prev.map((item) =>
          item.id === vid.id
            ? { ...item, unlocksCount: (item.unlocksCount || 0) + 1 }
            : item,
        ),
      );
      setBanner(`تم فتح الفيديو المدفوع بنجاح مقابل ${price} NXC 🔓`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر إتمام الدفع لفتح الفيديو.');
    } finally {
      setUnlockingId(null);
    }
  };

  const handleLikeVideo = async (vid: NoxVideo) => {
    if (!isVideoUnlocked(vid)) {
      setBanner('افتح الفيديو المدفوع أولاً للتفاعل معه.');
      return;
    }
    const alreadyLiked = likedIds.has(vid.id);
    if (!alreadyLiked) {
      setLikedIds((prev) => new Set(prev).add(vid.id));
      setVideos((prev) =>
        prev.map((v) => (v.id === vid.id ? { ...v, likesCount: v.likesCount + 1 } : v)),
      );
      if (
        session.authMode === 'firebase' &&
        !vid.id.startsWith('showcase_') &&
        !vid.id.startsWith('vid_')
      ) {
        await likeVideo(vid, session.profile);
      }
    }
  };

  const handleSlideTap = (vid: NoxVideo) => {
    if (!isVideoUnlocked(vid)) return;
    const now = Date.now();
    if (now - lastTapRef.current < 270) {
      // Double-tap TikTok heart burst
      lastTapRef.current = 0;
      setHeartBurstId(vid.id);
      setTimeout(() => setHeartBurstId((cur) => (cur === vid.id ? null : cur)), 700);
      handleLikeVideo(vid);
      return;
    }
    lastTapRef.current = now;
    setPausedIds((prev) => {
      const next = new Set(prev);
      if (next.has(vid.id)) next.delete(vid.id);
      else next.add(vid.id);
      return next;
    });
  };

  const handleFollowCreator = async (vid: NoxVideo) => {
    setFollowedCreators((prev) => new Set(prev).add(vid.authorUid));
    if (
      session.authMode === 'firebase' &&
      vid.authorUid !== session.uid &&
      !vid.authorUid.startsWith('nox_')
    ) {
      try {
        await followUser(session.profile, vid.authorUid, session.token);
      } catch {
        // already followed
      }
    }
  };

  const openCommentsForCurrent = async () => {
    if (!currentVideo) return;
    if (!isVideoUnlocked(currentVideo)) {
      setBanner('افتح الفيديو المدفوع أولاً للمشاهدة وعرض التعليقات.');
      return;
    }
    const nextOpen = !commentsOpen;
    setCommentsOpen(nextOpen);
    if (!nextOpen) return;

    if (
      session.authMode === 'firebase' &&
      !currentVideo.id.startsWith('showcase_') &&
      !currentVideo.id.startsWith('vid_')
    ) {
      setLoadingComments(true);
      try {
        const list = await fetchVideoComments(currentVideo.id);
        setCommentsMap((prev) => ({ ...prev, [currentVideo.id]: list }));
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingComments(false);
      }
    }
  };

  const handleAddComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentVideo || !commentDraft.trim()) return;
    const content = commentDraft.trim();
    setCommentDraft('');

    const optimistic: NoxComment = {
      id: `vc_${Date.now()}`,
      authorUid: session.uid,
      authorName: session.profile.displayName,
      authorUsername: session.profile.username,
      content,
      createdAt: new Date().toISOString(),
    };

    setCommentsMap((prev) => ({
      ...prev,
      [currentVideo.id]: [...(prev[currentVideo.id] || []), optimistic],
    }));
    setVideos((prev) =>
      prev.map((v) =>
        v.id === currentVideo.id ? { ...v, commentsCount: v.commentsCount + 1 } : v,
      ),
    );

    if (
      session.authMode === 'firebase' &&
      !currentVideo.id.startsWith('showcase_') &&
      !currentVideo.id.startsWith('vid_')
    ) {
      try {
        await addVideoComment(currentVideo.id, session.profile, content);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const cleanPrice = isPaidReel ? Math.max(1, Math.min(100000, Math.round(paidPriceNxc || 0))) : 0;
    if (isPaidReel && cleanPrice < 1) {
      setBanner('يرجى تحديد سعر صالح للفيديو المدفوع (1 NXC على الأقل).');
      return;
    }
    setUploading(true);
    setBanner(null);
    try {
      let videoUrl: string | undefined;
      let posterUrl: string = NOX_ASSETS.reelStudio;
      if (videoFile) {
        const uploadedUrl = await uploadMediaFile(videoFile, session.uid, session.token);
        if (videoFile.type.startsWith('video/')) {
          videoUrl = uploadedUrl;
        } else {
          posterUrl = uploadedUrl;
        }
      }
      const tags = Array.from(new Set(description.match(/#[\w\u0600-\u06FF]+/g) || [])).slice(0, 10);

      if (session.authMode === 'firebase') {
        await createVideo(session.profile, {
          title,
          description: `${description} (القص: ${trimRange})`,
          posterUrl,
          videoUrl,
          soundTitle,
          hashtags: tags,
          visibility: 'public',
          durationSec: 30,
          isPaid: isPaidReel,
          priceNxc: cleanPrice,
        });
        await loadVideos();
        scrollToIndex(0);
      } else {
        const localVid: NoxVideo = {
          id: `vid_${Date.now()}`,
          authorUid: session.uid,
          authorUsername: session.profile.username,
          authorName: session.profile.displayName,
          authorAvatar: session.profile.avatarUrl,
          title: title.trim(),
          description: `${description} (القص: ${trimRange})`,
          posterUrl,
          videoUrl,
          soundTitle,
          hashtags: tags,
          visibility: 'public',
          durationSec: 30,
          isPaid: isPaidReel,
          priceNxc: cleanPrice,
          unlocksCount: 0,
          likesCount: 0,
          commentsCount: 0,
          viewsCount: 1,
          createdAt: new Date().toISOString(),
        };
        setVideos((prev) => [localVid, ...prev]);
        scrollToIndex(0);
      }

      setShowUpload(false);
      setTitle('');
      setDescription('');
      setIsPaidReel(false);
      setPaidPriceNxc(25);
      setVideoFile(null);
      setBanner(
        isPaidReel
          ? `تم نشر الريلز المدفوع (${cleanPrice} NXC) — لن يفتح لأي مستخدم قبل الدفع 🔒`
          : 'تم نشر الريلز بنجاح في تغذية تيك توك نوكس.',
      );
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر رفع الفيديو.');
    } finally {
      setUploading(false);
    }
  };

  const handleGiftCreator = async (gift: NoxGiftItem) => {
    if (!currentVideo) return;
    setShowGiftTray(false);
    try {
      await sendGiftAtomic({
        sender: session.profile,
        recipientUid: currentVideo.authorUid,
        recipientName: currentVideo.authorName,
        gift,
        contextLabel: 'NOX VIDEOS',
        authMode: session.authMode,
        token: session.token,
      });
      onRefreshWallet();
      setBanner(`تم إرسال ${gift.name} (${gift.priceNxc} NXC) لصاحب الفيديو ${currentVideo.authorName}.`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'تعذر إرسال الهدية.');
    }
  };

  const currentComments = currentVideo ? commentsMap[currentVideo.id] || [] : [];

  return (
    <div className="relative flex flex-col items-center justify-center w-full h-[calc(100dvh-7.5rem)] lg:h-[calc(100dvh-5rem)] select-none">
      {/* Main Centered TikTok Vertical Stage + Floating Desktop Controls */}
      <div className="relative w-full max-w-[440px] lg:max-w-[430px] h-full sm:rounded-3xl overflow-hidden bg-black sm:border sm:border-white/10 shadow-2xl">
        {/* Top TikTok Floating Bar (بث مباشر LIVE | أتابعه | لك + إنشاء/بث) */}
        <div className="absolute top-0 inset-x-0 z-20 px-3 pt-3 pb-4 bg-gradient-to-b from-black/85 via-black/45 to-transparent space-y-2.5 pointer-events-none">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowPlaylistDrawer(true)}
              className="pointer-events-auto min-h-[38px] px-3 rounded-full bg-black/45 backdrop-blur-md border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-black/70"
              title="قائمة المقاطع"
            >
              <ListVideo className="w-4 h-4" />
              <span className="font-mono-num">
                {feedSlides.length > 0 ? `${Math.min(activeIndex + 1, feedSlides.length)}/${feedSlides.length}` : '0/0'}
              </span>
            </button>

            <div className="pointer-events-auto flex items-center gap-3.5 text-sm font-bold">
              <button
                type="button"
                onClick={() => {
                  setFeedTab('live');
                  setActiveIndex(0);
                  void loadLiveSessions();
                }}
                className={`pb-1 transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  feedTab === 'live'
                    ? 'text-white border-b-2 border-[#FE2C55] scale-105'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#FE2C55] opacity-80" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#FE2C55]" />
                </span>
                <span>بث مباشر</span>
                {liveSessions.length > 0 && (
                  <span className="text-[10px] font-mono-num text-[#FE2C55]">({liveSessions.length})</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setFeedTab('following');
                  setActiveIndex(0);
                }}
                className={`pb-1 transition-all cursor-pointer ${
                  feedTab === 'following'
                    ? 'text-white border-b-2 border-white scale-105'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                أتابعه
              </button>

              <button
                type="button"
                onClick={() => {
                  setFeedTab('for_you');
                  setActiveIndex(0);
                }}
                className={`pb-1 transition-all cursor-pointer ${
                  feedTab === 'for_you'
                    ? 'text-white border-b-2 border-white scale-105'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                لك
              </button>
            </div>

            <div className="relative pointer-events-auto">
              <button
                type="button"
                onClick={() => setShowCreateMenu((v) => !v)}
                className="min-h-[38px] px-3 rounded-full bg-nox-gradient text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shadow-lg"
                title="نشر ريلز أو بدء بث مباشر"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء</span>
              </button>

              {showCreateMenu && (
                <div className="absolute left-0 mt-2 w-44 rounded-2xl bg-[#160E24]/95 backdrop-blur-md border border-white/15 shadow-2xl py-1.5 z-40 text-xs text-white">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateMenu(false);
                      setShowUpload(true);
                    }}
                    className="w-full px-3.5 py-2.5 text-right hover:bg-white/10 flex items-center gap-2 cursor-pointer font-semibold"
                  >
                    <Upload className="w-4 h-4 text-[#20D5EC]" />
                    <span>نشر ريلز جديد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateMenu(false);
                      setOverlayStartLive(true);
                    }}
                    className="w-full px-3.5 py-2.5 text-right hover:bg-white/10 flex items-center gap-2 cursor-pointer font-bold text-[#FE2C55]"
                  >
                    <Radio className="w-4 h-4" />
                    <span>ابدأ بث سوبر لايف</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* LIVE Category Filter Strip (Shown inside TikTok LIVE Tab) */}
          {feedTab === 'live' && (
            <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: 'all', label: `الكل (${liveSessions.length})` },
                { id: 'group', label: 'جماعي' },
                { id: 'solo', label: 'فردي' },
                { id: 'pk', label: 'PK ⚡' },
                { id: 'locked', label: 'مقفل 🔐' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setLiveFilter(t.id as typeof liveFilter);
                    setActiveIndex(0);
                  }}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    liveFilter === t.id
                      ? 'bg-[#FE2C55] text-white shadow-sm'
                      : 'bg-black/55 border border-white/15 text-white/80 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Toast Feedback inside Reels */}
        {banner && (
          <div className="absolute top-20 inset-x-4 z-30 px-3 py-2 rounded-xl bg-black/80 backdrop-blur-md border border-pink-500/45 text-xs text-white flex items-center justify-between gap-2">
            <span className="truncate">{banner}</span>
            <button type="button" onClick={() => setBanner(null)} className="text-white/70 hover:text-white cursor-pointer shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* VERTICAL SNAP-SCROLL FEED (TikTok Core Engine: Reels + LIVE) */}
        <div
          ref={feedScrollRef}
          className="h-full w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar scroll-smooth"
        >
          {feedTab === 'live' && feedSlides.length === 0 ? (
            <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center bg-[radial-gradient(circle_at_top,_rgba(254,44,85,0.28),_transparent_55%),radial-gradient(circle_at_bottom,_rgba(131,58,180,0.35),_#070310_80%)] text-white space-y-4">
              <div className="w-20 h-20 rounded-full bg-[#FE2C55]/20 border border-[#FE2C55]/50 flex items-center justify-center shadow-[0_0_40px_rgba(254,44,85,0.4)]">
                <Radio className="w-9 h-9 text-[#FE2C55]" />
              </div>
              <div className="space-y-1.5 max-w-xs">
                <h2 className="text-base font-extrabold">لا توجد بثوث نشطة في هذا القسم حالياً</h2>
                <p className="text-xs text-white/70 leading-relaxed">
                  افتح بث سوبر لايف الآن مع الهدايا التفاعلية، تحديات PK، وقفل الغرفة برمز أو تذكرة NXC.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverlayStartLive(true)}
                className="px-6 py-3 rounded-full bg-nox-gradient text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-xl active:scale-95 transition-transform"
              >
                <Sparkles className="w-4 h-4" />
                <span>ابدأ بث سوبر لايف الآن ⚡</span>
              </button>
            </div>
          ) : (
            feedSlides.map((slide, idx) => {
              if (slide.kind === 'live') {
                const live = slide.live;
                const isFollowedHost = followedCreators.has(live.hostUid) || live.hostUid === session.uid;
                return (
                  <div
                    key={slide.id}
                    ref={(el) => {
                      slideRefs.current[idx] = el;
                    }}
                    data-index={idx}
                    className="relative h-full w-full snap-start snap-always shrink-0 bg-[#070310] overflow-hidden"
                  >
                    {/* Live Stage Blurred Cinema Backdrop */}
                    <img
                      src={live.hostAvatar || live.coverUrl || NOX_ASSETS.liveStage}
                      alt={live.title}
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover opacity-55 scale-105"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-black/75" />

                    {/* Center Live Stage Card + Join CTA */}
                    <div className="relative z-10 h-full w-full flex flex-col items-center justify-center px-6 text-center space-y-4">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#FE2C55] text-white text-[11px] font-black">
                          <Radio className="w-3.5 h-3.5 animate-pulse" />
                          LIVE مباشر
                        </span>
                        <span className="text-white/85 font-mono-num inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-amber-300" />
                          {live.viewerCount} مشاهد
                        </span>
                        {live.isLocked && (
                          <span className="text-amber-300 inline-flex items-center gap-1 text-[11px]">
                            <Lock className="w-3.5 h-3.5" />
                            {live.lockType === 'ticket' ? `${live.ticketPriceNxc || 25} NXC` : 'برمز'}
                          </span>
                        )}
                      </div>

                      <div className="relative">
                        <div className="w-28 h-28 rounded-full bg-gradient-to-tr from-[#FE2C55] via-[#E1306C] to-[#FCAF45] p-[3px] shadow-[0_0_45px_rgba(254,44,85,0.55)]">
                          <img
                            src={live.hostAvatar || live.coverUrl || NOX_ASSETS.emblem}
                            alt={live.hostName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full rounded-full object-cover bg-black"
                          />
                        </div>
                        {live.pkEnabled && (
                          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black inline-flex items-center gap-1 shadow">
                            <Swords className="w-3 h-3" />
                            تحدي PK
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 max-w-xs">
                        <h2 className="text-base font-extrabold text-white line-clamp-2 drop-shadow">{live.title}</h2>
                        <p className="text-xs text-white/80">
                          {live.hostName} · {LIVE_CATEGORY_LABELS[live.category || 'chat']} · {live.mode === 'group' ? 'بث جماعي' : 'بث فردي'}
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setOverlayLiveSession(live)}
                          className="px-6 py-3 rounded-full bg-nox-gradient hover:opacity-95 text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-[0_0_28px_rgba(225,48,108,0.65)] active:scale-95 transition-transform"
                        >
                          <Flame className="w-4 h-4" />
                          <span>دخول البث المباشر ⚡</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setOverlayStartLive(true)}
                          className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Radio className="w-3.5 h-3.5 text-[#FE2C55]" />
                          <span>ابدأ بثك</span>
                        </button>
                      </div>
                    </div>

                    {/* Right-Hand TikTok Action Column for Live Card */}
                    <div className="absolute bottom-20 left-3 flex flex-col items-center gap-3.5 z-10">
                      <div className="relative mb-1">
                        <img
                          src={live.hostAvatar || NOX_ASSETS.emblem}
                          alt={live.hostName}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-full object-cover border-2 border-[#FE2C55] shadow-md"
                        />
                        {!isFollowedHost && (
                          <button
                            type="button"
                            onClick={async () => {
                              setFollowedCreators((prev) => new Set(prev).add(live.hostUid));
                              if (session.authMode === 'firebase' && live.hostUid !== session.uid) {
                                await followUser(session.profile, live.hostUid, session.token).catch(() => {});
                              }
                            }}
                            aria-label="متابعة المذيع"
                            className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#FE2C55] text-white flex items-center justify-center shadow cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setOverlayLiveSession(live)}
                        className="flex flex-col items-center gap-0.5 text-white cursor-pointer"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
                          <Heart className="w-6 h-6 text-[#FE2C55] fill-[#FE2C55]" />
                        </span>
                        <span className="text-[11px] font-bold font-mono-num">{formatCompactCount(live.likesCount || 0)}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOverlayLiveSession(live)}
                        className="flex flex-col items-center gap-0.5 text-amber-300 cursor-pointer"
                      >
                        <span className="w-11 h-11 rounded-full bg-amber-500/20 border border-amber-400/45 flex items-center justify-center">
                          <Gift className="w-6 h-6" />
                        </span>
                        <span className="text-[10px] font-bold font-mono-num">{formatCompactCount(live.totalGiftsNxc)}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(live.title);
                          setBanner('تم نسخ رابط البث المباشر للمشاركة.');
                        }}
                        className="flex flex-col items-center gap-0.5 text-white cursor-pointer"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
                          <Share2 className="w-6 h-6" />
                        </span>
                        <span className="text-[10px] font-semibold">مشاركة</span>
                      </button>
                    </div>

                    {/* Bottom Host Caption inside Live Preview */}
                    <div className="pointer-events-none absolute bottom-5 right-4 left-20 space-y-1 text-right z-10">
                      <div className="text-sm font-extrabold text-white">@{live.hostUsername} · {live.hostName}</div>
                      <p className="text-xs text-white/80 line-clamp-1">{live.title}</p>
                    </div>
                  </div>
                );
              }

              const vid = slide.video;
              const unlocked = isVideoUnlocked(vid);
              const isPaidVideo = Boolean(vid.isPaid && (vid.priceNxc || 0) > 0);
              const isPaused = pausedIds.has(vid.id);
              const isLiked = likedIds.has(vid.id);
              const isSaved = savedIds.has(vid.id);
              const isFollowed = followedCreators.has(vid.authorUid) || vid.authorUid === session.uid;
              const hostLiveSession = liveByHostUid.get(vid.authorUid);
              const price = Math.max(1, Math.round(vid.priceNxc || 0));
              const hasEnoughBalance =
                vid.id.startsWith('showcase_') && session.authMode === 'firebase'
                  ? true
                  : (walletBalanceNxc ?? 0) >= price;

              return (
                <div
                  key={slide.id}
                  ref={(el) => {
                    slideRefs.current[idx] = el;
                  }}
                  data-index={idx}
                  className="relative h-full w-full snap-start snap-always shrink-0 bg-black overflow-hidden"
                >
                {/* Media Layer (Locked Paid Reels render blurred cover only — no <video> playback until paid) */}
                <div
                  onClick={() => handleSlideTap(vid)}
                  className={`absolute inset-0 w-full h-full ${unlocked ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {!unlocked ? (
                    <img
                      src={vid.posterUrl}
                      alt={vid.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover blur-2xl scale-110 brightness-[0.42]"
                    />
                  ) : vid.videoUrl ? (
                    <video
                      ref={(el) => {
                        videoRefs.current[vid.id] = el;
                      }}
                      src={vid.videoUrl}
                      poster={vid.posterUrl}
                      autoPlay={idx === activeIndex && autoplay}
                      muted={muted}
                      loop
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={vid.posterUrl}
                      alt={vid.title}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover transition-transform duration-700 ${
                        idx === activeIndex && !isPaused ? 'scale-[1.03]' : 'scale-100'
                      }`}
                    />
                  )}

                  {/* Measured TikTok Scrim */}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-black/35" />

                  {/* Play / Pause Center Indicator */}
                  {unlocked && isPaused && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/25 flex items-center justify-center text-white shadow-xl">
                        <Play className="w-7 h-7 fill-white" />
                      </div>
                    </div>
                  )}

                  {/* Double-Tap Heart Burst */}
                  {unlocked && heartBurstId === vid.id && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center animate-bounce">
                      <Heart className="w-24 h-24 text-[#FE2C55] fill-[#FE2C55] drop-shadow-[0_0_24px_rgba(254,44,85,0.8)]" />
                    </div>
                  )}
                </div>

                {/* Paid Reel Paywall Gate Overlay (Blocks viewing until unlocked) */}
                {!unlocked && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center px-6 pb-20">
                    <div className="w-full max-w-[310px] rounded-3xl bg-[#120822]/90 backdrop-blur-xl border border-amber-400/40 p-5 text-center space-y-3.5 shadow-[0_0_50px_rgba(245,158,11,0.28)]">
                      <div className="w-14 h-14 mx-auto rounded-full bg-gradient-to-tr from-[#F59E0B] via-[#E1306C] to-[#833AB4] p-[2px] shadow-lg">
                        <div className="w-full h-full rounded-full bg-[#120822] flex items-center justify-center">
                          <Lock className="w-6 h-6 text-amber-300" />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-300">
                          <Coins className="w-3.5 h-3.5" />
                          <span>فيديو ريلز مدفوع وحصري</span>
                        </div>
                        <h3 className="text-sm font-extrabold text-white line-clamp-2">{vid.title}</h3>
                        <p className="text-[11px] text-white/70">
                          هذا المحتوى مقفل — ادفع لفتحه ومشاهدته بالكامل الآن
                        </p>
                      </div>

                      <div className="rounded-2xl bg-black/45 border border-white/10 px-3 py-2.5 flex items-center justify-between text-xs">
                        <span className="text-white/70">سعر الفتح</span>
                        <span className="font-mono-num font-black text-amber-300 text-sm">
                          {price} NXC
                        </span>
                      </div>

                      {typeof walletBalanceNxc === 'number' && (
                        <div className="text-[11px] text-white/70 font-mono-num">
                          رصيدك المتاح: <span className="text-white font-bold">{walletBalanceNxc} NXC</span>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={unlockingId === vid.id}
                        onClick={() => handleUnlockVideo(vid)}
                        className="w-full py-3 px-4 rounded-full bg-gradient-to-r from-[#F59E0B] via-[#E1306C] to-[#C026D3] hover:opacity-95 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-95 transition-transform disabled:opacity-60"
                      >
                        <Unlock className="w-4 h-4" />
                        <span>
                          {unlockingId === vid.id
                            ? 'جارٍ الدفع والفتح...'
                            : `ادفع وافتح الفيديو (${price} NXC)`}
                        </span>
                      </button>

                      {!hasEnoughBalance && onOpenWallet && (
                        <button
                          type="button"
                          onClick={onOpenWallet}
                          className="w-full py-2 rounded-full bg-white/10 hover:bg-white/20 text-amber-200 text-[11px] font-bold cursor-pointer"
                        >
                          رصيدك غير كافٍ — اشحن محفظتك الآن
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Right-Hand TikTok Vertical Action Column (Positioned left in RTL) */}
                <div className="absolute bottom-16 left-3 flex flex-col items-center gap-3.5 z-10">
                  {/* Creator Avatar + LIVE Pulse Ring (if streaming live) + Quick Follow (+) */}
                  <div className="relative mb-1">
                    {hostLiveSession ? (
                      <button
                        type="button"
                        onClick={() => setOverlayLiveSession(hostLiveSession)}
                        title="يشاهد البث المباشر الآن — اضغط للدخول"
                        className="relative block cursor-pointer"
                      >
                        <span className="block p-[2px] rounded-full bg-gradient-to-tr from-[#FE2C55] via-[#E1306C] to-[#FCAF45] animate-pulse">
                          <img
                            src={vid.authorAvatar || NOX_ASSETS.emblem}
                            alt={vid.authorName}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.src = NOX_ASSETS.emblem;
                            }}
                            className="w-11 h-11 rounded-full object-cover border border-black"
                          />
                        </span>
                        <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#FE2C55] text-[8px] font-black text-white tracking-wider shadow">
                          LIVE
                        </span>
                      </button>
                    ) : (
                      <>
                        <img
                          src={vid.authorAvatar || NOX_ASSETS.emblem}
                          alt={vid.authorName}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src = NOX_ASSETS.emblem;
                          }}
                          className="w-11 h-11 rounded-full object-cover border-2 border-white shadow-md"
                        />
                        {!isFollowed && (
                          <button
                            type="button"
                            onClick={() => handleFollowCreator(vid)}
                            aria-label="متابعة صانع المحتوى"
                            className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#FE2C55] text-white flex items-center justify-center shadow cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isFollowed && vid.authorUid !== session.uid && (
                          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {/* Like */}
                  <button
                    type="button"
                    onClick={() => handleLikeVideo(vid)}
                    className="flex flex-col items-center gap-0.5 text-white cursor-pointer group"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center group-active:scale-125 transition-transform">
                      <Heart
                        className={`w-7 h-7 transition-colors ${
                          isLiked ? 'text-[#FE2C55] fill-[#FE2C55]' : 'text-white'
                        }`}
                      />
                    </span>
                    <span className="text-[11px] font-bold font-mono-num tabular-nums drop-shadow">
                      {formatCompactCount(vid.likesCount)}
                    </span>
                  </button>

                  {/* Comments */}
                  <button
                    type="button"
                    onClick={openCommentsForCurrent}
                    className="flex flex-col items-center gap-0.5 text-white cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center">
                      <MessageCircle className="w-7 h-7 fill-white/10" />
                    </span>
                    <span className="text-[11px] font-bold font-mono-num tabular-nums drop-shadow">
                      {formatCompactCount(vid.commentsCount)}
                    </span>
                  </button>

                  {/* Bookmark / Save */}
                  <button
                    type="button"
                    onClick={() =>
                      setSavedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(vid.id)) next.delete(vid.id);
                        else next.add(vid.id);
                        return next;
                      })
                    }
                    className="flex flex-col items-center gap-0.5 text-white cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center">
                      <Bookmark
                        className={`w-6 h-6 ${isSaved ? 'text-[#FCAF45] fill-[#FCAF45]' : 'text-white'}`}
                      />
                    </span>
                    <span className="text-[10px] font-semibold drop-shadow">حفظ</span>
                  </button>

                  {/* Gift */}
                  <button
                    type="button"
                    onClick={() => setShowGiftTray(!showGiftTray)}
                    className="flex flex-col items-center gap-0.5 text-amber-300 cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-full bg-amber-500/20 border border-amber-400/45 flex items-center justify-center">
                      <Gift className="w-6 h-6" />
                    </span>
                    <span className="text-[10px] font-bold drop-shadow">هدية</span>
                  </button>

                  {/* Share */}
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(vid.title);
                      setBanner('تم نسخ رابط الريلز للمشاركة.');
                    }}
                    className="flex flex-col items-center gap-0.5 text-white cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center">
                      <Share2 className="w-6 h-6" />
                    </span>
                    <span className="text-[10px] font-semibold drop-shadow">مشاركة</span>
                  </button>

                  {/* Sound Mute Toggle */}
                  <button
                    type="button"
                    onClick={() => setMuted(!muted)}
                    className="w-9 h-9 rounded-full bg-black/50 border border-white/20 flex items-center justify-center text-white cursor-pointer"
                    title={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                  >
                    {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>

                  {/* Spinning TikTok Vinyl Audio Disc */}
                  <div
                    className={`w-10 h-10 rounded-full bg-gradient-to-tr from-zinc-900 via-zinc-700 to-zinc-900 border-2 border-zinc-500/80 p-1.5 shadow-lg ${
                      !isPaused && idx === activeIndex ? 'animate-spin' : ''
                    }`}
                    style={{ animationDuration: '5s' }}
                  >
                    <img
                      src={vid.authorAvatar || NOX_ASSETS.emblem}
                      alt="sound"
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover"
                    />
                  </div>
                </div>

                {/* Bottom Caption, Creator & Sound Overlay */}
                <div className="pointer-events-none absolute bottom-5 right-4 left-20 space-y-1.5 text-right z-10">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-extrabold text-white drop-shadow">
                      @{vid.authorUsername}
                    </span>
                    <BadgeCheck className="w-4 h-4 text-[#20D5EC] shrink-0" />
                    <span className="text-xs text-white/75">· {vid.authorName}</span>
                    {isPaidVideo && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-300 bg-black/55 px-2 py-0.5 rounded-full border border-amber-400/40 font-mono-num">
                        {unlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                        {unlocked ? `مفتوح · ${price} NXC` : `${price} NXC`}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-white line-clamp-2 drop-shadow">{vid.title}</p>
                  {vid.description && (
                    <p className="text-xs text-white/85 line-clamp-2 drop-shadow">{vid.description}</p>
                  )}
                  <div className="flex items-center gap-2 text-xs text-amber-200 pt-0.5">
                    <Music2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-medium">{vid.soundTitle}</span>
                  </div>
                </div>

                {/* Bottom TikTok Progress Line */}
                <div className="pointer-events-none absolute bottom-0 inset-x-0 h-[3px] bg-white/20 z-20">
                  <div
                    className="h-full bg-white transition-[width] duration-150 ease-linear"
                    style={{ width: `${idx === activeIndex ? progressPct : 0}%` }}
                  />
                </div>
                </div>
              );
            })
          )}
        </div>

        {/* Quick Play/Pause pill indicator on mobile swipe edge */}
        <button
          type="button"
          onClick={() => currentVideo && handleSlideTap(currentVideo)}
          className="hidden"
          aria-hidden="true"
        >
          {currentVideo && pausedIds.has(currentVideo.id) ? <Play /> : <Pause />}
        </button>

        {/* Gift Quick Selector Tray */}
        {showGiftTray && currentVideo && (
          <div className="absolute bottom-20 right-4 left-20 z-30 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-2xl p-3 space-y-2 shadow-2xl">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--nox-text)]">
              <span>إرسال هدية لـ {currentVideo.authorName}</span>
              <button type="button" onClick={() => setShowGiftTray(false)} className="text-[var(--nox-muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {gifts.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleGiftCreator(g)}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-[11px] text-[var(--nox-text)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{g.name}</span>
                  <span className="text-amber-600 dark:text-amber-400 font-mono-num">{g.priceNxc} NXC</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* TikTok Slide-Up Comments Sheet */}
        {commentsOpen && currentVideo && (
          <div className="absolute inset-x-0 bottom-0 h-[66%] z-30 bg-[var(--nox-surface)] border-t border-[var(--nox-border)] rounded-t-3xl flex flex-col shadow-2xl">
            <div className="w-10 h-1 bg-[var(--nox-border)] rounded-full mx-auto mt-2.5" />
            <div className="px-4 py-2.5 border-b border-[var(--nox-border)] flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--nox-text)] tabular-nums">
                التعليقات ({currentComments.length})
              </span>
              <button
                type="button"
                onClick={() => setCommentsOpen(false)}
                className="p-1.5 text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {loadingComments ? (
                <p className="text-xs text-[var(--nox-muted)] text-center py-6">جارٍ تحميل التعليقات...</p>
              ) : currentComments.length === 0 ? (
                <p className="text-xs text-[var(--nox-muted)] text-center py-8">كن أول من يعلّق على هذا الريلز!</p>
              ) : (
                currentComments.map((c) => (
                  <div key={c.id} className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl p-2.5 text-xs space-y-1">
                    <span className="font-bold text-[var(--nox-text)]">
                      {c.authorName}{' '}
                      <span className="text-[var(--nox-muted)] font-normal">@{c.authorUsername}</span>
                    </span>
                    <p className="text-[var(--nox-text)] opacity-90 leading-relaxed">{c.content}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddComment} className="p-3 border-t border-[var(--nox-border)] flex items-center gap-2 bg-[var(--nox-bg)]">
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="أضف تعليقاً..."
                className="flex-1 bg-[var(--nox-surface)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-full px-4 py-2 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
              />
              <button
                type="submit"
                className="w-9 h-9 rounded-full bg-nox-gradient text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* Playlist Quick-Jump Drawer */}
        {showPlaylistDrawer && (
          <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-md flex flex-col">
            <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between text-white">
              <span className="text-sm font-bold">
                {feedTab === 'live'
                  ? `البثوث المباشرة النشطة (${feedSlides.length})`
                  : `قائمة مقاطع الريلز والبث (${feedSlides.length})`}
              </span>
              <button
                type="button"
                onClick={() => setShowPlaylistDrawer(false)}
                className="p-2 rounded-full bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {feedSlides.map((s, idx) =>
                s.kind === 'live' ? (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setShowPlaylistDrawer(false);
                      setOverlayLiveSession(s.live);
                    }}
                    className="w-full flex items-center gap-3 p-2.5 rounded-xl border border-[#FE2C55]/50 bg-[#FE2C55]/10 hover:bg-[#FE2C55]/20 text-right cursor-pointer"
                  >
                    <img
                      src={s.live.hostAvatar || s.live.coverUrl || NOX_ASSETS.liveStage}
                      alt={s.live.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-16 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1 text-white">
                      <div className="text-[10px] font-black text-[#FE2C55] flex items-center gap-1">
                        <Radio className="w-3 h-3" /> LIVE مباشر
                      </div>
                      <div className="text-xs font-bold truncate">{s.live.title}</div>
                      <div className="text-[11px] text-white/65 truncate">{s.live.hostName}</div>
                      <div className="text-[11px] text-amber-300 font-mono-num mt-0.5">
                        {s.live.viewerCount} مشاهد · 💎 {s.live.totalGiftsNxc} NXC
                      </div>
                    </div>
                  </button>
                ) : (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setShowPlaylistDrawer(false);
                      scrollToIndex(idx);
                    }}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-right cursor-pointer ${
                      idx === activeIndex
                        ? 'bg-white/15 border-[#FE2C55]'
                        : 'bg-white/5 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <img
                      src={s.video.posterUrl}
                      alt={s.video.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-16 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1 text-white">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-bold truncate">{s.video.title}</div>
                        {s.video.isPaid && (s.video.priceNxc || 0) > 0 && (
                          <span className="text-[10px] font-black text-amber-300 font-mono-num shrink-0 inline-flex items-center gap-1">
                            {isVideoUnlocked(s.video) ? (
                              <Unlock className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Lock className="w-3 h-3 text-amber-300" />
                            )}
                            {s.video.priceNxc} NXC
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-white/65 truncate">@{s.video.authorUsername}</div>
                      <div className="text-[11px] text-pink-400 font-mono-num mt-0.5">
                        {s.video.likesCount} إعجاب · {s.video.commentsCount} تعليق
                      </div>
                    </div>
                  </button>
                ),
              )}
            </div>
          </div>
        )}
      </div>

      {/* Desktop Floating Up / Down TikTok Navigation Arrows beside the 9:16 Stage */}
      <div className="hidden md:flex flex-col gap-3 fixed left-8 top-1/2 -translate-y-1/2 z-20">
        <button
          type="button"
          onClick={goPrev}
          disabled={activeIndex === 0}
          aria-label="السابق"
          title="السابق (سهم للأعلى)"
          className="w-12 h-12 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-[#FE2C55] text-[var(--nox-text)] flex items-center justify-center shadow-lg disabled:opacity-30 cursor-pointer transition-all"
        >
          <ChevronUp className="w-6 h-6" />
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={activeIndex >= feedSlides.length - 1}
          aria-label="التالي"
          title="التالي (سهم للأسفل)"
          className="w-12 h-12 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-[#FE2C55] text-[var(--nox-text)] flex items-center justify-center shadow-lg disabled:opacity-30 cursor-pointer transition-all"
        >
          <ChevronDown className="w-6 h-6" />
        </button>
      </div>

      {/* Upload Reel Modal */}
      {showUpload && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleUpload}
            className="w-full max-w-md bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#E1306C]" />
                نشر ريلز جديد في NOX
              </h2>
              <button
                type="button"
                onClick={() => setShowUpload(false)}
                className="p-1.5 rounded-full text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="عنوان الفيديو"
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
            />
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="الوصف والوسوم #..."
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none resize-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={soundTitle}
                onChange={(e) => setSoundTitle(e.target.value)}
                placeholder="اسم الصوت"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
              <input
                type="text"
                value={trimRange}
                onChange={(e) => setTrimRange(e.target.value)}
                placeholder="قص 00:00 - 00:30"
                className="bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
              />
            </div>
            <div className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--nox-text)] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-500" />
                  <span>نوع الوصول للريلز</span>
                </span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setIsPaidReel(false)}
                    className={`px-3 py-1 rounded-full font-bold cursor-pointer ${
                      !isPaidReel
                        ? 'bg-[#E1306C] text-white'
                        : 'bg-[var(--nox-surface)] text-[var(--nox-muted)] border border-[var(--nox-border)]'
                    }`}
                  >
                    مجاني
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPaidReel(true)}
                    className={`px-3 py-1 rounded-full font-bold cursor-pointer inline-flex items-center gap-1 ${
                      isPaidReel
                        ? 'bg-amber-500 text-white'
                        : 'bg-[var(--nox-surface)] text-[var(--nox-muted)] border border-[var(--nox-border)]'
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    مدفوع
                  </button>
                </div>
              </div>

              {isPaidReel && (
                <div className="space-y-2 pt-1 border-t border-[var(--nox-border)]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[10, 25, 50, 100, 250].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPaidPriceNxc(preset)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold cursor-pointer ${
                          paidPriceNxc === preset
                            ? 'bg-amber-500 text-white'
                            : 'bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)]'
                        }`}
                      >
                        {preset} NXC
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-[var(--nox-muted)] shrink-0">سعر الفتح (NXC):</label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={paidPriceNxc}
                      onChange={(e) => setPaidPriceNxc(Math.max(1, Number(e.target.value) || 1))}
                      className="flex-1 bg-[var(--nox-surface)] border border-amber-500/50 rounded-xl px-3 py-1.5 text-xs font-mono-num text-[var(--nox-text)] outline-none"
                    />
                  </div>
                  <p className="text-[10px] text-amber-600 dark:text-amber-300 leading-relaxed">
                    لن يتمكن المشاهد من فتح وتشغيل هذا الريلز إلا بعد دفع {paidPriceNxc} NXC، وتصل الأرباح إلى محفظتك والماس تلقائياً.
                  </p>
                </div>
              )}
            </div>

            <label className="block p-3 rounded-xl bg-[var(--nox-bg)] border border-dashed border-[var(--nox-border)] hover:border-[#E1306C] text-xs text-center text-[var(--nox-muted)] cursor-pointer transition-colors">
              {videoFile ? videoFile.name : 'اختر ملف فيديو MP4/WebM أو صورة غلاف'}
              <input
                type="file"
                accept="video/mp4,video/webm,image/*"
                className="hidden"
                onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
              />
            </label>
            <button
              type="submit"
              disabled={uploading}
              className="w-full py-2.5 rounded-full bg-nox-gradient hover:opacity-95 text-white font-bold text-xs cursor-pointer disabled:opacity-60"
            >
              {uploading ? 'جارٍ الرفع...' : isPaidReel ? `نشر كـ ريلز مدفوع (${paidPriceNxc} NXC)` : 'نشر الفيديو'}
            </button>
          </form>
        </div>
      )}

      {/* Embedded Super Live Room / Go-Live Modal launched directly inside TikTok Reels */}
      {(overlayLiveSession || overlayStartLive) && (
        <LiveModule
          session={session}
          gifts={gifts}
          walletBalanceNxc={walletBalanceNxc}
          onRefreshWallet={onRefreshWallet}
          onOpenWallet={onOpenWallet}
          initialSession={overlayLiveSession}
          autoOpenStartModal={overlayStartLive}
          embeddedOverlay
          onExitRoom={() => {
            setOverlayLiveSession(null);
            setOverlayStartLive(false);
            void loadLiveSessions();
          }}
        />
      )}
    </div>
  );
}
