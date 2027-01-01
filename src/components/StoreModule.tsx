import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Coins,
  Minus,
  Package,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  NOX_ASSETS,
  type NoxSessionUser,
  type NoxStoreCategory,
  type NoxStoreMerchant,
  type NoxStoreOrder,
  type NoxStoreOrderStatus,
  type NoxStoreProduct,
} from '../types/nox';
import {
  createStoreProduct,
  deleteStoreProduct,
  ensureStoreFlagshipSeeded,
  fetchMyStoreOrders,
  fetchStoreMerchants,
  fetchStoreProducts,
  purchaseStoreProductAtomic,
  updateStoreOrderStatus,
  uploadMediaFile,
} from '../services/noxData';
import { useI18n } from '../lib/i18n';

interface StoreModuleProps {
  session: NoxSessionUser;
  walletBalanceNxc: number;
  onRefreshWallet: () => void;
  onNavigateWallet: () => void;
  onNavigateAdmin?: () => void;
}

interface CartItem {
  product: NoxStoreProduct;
  quantity: number;
}

const PRESET_PRODUCT_IMAGES = [
  { label: 'سماعة NOX Studio ANC', url: NOX_ASSETS.storeHeadphones },
  { label: 'ساعة NOX Titan تيتانيوم', url: NOX_ASSETS.storeSmartwatch },
  { label: 'عطر Lumin Amber الملكي', url: NOX_ASSETS.storeFragrance },
  { label: 'حذاء NOX Urban الرياضي', url: NOX_ASSETS.storeSneaker },
];

const ORDER_STATUS_META: Record<NoxStoreOrderStatus, { label: string; colorClass: string }> = {
  pending: { label: 'تم التأكيد · قيد التجهيز', colorClass: 'text-amber-500' },
  processing: { label: 'جارٍ التغليف في المخزن', colorClass: 'text-sky-500' },
  shipped: { label: 'تم الشحن وفي الطريق إليك', colorClass: 'text-indigo-500' },
  delivered: { label: 'تم التسليم بنجاح ✓', colorClass: 'text-emerald-500' },
  cancelled: { label: 'ملغي', colorClass: 'text-red-500' },
};

