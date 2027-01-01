import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export interface WorldLanguageSpec {
  code: string;
  name: string;
  nativeName: string;
  dir: 'rtl' | 'ltr';
  popular?: boolean;
}

const RTL_LANG_CODES = new Set([
  'ar',
  'arc',
  'dv',
  'fa',
  'ha',
  'he',
  'iw',
  'khw',
  'ks',
  'ku',
  'ps',
  'sd',
  'ug',
  'ur',
  'yi',
]);

const FEATURED_LANGUAGES: { code: string; nativeName: string; name: string }[] = [
  { code: 'ar', nativeName: 'العربية', name: 'Arabic' },
  { code: 'en', nativeName: 'English', name: 'English' },
  { code: 'fr', nativeName: 'Français', name: 'French' },
  { code: 'es', nativeName: 'Español', name: 'Spanish' },
  { code: 'de', nativeName: 'Deutsch', name: 'German' },
  { code: 'tr', nativeName: 'Türkçe', name: 'Turkish' },
  { code: 'it', nativeName: 'Italiano', name: 'Italian' },
  { code: 'pt', nativeName: 'Português', name: 'Portuguese' },
  { code: 'ru', nativeName: 'Русский', name: 'Russian' },
  { code: 'zh', nativeName: '中文', name: 'Chinese' },
  { code: 'ja', nativeName: '日本語', name: 'Japanese' },
  { code: 'ko', nativeName: '한국어', name: 'Korean' },
  { code: 'hi', nativeName: 'हिन्दी', name: 'Hindi' },
  { code: 'ur', nativeName: 'اردو', name: 'Urdu' },
  { code: 'fa', nativeName: 'فارسی', name: 'Persian' },
  { code: 'id', nativeName: 'Bahasa Indonesia', name: 'Indonesian' },
];

// Full ISO 639-1 World Languages list
const ALL_ISO_639_1_CODES = [
  'aa', 'ab', 'ae', 'af', 'ak', 'am', 'an', 'ar', 'as', 'av', 'ay', 'az',
  'ba', 'be', 'bg', 'bh', 'bi', 'bm', 'bn', 'bo', 'br', 'bs',
  'ca', 'ce', 'ch', 'co', 'cr', 'cs', 'cu', 'cv', 'cy',
  'da', 'de', 'dv', 'dz',
  'ee', 'el', 'en', 'eo', 'es', 'et', 'eu',
  'fa', 'ff', 'fi', 'fj', 'fo', 'fr', 'fy',
  'ga', 'gd', 'gl', 'gn', 'gu', 'gv',
  'ha', 'he', 'hi', 'ho', 'hr', 'ht', 'hu', 'hy', 'hz',
  'ia', 'id', 'ie', 'ig', 'ii', 'ik', 'io', 'is', 'it', 'iu',
  'ja', 'jv',
  'ka', 'kg', 'ki', 'kj', 'kk', 'kl', 'km', 'kn', 'ko', 'kr', 'ks', 'ku', 'kv', 'kw', 'ky',
  'la', 'lb', 'lg', 'li', 'ln', 'lo', 'lt', 'lu', 'lv',
  'mg', 'mh', 'mi', 'mk', 'ml', 'mn', 'mr', 'ms', 'mt', 'my',
  'na', 'nb', 'nd', 'ne', 'ng', 'nl', 'nn', 'no', 'nr', 'nv', 'ny',
  'oc', 'oj', 'om', 'or', 'os',
  'pa', 'pi', 'pl', 'ps', 'pt',
  'qu',
  'rm', 'rn', 'ro', 'ru', 'rw',
  'sa', 'sc', 'sd', 'se', 'sg', 'si', 'sk', 'sl', 'sm', 'sn', 'so', 'sq', 'sr', 'ss', 'st', 'su', 'sv', 'sw',
  'ta', 'te', 'tg', 'th', 'ti', 'tk', 'tl', 'tn', 'to', 'tr', 'ts', 'tt', 'tw', 'ty',
  'ug', 'uk', 'ur', 'uz',
  've', 'vi', 'vo',
  'wa', 'wo',
  'xh',
  'yi', 'yo',
  'za', 'zh', 'zu',
];

