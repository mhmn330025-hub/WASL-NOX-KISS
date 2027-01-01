import React, { useEffect, useMemo, useState } from 'react';
import {
  Coins,
  Crown,
  Gift,
  MessageCircle,
  Palmtree,
  Plus,
  Radio,
  Search,
  Shuffle,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AppLang, WesalUser } from '../../types/wesal';
import { NoxOverviewResponse, NoxRoomListItem, NoxRoomState } from '../../types/nox';
import { apiFetch } from '../../lib/api';
import { AvatarWithFrame } from '../AvatarWithFrame';
import { NoxRoomStage } from './NoxRoomStage';
import { NoxWalletLevelsPanel } from './NoxWalletLevelsModal';
import { NoxHostAdminPanel } from './NoxHostAdminPanel';
import { NoxCharacterStudioModal } from './NoxCharacterStudioModal';
import { NoxGiftArtwork, NoxLevelBadge, getNoxBackgroundStyle } from './noxVisuals';

interface NoxKissViewProps {
  lang: AppLang;
  currentUser: WesalUser;
  wsEvents: any[];
  unreadDmCount: number;
  onOpenPrivateChat: (targetUserId?: string) => void;
  onRefreshCore: () => void;
}

export const NoxKissView: React.FC<NoxKissViewProps> = ({
  lang,
  currentUser,
  wsEvents,
  unreadDmCount,
  onOpenPrivateChat,
  onRefreshCore,
}) => {
  const [showSplash, setShowSplash] = useState(true);
  const [subTab, setSubTab] = useState<'rooms' | 'gifts' | 'wallet' | 'host_admin'>('rooms');
  const [worldFilter, setWorldFilter] = useState<'all' | 'lounge' | 'beach'>('all');
  const [overview, setOverview] = useState<NoxOverviewResponse | null>(null);
  const [rooms, setRooms] = useState<NoxRoomListItem[]>([]);
  const [activeRoomState, setActiveRoomState] = useState<NoxRoomState | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Character Card Studio Modal
  const [studioOpen, setStudioOpen] = useState(false);

  // Create Room Modal (Hosts / Admin)
  const [createOpen, setCreateOpen] = useState(false);
  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [newRoomCat, setNewRoomCat] = useState('lounge');
  const [newRoomWorld, setNewRoomWorld] = useState<'lounge' | 'beach'>('lounge');
  const [newRoomPreset, setNewRoomPreset] = useState('obsidian_gold');

  useEffect(() => {
    const t = setTimeout(() => setShowSplash(false), 950);
    return () => clearTimeout(t);
  }, []);

  const loadAll = async () => {
    try {
      const [ov, rm] = await Promise.all([
        apiFetch<NoxOverviewResponse>('/nox/overview'),
        apiFetch<{ rooms: NoxRoomListItem[] }>(`/nox/rooms?q=${encodeURIComponent(searchQ)}&category=${encodeURIComponent(category)}`),
      ]);
      setOverview(ov);
      setRooms(rm.rooms || []);
      if (ov.currentRoomId && !activeRoomState) {
        const st = await apiFetch<{ roomState: NoxRoomState }>(`/nox/rooms/${ov.currentRoomId}`).catch(() => null);
        if (st?.roomState) setActiveRoomState(st.roomState);
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [category]);

  const refreshActiveRoom = async () => {
    if (!activeRoomState?.room.id) return;
    const res = await apiFetch<{ roomState: NoxRoomState }>(`/nox/rooms/${activeRoomState.room.id}`).catch(() => null);
    if (res?.roomState) setActiveRoomState(res.roomState);
  };

  const handleJoinRoom = async (roomId: string) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ roomState: NoxRoomState }>(`/nox/rooms/${roomId}/join`, { method: 'POST' });
      setActiveRoomState(res.roomState);
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
      setTimeout(() => setErrorMsg(null), 5000);
    }
  };

  const handleRandomHop = async () => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ roomState: NoxRoomState }>('/nox/rooms/random-hop', { method: 'POST' });
      setActiveRoomState(res.roomState);
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
      setTimeout(() => setErrorMsg(null), 5000);
    }
  };

  const handleLeaveRoom = async () => {
    if (!activeRoomState) return;
    await apiFetch(`/nox/rooms/${activeRoomState.room.id}/leave`, { method: 'POST' }).catch(() => {});
    setActiveRoomState(null);
    loadAll();
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ roomState: NoxRoomState }>('/nox/rooms', {
        method: 'POST',
        body: JSON.stringify({
          title: newRoomTitle,
          description: newRoomDesc,
          category: newRoomCat,
          worldType: newRoomWorld,
          backgroundPreset: newRoomWorld === 'beach' ? 'tropical_lagoon' : newRoomPreset,
        }),
      });
      setCreateOpen(false);
      setNewRoomTitle('');
      setNewRoomDesc('');
      setActiveRoomState(res.roomState);
      loadAll();
    } catch (err: any) {
      setErrorMsg(err.message);
      setTimeout(() => setErrorMsg(null), 5000);
    }
  };

  const filteredRooms = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return rooms.filter((r) => {
      if (worldFilter !== 'all' && (r.worldType || 'lounge') !== worldFilter) return false;
      if (q && !r.title.toLowerCase().includes(q) && !r.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rooms, searchQ, worldFilter]);

  const totalOnlineInRooms = useMemo(() => rooms.reduce((acc, r) => acc + (r.memberCount || 0), 0), [rooms]);
  const beachRoomCount = useMemo(() => rooms.filter((r) => r.worldType === 'beach').length, [rooms]);

  if (showSplash) {
    return (
      <div
        className="w-full rounded-3xl nox-double-gold min-h-[calc(100vh-7.5rem)] flex flex-col items-center justify-center p-8 text-center text-white relative overflow-hidden"
        style={getNoxBackgroundStyle('obsidian_gold')}
      >
        <div className="w-20 h-20 rounded-3xl nox-gold-cta flex items-center justify-center shadow-2xl mb-4 animate-pulse">
          <Crown className="w-10 h-10 text-[#0B0D14]" />
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-black tracking-wider text-amber-200">NOX KISS</h1>
        <p className="text-xs sm:text-sm text-purple-200 mt-2 max-w-md">
          {lang === 'ar'
            ? 'عالم 2D الفاخر لكروت الشخصيات ولعبة Spin the Bottle وغرف الشاطئ داخل وصال'
            : 'Luxury 2D Player Cards, Spin the Bottle & Beach World inside WESAL'}
        </p>
        <button
          type="button"
          onClick={() => setShowSplash(false)}
          className="mt-6 px-6 py-2.5 rounded-full nox-gold-cta text-xs font-extrabold cursor-pointer shadow-xl"
        >
          {lang === 'ar' ? 'دخول اللوبي الآن' : 'Enter Lobby'}
        </button>
      </div>
    );
  }

  if (loading || !overview) {
    return (
      <div className="nox-surface-dark rounded-3xl p-8 text-center text-slate-300 text-sm">
        {lang === 'ar' ? 'جاري تحميل عالم NOX KISS...' : 'Loading NOX KISS...'}
      </div>
    );
  }

  // Active Room Stage (2D Player Cards + Spin the Bottle + Floating Private Chat)
  if (activeRoomState) {
    return (
      <NoxRoomStage
        lang={lang}
        currentUser={currentUser}
        roomState={activeRoomState}
        overview={overview}
        wsEvents={wsEvents}
        unreadDmCount={unreadDmCount}
        onRefreshRoom={refreshActiveRoom}
        onRefreshOverview={() => {
          loadAll();
          onRefreshCore();
        }}
        onLeaveRoom={handleLeaveRoom}
        onRandomHop={handleRandomHop}
        onOpenPrivateChat={onOpenPrivateChat}
        onOpenWalletTab={() => {
          setActiveRoomState(null);
          setSubTab('wallet');
        }}
      />
    );
  }

  return (
    <div className="space-y-5 text-slate-100">
      {/* NOX KISS LUXURY 2D VIRTUAL LOBBY HERO */}
      <section
        className="rounded-3xl p-5 sm:p-6 nox-double-gold shadow-2xl relative overflow-hidden"
        style={getNoxBackgroundStyle(worldFilter === 'beach' ? 'tropical_lagoon' : 'obsidian_gold', undefined, worldFilter === 'beach' ? 'beach' : 'lounge')}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center flex-wrap gap-2">
              <span className="px-2.5 py-1 rounded-lg nox-gold-cta text-xs font-black tracking-wider">NOX KISS</span>
              <span className="text-[11px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 rounded-lg">
                {totalOnlineInRooms}/200 {lang === 'ar' ? 'لاعب متصل' : 'Online'}
              </span>
              <NoxLevelBadge level={overview.levels.progress.level} lang={lang} />
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              {worldFilter === 'beach'
                ? lang === 'ar'
                  ? 'عالم شاطئ NOX الليلي — غرف الشاطئ والرقص'
                  : 'NOX Beach World — Lagoon & Dance Rooms'
                : lang === 'ar'
                ? 'اللوبي الرئيسي · Spin the Bottle وكروت الشخصيات 2D'
                : 'Virtual Lobby · 2D Player Cards & Spin the Bottle'}
            </h2>
            <p className="text-xs text-slate-300 max-w-xl">
              {lang === 'ar'
                ? '20 غرفة حية (10 مقاعد لكل غرفة) · كروت شخصيات مزدوجة الإطار الذهبي · دردشة خاصة عائمة ومكالمات Agora.'
                : '20 live multiplayer rooms (10 seats max/room) · Double-gold 2D Player Cards · Floating Private Chat & Agora Calls.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStudioOpen(true)}
              className="min-h-[42px] px-4 rounded-2xl bg-black/70 hover:bg-black/85 border border-[#D4AF37]/65 text-xs font-extrabold text-amber-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#D4AF37]" />
              <span>{lang === 'ar' ? 'استوديو الكارت' : 'Card Studio'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('wallet')}
              className="min-h-[42px] px-4 rounded-2xl bg-black/65 border border-[#D4AF37]/50 text-xs font-mono-num font-extrabold text-amber-300 inline-flex items-center gap-2 cursor-pointer"
            >
              <Coins className="w-4 h-4 text-[#D4AF37]" />
              <span>{overview.wallet.nxc_balance.toLocaleString()} NXC</span>
            </button>

            <button
              type="button"
              onClick={handleRandomHop}
              className="min-h-[42px] px-4 rounded-2xl nox-purple-emerald-cta text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
            >
              <Shuffle className="w-4 h-4" />
              <span>{lang === 'ar' ? 'دخول عشوائي' : 'Random Room'}</span>
            </button>

            {(overview.hostProfile || currentUser.adminRole) && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="min-h-[42px] px-4 rounded-2xl nox-gold-cta text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'ar' ? 'إنشاء غرفة' : 'Create Room'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-white/10">
          {[
            { id: 'rooms', ar: `الغرف (${rooms.length})`, en: `Rooms (${rooms.length})`, icon: <Radio className="w-4 h-4" /> },
            { id: 'gifts', ar: `متجر الـ ${overview.gifts.length} هدية`, en: `${overview.gifts.length} Gifts`, icon: <Gift className="w-4 h-4" /> },
            { id: 'wallet', ar: 'المحفظة والمستويات وكشف ID', en: 'Wallet, Levels & ID Reveal', icon: <Wallet className="w-4 h-4" /> },
            { id: 'host_admin', ar: 'المضيف والإدارة', en: 'Host & Admin', icon: <Crown className="w-4 h-4" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as any)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 border cursor-pointer transition-all ${
                subTab === tab.id
                  ? 'nox-gold-cta border-transparent shadow-md'
                  : 'bg-black/50 border-white/15 text-slate-200 hover:border-purple-400/50'
              }`}
            >
              {tab.icon}
              <span>{lang === 'ar' ? tab.ar : tab.en}</span>
            </button>
          ))}
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-2xl bg-rose-950/90 border border-rose-500/60 px-4 py-3 text-xs font-bold text-rose-100">
          {errorMsg}
        </div>
      )}

      {/* ONLINE FRIENDS STRIP IN LOBBY */}
      {subTab === 'rooms' && overview.onlineFriends && overview.onlineFriends.length > 0 && (
        <div className="nox-surface-dark rounded-2xl p-3 border border-[#D4AF37]/25 space-y-2">
          <div className="text-[11px] font-extrabold text-amber-200 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            <span>{lang === 'ar' ? `الأصدقاء المتصلون (${overview.onlineFriends.length})` : `Online Friends (${overview.onlineFriends.length})`}</span>
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
            {overview.onlineFriends.map((fr) => (
              <div
                key={fr.id}
                className="shrink-0 p-2 rounded-xl bg-black/50 border border-white/10 flex items-center gap-2 min-w-[190px]"
              >
                <AvatarWithFrame src={fr.avatarUrl} name={fr.displayName} frame={fr.activeFrame} size="sm" isOnline={fr.isOnline} gender={fr.gender} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-white truncate">{fr.displayName}</div>
                  <div className="text-[10px] text-emerald-300 truncate">
                    {fr.activeRoomTitle ? `● ${fr.activeRoomTitle}` : lang === 'ar' ? 'متاح في وصال' : 'Online'}
                  </div>
                </div>
                {fr.activeRoomId ? (
                  <button
                    type="button"
                    onClick={() => handleJoinRoom(fr.activeRoomId!)}
                    className="px-2 py-1 rounded-lg nox-gold-cta text-[10px] font-extrabold cursor-pointer"
                  >
                    {lang === 'ar' ? 'انضمام' : 'Join'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenPrivateChat(fr.id)}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-amber-200" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1. ROOMS DIRECTORY (LOUNGE + NOX BEACH WORLD) */}
      {subTab === 'rooms' && (
        <div className="space-y-4">
          <div className="nox-surface-dark rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
            {/* World Selector Pills */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setWorldFilter('all')}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-bold cursor-pointer ${
                  worldFilter === 'all' ? 'nox-gold-cta' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {lang === 'ar' ? `كل العوالم (${rooms.length})` : `All (${rooms.length})`}
              </button>
              <button
                type="button"
                onClick={() => setWorldFilter('lounge')}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  worldFilter === 'lounge' ? 'bg-purple-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Crown className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'غرف الصالة' : 'Lounge'}</span>
              </button>
              <button
                type="button"
                onClick={() => setWorldFilter('beach')}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  worldFilter === 'beach' ? 'bg-emerald-600 text-white' : 'bg-white/5 text-emerald-200 hover:bg-emerald-950/50'
                }`}
              >
                <Palmtree className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? `شاطئ NOX (${beachRoomCount})` : `Beach World (${beachRoomCount})`}</span>
              </button>
            </div>

            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={lang === 'ar' ? 'ابحث باسم الغرفة...' : 'Search NOX rooms...'}
                className="w-full h-10 ps-9 pe-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto">
              {[
                { id: 'all', ar: 'الكل', en: 'All' },
                { id: 'vip', ar: 'VIP', en: 'VIP' },
                { id: 'music', ar: 'موسيقى', en: 'Music' },
                { id: 'lounge', ar: 'لاونج', en: 'Lounge' },
                { id: 'chill', ar: 'هادئة', en: 'Chill' },
                { id: 'games', ar: 'ألعاب', en: 'Games' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                    category === c.id ? 'bg-purple-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {lang === 'ar' ? c.ar : c.en}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredRooms.map((r) => {
              const isFull = r.memberCount >= r.maxCapacity;
              return (
                <div
                  key={r.id}
                  className="rounded-3xl overflow-hidden nox-double-gold hover:scale-[1.01] transition-all flex flex-col justify-between shadow-xl"
                  style={getNoxBackgroundStyle(r.backgroundPreset, r.backgroundUrl, r.worldType)}
                >
                  <div className="p-4 space-y-2.5 bg-gradient-to-b from-black/50 to-black/82 flex-1 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {r.worldType === 'beach' && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-600/45 border border-emerald-400/50 text-[10px] font-bold text-emerald-100 inline-flex items-center gap-1">
                              <Palmtree className="w-3 h-3" />
                              <span>Beach</span>
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-purple-600/35 border border-purple-400/50 text-[10px] font-bold uppercase text-purple-100">
                            {r.category}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md bg-black/65 border text-[11px] font-mono-num font-bold inline-flex items-center gap-1 ${
                            isFull ? 'border-rose-400/60 text-rose-300' : 'border-emerald-400/40 text-emerald-300'
                          }`}
                        >
                          <Users className="w-3 h-3" />
                          <span>
                            {r.memberCount}/{r.maxCapacity}
                          </span>
                        </span>
                      </div>

                      <h3 className="font-display font-extrabold text-base text-white">{r.title}</h3>
                      <p className="text-xs text-slate-300 line-clamp-2">{r.description}</p>

                      {r.currentTrackTitle && (
                        <div className="text-[11px] text-amber-200 bg-black/50 rounded-lg px-2.5 py-1 border border-amber-400/30 truncate">
                          ♪ {r.currentTrackTitle}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {r.previewMembers.length > 0 ? (
                          <div className="flex -space-x-2 rtl:space-x-reverse">
                            {r.previewMembers.map((pm) => (
                              <img
                                key={pm.id}
                                src={pm.avatarUrl || '/src/assets/images/wesal_brand_cover_1796437019905.jpg'}
                                alt={pm.displayName}
                                className="w-7 h-7 rounded-full object-cover border-2 border-[#0D0F17]"
                              />
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">{r.host ? r.host.displayName : 'NOX Room'}</span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isFull}
                        onClick={() => handleJoinRoom(r.id)}
                        className="min-h-[38px] px-4 rounded-xl nox-gold-cta text-xs font-extrabold disabled:opacity-45 cursor-pointer shrink-0"
                      >
                        {isFull ? (lang === 'ar' ? '10/10 ممتلئة' : '10/10 Full') : lang === 'ar' ? 'دخول الغرفة' : 'Enter Room'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. 50 GIFTS STORE CATALOG */}
      {subTab === 'gifts' && (
        <div className="nox-surface-dark rounded-3xl p-5 space-y-4">
          <div>
            <h3 className="font-display font-extrabold text-base text-amber-200">
              {lang === 'ar' ? `كتالوج هدايا NOX KISS الكامل (${overview.gifts.length} هدية)` : `Complete NOX KISS Gifts Catalog (${overview.gifts.length})`}
            </h3>
            <p className="text-xs text-slate-400">
              {lang === 'ar'
                ? 'ادخل أي غرفة لإرسال أي هدية لعضو محدد أو لجميع أعضاء الغرفة دفعة واحدة.'
                : 'Enter any room to send gifts to a member or broadcast to all members in the room.'}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
            {overview.gifts.map((g) => (
              <div
                key={g.id}
                className="p-3.5 rounded-2xl bg-[#131622] border border-white/10 hover:border-[#D4AF37]/50 transition-all flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-mono-num text-slate-400">#{g.sort_order}</span>
                  <span className="uppercase font-bold text-purple-300">{g.rarity}</span>
                </div>
                <div className="py-2 flex items-center justify-center">
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center border border-white/10"
                    style={{ background: `radial-gradient(circle, ${g.accent_color}30 0%, rgba(10,12,18,0.85) 80%)` }}
                  >
                    <NoxGiftArtwork iconKey={g.icon_key} color={g.accent_color} className="w-7 h-7" />
                  </div>
                </div>
                <div>
                  <div className="text-xs font-bold text-white truncate">{lang === 'ar' ? g.name_ar : g.name_en}</div>
                  <div className="text-[11px] font-mono-num font-extrabold text-amber-300 mt-0.5">
                    {g.nxc_price.toLocaleString()} NXC
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. NXC WALLET, LEVELS, STEALTH, GIFT HISTORY & ID REVEALS */}
      {subTab === 'wallet' && (
        <NoxWalletLevelsPanel
          lang={lang}
          overview={overview}
          onRefresh={() => {
            loadAll();
            onRefreshCore();
          }}
          onOpenPrivateChat={(uid) => onOpenPrivateChat(uid)}
        />
      )}

      {/* 4. HOST & ADMIN PANEL */}
      {subTab === 'host_admin' && (
        <NoxHostAdminPanel
          lang={lang}
          overview={overview}
          isAdmin={Boolean(currentUser.adminRole)}
          onRefresh={loadAll}
          onEnterRoom={handleJoinRoom}
        />
      )}

      {/* CHARACTER CARD STUDIO MODAL */}
      {studioOpen && (
        <NoxCharacterStudioModal
          lang={lang}
          currentUser={currentUser}
          onClose={() => setStudioOpen(false)}
          onSaved={() => {
            loadAll();
            onRefreshCore();
          }}
        />
      )}

      {/* CREATE ROOM MODAL */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateRoom} className="w-full max-w-md rounded-3xl bg-[#10131C] nox-double-gold p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-extrabold text-base text-amber-200">
                {lang === 'ar' ? 'افتتاح غرفة NOX KISS جديدة' : 'Open New NOX KISS Room'}
              </h4>
              <button type="button" onClick={() => setCreateOpen(false)} className="w-8 h-8 rounded-xl bg-white/5 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={newRoomTitle}
              onChange={(e) => setNewRoomTitle(e.target.value)}
              required
              placeholder={lang === 'ar' ? 'اسم الغرفة...' : 'Room title...'}
              className="w-full h-10 px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <textarea
              value={newRoomDesc}
              onChange={(e) => setNewRoomDesc(e.target.value)}
              rows={2}
              placeholder={lang === 'ar' ? 'وصف الغرفة...' : 'Room description...'}
              className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={newRoomWorld}
                onChange={(e) => setNewRoomWorld(e.target.value as 'lounge' | 'beach')}
                className="h-10 px-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option value="lounge">Lounge</option>
                <option value="beach">Beach World</option>
              </select>
              <select
                value={newRoomCat}
                onChange={(e) => setNewRoomCat(e.target.value)}
                className="h-10 px-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option value="lounge">Lounge</option>
                <option value="vip">VIP</option>
                <option value="music">Music</option>
                <option value="chill">Chill</option>
                <option value="games">Games</option>
              </select>
              <select
                value={newRoomPreset}
                onChange={(e) => setNewRoomPreset(e.target.value)}
                className="h-10 px-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                {overview.backgroundPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {lang === 'ar' ? p.nameAr : p.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="w-full min-h-[42px] rounded-xl nox-gold-cta text-xs font-extrabold cursor-pointer">
              {lang === 'ar' ? 'إنشاء الغرفة (السعة 10 أعضاء)' : 'Create Room (10 Capacity)'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
