# مشروع نوكس الاحترافي (NOX Super App & Ecosystem)

نظام اجتماعي وترفيهي واقتصادي متكامل (Super App) يجمع بين شبكة التواصل الاجتماعي (ريلز، بث مباشر، ستوريز)، نظام الغرف الصوتية والمرئية التفاعلية (NOX KISS)، متجر إلكتروني متكامل (NOX Market) يدعم الدفع بعملات نوكس (NXC) والدفع كاش عند الاستلام (COD) مع تحديد الموقع عبر GPS، نظام المحفظة المالية والتحويلات، والهدايا الافتراضية، ولوحة تحكم الإدارة.

---

## 🚀 متطلبات التشغيل
- Node.js (الإصدار 18 أو احدث)
- npm أو pnpm أو yarn

---

## 🛠️ خطوات التشغيل المحلي (Local Development)

1. **تثبيت الحزم والتبعيات:**
   ```bash
   npm install
   ```

2. **تشغيل خادم التطوير (Development Server):**
   ```bash
   npm run dev
   ```
   يعمل الخادم المدمج (Express + Vite) على المنفذ `http://localhost:3000`.

3. **بناء المشروع للإنتاج (Production Build):**
   ```bash
   npm run build
   ```

4. **تشغيل نسحة الإنتاج:**
   ```bash
   npm start
   ```

---

## 📦 محتويات المشروع
- **Frontend:** React 18, TypeScript, Tailwind CSS, Lucide Icons.
- **Backend:** Node.js, Express, Vite Middleware, Existing Firebase identity/data paths retained during migration; Supabase PostgreSQL is the target relational database; Backblaze B2 is the approved media-storage target (credentials and upload adapter still required).
- **Modules:**
  - ريلمين (Reels & Paid Videos)
  - بث مباشر (Live Streaming & PK Battles)
  - غرف NOX KISS التفاعلية
  - متجر نوكس (NOX Market - Amazon-style)
  - المحفظة والعملات (NXC Wallet)
  - لوحة الإدارة الشاملة (Admin Desk)
  - دعم متعدد اللغات (180+ لغة مع RTL تلقائي)
  - منحة ترحيب قدرها 100 NXC لكل حساب جديد، مرة واحدة فقط، مع تسجيلها في سجل المحفظة
