import { Link } from 'wouter';
import { BookOpen, Box, Copyright, Database, LogIn } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppLanguage } from './localization';
import { LANGUAGES } from './ui/config';
import { Select } from './ui/select';

/*
 * «Права и данные» (/legal): who owns EDUVERSE, whose books and 3D models are used,
 * and what is kept about pupils. Open without signing in. Every line must be true of the site.
 */

const t = (language: AppLanguage, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
const YEAR = Math.max(2026, new Date().getFullYear());

/** «© 2026 EDUVERSE-UZ · Права и данные» — the line at the bottom of the open pages and of the profile. */
export function RightsLine({ language }: { language: AppLanguage }) {
  return (
    <span className="rights-line" data-locale-preserve="true">
      © {YEAR} EDUVERSE-UZ. {t(language, 'Barcha huquqlar himoyalangan.', 'Все права защищены.', 'All rights reserved.')}{' '}
      <Link href="/legal">{t(language, 'Huquqlar va ma’lumotlar', 'Права и данные', 'Rights and data')}</Link>
    </span>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <section className="panel legal-section"><h2>{icon} {title}</h2>{children}</section>;
}

export function LegalPage({ language, onLanguageChange, signedIn }: { language: AppLanguage; onLanguageChange: (language: AppLanguage) => void; signedIn: boolean }) {
  const list = (items: string[]) => <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;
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
        <h1>{t(language, 'Huquqlar va ma’lumotlar', 'Права и данные', 'Rights and data')}</h1>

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

        <Section icon={<Database size={18} />} title={t(language, 'O‘quvchilar ma’lumotlari', 'Данные учеников', 'Pupils’ data')}>
          <p>{t(language, 'Ma’lumotlarni maktab kiritadi. Saytda quyidagilar saqlanadi:', 'Данные вносит школа. На сайте хранятся:', 'The school enters the data. The site keeps:')}</p>
          {list([
            t(language, 'ism-familiya, sinf, login, telefon raqami (kiritilgan bo‘lsa) va ota-ona bilan bog‘lanish;', 'имя и фамилия, класс, логин, телефон (если его внесли) и связь с родителем;', 'name, class, login, phone number (if entered) and the link to a parent;'),
            t(language, 'baholar, davomat, test natijalari, uy vazifasi suratlari va o‘qituvchi bilan yozishmalar;', 'оценки, посещаемость, результаты тестов, фото домашних работ и переписка с учителем;', 'marks, attendance, test results, homework photos and messages with the teacher;'),
            t(language, 'hujjat surati — faqat maktab uni o‘zi qo‘shgan bo‘lsa, uni faqat maktab rahbariyati ko‘radi;', 'фото документа — только если школа сама его добавила, видит его только руководство школы;', 'a photo of a document, only if the school added it; only the school management sees it;'),
            t(language, 'qaysi qurilmadan kirilgani, begona kirishni payqash uchun.', 'с какого устройства вошли, чтобы заметить чужой вход.', 'which device was used to sign in, to notice a stranger.'),
          ])}
          {list([
            t(language, 'Har kim faqat o‘ziga tegishlisini ko‘radi: ota-ona o‘z farzandini, o‘qituvchi o‘z sinflarini, maktab faqat o‘zini.', 'Каждый видит только своё: родитель своего ребёнка, учитель свои классы, школа только себя.', 'Everyone sees only their own: a parent their child, a teacher their classes, a school only itself.'),
            t(language, 'Parollar ochiq holda saqlanmaydi. Ma’lumotlar sotilmaydi va reklama uchun berilmaydi.', 'Пароли не хранятся в открытом виде. Данные не продаются и не передаются для рекламы.', 'Passwords are never kept in readable form. Data is not sold or given away for advertising.'),
            t(language, 'Ma’lumotlar O‘zbekistondan tashqaridagi himoyalangan markazda (Singapur) saqlanadi.', 'Данные хранятся в защищённом центре за пределами Узбекистана (Сингапур).', 'The data is kept in a protected centre outside Uzbekistan (Singapore).'),
            t(language, 'Uy vazifasi va savollarni tekshirishda yozilgan matn yoki surat Google sun’iy intellekti xizmatiga yuborilishi mumkin.', 'При проверке домашних работ и ответах на вопросы написанный текст или фото могут отправляться в сервис искусственного интеллекта Google.', 'When homework is checked or a question is answered, the text or photo may be sent to Google’s artificial intelligence service.'),
            t(language, 'Telegram ulansa, xabarlar Telegram orqali ham keladi. Uni istalgan payt uzish mumkin.', 'Если подключить Telegram, сообщения приходят и через него. Отключить можно в любой момент.', 'If Telegram is connected, messages also come through it. It can be disconnected at any time.'),
          ])}
          <p>{t(language,
            'Ma’lumotni tuzatish yoki o‘chirish uchun ota-ona maktabga murojaat qiladi. Tizimga kirgan foydalanuvchi «Yordam» bo‘limiga ham yozishi mumkin.',
            'Чтобы исправить или удалить данные, родитель обращается в школу. Вошедший на сайт может написать и в раздел «Поддержка».',
            'To correct or delete data, a parent asks the school. Signed-in users can also write to «Support».')}</p>
        </Section>
        <RightsLine language={language} />
      </main>
    </div>
  );
}
