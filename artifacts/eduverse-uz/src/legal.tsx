import { Link } from 'wouter';
import { BookOpen, Box, Clock, Copyright, Database, Eye, Globe, LogIn, ShieldCheck, Target, UserCheck, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppLanguage } from './localization';
import { LANGUAGES } from './ui/config';
import { Select } from './ui/select';

/*
 * Two open pages, no sign-in needed:
 *   /privacy   — «Политика конфиденциальности»: what is kept about people, who sees it, where it goes;
 *   /copyright — «Авторские права»: who owns EDUVERSE, whose books and 3D models are used.
 * The old address /legal opens /copyright. Every line must be true of the site.
 */

export type LegalKind = 'privacy' | 'copyright';
export const legalKind = (path: string): LegalKind | null => (path === '/privacy' ? 'privacy' : path === '/copyright' || path === '/legal' ? 'copyright' : null);

const t = (language: AppLanguage, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
const YEAR = Math.max(2026, new Date().getFullYear());

const privacyTitle = (language: AppLanguage) => t(language, 'Maxfiylik siyosati', 'Политика конфиденциальности', 'Privacy policy');
const copyrightTitle = (language: AppLanguage) => t(language, 'Mualliflik huquqi', 'Авторские права', 'Copyright');

/** «© 2026 EDUVERSE-UZ · Политика конфиденциальности · Авторские права» — the line at the bottom of the open pages and of the profile. */
export function RightsLine({ language }: { language: AppLanguage }) {
  return (
    <span className="rights-line" data-locale-preserve="true">
      © {YEAR} EDUVERSE-UZ. {t(language, 'Barcha huquqlar himoyalangan.', 'Все права защищены.', 'All rights reserved.')}{' '}
      <Link href="/privacy">{privacyTitle(language)}</Link> · <Link href="/copyright">{copyrightTitle(language)}</Link>
    </span>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <section className="panel legal-section"><h2>{icon} {title}</h2>{children}</section>;
}

const list = (items: string[]) => <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;

function CopyrightText({ language }: { language: AppLanguage }) {
  return (
    <>
      <h1>{copyrightTitle(language)}</h1>

      <Section icon={<Copyright size={18} />} title={t(language, 'EDUVERSE kimga tegishli', 'Кому принадлежит EDUVERSE', 'Who owns EDUVERSE')}>
        <p>{t(language,
          `© ${YEAR} EDUVERSE-UZ. Sayt, uning ko‘rinishi, dasturi, dars tushuntirishlari, testlari va o‘zimiz yasagan 3D sahnalar mualliflik huquqi bilan himoyalangan.`,
          `© ${YEAR} EDUVERSE-UZ. Сайт, его вид, программа, объяснения к урокам, тесты и наши собственные 3D-сцены защищены авторским правом.`,
          `© ${YEAR} EDUVERSE-UZ. The site, its look, its software, the lesson explanations, the tests and our own 3D scenes are protected by copyright.`)}</p>
        {list([
          t(language, 'Maktab, o‘qituvchi, o‘quvchi va ota-ona saytdan o‘qish uchun foydalanadi.', 'Школа, учитель, ученик и родитель пользуются сайтом для учёбы.', 'The school, teachers, pupils and parents use the site for studying.'),
          t(language, 'Ruxsatsiz nusxa olish, sotish yoki boshqa saytga joylash mumkin emas.', 'Копировать, продавать или выкладывать на другой сайт без разрешения нельзя.', 'It may not be copied, sold or put on another site without permission.'),
          t(language, 'Maktab yuklagan kitob, vazifa va suratlar egasining o‘zida qoladi.', 'Книги, задания и фото, которые загрузила школа, остаются собственностью их владельцев.', 'Books, tasks and photos uploaded by a school stay the property of their owners.'),
        ])}
      </Section>

      <Section icon={<BookOpen size={18} />} title={t(language, 'Darsliklar', 'Учебники', 'Textbooks')}>
        <p>{t(language,
          '7-sinf darsliklariga huquq ularning nashriyotlariga tegishli, EDUVERSE ularga da’vo qilmaydi:',
          'Права на учебники 7 класса принадлежат их издателям, EDUVERSE на них не претендует:',
          'The grade 7 textbooks belong to their publishers; EDUVERSE makes no claim to them:')}</p>
        {list([
          t(language, 'Biologiya, fizika, kimyo: © Marshall Cavendish Education, © Novda Edutainment, 2026.', 'Биология, физика, химия: © Marshall Cavendish Education, © Novda Edutainment, 2026.', 'Biology, physics, chemistry: © Marshall Cavendish Education, © Novda Edutainment, 2026.'),
          t(language, 'Matematika: © Star Publishing, © Novda Edutainment, 2026.', 'Математика: © Star Publishing, © Novda Edutainment, 2026.', 'Mathematics: © Star Publishing, © Novda Edutainment, 2026.'),
        ])}
        <p>{t(language,
          'Maktab o‘z darsligini yuklaganda undan foydalanish huquqi borligiga o‘zi javob beradi. Huquq egasi murojaat qilsa, materialni olib tashlaymiz.',
          'Когда школа загружает свой учебник, она сама отвечает за право им пользоваться. По обращению правообладателя мы убираем материал.',
          'When a school uploads its own textbook, the school is responsible for having the right to use it. We remove material when its owner asks.')}</p>
      </Section>

      <Section icon={<Box size={18} />} title={t(language, '3D va boshqa materiallar', '3D и другие материалы', '3D and other materials')}>
        <p>{t(language,
          'Ba’zi 3D modellar boshqa mualliflarniki: ular Sketchfab ko‘rish oynasida ochiladi va model ostida muallif ismi yoziladi. Videolar YouTube oynasida ochiladi, huquq video egasida qoladi. Shriftlar (DM Sans, Inter, Literata) va belgilar ochiq litsenziya bilan ishlatiladi.',
          'Часть 3D-моделей сделали другие авторы: они открываются в окне просмотра Sketchfab, имя автора написано под моделью. Видео открываются в окне YouTube, права остаются у владельца видео. Шрифты (DM Sans, Inter, Literata) и значки используются по открытым лицензиям.',
          'Some 3D models were made by other authors: they open in the Sketchfab viewer, with the author’s name under the model. Videos open in the YouTube player and belong to their owners. The fonts (DM Sans, Inter, Literata) and icons are used under open licences.')}</p>
      </Section>
    </>
  );
}

function Privacy({ language }: { language: AppLanguage }) {
  return (
    <>
      <h1>{privacyTitle(language)}</h1>
      <p className="legal-date">{t(language, '2026-yil 25-dekabrdan amal qiladi.', 'Действует с 25 декабря 2026 года.', 'In force from 25 December 2026.')}</p>

      <Section icon={<Database size={18} />} title={t(language, 'Qanday ma’lumotlar saqlanadi', 'Какие данные хранятся', 'What data is kept')}>
        <p>{t(language, 'EDUVERSE’da ochiq ro‘yxatdan o‘tish yo‘q: odamlarni maktab qo‘shadi. Saytda quyidagilar saqlanadi:', 'В EDUVERSE нет открытой регистрации: людей добавляет школа. На сайте хранятся:', 'EDUVERSE has no open sign-up: the school adds people. The site keeps:')}</p>
        {list([
          t(language, 'ism-familiya, rol, sinf, login, ota-ona va farzand bog‘lanishi;', 'имя и фамилия, роль, класс, логин, связь родителя с ребёнком;', 'name, role, class, login, the link between parent and child;'),
          t(language, 'telefon, elektron pochta va profil surati, agar kiritilgan bo‘lsa;', 'телефон, электронная почта и фото профиля, если их внесли;', 'phone, e-mail and profile photo, if entered;'),
          t(language, 'baholar, davomat, test natijalari, uy vazifasi matni va suratlari;', 'оценки, посещаемость, результаты тестов, тексты и фото домашних работ;', 'marks, attendance, test results, homework texts and photos;'),
          t(language, 'ota-ona farzandi kelmasligi haqida yozgan xabar va uning sababi. Uni sinf rahbari va maktab rahbariyati ko‘radi;', 'сообщение родителя о том, что ребёнка не будет, и причина. Его видят классный руководитель и руководство школы;', 'a parent’s message that the child will be away and the reason. The class teacher and the school management see it;'),
          t(language, 'ota-ona va o‘qituvchi yozishmalari, ovozli va video xabarlar;', 'переписка родителя с учителем, голосовые и видеосообщения;', 'messages between parent and teacher, voice and video messages;'),
          t(language, 'hujjat surati, faqat maktab uni o‘zi qo‘shgan bo‘lsa. Uni maktab rahbariyati ko‘radi;', 'фото документа, только если школа сама его добавила. Его видит руководство школы;', 'a photo of a document, only if the school added it. The school management sees it;'),
          t(language, 'kirish vaqti, qurilma turi va internet manzilining bir qismi, begona kirishni payqash uchun.', 'время входа, вид устройства и часть интернет-адреса, чтобы заметить чужой вход.', 'sign-in time, kind of device and part of the internet address, to notice a stranger.'),
        ])}
      </Section>

      <Section icon={<Target size={18} />} title={t(language, 'Ular nima uchun kerak', 'Зачем они нужны', 'What it is for')}>
        <p>{t(language,
          'Faqat o‘qish uchun: dars o‘tish, davomat va bahoni yuritish, uy vazifasini tekshirish, ota-onaga xabar berish va akkauntni himoya qilish. Ma’lumotlar sotilmaydi, reklama uchun ishlatilmaydi. Saytda reklama yo‘q.',
          'Только для учёбы: провести урок, вести посещаемость и оценки, проверить домашнюю работу, сообщить родителю и защитить аккаунт. Данные не продаются и не используются для рекламы. Рекламы на сайте нет.',
          'Only for studying: to hold lessons, keep attendance and marks, check homework, inform parents and protect accounts. Data is not sold or used for advertising. The site has no advertising.')}</p>
      </Section>

      <Section icon={<Eye size={18} />} title={t(language, 'Kim ko‘radi', 'Кто их видит', 'Who sees it')}>
        {list([
          t(language, 'O‘quvchi o‘z ma’lumotini, ota-ona faqat o‘z farzandinikini ko‘radi.', 'Ученик видит свои данные, родитель только данные своего ребёнка.', 'A pupil sees their own data, a parent only their own child’s.'),
          t(language, 'O‘qituvchi o‘zi dars beradigan sinflarni, direktor va zavuch o‘z maktabini ko‘radi.', 'Учитель видит классы, в которых ведёт уроки, директор и завуч видят свою школу.', 'A teacher sees the classes they teach; the director and deputy see their school.'),
          t(language, 'Bir maktab boshqa maktab ma’lumotini ko‘rmaydi.', 'Одна школа не видит данные другой.', 'One school does not see another school’s data.'),
          t(language, 'EDUVERSE egasi maktabni ulash va yordam berish uchun kirish huquqiga ega.', 'Владелец EDUVERSE имеет доступ, чтобы подключать школу и помогать ей.', 'The owner of EDUVERSE has access in order to connect and help the school.'),
        ])}
      </Section>

      <Section icon={<Globe size={18} />} title={t(language, 'Qayerda saqlanadi va kimga uzatiladi', 'Где хранятся и кому передаются', 'Where it is kept and who receives it')}>
        <p>{t(language,
          'Ma’lumotlar bazasi O‘zbekistondan tashqarida, Singapurda joylashgan. Sayt ishlashi uchun quyidagi xizmatlardan foydalanamiz:',
          'База данных находится за пределами Узбекистана, в Сингапуре. Для работы сайта мы пользуемся такими сервисами:',
          'The database is outside Uzbekistan, in Singapore. The site works with these services:')}</p>
        {list([
          t(language, 'Vercel va Neon: sayt ishlaydi va ma’lumotlar saqlanadi.', 'Vercel и Neon: на них работает сайт и хранятся данные.', 'Vercel and Neon: they run the site and keep the data.'),
          t(language, 'Google sun’iy intellekti: uy vazifasi matni yoki surati va darsdagi savollar tekshirish uchun yuborilishi mumkin. O‘quvchi ismini biz qo‘shmaymiz, ammo u daftar suratida yozilgan bo‘lishi mumkin.', 'Искусственный интеллект Google: для проверки могут отправляться текст или фото домашней работы и вопросы на уроке. Имя ученика мы не добавляем, но оно может быть написано на фото тетради.', 'Google’s artificial intelligence: homework text or photos and lesson questions may be sent for checking. We do not add the pupil’s name, but it may be written on the notebook photo.'),
          t(language, 'Google orqali kirish: faqat akkauntni profilda o‘zingiz bog‘lasangiz.', 'Вход через Google: только если вы сами привязали аккаунт в профиле.', 'Google sign-in: only if you linked the account in your profile yourself.'),
          t(language, 'Telegram: faqat uni o‘zingiz ulasangiz, baho va davomat xabarlari shu yerga ham keladi. Istalgan payt uzish mumkin.', 'Telegram: только если вы сами его подключили, туда приходят сообщения об оценках и посещаемости. Отключить можно в любой момент.', 'Telegram: only if you connected it yourself, messages about marks and attendance also go there. You can disconnect it at any time.'),
          t(language, 'Brevo: parolni tiklash kodini elektron pochtaga yuboradi.', 'Brevo: отправляет на почту код для восстановления пароля.', 'Brevo: sends the password reset code by e-mail.'),
          t(language, 'YouTube va Sketchfab: video yoki 3D model ochilganda ularning o‘z qoidalari amal qiladi.', 'YouTube и Sketchfab: когда вы открываете видео или 3D-модель, действуют их собственные правила.', 'YouTube and Sketchfab: when you open a video or a 3D model, their own rules apply.'),
        ])}
      </Section>

      <Section icon={<Users size={18} />} title={t(language, 'Bolalar ma’lumotlari', 'Данные детей', 'Children’s data')}>
        <p>{t(language,
          '18 yoshgacha bo‘lgan o‘quvchi ma’lumotini kiritishdan oldin maktab ota-ona yoki qonuniy vakilning yozma roziligini oladi. Ota-ona rozilikni maktabga yozma murojaat qilib qaytarib olishi mumkin.',
          'Прежде чем внести данные ученика младше 18 лет, школа получает письменное согласие родителя или законного представителя. Родитель может отозвать согласие, написав в школу.',
          'Before entering the data of a pupil under 18, the school obtains the written consent of a parent or legal representative. A parent can withdraw the consent by writing to the school.')}</p>
      </Section>

      <Section icon={<Clock size={18} />} title={t(language, 'Qancha saqlanadi', 'Сколько хранятся', 'How long it is kept')}>
        {list([
          t(language, 'Maktab EDUVERSE’dan foydalanayotgan vaqt davomida.', 'Пока школа пользуется EDUVERSE.', 'While the school uses EDUVERSE.'),
          t(language, 'O‘quvchi maktabdan ketsa, kirish yopiladi, baholar va davomat maktab tarixida qoladi.', 'Если ученик ушёл из школы, вход закрывается, а оценки и посещаемость остаются в истории школы.', 'When a pupil leaves, sign-in is closed, and marks and attendance stay in the school’s history.'),
          t(language, 'Maktab o‘chirilsa, uning ma’lumotlari saytdan o‘chiriladi. Zaxira nusxalarda ular yana bir muddat qolishi mumkin.', 'Если школу удаляют, её данные удаляются с сайта. В резервных копиях они могут оставаться ещё некоторое время.', 'When a school is deleted, its data is deleted from the site. It may remain in backups for some time.'),
        ])}
      </Section>

      <Section icon={<ShieldCheck size={18} />} title={t(language, 'Himoya, kamera va qurilma xotirasi', 'Защита, камера и память устройства', 'Protection, camera and device memory')}>
        {list([
          t(language, 'Parol ochiq holda saqlanmaydi, aloqa shifrlangan. Parol o‘zgarsa, boshqa qurilmalardagi kirishlar yopiladi.', 'Пароль не хранится в открытом виде, связь зашифрована. После смены пароля входы на других устройствах закрываются.', 'Passwords are never kept in readable form and the connection is encrypted. When the password changes, other devices are signed out.'),
          t(language, 'Kamera va mikrofon faqat siz ruxsat berganda yoqiladi. Onlayn dars videosini sayt yozib olmaydi.', 'Камера и микрофон включаются только с вашего разрешения. Видео онлайн-урока сайт не записывает.', 'The camera and microphone turn on only with your permission. The site does not record online lessons.'),
          t(language, 'Kirishni eslab qolish uchun qurilmada 30 kungacha belgi (cookie) saqlanadi. Til, mavzu rangi va tugallanmagan javoblar ham qurilmaning o‘zida turadi.', 'Чтобы помнить вход, на устройстве до 30 дней хранится метка (cookie). Язык, тема и незаконченные ответы тоже хранятся на самом устройстве.', 'To remember the sign-in, a cookie is kept on the device for up to 30 days. The language, theme and unfinished answers are also kept on the device itself.'),
        ])}
      </Section>

      <Section icon={<UserCheck size={18} />} title={t(language, 'Sizning huquqlaringiz', 'Ваши права', 'Your rights')}>
        <p>{t(language,
          'O‘zbekiston Respublikasining «Shaxsga doir ma’lumotlar to‘g‘risida»gi qonuniga ko‘ra siz:',
          'По закону Республики Узбекистан «О персональных данных» вы можете:',
          'Under the Law of the Republic of Uzbekistan “On Personal Data” you may:')}</p>
        {list([
          t(language, 'qanday ma’lumotlaringiz saqlanayotganini bilishingiz;', 'узнать, какие ваши данные хранятся;', 'learn what data is kept about you;'),
          t(language, 'xato ma’lumotni tuzatishni, keraksiz ma’lumotni ishlatishni to‘xtatishni so‘rashingiz;', 'попросить исправить ошибку или остановить использование лишних данных;', 'ask to correct an error or to stop the use of unnecessary data;'),
          t(language, 'rozilikni qaytarib olishingiz;', 'отозвать согласие;', 'withdraw your consent;'),
          t(language, 'vakolatli davlat organiga yoki sudga murojaat qilishingiz mumkin.', 'обратиться в уполномоченный государственный орган или в суд.', 'apply to the authorised state body or to a court.'),
        ])}
        <p>{t(language,
          'Avval maktab direktoriga murojaat qiling. Saytga kirgan foydalanuvchi profildagi «Yordam» bo‘limiga ham yozishi mumkin.',
          'Сначала обратитесь к директору школы. Если у вас есть вход на сайт, можно написать и в раздел «Помощь» в профиле.',
          'First contact the school director. If you can sign in, you can also write to «Help» in your profile.')}</p>
        <p>{t(language,
          'Agar bu qoidalar o‘zgarsa, yangi matn va sana shu sahifada chiqadi.',
          'Если правила изменятся, новый текст и дата появятся на этой странице.',
          'If these rules change, the new text and date will appear on this page.')}</p>
      </Section>
    </>
  );
}

export function LegalPage({ kind, language, onLanguageChange, signedIn }: { kind: LegalKind; language: AppLanguage; onLanguageChange: (language: AppLanguage) => void; signedIn: boolean }) {
  return (
    <div className="landing" data-locale-preserve="true">
      <header className="landing-head">
        <Link href="/home" className="auth-brand" aria-label="EDUVERSE-UZ">
          <span className="auth-brand-mark">E</span>
          <span><b>EDUVERSE-UZ</b><small>LEARNING SPACE</small></span>
        </Link>
        <div className="landing-head-actions">
          <label className="auth-language">
            <span className="sr-only">{t(language, 'Til', 'Язык', 'Language')}</span>
            <Select value={language} aria-label={t(language, 'Til', 'Язык', 'Language')} options={LANGUAGES.map((item) => ({ value: item.value, label: item.label }))} onChange={(_event, value) => onLanguageChange(value as AppLanguage)} />
          </label>
          <Link href={signedIn ? '/dashboard' : '/login'} className="btn primary"><LogIn size={15} /> {signedIn ? t(language, 'Kabinetga', 'В кабинет', 'My cabinet') : t(language, 'Kirish', 'Войти', 'Sign in')}</Link>
        </div>
      </header>
      <main className="landing-main legal-page">
        <nav className="legal-tabs" aria-label={t(language, 'Hujjatlar', 'Документы', 'Documents')}>
          <Link href="/privacy" className={`btn ${kind === 'privacy' ? 'primary' : ''}`} aria-current={kind === 'privacy' ? 'page' : undefined}>{privacyTitle(language)}</Link>
          <Link href="/copyright" className={`btn ${kind === 'copyright' ? 'primary' : ''}`} aria-current={kind === 'copyright' ? 'page' : undefined}>{copyrightTitle(language)}</Link>
        </nav>
        {kind === 'privacy' ? <Privacy language={language} /> : <CopyrightText language={language} />}

        <RightsLine language={language} />
      </main>
    </div>
  );
}