function buildWorldLanguagesCatalog(): WorldLanguageSpec[] {
  const featuredMap = new Map(FEATURED_LANGUAGES.map((f) => [f.code, f]));
  let enDisplay: Intl.DisplayNames | null = null;
  try {
    enDisplay = new Intl.DisplayNames(['en'], { type: 'language' });
  } catch {
    enDisplay = null;
  }

  const list: WorldLanguageSpec[] = [];
  for (const code of ALL_ISO_639_1_CODES) {
    const feat = featuredMap.get(code);
    let nativeName = feat?.nativeName || code.toUpperCase();
    let englishName = feat?.name || code.toUpperCase();

    if (!feat) {
      try {
        const selfDisp = new Intl.DisplayNames([code], { type: 'language' });
        nativeName = selfDisp.of(code) || nativeName;
      } catch {
        // ignore unsupported browser locale
      }
      if (enDisplay) {
        try {
          englishName = enDisplay.of(code) || englishName;
        } catch {
          // ignore
        }
      }
      if (nativeName === code && englishName !== code) {
        nativeName = englishName;
      }
    }

    list.push({
      code,
      name: englishName,
      nativeName: nativeName.charAt(0).toUpperCase() + nativeName.slice(1),
      dir: RTL_LANG_CODES.has(code) ? 'rtl' : 'ltr',
      popular: Boolean(feat),
    });
  }

  const featuredOrder = FEATURED_LANGUAGES.map((f) => f.code);
  return list.sort((a, b) => {
    const ia = featuredOrder.indexOf(a.code);
    const ib = featuredOrder.indexOf(b.code);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.name.localeCompare(b.name);
  });
}

export const WORLD_LANGUAGES: WorldLanguageSpec[] = buildWorldLanguagesCatalog();