export function StoreModule({
  session,
  walletBalanceNxc,
  onRefreshWallet,
  onNavigateWallet,
  onNavigateAdmin,
}: StoreModuleProps) {
  const { t } = useI18n();

  const [storeTab, setStoreTab] = useState<'shop' | 'orders' | 'merchant'>('shop');
  const [products, setProducts] = useState<NoxStoreProduct[]>([]);
  const [merchants, setMerchants] = useState<NoxStoreMerchant[]>([]);
  const [orders, setOrders] = useState<NoxStoreOrder[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Sort
  const [searchQ, setSearchQ] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | NoxStoreCategory>('all');
  const [selectedMerchantUid, setSelectedMerchantUid] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'popular' | 'rating' | 'price_asc' | 'price_desc'>('popular');

  // Product Detail Modal (PDP)
  const [activeProduct, setActiveProduct] = useState<NoxStoreProduct | null>(null);
  const [pdpQuantity, setPdpQuantity] = useState(1);

  // Cart & Checkout Drawer
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(`nox_store_cart_${session.uid}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [recipientName, setRecipientName] = useState(session.profile.displayName || '');
  const [shippingPhone, setShippingPhone] = useState(session.phone || '');
  const [shippingCity, setShippingCity] = useState('القاهرة');
  const [shippingAddress, setShippingAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'nxc' | 'cash'>('nxc');
  const [gpsLat, setGpsLat] = useState<number | undefined>(undefined);
  const [gpsLng, setGpsLng] = useState<number | undefined>(undefined);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'success' | 'error'>('idle');
  const [checkingOut, setCheckingOut] = useState(false);

  const handleGetGpsLocation = () => {
    if (!navigator.geolocation) {
      alert('خاصية تحديد الموقع غير مدعومة في متصفحك.');
      return;
    }
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLat(pos.coords.latitude);
        setGpsLng(pos.coords.longitude);
        setGpsStatus('success');
      },
      () => {
        setGpsStatus('error');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  // Merchant Add Product Form
  const [prodTitle, setProdTitle] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodCategory, setProdCategory] = useState<NoxStoreCategory>('electronics');
  const [prodPriceNxc, setProdPriceNxc] = useState(120);
  const [prodOriginalPriceNxc, setProdOriginalPriceNxc] = useState<number>(160);
  const [prodStock, setProdStock] = useState(10);
  const [prodImageUrl, setProdImageUrl] = useState<string>(NOX_ASSETS.storeHeadphones);
  const [prodShippingType, setProdShippingType] = useState<'physical' | 'digital'>('physical');
  const [prodShippingDays, setProdShippingDays] = useState(3);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [savingProd, setSavingProd] = useState(false);

  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(`nox_store_cart_${session.uid}`, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart, session.uid]);

  const loadStoreData = useCallback(async () => {
    setLoading(true);
    try {
      if (session.isAdmin && session.authMode === 'firebase') {
        await ensureStoreFlagshipSeeded(session);
      }
      const [prods, merchs, ords] = await Promise.all([
        fetchStoreProducts(session, false),
        fetchStoreMerchants(session),
        fetchMyStoreOrders(session),
      ]);
      setProducts(prods);
      setMerchants(merchs);
      setOrders(ords);
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void loadStoreData();
  }, [loadStoreData]);

  const myMerchantProfile = useMemo(
    () => merchants.find((m) => m.uid === session.uid && m.active) || null,
    [merchants, session.uid],
  );
  const canSell = Boolean(myMerchantProfile || session.isAdmin);

  const categories: { key: 'all' | NoxStoreCategory; label: string }[] = [
    { key: 'all', label: t('store.cat_all') },
    { key: 'electronics', label: t('store.cat_electronics') },
    { key: 'fashion', label: t('store.cat_fashion') },
    { key: 'home', label: t('store.cat_home') },
    { key: 'beauty', label: t('store.cat_beauty') },
    { key: 'gaming', label: t('store.cat_gaming') },
    { key: 'digital', label: t('store.cat_digital') },
    { key: 'other', label: t('store.cat_other') },
  ];

  const categoryLabel = (cat: NoxStoreCategory): string =>
    categories.find((c) => c.key === cat)?.label || cat;

  const filteredProducts = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    const list = products.filter((p) => {
      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
      if (selectedMerchantUid !== 'all' && p.merchantUid !== selectedMerchantUid) return false;
      if (
        q &&
        !p.title.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q) &&
        !p.merchantStoreName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.priceNxc - b.priceNxc;
      if (sortBy === 'price_desc') return b.priceNxc - a.priceNxc;
      if (sortBy === 'rating') return (b.ratingAvg || 0) - (a.ratingAvg || 0);
      return (b.salesCount || 0) - (a.salesCount || 0);
    });
  }, [products, searchQ, selectedCategory, selectedMerchantUid, sortBy]);

  const cartItemCount = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart],
  );
  const cartTotalNxc = useMemo(
    () => cart.reduce((acc, item) => acc + item.product.priceNxc * item.quantity, 0),
    [cart],
  );

  const addToCart = (product: NoxStoreProduct, qty = 1) => {
    if (product.stock <= 0) return;
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        const nextQty = Math.min(product.stock, existing.quantity + qty);
        return prev.map((i) => (i.product.id === product.id ? { ...i, product, quantity: nextQty } : i));
      }
      return [...prev, { product, quantity: Math.min(product.stock, Math.max(1, qty)) }];
    });
    setBanner({ type: 'ok', text: `تمت إضافة "${product.title}" إلى سلة المشتريات 🛒` });
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const next = Math.min(item.product.stock, item.quantity + delta);
          return next <= 0 ? null : { ...item, quantity: next };
        })
        .filter((x): x is CartItem => Boolean(x)),
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleBuySingleDirect = (product: NoxStoreProduct, qty: number) => {
    addToCart(product, qty);
    setActiveProduct(null);
    setCartOpen(true);
  };

  const handleCheckout = async (e: FormEvent) => {
    e.preventDefault();
    if (cart.length === 0 || checkingOut) return;
    if (paymentMethod === 'nxc' && walletBalanceNxc < cartTotalNxc) {
      setBanner({
        type: 'err',
        text: `رصيدك الحالي (${walletBalanceNxc.toLocaleString()} NXC) أقل من إجمالي السلة (${cartTotalNxc.toLocaleString()} NXC). يمكنك اختيار الدفع كاش عند الاستلام أو شحن رصيد من المحفظة.`,
      });
      return;
    }

    setCheckingOut(true);
    setBanner(null);
    try {
      let processedCount = 0;
      for (const item of cart) {
        await purchaseStoreProductAtomic(session, {
          product: item.product,
          quantity: item.quantity,
          recipientName,
          shippingPhone,
          shippingCity,
          shippingAddress,
          paymentMethod,
          ...(gpsLat !== undefined ? { gpsLat } : {}),
          ...(gpsLng !== undefined ? { gpsLng } : {}),
        });
        processedCount += 1;
      }
      setCart([]);
      setCartOpen(false);
      onRefreshWallet();
      await loadStoreData();
      setStoreTab('orders');
      setBanner({
        type: 'ok',
        text: paymentMethod === 'cash' ? `تم إرسال طلب ${processedCount} منتج(ات) بنجاح (الدفع كاش عند الاستلام) ✓` : `تم إتمام شراء ${processedCount} منتج(ات) بنجاح بعملة نوكس (NXC) ✓`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إتمام الشراء بعملة نوكس.',
      });
    } finally {
      setCheckingOut(false);
    }
  };

  const handleUploadProductImage = async (file: File) => {
    setUploadingImg(true);
    try {
      const url = await uploadMediaFile(file, session.uid, session.token);
      setProdImageUrl(url);
      setBanner({ type: 'ok', text: 'تم رفع صورة المنتج بنجاح.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر رفع صورة المنتج.',
      });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSell || savingProd) return;
    setSavingProd(true);
    setBanner(null);
    try {
      await createStoreProduct(session, {
        merchantUid: session.uid,
        merchantStoreName: myMerchantProfile?.storeName || session.profile.displayName,
        title: prodTitle,
        description: prodDesc,
        category: prodCategory,
        priceNxc: prodPriceNxc,
        originalPriceNxc: prodOriginalPriceNxc > prodPriceNxc ? prodOriginalPriceNxc : undefined,
        stock: prodStock,
        imageUrl: prodImageUrl,
        shippingType: prodShippingType,
        shippingDays: prodShippingDays,
      });
      setProdTitle('');
      setProdDesc('');
      await loadStoreData();
      setBanner({ type: 'ok', text: 'تم نشر المنتج في متجر نوكس الرسمي بنجاح ⚡' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إضافة المنتج.',
      });
    } finally {
      setSavingProd(false);
    }
  };

  const myOrdersAsBuyer = useMemo(
    () => orders.filter((o) => o.buyerUid === session.uid),
    [orders, session.uid],
  );
  const myOrdersAsMerchant = useMemo(
    () => orders.filter((o) => o.merchantUid === session.uid || (session.isAdmin && o.merchantUid === 'nox_official_store')),
    [orders, session.uid, session.isAdmin],
  );
  const myProductsAsMerchant = useMemo(
    () => products.filter((p) => p.merchantUid === session.uid || (session.isAdmin && p.merchantUid === 'nox_official_store')),
    [products, session.uid, session.isAdmin],
  );

  return (
    <div className="space-y-6">
      {/* Top Store Navigation & Balance Bar */}
      <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-nox-gradient text-white flex items-center justify-center shadow-sm shrink-0">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-extrabold text-[var(--nox-text)] truncate">
              {t('store.title')}
            </h1>
            <p className="text-xs text-[var(--nox-muted)] truncate">{t('store.subtitle')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStoreTab('shop')}
            className={`min-h-[40px] px-4 rounded-full text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
              storeTab === 'shop'
                ? 'bg-nox-gradient text-white shadow-sm'
                : 'bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[var(--nox-text)]'
            }`}
          >
            <Store className="w-3.5 h-3.5" />
            {t('store.tab_shop')}
          </button>

          <button
            type="button"
            onClick={() => setStoreTab('orders')}
            className={`min-h-[40px] px-4 rounded-full text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
              storeTab === 'orders'
                ? 'bg-nox-gradient text-white shadow-sm'
                : 'bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[var(--nox-text)]'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            {t('store.tab_orders')} ({myOrdersAsBuyer.length})
          </button>

          {canSell && (
            <button
              type="button"
              onClick={() => setStoreTab('merchant')}
              className={`min-h-[40px] px-4 rounded-full text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                storeTab === 'merchant'
                  ? 'bg-nox-gradient text-white shadow-sm'
                  : 'bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[var(--nox-text)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {t('store.tab_merchant')}
            </button>
          )}

          {session.isAdmin && onNavigateAdmin && (
            <button
              type="button"
              onClick={onNavigateAdmin}
              className="min-h-[40px] px-3.5 rounded-full bg-amber-500/12 border border-amber-500/35 text-amber-600 dark:text-amber-300 text-xs font-bold cursor-pointer hover:bg-amber-500/20"
            >
              + إضافة / إدارة التجار
            </button>
          )}

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="min-h-[40px] px-4 rounded-full bg-[var(--nox-bg)] border border-[#E1306C]/40 text-xs font-bold text-[var(--nox-text)] inline-flex items-center gap-2 cursor-pointer hover:border-[#E1306C]"
          >
            <ShoppingCart className="w-4 h-4 text-[#E1306C]" />
            <span>{t('store.cart')}</span>
            <span className="font-mono-num text-[#E1306C]">({cartItemCount})</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/12 border-red-500/35 text-red-600 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: AMAZON-STYLE MARKETPLACE */}
      {storeTab === 'shop' && (
        <div className="space-y-6">
          {/* Editorial Storefront Hero */}
          <section className="relative overflow-hidden rounded-3xl border border-[var(--nox-border)] bg-slate-950 text-white min-h-[210px] sm:min-h-[250px] flex items-end">
            <img
              src={NOX_ASSETS.storeHero}
              alt="NOX Market"
              className="absolute inset-0 w-full h-full object-cover opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/55 to-transparent" />
            <div className="relative z-10 w-full p-5 sm:p-7 flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-xl">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                  <Coins className="w-3.5 h-3.5" />
                  <span>العملة الرسمية للشراء والبيع: عملة نوكس (NXC)</span>
                </div>
                <h2 className="text-xl sm:text-3xl font-black leading-tight">
                  متجر نوكس العالمي · منتجات حصرية وتجار معتمدون
                </h2>
                <p className="text-xs sm:text-sm text-slate-200">
                  اشترِ إلكترونياتك، أزياءك، وعطورك المفضلة بأمان تام باستخدام رصيد NXC مع تتبع مباشر لكل طلب.
                </p>
              </div>
              <div className="bg-black/60 backdrop-blur-md border border-white/15 rounded-2xl p-3.5 shrink-0 space-y-1 min-w-[200px]">
                <div className="text-[11px] text-slate-300">رصيدك المتاح للشراء</div>
                <div className="text-xl font-black font-mono-num text-amber-300">
                  {walletBalanceNxc.toLocaleString()} NXC
                </div>
                <button
                  type="button"
                  onClick={onNavigateWallet}
                  className="text-[11px] font-bold text-pink-300 hover:underline cursor-pointer"
                >
                  شحن رصيد NXC من المحفظة ←
                </button>
              </div>
            </div>
          </section>

          {/* Search, Category Filter & Sort Toolbar */}
          <section className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-4 space-y-3 shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-6 relative">
                <Search className="w-4 h-4 text-[var(--nox-muted)] absolute top-3 start-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder={t('store.search_placeholder')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] focus:border-[#E1306C] rounded-2xl ps-10 pe-4 py-2.5 text-xs text-[var(--nox-text)] placeholder:text-[var(--nox-muted)] outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <select
                  aria-label="تصفية حسب التاجر"
                  value={selectedMerchantUid}
                  onChange={(e) => setSelectedMerchantUid(e.target.value)}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2.5 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="all">جميع التجار المعتمدين ({merchants.length})</option>
                  {merchants.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.storeName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <select
                  aria-label="ترتيب المنتجات"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2.5 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="popular">الأكثر مبيعاً</option>
                  <option value="rating">الأعلى تقييماً</option>
                  <option value="price_asc">السعر: من الأقل للأعلى</option>
                  <option value="price_desc">السعر: من الأعلى للأقل</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
              {categories.map((cat) => {
                const active = selectedCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedCategory(cat.key)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-nox-gradient text-white'
                        : 'bg-[var(--nox-bg)] border border-[var(--nox-border)] text-[var(--nox-muted)] hover:text-[var(--nox-text)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3-Column Product Catalog Grid (Clean Uncluttered Metadata) */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-80 rounded-3xl bg-[var(--nox-surface)] border border-[var(--nox-border)] animate-pulse"
                />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-10 text-center space-y-2">
              <ShoppingBag className="w-10 h-10 text-[var(--nox-muted)] mx-auto opacity-60" />
              <div className="text-sm font-bold text-[var(--nox-text)]">لا توجد منتجات مطابقة للبحث</div>
              <p className="text-xs text-[var(--nox-muted)]">جرّب تغيير الفئة أو كلمات البحث.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredProducts.map((product) => {
                const soldOut = product.stock <= 0;
                return (
                  <article
                    key={product.id}
                    className="group bg-[var(--nox-surface)] border border-[var(--nox-border)] hover:border-[#E1306C]/50 rounded-3xl overflow-hidden flex flex-col justify-between transition-all duration-300 shadow-sm"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProduct(product);
                          setPdpQuantity(1);
                        }}
                        className="block w-full aspect-[4/3] bg-[var(--nox-bg)] overflow-hidden cursor-pointer relative"
                      >
                        <img
                          src={product.imageUrl || NOX_ASSETS.storeHeadphones}
                          alt={product.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        {soldOut && (
                          <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white text-xs font-extrabold">
                            {t('store.out_of_stock')}
                          </div>
                        )}
                      </button>

                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--nox-muted)]">
                          <span className="truncate">{categoryLabel(product.category)}</span>
                          <span className="inline-flex items-center gap-1 truncate text-[var(--nox-text)]/80 font-medium">
                            <span className="truncate max-w-[130px]">{product.merchantStoreName}</span>
                            {product.merchantVerified && (
                              <BadgeCheck className="w-3.5 h-3.5 text-[#0095F6] shrink-0" />
                            )}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveProduct(product);
                            setPdpQuantity(1);
                          }}
                          className="text-start font-bold text-sm text-[var(--nox-text)] hover:text-[#E1306C] line-clamp-2 leading-snug cursor-pointer"
                        >
                          {product.title}
                        </button>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-baseline gap-2">
                            <span className="text-base font-black font-mono-num text-[#E1306C]">
                              {product.priceNxc.toLocaleString()} NXC
                            </span>
                            {product.originalPriceNxc && product.originalPriceNxc > product.priceNxc && (
                              <span className="text-[11px] font-mono-num text-[var(--nox-muted)] line-through">
                                {product.originalPriceNxc.toLocaleString()}
                              </span>
                            )}
                          </div>

                          <div className="inline-flex items-center gap-1 text-[11px] font-mono-num text-amber-500">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                            <span className="font-bold">{product.ratingAvg.toFixed(1)}</span>
                            <span className="text-[var(--nox-muted)]">({product.salesCount})</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="px-4 pb-4 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={soldOut}
                        onClick={() => addToCart(product, 1)}
                        className="min-h-[40px] px-3 rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-xs font-bold text-[var(--nox-text)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 text-[#E1306C]" />
                        {t('store.add_to_cart')}
                      </button>

                      <button
                        type="button"
                        disabled={soldOut}
                        onClick={() => handleBuySingleDirect(product, 1)}
                        className="min-h-[40px] px-3 rounded-full bg-nox-gradient hover:opacity-95 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                      >
                        <Coins className="w-3.5 h-3.5" />
                        شراء الآن
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Note on Verified Merchants */}
          <div className="text-center text-[11px] text-[var(--nox-muted)] py-2">
            {t('store.merchant_only_admin')}
          </div>
        </div>
      )}

      {/* TAB 2: MY ORDERS TRACKING */}
      {storeTab === 'orders' && (
        <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--nox-text)] flex items-center gap-2">
              <Package className="w-5 h-5 text-[#E1306C]" />
              {t('store.tab_orders')} ({myOrdersAsBuyer.length})
            </h2>
          </div>

          {myOrdersAsBuyer.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-center space-y-2">
              <Truck className="w-9 h-9 text-[var(--nox-muted)] mx-auto opacity-60" />
              <div className="text-xs font-bold text-[var(--nox-text)]">لا توجد طلبات شراء حتى الآن</div>
              <button
                type="button"
                onClick={() => setStoreTab('shop')}
                className="px-4 py-2 rounded-full bg-nox-gradient text-white text-xs font-bold cursor-pointer"
              >
                تصفح منتجات NOX Market
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myOrdersAsBuyer.map((ord) => {
                const statusInfo = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.pending;
                return (
                  <div
                    key={ord.id}
                    className="p-4 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <img
                        src={ord.productImageUrl || NOX_ASSETS.storeHeadphones}
                        alt={ord.productTitle}
                        className="w-16 h-16 rounded-xl object-cover border border-[var(--nox-border)] shrink-0"
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="text-sm font-bold text-[var(--nox-text)] truncate">{ord.productTitle}</div>
                        <div className="text-[11px] text-[var(--nox-muted)]">
                          التاجر: {ord.merchantStoreName} · الكمية: {ord.quantity}
                        </div>
                        <div className="text-[11px] text-[var(--nox-muted)]">
                          الشحن إلى: {ord.recipientName} — {ord.shippingCity} ({ord.shippingAddress})
                        </div>
                        {ord.trackingNote && (
                          <div className="text-[11px] text-[#0095F6] font-semibold">{ord.trackingNote}</div>
                        )}
                      </div>
                    </div>

                    <div className="sm:text-end space-y-1 shrink-0">
                      <div className="text-sm font-black font-mono-num text-[#E1306C]">
                        {ord.totalNxc.toLocaleString()} NXC
                      </div>
                      <div className={`text-xs font-bold ${statusInfo.colorClass}`}>{statusInfo.label}</div>
                      <div className="text-[10px] text-[var(--nox-muted)] font-mono-num">
                        {new Date(ord.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MERCHANT SELLER DESK (Approved Merchants & Admin Only) */}
      {storeTab === 'merchant' && canSell && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateProduct}
            className="lg:col-span-5 bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-3.5 shadow-sm self-start"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--nox-text)] flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#E1306C]" />
                إضافة منتج جديد للبيع بعملة NXC
              </h2>
              <span className="text-[11px] text-[#0095F6] font-bold">
                {myMerchantProfile?.storeName || 'متجر الإدارة'}
              </span>
            </div>

            <input
              type="text"
              required
              value={prodTitle}
              onChange={(e) => setProdTitle(e.target.value)}
              placeholder="اسم المنتج (مثال: ساعة ذكية أصلية...)"
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2.5 text-xs text-[var(--nox-text)] outline-none"
            />

            <textarea
              required
              rows={3}
              value={prodDesc}
              onChange={(e) => setProdDesc(e.target.value)}
              placeholder="وصف تفصيلي ومواصفات المنتج..."
              className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2.5 text-xs text-[var(--nox-text)] outline-none resize-none"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--nox-muted)] mb-1">القسم</label>
                <select
                  value={prodCategory}
                  onChange={(e) => setProdCategory(e.target.value as NoxStoreCategory)}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  {categories
                    .filter((c) => c.key !== 'all')
                    .map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[var(--nox-muted)] mb-1">المخزون المتاح</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={prodStock}
                  onChange={(e) => setProdStock(Number(e.target.value))}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--nox-muted)] mb-1">السعر بعملة NXC</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={prodPriceNxc}
                  onChange={(e) => setProdPriceNxc(Number(e.target.value))}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--nox-muted)] mb-1">السعر قبل الخصم (اختياري)</label>
                <input
                  type="number"
                  min={0}
                  value={prodOriginalPriceNxc}
                  onChange={(e) => setProdOriginalPriceNxc(Number(e.target.value))}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--nox-muted)] mb-1">نوع التوصيل</label>
                <select
                  value={prodShippingType}
                  onChange={(e) => setProdShippingType(e.target.value as 'physical' | 'digital')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs text-[var(--nox-text)] outline-none"
                >
                  <option value="physical">شحن فعلي للمنزل</option>
                  <option value="digital">تسليم رقمي فوري</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[var(--nox-muted)] mb-1">مدة التوصيل (أيام)</label>
                <input
                  type="number"
                  min={0}
                  disabled={prodShippingType === 'digital'}
                  value={prodShippingType === 'digital' ? 0 : prodShippingDays}
                  onChange={(e) => setProdShippingDays(Number(e.target.value))}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3 py-2 text-xs font-mono-num text-[var(--nox-text)] outline-none disabled:opacity-50"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-[var(--nox-muted)]">صورة المنتج</label>
                <label className="text-[11px] font-bold text-[#0095F6] hover:underline inline-flex items-center gap-1 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingImg ? 'جارٍ الرفع...' : 'رفع صورة من جهازك'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadProductImage(f);
                    }}
                  />
                </label>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {PRESET_PRODUCT_IMAGES.map((img) => (
                  <button
                    key={img.url}
                    type="button"
                    onClick={() => setProdImageUrl(img.url)}
                    className={`rounded-xl overflow-hidden border-2 aspect-square cursor-pointer ${
                      prodImageUrl === img.url ? 'border-[#E1306C]' : 'border-transparent opacity-75'
                    }`}
                  >
                    <img src={img.url} alt={img.label} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProd}
              className="w-full py-3 rounded-full bg-nox-gradient text-white font-bold text-xs cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {savingProd ? 'جارٍ النشر...' : 'نشر المنتج في متجر نوكس ⚡'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-5">
            {/* Merchant Incoming Orders */}
            <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-3 shadow-sm">
              <h3 className="text-sm font-bold text-[var(--nox-text)]">
                طلبات العملاء الواردة لمتجرك ({myOrdersAsMerchant.length})
              </h3>
              {myOrdersAsMerchant.length === 0 ? (
                <p className="text-xs text-[var(--nox-muted)] py-4 text-center">لا توجد طلبات واردة لمتجرك بعد.</p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {myOrdersAsMerchant.map((ord) => (
                    <div
                      key={ord.id}
                      className="p-3.5 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--nox-text)] truncate">{ord.productTitle}</span>
                        <span className="font-mono-num font-black text-emerald-500">+{ord.totalNxc} NXC</span>
                      </div>
                      <div className="text-[11px] text-[var(--nox-muted)]">
                        المشتري: {ord.recipientName} ({ord.shippingPhone}) · {ord.shippingCity} — {ord.shippingAddress}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {(['processing', 'shipped', 'delivered'] as NoxStoreOrderStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              await updateStoreOrderStatus(session, ord.id, st, ORDER_STATUS_META[st].label);
                              await loadStoreData();
                            }}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                              ord.status === st
                                ? 'bg-nox-gradient text-white'
                                : 'bg-[var(--nox-surface)] border border-[var(--nox-border)] text-[var(--nox-text)]'
                            }`}
                          >
                            {st === 'processing' ? 'تجهيز' : st === 'shipped' ? 'تم الشحن' : 'تم التسليم ✓'}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Merchant Active Products */}
            <div className="bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl p-5 space-y-3 shadow-sm">
              <h3 className="text-sm font-bold text-[var(--nox-text)]">
                منتجاتي المعروضة ({myProductsAsMerchant.length})
              </h3>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {myProductsAsMerchant.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={p.imageUrl}
                        alt={p.title}
                        className="w-12 h-12 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-[var(--nox-text)] truncate">{p.title}</div>
                        <div className="text-[11px] text-[var(--nox-muted)] font-mono-num">
                          {p.priceNxc} NXC · المخزون: {p.stock} · المبيعات: {p.salesCount}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteStoreProduct(session, p.id);
                        await loadStoreData();
                      }}
                      className="p-2 rounded-full bg-red-500/12 text-red-500 hover:bg-red-500/20 cursor-pointer shrink-0"
                      title={t('common.delete')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Modal (PDP) */}
      {activeProduct && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-[var(--nox-surface)] border border-[var(--nox-border)] rounded-3xl overflow-hidden shadow-2xl my-auto">
            <div className="grid grid-cols-1 md:grid-cols-2">
              <div className="bg-[var(--nox-bg)] aspect-square md:aspect-auto relative">
                <img
                  src={activeProduct.imageUrl}
                  alt={activeProduct.title}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setActiveProduct(null)}
                  className="md:hidden absolute top-3 end-3 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-[var(--nox-muted)]">
                      <span>{categoryLabel(activeProduct.category)}</span>
                      <span>·</span>
                      <span className="font-semibold text-[var(--nox-text)]">{activeProduct.merchantStoreName}</span>
                      {activeProduct.merchantVerified && <BadgeCheck className="w-4 h-4 text-[#0095F6]" />}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveProduct(null)}
                      className="hidden md:flex w-8 h-8 rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] items-center justify-center text-[var(--nox-muted)] hover:text-[var(--nox-text)] cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <h3 className="text-lg font-extrabold text-[var(--nox-text)] leading-snug">
                    {activeProduct.title}
                  </h3>

                  <div className="flex items-baseline gap-2.5">
                    <span className="text-2xl font-black font-mono-num text-[#E1306C]">
                      {activeProduct.priceNxc.toLocaleString()} NXC
                    </span>
                    {activeProduct.originalPriceNxc && activeProduct.originalPriceNxc > activeProduct.priceNxc && (
                      <span className="text-sm font-mono-num text-[var(--nox-muted)] line-through">
                        {activeProduct.originalPriceNxc.toLocaleString()} NXC
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[var(--nox-muted)] leading-relaxed">{activeProduct.description}</p>

                  <div className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--nox-muted)]">حالة التوفر</span>
                      <span className="font-bold text-emerald-500">
                        {activeProduct.stock > 0 ? `${t('store.in_stock')} (${activeProduct.stock})` : t('store.out_of_stock')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--nox-muted)]">التوصيل</span>
                      <span className="font-semibold text-[var(--nox-text)]">
                        {activeProduct.shippingType === 'digital'
                          ? 'تسليم رقمي فوري'
                          : `خلال ${activeProduct.shippingDays} أيام`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-[var(--nox-border)]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--nox-text)]">الكمية</span>
                    <div className="inline-flex items-center gap-2 bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-full p-1">
                      <button
                        type="button"
                        onClick={() => setPdpQuantity((q) => Math.max(1, q - 1))}
                        className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--nox-surface)] cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center text-xs font-mono-num font-bold">{pdpQuantity}</span>
                      <button
                        type="button"
                        onClick={() => setPdpQuantity((q) => Math.min(activeProduct.stock, q + 1))}
                        className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--nox-surface)] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={activeProduct.stock <= 0}
                      onClick={() => {
                        addToCart(activeProduct, pdpQuantity);
                        setActiveProduct(null);
                      }}
                      className="min-h-[44px] rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#E1306C] text-xs font-bold text-[var(--nox-text)] cursor-pointer disabled:opacity-50"
                    >
                      {t('store.add_to_cart')}
                    </button>
                    <button
                      type="button"
                      disabled={activeProduct.stock <= 0}
                      onClick={() => handleBuySingleDirect(activeProduct, pdpQuantity)}
                      className="min-h-[44px] rounded-full bg-nox-gradient text-white text-xs font-bold cursor-pointer disabled:opacity-50 shadow-sm"
                    >
                      {t('store.buy_now')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Cart & NXC Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md bg-[var(--nox-surface)] h-full overflow-y-auto p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-2xl border-s border-[var(--nox-border)]">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--nox-border)]">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-5 h-5 text-[#E1306C]" />
                  <h2 className="text-base font-extrabold text-[var(--nox-text)]">
                    {t('store.cart')} ({cartItemCount})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="w-9 h-9 rounded-full bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {cart.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <ShoppingBag className="w-10 h-10 text-[var(--nox-muted)] mx-auto opacity-50" />
                  <div className="text-xs font-bold text-[var(--nox-muted)]">{t('store.empty_cart')}</div>
                </div>
              ) : (
                <div className="space-y-3">
                  {cart.map((item) => (
                    <div
                      key={item.product.id}
                      className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] flex items-center gap-3"
                    >
                      <img
                        src={item.product.imageUrl}
                        alt={item.product.title}
                        className="w-14 h-14 rounded-xl object-cover shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="text-xs font-bold text-[var(--nox-text)] truncate">{item.product.title}</div>
                        <div className="text-xs font-mono-num font-black text-[#E1306C]">
                          {(item.product.priceNxc * item.quantity).toLocaleString()} NXC
                        </div>
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.product.id, -1)}
                            className="w-6 h-6 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-xs font-mono-num font-bold">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.product.id, 1)}
                            className="w-6 h-6 rounded-full bg-[var(--nox-surface)] border border-[var(--nox-border)] flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.product.id)}
                        className="p-1.5 text-red-500 hover:bg-red-500/10 rounded-full cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {cart.length > 0 && (
              <form onSubmit={handleCheckout} className="space-y-3 pt-4 border-t border-[var(--nox-border)]">
                <div className="text-xs font-extrabold text-[var(--nox-text)]">{t('store.shipping_title')}</div>
                <input
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder={t('store.recipient_name')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2 text-xs text-[var(--nox-text)] outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="tel"
                    required
                    value={shippingPhone}
                    onChange={(e) => setShippingPhone(e.target.value)}
                    placeholder={t('store.shipping_phone')}
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2 text-xs text-[var(--nox-text)] outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={shippingCity}
                    onChange={(e) => setShippingCity(e.target.value)}
                    placeholder={t('store.shipping_city')}
                    className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2 text-xs text-[var(--nox-text)] outline-none"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder={t('store.shipping_address')}
                  className="w-full bg-[var(--nox-bg)] border border-[var(--nox-border)] rounded-2xl px-3.5 py-2 text-xs text-[var(--nox-text)] outline-none"
                />

                {/* Payment Method Selector */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-[var(--nox-muted)]">طريقة الدفع</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('nxc')}
                      className={`min-h-[42px] px-3 rounded-2xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        paymentMethod === 'nxc'
                          ? 'bg-[#E1306C]/10 border-[#E1306C] text-[#E1306C]'
                          : 'bg-[var(--nox-bg)] border-[var(--nox-border)] text-[var(--nox-text)]'
                      }`}
                    >
                      <Coins className="w-4 h-4 text-[#E1306C]" />
                      <span>عملات نوكس (NXC)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cash')}
                      className={`min-h-[42px] px-3 rounded-2xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        paymentMethod === 'cash'
                          ? 'bg-emerald-500/10 border-emerald-500 text-emerald-500'
                          : 'bg-[var(--nox-bg)] border-[var(--nox-border)] text-[var(--nox-text)]'
                      }`}
                    >
                      <Truck className="w-4 h-4 text-emerald-500" />
                      <span>الدفع كاش (COD)</span>
                    </button>
                  </div>
                </div>

                {/* GPS Location Button */}
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={handleGetGpsLocation}
                    className="w-full min-h-[38px] rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] hover:border-[#0095F6] text-xs font-bold text-[var(--nox-text)] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Truck className="w-3.5 h-3.5 text-[#0095F6]" />
                    <span>
                      {gpsStatus === 'locating'
                        ? 'جاري تحديد موقعك GPS...'
                        : gpsStatus === 'success'
                        ? `تم تحديد الموقع بنجاح ✓ (${gpsLat?.toFixed(4)}, ${gpsLng?.toFixed(4)})`
                        : gpsStatus === 'error'
                        ? 'تعذر تحديد الموقع، انقر لإعادة المحاولة'
                        : 'تحديد موقعي الحالي GPS تلقائياً'}
                    </span>
                  </button>
                </div>

                <div className="p-3 rounded-2xl bg-[var(--nox-bg)] border border-[var(--nox-border)] space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--nox-muted)]">{t('store.total')}</span>
                    <span className="text-base font-black font-mono-num text-[#E1306C]">
                      {cartTotalNxc.toLocaleString()} NXC
                    </span>
                  </div>
                  {paymentMethod === 'nxc' && (
                    <div className="flex items-center justify-between text-[11px] text-[var(--nox-muted)]">
                      <span>رصيد المحفظة</span>
                      <span className="font-mono-num font-bold">{walletBalanceNxc.toLocaleString()} NXC</span>
                    </div>
                  )}
                  {paymentMethod === 'cash' && (
                    <div className="text-[11px] text-emerald-500 font-bold">
                      الدفع نقداً عند استلام الطلب من مندوب التوصيل 🚚
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={checkingOut}
                  className="w-full min-h-[46px] rounded-full bg-nox-gradient text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-md"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {checkingOut
                      ? 'جاري تنفيذ الطلب...'
                      : paymentMethod === 'cash'
                      ? `تأكيد الطلب كاش (${cartTotalNxc.toLocaleString()} NXC)`
                      : `${t('store.checkout')} (${cartTotalNxc.toLocaleString()} NXC)`}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
