# NOX PostgreSQL Database Migration Guide

يحتوي هذا المجلد على مخطط قاعدة البيانات العلائقية الكامل لمنصة **NOX – نوكس ⚡** والمجهّز للربط المستقبلي مع **PostgreSQL 15+**.

## محتويات المجلد
- `migrations/001_initial_schema.sql`: ملف الترحيل الأولي ويغطي:
  - الهويات والحسابات (`users`, `user_sessions`)
  - العلاقات الاجتماعية (`friend_requests`, `follows`, `user_blocks`)
  - المنشورات والقصص والريلز (`posts`, `post_comments`, `stories`, `videos`)
  - المحادثات الموحدة وسجل المكالمات (`conversations`, `conversation_members`, `messages`, `chat_calls`)
  - البث المباشر وتجمع مشاريع Agora (`agora_projects`, `live_sessions`)
  - غرف دوران الزجاجة (`kiss_rooms`)
  - المحفظة المالية وسجل المعاملات وطلبات شحن Orange Cash (`wallets`, `wallet_transactions`, `gift_catalog`, `nxc_packages`, `recharge_requests`)
  - الإشعارات والبلاغات وسجل التدقيق الإداري وإعدادات النظام (`notifications`, `moderation_reports`, `admin_audit_logs`, `system_settings`)

## خطوات الترحيل عند الربط الإنتاجي
> **الحالة الحالية:** هذا المخطط لا ينشئ اتصالًا ولا يُشغّل ترحيلًا تلقائيًا. لا تنفّذه على قاعدة قائمة أو بيانات حقيقية قبل مراجعة توافق المخطط، إعداد نسخة احتياطية والتحقق من استعادتها، واعتماد الخطة والتكلفة وحدودها.

1. اختر قاعدة PostgreSQL بعد التحقق من الخطة المجانية وحدود الاستخدام؛ لا تُفعّل خطة مدفوعة دون موافقة صريحة.
2. أضف رابط الاتصال في ملف `.env`:
   ```env
   DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/nox_db?sslmode=require"
   ```
3. نفّذ الترحيل الأولي عبر `psql`:
   ```bash
   psql "$DATABASE_URL" -f database/migrations/001_initial_schema.sql
   ```
4. اربط حزمة `pg` أو `drizzle-orm` مع المحوّل الجاهز في `server/integrations/postgres.ts`.