const AR_DICT = {
  'brand.name': 'NOX – نوكس ⚡',
  'nav.home': 'الرئيسية',
  'nav.videos': 'ريلز ولايف',
  'nav.posts': 'المنشورات',
  'nav.store': 'المتجر',
  'nav.chat': 'المحادثات',
  'nav.wallet': 'المحفظة',
  'nav.profile': 'حسابي',
  'nav.admin': 'الإدارة',
  'nav.publish': 'نشر لحظة / تغريدة ⚡',
  'nav.game': 'اللعبة ⚡',
  'header.search': 'ابحث بـ NOX ID أو الاسم أو الهاتف...',
  'header.daily_gift': 'هدية اليوم',
  'header.daily_gift_badge': '50 NXC',
  'header.language': 'اللغة',
  'header.sign_out': 'تسجيل الخروج',
  'header.notifications': 'الإشعارات',
  'header.close': 'إغلاق',
  'header.theme_light': 'الوضع النهاري',
  'header.theme_dark': 'الوضع الليلي',
  'gift.title': 'هدية التطبيق اليومية 🎁',
  'gift.subtitle': 'هدية يومية ثابتة من NOX لكل مستخدم بدون أي مهام',
  'gift.amount_line': '+50 عملة نوكس (NXC) · +25 نقطة خبرة',
  'gift.claim_btn': 'استلم هدية اليوم (+50 NXC)',
  'gift.claimed_btn': 'تم استلام هدية اليوم ✓',
  'gift.claimed_toast': 'تمت إضافة +50 عملة نوكس (NXC) إلى محفظتك!',
  'gift.desc': 'احصل كل يوم على 50 عملة نوكس مجانية بضغطة زر واحدة مباشرة إلى محفظتك.',
  'store.title': 'متجر نوكس الرسمي · NOX Market',
  'store.subtitle': 'تسوق المنتجات والعروض الحصرية — العملة الرسمية للدفع والبيع هي عملة نوكس (NXC)',
  'store.tab_shop': 'التسوق',
  'store.tab_orders': 'طلباتي',
  'store.tab_merchant': 'لوحة التاجر',
  'store.search_placeholder': 'ابحث عن منتج، ماركة، أو متجر في NOX Market...',
  'store.cart': 'سلة المشتريات',
  'store.empty_cart': 'سلة المشتريات فارغة حالياً',
  'store.add_to_cart': 'أضف للسلة',
  'store.buy_now': 'اشترِ الآن بعملة NXC',
  'store.checkout': 'إتمام الشراء بعملة NXC',
  'store.total': 'الإجمالي',
  'store.in_stock': 'متوفر',
  'store.out_of_stock': 'نفذت الكمية',
  'store.cat_all': 'الكل',
  'store.cat_electronics': 'إلكترونيات',
  'store.cat_fashion': 'أزياء',
  'store.cat_home': 'المنزل',
  'store.cat_beauty': 'جمال وعطور',
  'store.cat_gaming': 'ألعاب',
  'store.cat_digital': 'منتجات رقمية',
  'store.cat_other': 'أخرى',
  'store.shipping_title': 'بيانات الشحن والاستلام',
  'store.recipient_name': 'الاسم الكامل للمستلم',
  'store.shipping_phone': 'رقم الهاتف للتواصل',
  'store.shipping_city': 'المدينة / المحافظة',
  'store.shipping_address': 'العنوان التفصيلي',
  'store.merchant_only_admin': 'ملاحظة: إضافة التجار واعتمادهم يتم حصرياً من لوحة إدارة التطبيق.',
  'lang.modal_title': 'اختر لغة التطبيق (جميع لغات العالم)',
  'lang.modal_subtitle': 'يدعم التطبيق جميع لغات العالم مع ضبط اتجاه الواجهة تلقائياً (RTL / LTR)',
  'lang.search_placeholder': 'ابحث عن أي لغة في العالم (عربي، English، Français، Türkçe...)...',
  'lang.translating': 'جارٍ تهيئة ترجمة الواجهة...',
  'lang.current': 'اللغة الحالية',
  'common.loading': 'جارٍ التحميل...',
  'common.save': 'حفظ',
  'common.cancel': 'إلغاء',
  'common.delete': 'حذف',
} as const;

export type I18nKey = keyof typeof AR_DICT;

