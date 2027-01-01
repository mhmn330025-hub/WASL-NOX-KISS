# رفع مشروع WASL-NOX-KISS إلى GitHub من الهاتف

1. فك ضغط الملف `WASL-NOX-KISS-GITHUB-READY.zip`.
2. افتح مجلد المشروع الناتج؛ يجب أن ترى `package.json` و`src/` و`server.ts` و`vercel.json` في المستوى نفسه.
3. في مستودع GitHub اختر Add file ثم Upload files. ارفع **محتويات المجلد** مع الحفاظ على المجلدات الفرعية، وليس ملف ZIP نفسه.
4. لا ترفع أي ملف `.env` حقيقي أو مفاتيح خدمات. الملف المسموح هو `.env.example` فقط.
5. اكتب رسالة الالتزام `Add WASL NOX KISS source` ثم اضغط Commit changes.

ملاحظة: هذه حزمة مصدر مرتبة للرفع؛ لم يتم تأكيد نجاح build أو lint أو الاختبارات في هذه البيئة. كما أن نشر الواجهة على Vercel وحده لا يشغّل تلقائيًا خادم Express/WebSocket الموجود في `server.ts`.
