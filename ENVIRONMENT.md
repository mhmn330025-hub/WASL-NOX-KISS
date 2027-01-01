# إعداد بيئة WASL / NOX

انسخ `.env.example` إلى `.env` محليًا، ثم أدخل القيم من لوحات الخدمات. لا ترفع `.env` إلى GitHub.

## Supabase NOX / PostgreSQL
- `DATABASE_URL`: رابط PostgreSQL من إعدادات الاتصال في مشروع Supabase، ويظل خادميًا.
- `SUPABASE_URL` و`SUPABASE_ANON_KEY`: لا تستخدمهما إلا في مواضع العميل المصرح بها.
- `SUPABASE_SERVICE_ROLE_KEY`: خادمي وسري للغاية؛ لا تضفه إلى الواجهة ولا تشاركه في المحادثة.
- استخدم SSL. ابدأ بحجم اتصال صغير، ثم اختبره قبل أي توسع.

## DBByte S3-compatible storage
املأ `MEDIA_BUCKET_NAME` و`MEDIA_S3_ENDPOINT` و`MEDIA_ACCESS_KEY_ID` و`MEDIA_SECRET_ACCESS_KEY` بالقيم التي تعرضها لوحة DBByte. لا تخمّن عنوان endpoint أو المنطقة. لا تضع أي مفتاح داخل متغير يبدأ بـ`VITE_`.

## Agora
أدخل `AGORA_APP_ID` و`AGORA_APP_CERTIFICATE` على الخادم فقط. لا ترسل الشهادة في المحادثة.

## الهوية الحالية
التطبيق الموجود يعتمد Firebase في مسارات عديدة. لا تحذف إعدادات Firebase ولا تغيّر مزود تسجيل الدخول قبل ترحيل واختبار يحافظ على معرفات مستخدمي WASL الحالية. متغيرات Supabase وحدها لا تنقل الحسابات ولا تجعل المصادقة متصلة.

## غرف NOX KISS
`KISS_INITIAL_ROOM_COUNT=20` و`KISS_ROOM_CAPACITY=10`. يجب أن يفرض الخادم الحد الفعلي؛ لا تعتمد على إعدادات الواجهة فقط. `KISS_MAX_PLANNED_ROOM_COUNT=100` هو سقف التوسع المخطط وليس عدد الغرف المنشأة حاليًا.