const EN_DICT: Record<I18nKey, string> = {
  'brand.name': 'NOX ⚡',
  'nav.home': 'Home',
  'nav.videos': 'Reels & Live',
  'nav.posts': 'Posts',
  'nav.store': 'Store',
  'nav.chat': 'Chat',
  'nav.wallet': 'Wallet',
  'nav.profile': 'Profile',
  'nav.admin': 'Admin',
  'nav.publish': 'Publish Post ⚡',
  'nav.game': 'Game ⚡',
  'header.search': 'Search by NOX ID, name, or phone...',
  'header.daily_gift': 'Daily Gift',
  'header.daily_gift_badge': '50 NXC',
  'header.language': 'Language',
  'header.sign_out': 'Sign Out',
  'header.notifications': 'Notifications',
  'header.close': 'Close',
  'header.theme_light': 'Light Mode',
  'header.theme_dark': 'Dark Mode',
  'gift.title': 'Daily App Gift 🎁',
  'gift.subtitle': 'Fixed daily gift from NOX for every user — no quests required',
  'gift.amount_line': '+50 NOX Coins (NXC) · +25 XP',
  'gift.claim_btn': 'Claim Daily Gift (+50 NXC)',
  'gift.claimed_btn': 'Today’s Gift Claimed ✓',
  'gift.claimed_toast': '+50 NOX Coins (NXC) added to your wallet!',
  'gift.desc': 'Receive 50 free NOX Coins every day with a single tap directly to your wallet.',
  'store.title': 'NOX Market · Official Store',
  'store.subtitle': 'Shop curated products and deals — official currency is NOX Coin (NXC)',
  'store.tab_shop': 'Shop',
  'store.tab_orders': 'My Orders',
  'store.tab_merchant': 'Merchant Desk',
  'store.search_placeholder': 'Search products, brands, or stores on NOX Market...',
  'store.cart': 'Shopping Cart',
  'store.empty_cart': 'Your shopping cart is empty',
  'store.add_to_cart': 'Add to Cart',
  'store.buy_now': 'Buy Now with NXC',
  'store.checkout': 'Checkout with NXC',
  'store.total': 'Total',
  'store.in_stock': 'In Stock',
  'store.out_of_stock': 'Out of Stock',
  'store.cat_all': 'All',
  'store.cat_electronics': 'Electronics',
  'store.cat_fashion': 'Fashion',
  'store.cat_home': 'Home & Living',
  'store.cat_beauty': 'Beauty & Oud',
  'store.cat_gaming': 'Gaming',
  'store.cat_digital': 'Digital Goods',
  'store.cat_other': 'Other',
  'store.shipping_title': 'Shipping & Delivery Details',
  'store.recipient_name': 'Recipient Full Name',
  'store.shipping_phone': 'Contact Phone Number',
  'store.shipping_city': 'City / Governorate',
  'store.shipping_address': 'Street & Detailed Address',
  'store.merchant_only_admin': 'Note: Store merchants are added and verified exclusively by Admin.',
  'lang.modal_title': 'Select App Language (All World Languages)',
  'lang.modal_subtitle': 'Full global language support with automatic RTL / LTR layout adaptation',
  'lang.search_placeholder': 'Search any world language (Arabic, English, French, Turkish...)...',
  'lang.translating': 'Preparing interface translation...',
  'lang.current': 'Current',
  'common.loading': 'Loading...',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
};

