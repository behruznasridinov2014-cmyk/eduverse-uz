import { Link } from 'wouter';
import { ArrowRight, BookOpenCheck, Box, CalendarCheck2, LogIn, MessageCircle, MonitorPlay, Users } from 'lucide-react';
import type { AppLanguage } from './localization';
import { LANGUAGES } from './ui/config';
import { Select } from './ui/select';
import { RightsLine } from './legal';

/*
 * The home page for people who are not signed in (the «Home» button on the sign-in page).
 * A few words about EDUVERSE and one button to sign in. Schools get their logins from the school,
 * so there is no sign-up here.
 */

const t = (language: AppLanguage, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

export function PublicLanding({ language, onLanguageChange, signedIn }: { language: AppLanguage; onLanguageChange: (language: AppLanguage) => void; signedIn: boolean }) {
  const features: Array<[typeof Box, string, string]> = [
    [Box, t(language, 'Darslikdagi mavzular 3D da', 'Темы учебника в 3D', 'Textbook topics in 3D'), t(language, 'O‘qituvchi tushuntiradi, sinf 3D ni ko‘radi va test yechadi.', 'Учитель объясняет, класс смотрит 3D и решает тест.', 'The teacher explains, the class looks at the 3D and takes a test.')],
    [CalendarCheck2, t(language, 'Jurnal va davomat', 'Журнал и посещаемость', 'Journal and attendance'), t(language, 'Baholar, davomat va uy vazifalari bir joyda.', 'Оценки, посещаемость и домашка в одном месте.', 'Marks, attendance and homework in one place.')],
    [MonitorPlay, t(language, 'Onlayn dars', 'Онлайн-урок', 'Online lesson'), t(language, 'Kasal o‘quvchi ham darsda qatnashadi.', 'Даже заболевший ученик на уроке.', 'Even a sick pupil joins the lesson.')],
    [Users, t(language, 'Ota-onalar kabineti', 'Кабинет родителей', 'Parents’ cabinet'), t(language, 'Baholar va xabarlar telefonda va Telegramda.', 'Оценки и сообщения в телефоне и в Telegram.', 'Marks and messages on the phone and in Telegram.')],
  ];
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
      <main className="landing-main">
        <section className="landing-hero">
          <span className="eyebrow">{t(language, 'Xususiy maktablar uchun', 'Для частных школ', 'For private schools')}</span>
          <h1>{t(language, 'Maktab uchun hammasi bir joyda: 3D darslar, jurnal, ota-onalar', 'Всё для школы в одном месте: уроки с 3D, журнал, родители', 'Everything for a school in one place: 3D lessons, journal, parents')}</h1>
          <p>{t(language, 'Login va parolni maktabingiz beradi.', 'Логин и пароль выдаёт ваша школа.', 'Your school gives you the login and password.')}</p>
          <div className="landing-cta">
            <Link href={signedIn ? '/dashboard' : '/login'} className="btn primary"><LogIn size={16} /> {signedIn ? t(language, 'Kabinetga', 'В кабинет', 'My cabinet') : t(language, 'Kirish', 'Войти', 'Sign in')} <ArrowRight size={16} /></Link>
          </div>
        </section>
        <section className="landing-grid">
          {features.map(([Icon, title, text]) => (
            <article key={title} className="landing-card">
              <span className="landing-icon"><Icon size={20} /></span>
              <b>{title}</b>
              <p>{text}</p>
            </article>
          ))}
        </section>
        <section className="landing-contact">
          <BookOpenCheck size={18} />
          <span>{t(language, 'Maktabingizni ulamoqchimisiz? Direktor biz bilan bog‘lanadi — hammasini o‘zimiz sozlab beramiz.', 'Хотите подключить школу? Директор связывается с нами — всё настроим сами.', 'Want to connect your school? The director contacts us and we set everything up.')}</span>
          <MessageCircle size={18} />
        </section>
        <RightsLine language={language} />
      </main>
    </div>
  );
}
