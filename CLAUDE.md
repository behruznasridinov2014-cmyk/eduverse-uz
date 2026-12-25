# EDUVERSE-UZ — loyiha konteksti (Claude Code uchun)

O'zbekiston xususiy maktablari uchun o'quv platformasi: onlayn dars, darslik bo'yicha 3D mavzular, davomat, uy vazifalari, baholar, ota-onalar kabineti. Egasi (platform_superadmin) maktablarni va odamlarni yaratadi; maktab (direktor/zavuch) o'zgarishlarni **ariza** orqali yuboradi, egasi tasdiqlaydi.

Foydalanuvchi bilan muloqot: **rus tilida, qisqa va sodda** (ba'zan o'zbekcha yozadi — o'sha tilda javob bering).

## Texnologiyalar
- pnpm monorepo (`pnpm-workspace.yaml`).
- `artifacts/api-server` — Express API (Vercel'da serverless), Drizzle ORM, Neon Postgres. Sxema `lib/db/src/schema/*.ts`; jadval/ustunlar server ishga tushganda **runtime schema-sync** bilan avtomatik qo'shiladi (`artifacts/api-server/src/lib/schema-sync.ts`), migratsiya fayllari yo'q.
- `artifacts/eduverse-uz` — React 18 + wouter + Vite. Uslublar `src/motion.css`, `glass.css`, `theme.css`. 3D sahnalar — o'zimizniki (`scene-kit.tsx`, `scenes-*.tsx`, `course-scenes.ts`), tashqi model yuklanmaydi.
- `lib/db`, `lib/api-client-react` (`pnpm exec tsc -b .` bilan yig'iladi — API turi o'zgarsa qayta yig'ing), `lib/api-spec/openapi.yaml`.
- Til: UZ / RU / EN (`t(language, uz, ru, en)` yordamchisi); matnlar sodda bo'lsin, «server», «API», «AI» kabi texnik so'zlar interfeysda bo'lmasin.

## Muhim fayllar
- Server marshrutlari: `artifacts/api-server/src/routes/` — `auth.ts` (kirish, Google OAuth, sessiyalar), `schools.ts`, `learning.ts` (davomat, mavzular), `school-tools.ts` (import, parol), `requests.ts` (arizalar, tarif, audit), `course.ts` (darslik jarayoni, kalendar, trenajyor), `lesson-rooms.ts` (onlayn dars), `demo.ts` (demo maktab).
- Frontend: `src/App.tsx` (marshrutlar, menyu), `course.tsx` + `course-data.ts` + `course-*.ts` (122 mavzu, 7-sinf), `scene-library.tsx`, `setup-wizard.tsx`, `school-requests.tsx`, `trainer.tsx`, `worksheet.tsx`, `google-auth.tsx`, `demo-panel.tsx`, `public-demo.tsx` (/demo — kirishsiz).
- Darsliklar: `artifacts/eduverse-uz/public/books/*.pdf` (7-sinf, to'liq emas).
- Hujjatlar: `docs/gotovnost-k-prodazhe.md` (sotuv), `docs/kak-polzovatsya.md`, `docs/turn-and-demo.md`.

## Deploy
- Vercel loyiha **eduverse-uz1** (ish sayti: https://eduverse-uz1.vercel.app) `newrepo` remote'ning `main` branch'idan quriladi. Ish branch: `claude/eduverse-audit-fixes-90b31c` (remote `origin`). Har versiyani commit + push qiling: `git push newrepo HEAD:main && git push origin HEAD`.
- Alohida **demo sayt**: loyiha `eduverse-demo`, https://eduverse-demo-two.vercel.app, o'z Neon branch'i `demo-show` (to'qima ma'lumotlar). Ish saytiga aloqasi yo'q.
- Neon loyiha `floral-math-69766457`: `production` (default), zaxira branch'lar `backup-*`, `check-*`. **Katta o'zgarishdan oldin zaxira branch yarating.**
- Yig'ish/tekshirish: `pnpm run build`, API testlari `cd artifacts/api-server && pnpm test` (67 ta).

## Rollar va huquqlar (buzmang)
- `platform_superadmin` (ega) → maktab/odam yaratadi, arizani tasdiqlaydi, tarif qo'yadi.
- `school_director` / `school_admin` (zavuch) → ariza yuboradi, parol tiklaydi (o'qituvchi/o'quvchiga), direktorni va boshqa zavuchni tegmaydi.
- `teacher` → dars, fan bo'yicha davomat, mavzu, varaq, baholash. **Hech qachon** o'quvchi qo'shmaydi/o'chirmaydi, akkaunt yaratmaydi, ota-onani bog'lamaydi (server tekshiradi: `canManagePeople`).
- Sinf rahbari (`school_classes.homeroom_teacher_id`, direktor «Классы» ustasida tanlaydi) — faqat o'z sinfi uchun (egasi 1-dek qarori, eMaktab kabi): ota-ona akkauntini yaratadi va bog'laydi, o'quvchi/ota-onaga yangi parol beradi, sababli qoldirishni belgilaydi (`routes/homeroom.ts`). O'qituvchi/xodim parolini faqat direktor/zavuch tiklaydi.
- Dars rollar bo'yicha (2-dek): o'qituvchi «Tushuntirish → 3D sinfga → Sinf testi → Uy vazifasi» (`TEACHER_FLOW`, taqdimot ekranga), o'quvchi «3D → Test → Uy vazifasi» (`FLOW`), tepasida «Dars mavzusi»; o'qituvchi tushuntirayotganda (sinf bilan birga yoqilgan) o'quvchida «O'qituvchini tinglang».
- Darsligi yo'q fan: o'qituvchi dars mavzusini yozadi (`lesson_day_topics`, `PUT /classes/:id/day-topic`), o'quvchi/ota-ona dars kartasida ko'radi.
- Maktab darsliklari: direktor/zavuch «Школа → Учебники»da PDF (40 MB gacha, 2.5 MB bo'laklarda `school_book_parts`) yoki havola qo'shadi; maktabdagi hamma «Darsliklar»da ko'radi (`routes/school-books.ts`).
- «Darslarni tayyorlash» (8-dek): direktor yuklagan PDF darslikni Gemini (`GEMINI_API_KEY`) o'qiydi — mundarija → mavzular choraklar bo'yicha (haftasiga N dars), har mavzuga mohiyat, savollar, 5 savollik test, uy vazifasi va bizning 3D sahna (`lib/book-plan.ts` katalogi). Jadval `school_book_plans`; qadamlar qisqa (Vercel 60 s): `POST …/plan` → `POST …/plan/step` takror. Front: `book-plan.tsx`, `school-course.ts` (maktab kitoblari `SCHOOL_COURSE`ga qo'shiladi va `bookForLesson` avval ularni oladi). Lokal sinov: `GEMINI_API_KEY=… node artifacts/api-server/try-book-plan.ts <pdf>`.
- «Подключение школы» kartasi (`school-path.tsx`, `GET /schools/:id/setup-path`): EDUVERSE maktab+direktor → o'qituvchilar → sinflar+rahbar → o'quvchilar → fan o'qituvchilari → jadval → ota-onalar (sinf rahbari).
- Menyu (24-dek): ega — «Школы» (`/dashboard`), «Новая школа» (`/admin/new`), «История изменений» (`/admin/history`), maktab sahifasi `/admin/school/:id` (holati, direktor, «Новый пароль»). Direktor/zavuch — Главная, Классы, Люди, Расписание, Учебники, Давомат, Замены, Аналитика; eski `/school?tab=…` havolalar yangisiga o'tadi (`pathOf`).
- Avtomatik jadval: «Расписание → Составить автоматически» (`POST /schools/:id/timetable/auto`, `lib/auto-timetable.ts`, soatlar — 2026–2027 tayanch o'quv reja); faqat taklif qaytaradi, direktor «Сохранить расписание»ni bosmaguncha saqlanmaydi, jadvali bor sinflarga tegmaydi.
- Sinf testi: noto'g'ri variantlar to'g'risiga o'xshash bo'lishi kerak (`lesson-engine.ts`: `numberChoices`, `wrongAnswers`); javoblar bittalab saqlanadi, sahifa yangilansa test davom etadi.
- Test himoyasi (24-dek, `ui/protect.tsx`): nusxa olish/menyu/chop etish yopiq, oynadan chiqsa savol yashiriladi, ustida o'quvchi ismi; `leaves` (testdan chiqishlar) o'qituvchida ko'rinadi. Sinf testida birinchi tugatilgan natija rasmiy, har o'quvchida savol tartibi o'zgacha.
- Chorak tabeli (25-dek, 100 ballik tizim, 5–11-sinf, buyruq 1-mh / 2117-2): 10 — jurnal va uy vazifasi baholari o'rtachasi (saqlanmaydi, hisoblanadi), 50 — BSB (chorakda 1–3 ta, birga 50 ballga o'tkaziladi), 40 — ChSB; 86/66/30 → 5/4/3. Hisob `lib/report-card.ts` (toza funksiyalar, testlari bor), marshrutlar `routes/report-cards.ts`, jadvallar `summative_works`, `summative_points`. Ballni faqat fan o'qituvchisi (yoki rahbariyat) qo'yadi; butun sinf tabelini sinf rahbari va rahbariyat, o'quvchi/ota-ona faqat o'zinikini ko'radi. Sababsiz qayta topshirish ko'pi 65%. Front: `summative.tsx` (o'qituvchi «БСБ и ЧСБ»), `report-card.tsx` (tabel, prognoz, chop etish), `quarter-control.tsx` (direktor «Аналитика → Четверть», «Напомнить»).
- «Ребёнка не будет» (`absence_notices`, `absence-notice.tsx`): ota-ona oldindan yozadi (14 kungacha), sinf rahbari (yo'q bo'lsa rahbariyat) qabul qilsa, kunlar davomatda «sababli» bo'ladi va o'qituvchida dars davomati shu belgi bilan ochiladi.
- Har bir maktab ma'lumoti izolyatsiya qilingan (ikki maktab bilan 42 ta so'rov tekshirilgan).
- O'quvchini chiqarish ma'lumotni o'chirmaydi: `users.status` (expelled/transferred/graduated), baholar va davomat saqlanadi.
- Tarif/to'lov yo'q (egasi 8-dek qarori): hamma bo'lim hamma maktabga ochiq, narxni egasi direktor bilan telefonda kelishadi. `plans.ts` doim `pro` qaytaradi; eski ustunlar (plan, billing_*) bazada tegilmagan. Egasining «Обзор»i — `GET /api/admin/overview` (pulsiz).
- Qo'ng'iroqcha xabarlari uch tilda (25-dek, `lib/inbox.ts`): `pushNotice`ga `(lang) => matn` bering, `GET /me/notifications?lang=` o'quvchi tilida qaytaradi.
- `/privacy` «Политика конфиденциальности» va `/copyright` «Авторские права» (`legal.tsx`, kirishsiz; eski `/legal` → copyright), havolalar pastda «© 2026 EDUVERSE-UZ» qatorida. Yangi ma'lumot yoki tashqi xizmat qo'shilsa, `/privacy`ni ham yangilang; ИИga o'quvchi ismi yuborilmaydi.  ildizda `LICENSE` (barcha huquqlar himoyalangan) va `THIRD-PARTY.md`. 7-sinf PDF darsliklari nashriyotniki: yozma ruxsatsiz ko'chirish taqiqlangan.
- O'zbekcha sanani brauzer to'g'ri yozmaydi: `uzDate` (`school-data.tsx`) ishlating.
- Maktab yaratish (`owner-setup.tsx`): Maktab → Direktor → Zavuch (ixtiyoriy) → Loginlar; bor narsa qayta so'ralmaydi. Direktor «Классы»: bir nechta sinf birdan (7-Б, 7-Е) → o'quvchilar (loginlar darhol) → sinf rahbari → fanlar.

## Xavfsizlik qoidalari
- Sirlarni (kalit, parol, DATABASE_URL) fayllarga yozmang, chatga chiqarmang, git'ga qo'shmang. `.env*`, `docs/demo-logins.txt`, `docs/demo-site-logins.txt` — `.gitignore`da.
- Ish saytiga (eduverse-uz1) foydalanuvchi parolini men kiritmayman; tekshirish — lokal sayt + Neon `check-*` branch nusxasida.
- O'chirishdan oldin foydalanuvchiga ayting va (kerak bo'lsa) zaxira oling.
- Parol: kamida 10 belgi, harf+raqam; parol o'zgarsa boshqa sessiyalar yopiladi. Google orqali kirish faqat bog'langan akkauntga (ro'yxatdan o'tish yo'q); GOOGLE_CLIENT_ID/SECRET Vercel'da.
- Ish saytining sozlamalari: Vercel env (`vercel env pull .env.vercel` — lokal, git'ga tushmaydi).

## Tekshirish tartibi (lokal)
1. Neon'da `check-*` branch'ni yarating/yangilang, uning connection string'ini faqat jarayon muhitiga bering.
2. API: `pnpm --filter @workspace/api-server run dev` (port 5000); sayt: `pnpm --filter @workspace/eduverse-uz run dev -- --host 127.0.0.1 --port 4173`, `API_SERVER_URL=http://127.0.0.1:5000`.
3. Rollarni **alohida brauzer/inkognito**da tekshiring (bitta brauzerda o'qituvchi+o'quvchi sessiyasi to'qnashadi).
4. Avval tsc (`pnpm exec tsc --noEmit -p .`), keyin build va testlar, so'ng commit/push.

## Ma'lum cheklovlar
- Tayyor 122 mavzu matni faqat rus tilida (interfeys 3 tilda). Darsliklar faqat 7-sinf, PDF to'liq emas (fizika 43 bet, kimyo 49, biologiya 60, matematika 150).
- TURN kalitlari (video maktab tarmog'ida), Telegram bot tokeni, domen, fayl ombori (Vercel Blob) — hali ulanmagan.
- ИИ-yordamchi olib tashlangan; faqat uy vazifasini «o'zi yozganmi» tekshiruvi (Gemini) qoldi.
- Maktab ichida FIO noyob bo'lishi kerak (takror bo'lsa nomga raqam qo'shiladi).

## Foydalanuvchi ko'rsatmalari (doimiy)
- Avval reja ayting, keyin bajaring; katta o'zgarishdan oldin zaxira; har versiyani commit+push; redeploy ruxsat etilgan.
- «Mavjud funksiyalarni o'chirmang»; ortiqcha/texnik so'zlarni interfeysdan olib tashlang.
- Narx/to'lov saytda yo'q: egasi direktor bilan o'zi kelishadi.