const BUILTIN_PARTIAL_DICTS: Record<string, Partial<Record<I18nKey, string>>> = {
  ar: AR_DICT,
  en: EN_DICT,
  fr: {
    'nav.home': 'Accueil',
    'nav.videos': 'Reels & Live',
    'nav.posts': 'Publications',
    'nav.store': 'Boutique',
    'nav.chat': 'Messages',
    'nav.wallet': 'Portefeuille',
    'nav.profile': 'Profil',
    'nav.admin': 'Admin',
    'nav.publish': 'Publier ⚡',
    'header.search': 'Rechercher par NOX ID ou nom...',
    'header.daily_gift': 'Cadeau du jour',
    'header.language': 'Langue',
    'header.sign_out': 'Déconnexion',
    'gift.title': 'Cadeau Quotidien 🎁',
    'gift.claim_btn': 'Recevoir (+50 NXC)',
    'gift.claimed_btn': 'Cadeau reçu ✓',
    'store.title': 'NOX Market · Boutique',
    'store.tab_shop': 'Acheter',
    'store.tab_orders': 'Commandes',
    'store.tab_merchant': 'Vendeur',
    'store.cart': 'Panier',
    'store.add_to_cart': 'Ajouter',
    'store.buy_now': 'Acheter en NXC',
    'store.checkout': 'Payer en NXC',
    'lang.modal_title': 'Choisir la langue (Monde entier)',
  },
  es: {
    'nav.home': 'Inicio',
    'nav.videos': 'Reels y Vivo',
    'nav.posts': 'Publicaciones',
    'nav.store': 'Tienda',
    'nav.chat': 'Chats',
    'nav.wallet': 'Billetera',
    'nav.profile': 'Perfil',
    'nav.admin': 'Admin',
    'nav.publish': 'Publicar ⚡',
    'header.search': 'Buscar por NOX ID o nombre...',
    'header.daily_gift': 'Regalo diario',
    'header.language': 'Idioma',
    'header.sign_out': 'Cerrar sesión',
    'gift.title': 'Regalo Diario 🎁',
    'gift.claim_btn': 'Reclamar (+50 NXC)',
    'gift.claimed_btn': 'Reclamado ✓',
    'store.title': 'NOX Market · Tienda',
    'store.tab_shop': 'Tienda',
    'store.tab_orders': 'Pedidos',
    'store.tab_merchant': 'Vendedor',
    'store.cart': 'Carrito',
    'store.add_to_cart': 'Añadir',
    'store.buy_now': 'Comprar con NXC',
    'store.checkout': 'Pagar con NXC',
    'lang.modal_title': 'Seleccionar idioma del mundo',
  },
  de: {
    'nav.home': 'Start',
    'nav.videos': 'Reels & Live',
    'nav.posts': 'Beiträge',
    'nav.store': 'Shop',
    'nav.chat': 'Chats',
    'nav.wallet': 'Wallet',
    'nav.profile': 'Profil',
    'nav.admin': 'Admin',
    'header.daily_gift': 'Tagesgeschenk',
    'header.language': 'Sprache',
    'header.sign_out': 'Abmelden',
    'gift.title': 'Tägliches Geschenk 🎁',
    'gift.claim_btn': 'Abholen (+50 NXC)',
    'gift.claimed_btn': 'Abgeholt ✓',
    'store.tab_shop': 'Einkaufen',
    'store.tab_orders': 'Bestellungen',
    'store.tab_merchant': 'Händler',
    'store.cart': 'Warenkorb',
    'store.add_to_cart': 'In den Warenkorb',
    'store.buy_now': 'Mit NXC kaufen',
  },
  tr: {
    'nav.home': 'Ana Sayfa',
    'nav.videos': 'Reels & Canlı',
    'nav.posts': 'Gönderiler',
    'nav.store': 'Mağaza',
    'nav.chat': 'Sohbet',
    'nav.wallet': 'Cüzdan',
    'nav.profile': 'Profil',
    'nav.admin': 'Yönetim',
    'header.daily_gift': 'Günlük Hediye',
    'header.language': 'Dil',
    'header.sign_out': 'Çıkış',
    'gift.title': 'Günlük Uygulama Hediyesi 🎁',
    'gift.claim_btn': 'Hediyeyi Al (+50 NXC)',
    'gift.claimed_btn': 'Bugünkü Hediye Alındı ✓',
    'store.tab_shop': 'Alışveriş',
    'store.tab_orders': 'Siparişlerim',
    'store.tab_merchant': 'Satıcı Paneli',
    'store.cart': 'Sepet',
    'store.add_to_cart': 'Sepete Ekle',
    'store.buy_now': 'NXC ile Satın Al',
  },
  it: {
    'nav.home': 'Home',
    'nav.videos': 'Reels e Live',
    'nav.posts': 'Post',
    'nav.store': 'Negozio',
    'nav.chat': 'Chat',
    'nav.wallet': 'Portafoglio',
    'nav.profile': 'Profilo',
    'header.daily_gift': 'Regalo del giorno',
    'store.tab_shop': 'Negozio',
    'store.tab_orders': 'Ordini',
    'store.cart': 'Carrello',
  },
  pt: {
    'nav.home': 'Início',
    'nav.videos': 'Reels e Live',
    'nav.posts': 'Posts',
    'nav.store': 'Loja',
    'nav.chat': 'Chat',
    'nav.wallet': 'Carteira',
    'nav.profile': 'Perfil',
    'header.daily_gift': 'Presente Diário',
    'store.tab_shop': 'Comprar',
    'store.tab_orders': 'Pedidos',
    'store.cart': 'Carrinho',
  },
  ru: {
    'nav.home': 'Главная',
    'nav.videos': 'Рилс и Эфир',
    'nav.posts': 'Посты',
    'nav.store': 'Магазин',
    'nav.chat': 'Чаты',
    'nav.wallet': 'Кошелёк',
    'nav.profile': 'Профиль',
    'header.daily_gift': 'Подарок дня',
    'gift.claim_btn': 'Получить (+50 NXC)',
    'store.tab_shop': 'Покупки',
    'store.tab_orders': 'Заказы',
    'store.cart': 'Корзина',
  },
  zh: {
    'nav.home': '首页',
    'nav.videos': '短视频与直播',
    'nav.posts': '动态',
    'nav.store': '商城',
    'nav.chat': '聊天',
    'nav.wallet': '钱包',
    'nav.profile': '我的',
    'header.daily_gift': '每日礼物',
    'gift.claim_btn': '领取 (+50 NXC)',
    'store.tab_shop': '购物',
    'store.tab_orders': '订单',
    'store.cart': '购物车',
  },
  ja: {
    'nav.home': 'ホーム',
    'nav.videos': 'リール・ライブ',
    'nav.posts': '投稿',
    'nav.store': 'ストア',
    'nav.chat': 'チャット',
    'nav.wallet': 'ウォレット',
    'nav.profile': 'マイページ',
    'header.daily_gift': 'デイリーギフト',
    'gift.claim_btn': '受け取る (+50 NXC)',
    'store.tab_shop': 'ショップ',
    'store.tab_orders': '注文履歴',
    'store.cart': 'カート',
  },
  ko: {
    'nav.home': '홈',
    'nav.videos': '릴스 & 라이브',
    'nav.posts': '게시물',
    'nav.store': '스토어',
    'nav.chat': '채팅',
    'nav.wallet': '지갑',
    'nav.profile': '프로필',
    'header.daily_gift': '오늘의 선물',
    'gift.claim_btn': '받기 (+50 NXC)',
    'store.tab_shop': '쇼핑',
    'store.tab_orders': '주문 내역',
    'store.cart': '장바구니',
  },
  hi: {
    'nav.home': 'होम',
    'nav.videos': 'रील्स और लाइव',
    'nav.posts': 'पोस्ट',
    'nav.store': 'स्टोर',
    'nav.chat': 'चैट',
    'nav.wallet': 'वॉलेट',
    'nav.profile': 'प्रोफ़ाइल',
    'header.daily_gift': 'दैनिक उपहार',
    'gift.claim_btn': 'प्राप्त करें (+50 NXC)',
    'store.tab_shop': 'खरीदारी',
    'store.tab_orders': 'मेरे ऑर्डर',
    'store.cart': 'कार्ट',
  },
  ur: {
    'nav.home': 'ہوم',
    'nav.videos': 'ریلز اور لائیو',
    'nav.posts': 'پوسٹس',
    'nav.store': 'اسٹور',
    'nav.chat': 'چیٹ',
    'nav.wallet': 'والٹ',
    'nav.profile': 'پروفائل',
    'header.daily_gift': 'روزانہ تحفہ',
    'gift.claim_btn': 'وصول کریں (+50 NXC)',
    'store.tab_shop': 'خریداری',
    'store.tab_orders': 'میرے آرڈرز',
    'store.cart': 'کارٹ',
  },
  fa: {
    'nav.home': 'خانه',
    'nav.videos': 'ریلز و لایو',
    'nav.posts': 'پست‌ها',
    'nav.store': 'فروشگاه',
    'nav.chat': 'گفتگو',
    'nav.wallet': 'کیف پول',
    'nav.profile': 'پروفایل',
    'header.daily_gift': 'هدیه روزانه',
    'gift.claim_btn': 'دریافت (+50 NXC)',
    'store.tab_shop': 'خرید',
    'store.tab_orders': 'سفارش‌ها',
    'store.cart': 'سبد خرید',
  },
  id: {
    'nav.home': 'Beranda',
    'nav.videos': 'Reels & Live',
    'nav.posts': 'Postingan',
    'nav.store': 'Toko',
    'nav.chat': 'Obrolan',
    'nav.wallet': 'Dompet',
    'nav.profile': 'Profil',
    'header.daily_gift': 'Hadiah Harian',
    'gift.claim_btn': 'Klaim (+50 NXC)',
    'store.tab_shop': 'Belanja',
    'store.tab_orders': 'Pesanan',
    'store.cart': 'Keranjang',
  },
};

const STORAGE_LANG_KEY = 'nox_app_language';
const STORAGE_CACHE_PREFIX = 'nox_i18n_cache_v1_';

interface I18nContextValue {
  langCode: string;
  language: WorldLanguageSpec;
  dir: 'rtl' | 'ltr';
  translating: boolean;
  setLanguage: (code: string) => void;
  t: (key: I18nKey) => string;
}

const I18nContext = createContext<I18nContextValue>({
  langCode: 'ar',
  language: WORLD_LANGUAGES[0],
  dir: 'rtl',
  translating: false,
  setLanguage: () => {},
  t: (key) => AR_DICT[key],
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [langCode, setLangCode] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LANG_KEY);
      if (saved && WORLD_LANGUAGES.some((l) => l.code === saved)) return saved;
    } catch {
      // ignore
    }
    return 'ar';
  });

  const [remoteCache, setRemoteCache] = useState<Record<string, Record<string, string>>>({});
  const [translating, setTranslating] = useState(false);

  const language = useMemo(
    () => WORLD_LANGUAGES.find((l) => l.code === langCode) || WORLD_LANGUAGES[0],
    [langCode],
  );

  // Sync HTML lang + dir attributes immediately
  useEffect(() => {
    document.documentElement.lang = language.code;
    document.documentElement.dir = language.dir;
    try {
      localStorage.setItem(STORAGE_LANG_KEY, language.code);
    } catch {
      // ignore
    }
  }, [language.code, language.dir]);

  // Fetch cached or AI-translated dictionary when picking any non-Arabic world language
  useEffect(() => {
    const code = language.code;
    if (code === 'ar' || code === 'en') return;

    let cached: Record<string, string> | null = null;
    try {
      const raw = localStorage.getItem(`${STORAGE_CACHE_PREFIX}${code}`);
      if (raw) cached = JSON.parse(raw);
    } catch {
      cached = null;
    }

    if (cached && Object.keys(cached).length >= 25) {
      setRemoteCache((prev) => ({ ...prev, [code]: cached! }));
      return;
    }

    let cancelled = false;
    setTranslating(true);
    const entries = Object.entries(EN_DICT);
    const keys = entries.map(([k]) => k);
    const texts = entries.map(([, v]) => v);

    fetch('/api/v1/i18n/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetLanguage: `${language.name} (${language.nativeName}, ISO ${code})`,
        texts,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.translations)) return;
        const dict: Record<string, string> = {};
        keys.forEach((k, idx) => {
          const val = data.translations[idx];
          if (typeof val === 'string' && val.trim()) {
            dict[k] = val.trim();
          }
        });
        if (Object.keys(dict).length > 0) {
          setRemoteCache((prev) => ({ ...prev, [code]: dict }));
          try {
            localStorage.setItem(`${STORAGE_CACHE_PREFIX}${code}`, JSON.stringify(dict));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setTranslating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [language.code, language.name, language.nativeName]);

  const setLanguage = useCallback((code: string) => {
    const clean = code.trim().toLowerCase();
    if (WORLD_LANGUAGES.some((l) => l.code === clean)) {
      setLangCode(clean);
    }
  }, []);

  const t = useCallback(
    (key: I18nKey): string => {
      if (langCode === 'ar') return AR_DICT[key];
      if (langCode === 'en') return EN_DICT[key];
      const remoteVal = remoteCache[langCode]?.[key];
      if (remoteVal) return remoteVal;
      const builtinVal = BUILTIN_PARTIAL_DICTS[langCode]?.[key];
      if (builtinVal) return builtinVal;
      return EN_DICT[key] || AR_DICT[key];
    },
    [langCode, remoteCache],
  );

  const value = useMemo(
    () => ({
      langCode: language.code,
      language,
      dir: language.dir,
      translating,
      setLanguage,
      t,
    }),
    [language, translating, setLanguage, t],
  );

  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n() {
  return useContext(I18nContext);
}
