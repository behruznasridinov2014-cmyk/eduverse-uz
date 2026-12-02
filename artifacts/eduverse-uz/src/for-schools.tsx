import './for-schools.css';
import { useEffect, useState, type FormEvent } from 'react';
import { customFetch } from '@workspace/api-client-react';
import {
  Atom, BarChart3, BookOpenCheck, CalendarClock, CheckCircle2, ClipboardCheck, GraduationCap, MonitorPlay, Send, ShieldCheck, Sparkles, UserRound, Users, WifiOff,
} from 'lucide-react';
import type { Language } from './school-data';
import { friendlyError } from './errors';

/*
 * The public page for schools (/for-schools, no sign-in): what EDUVERSE gives, the plans,
 * a demo as the director (on the separate demo site) and a request form that reaches the owner.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
type Sales = { demo: 'here' | 'link' | 'none'; demoUrl: string };

export function ForSchoolsPage({ language, onLanguageChange, signedIn, onOpen }: { language: Language; onLanguageChange: (value: Language) => void; signedIn: boolean; onOpen: (path: string) => void }) {
  const [sales, setSales] = useState<Sales | null>(null);
  useEffect(() => {
    void customFetch<Sales>('/api/public/sales', { method: 'GET' }).then(setSales).catch(() => setSales({ demo: 'none', demoUrl: '' }));
    document.title = 'EDUVERSE — maktablar uchun';
  }, []);
  const demoLink = (role: string) => (sales?.demo === 'here' ? `/api/auth/demo/${role}` : sales?.demo === 'link' ? `${sales.demoUrl}/api/auth/demo/${role}` : '');
  const features: Array<[typeof Atom, string, string]> = [
    [BookOpenCheck, t(language, 'Elektron jurnal va davomat', 'Электронный журнал и давомат', 'Journal and attendance'), t(language, 'O‘qituvchi bir bosishda belgilaydi, ota-ona darhol biladi.', 'Учитель отмечает в одно касание, родитель сразу знает.', 'One tap for the teacher, parents know at once.')],
    [Atom, t(language, 'Har mavzuga 3D', '3D к каждой теме', '3D for every topic'), t(language, '122 mavzu darslik bo‘yicha: model, test va javobli masalalar tayyor.', '122 темы по учебнику: модель, тест и задачи с ответами уже готовы.', '122 textbook topics: model, test and tasks ready.')],
    [MonitorPlay, t(language, 'Onlayn dars', 'Онлайн-урок', 'Online lesson'), t(language, 'Doska, ekran va savollar bitta oynada.', 'Доска, экран и вопросы в одном окне.', 'Board, screen and questions in one window.')],
    [BarChart3, t(language, 'Direktorga haftalik hisobot', 'Отчёт директору каждую неделю', 'Weekly report to the director'), t(language, 'Baholar, davomat va jurnalni to‘ldirmagan o‘qituvchilar — Telegramda.', 'Оценки, посещаемость и кто не заполнил журнал — в Telegram.', 'Marks, attendance and empty journals, in Telegram.')],
    [Send, t(language, 'Ota-onalarga Telegram', 'Родителям в Telegram', 'Parents in Telegram'), t(language, 'Har kuni kechqurun: baholar, qoldirilgan darslar, uy vazifasi.', 'Каждый вечер: оценки, пропуски, домашнее задание.', 'Every evening: marks, absences, homework.')],
    [CalendarClock, t(language, 'Jadval va almashtirish', 'Расписание и замены', 'Timetable and substitutes'), t(language, 'O‘qituvchi kasal bo‘lsa — bir bosishda almashtirish, hammaga xabar boradi.', 'Учитель заболел — замена в одно нажатие, все получают уведомление.', 'A teacher is ill: one press, everyone is told.')],
    [WifiOff, t(language, 'Sust internetda ham', 'Работает и при слабом интернете', 'Works on a weak connection'), t(language, 'Ochilgan sahifalar internetsiz ochiladi, belgilar keyin o‘zi yuboriladi.', 'Открытые страницы работают без связи, отметки отправятся сами.', 'Opened pages work offline; marks are sent later.')],
    [ShieldCheck, t(language, 'Ma’lumotlar himoyasi', 'Защита данных', 'Data protection'), t(language, 'Har bir maktab alohida, rollar va huquqlar aniq.', 'Каждая школа отдельно, роли и права чёткие.', 'Each school apart, clear roles and rights.')],
  ];
  return (
    <div className="fs">
      <header className="fs-top">
        <a href="/for-schools" className="fs-brand"><span className="brand-mark">E</span><b>EDUVERSE</b></a>
        <div className="fs-top-actions">
          <div className="fs-lang" role="group" aria-label="Language">
            {(['Uzbek', 'Русский', 'English'] as Language[]).map((value) => <button key={value} type="button" className={language === value ? 'on' : ''} onClick={() => onLanguageChange(value)}>{value === 'Uzbek' ? 'UZ' : value === 'Русский' ? 'RU' : 'EN'}</button>)}
          </div>
          <button type="button" className="btn small" onClick={() => onOpen(signedIn ? '/dashboard' : '/login')}><UserRound size={14} /> {signedIn ? t(language, 'Kabinet', 'Кабинет', 'My account') : t(language, 'Kirish', 'Войти', 'Sign in')}</button>
        </div>
      </header>

      <section className="fs-hero">
        <span className="fs-kicker"><Sparkles size={14} /> {t(language, 'Xususiy maktablar uchun', 'Для частных школ Узбекистана', 'For private schools of Uzbekistan')}</span>
        <h1>{t(language, 'Jurnal, 3D darslar va ota-onalar — bitta joyda', 'Журнал, 3D-уроки и родители — в одном месте', 'Journal, 3D lessons and parents in one place')}</h1>
        <p>{t(language, 'O‘qituvchi vaqtini tejaydi, direktor maktabni har hafta ko‘radi, ota-ona har kuni xabardor.', 'Учитель экономит время, директор видит школу каждую неделю, родитель в курсе каждый день.', 'Teachers save time, the director sees the school every week, parents know every day.')}</p>
        <div className="fs-hero-actions">
          <a className="btn primary" href="#request"><Send size={15} /> {t(language, 'Ariza qoldirish', 'Оставить заявку', 'Send a request')}</a>
          {demoLink('director') && <a className="btn" href={demoLink('director')}><GraduationCap size={15} /> {t(language, 'Direktor sifatida ko‘rish', 'Посмотреть за директора', 'Try as the director')}</a>}
        </div>
      </section>

      <section className="fs-section">
        <h2>{t(language, 'Maktabga nima beradi', 'Что получает школа', 'What the school gets')}</h2>
        <ul className="fs-features">
          {features.map(([Icon, title, text]) => <li key={title}><span className="fs-icon"><Icon size={18} /></span><b>{title}</b><span>{text}</span></li>)}
        </ul>
      </section>

      <section className="fs-section">
        <h2>{t(language, 'Tariflar', 'Тарифы', 'Plans')}</h2>
        <div className="fs-plans">
          <div className="fs-plan">
            <h3>{t(language, 'Jurnal', 'Журнал', 'Journal')}</h3>
            <p className="fs-price">{t(language, 'Bepul', 'Бесплатно', 'Free')}</p>
            <ul>
              <li><CheckCircle2 size={14} /> {t(language, 'Jurnal, davomat, baholar', 'Журнал, давомат, оценки', 'Journal, attendance, marks')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Uy vazifalari', 'Домашние задания', 'Homework')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Ota-ona kabineti va Telegram', 'Кабинет родителя и Telegram', 'Parent account and Telegram')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Jadval va almashtirishlar', 'Расписание и замены', 'Timetable and substitutes')}</li>
            </ul>
          </div>
          <div className="fs-plan fs-plan-main">
            <span className="fs-badge">{t(language, 'Boshlash uchun', 'Для старта', 'To start')}</span>
            <h3>{t(language, 'Pilot', 'Пилот', 'Pilot')}</h3>
            <p className="fs-price">{t(language, '1 chorak bepul', '1 четверть бесплатно', 'One term free')}</p>
            <ul>
              <li><CheckCircle2 size={14} /> {t(language, 'Pro dagi hamma narsa', 'Всё, что в Pro', 'Everything in Pro')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Biz o‘zimiz sozlaymiz va o‘rgatamiz', 'Настроим и обучим сами', 'We set it up and train you')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Majburiyat yo‘q', 'Без обязательств', 'No obligation')}</li>
            </ul>
          </div>
          <div className="fs-plan">
            <h3>Pro</h3>
            <p className="fs-price">{t(language, 'O‘quvchilar soniga qarab', 'По числу учеников', 'By number of pupils')}</p>
            <ul>
              <li><CheckCircle2 size={14} /> {t(language, '3D mavzular va 3D studiya', '3D-темы и 3D-студия', '3D topics and studio')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Tayyor darslar banki', 'Банк готовых уроков', 'Ready lesson bank')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Onlayn dars', 'Онлайн-урок', 'Online lesson')}</li>
              <li><CheckCircle2 size={14} /> {t(language, 'Kunlik trenajyor', 'Тренажёр дня', 'Daily trainer')}</li>
            </ul>
          </div>
        </div>
      </section>

      {sales && sales.demo !== 'none' && (
        <section className="fs-section">
          <h2>{t(language, 'Demo maktabni ko‘ring', 'Посмотрите демо-школу', 'See the demo school')}</h2>
          <p className="muted">{t(language, 'Ro‘yxatdan o‘tish shart emas. Ma’lumotlar o‘ylab topilgan.', 'Регистрация не нужна. Данные выдуманные.', 'No sign-up. The data is made up.')}</p>
          <div className="fs-demo">
            <a className="fs-demo-card" href={demoLink('director')}><BarChart3 size={20} /><b>{t(language, 'Direktor', 'Директор', 'Director')}</b><span>{t(language, 'Tahlil, hisobot, almashtirish', 'Аналитика, отчёт, замены', 'Analytics, report, substitutes')}</span></a>
            <a className="fs-demo-card" href={demoLink('teacher')}><ClipboardCheck size={20} /><b>{t(language, 'O‘qituvchi', 'Учитель', 'Teacher')}</b><span>{t(language, 'Dars, 3D, jurnal', 'Урок, 3D, журнал', 'Lesson, 3D, journal')}</span></a>
            <a className="fs-demo-card" href={demoLink('student')}><Users size={20} /><b>{t(language, 'O‘quvchi', 'Ученик', 'Pupil')}</b><span>{t(language, 'Vazifalar, trenajyor', 'Задания, тренажёр', 'Homework, trainer')}</span></a>
          </div>
        </section>
      )}

      <section className="fs-section" id="request">
        <h2>{t(language, 'Maktabingizga ulash', 'Подключить вашу школу', 'Connect your school')}</h2>
        <LeadForm language={language} />
      </section>
      <footer className="fs-foot muted">© EDUVERSE · {new Date().getFullYear()}</footer>
    </div>
  );
}

function LeadForm({ language }: { language: Language }) {
  const [form, setForm] = useState({ name: '', role: '', phone: '+998 ', schoolName: '', city: '', pupils: '', message: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await customFetch('/api/public/school-leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, pupils: form.pupils ? Number(form.pupils) : null }) });
      setDone(true);
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }
  if (done) return <div className="fs-done"><CheckCircle2 size={22} /><div><b>{t(language, 'Rahmat! Ariza qabul qilindi.', 'Спасибо! Заявка принята.', 'Thank you! Request received.')}</b><span>{t(language, 'Bir kun ichida qo‘ng‘iroq qilamiz.', 'Мы позвоним в течение дня.', 'We will call you within a day.')}</span></div></div>;
  return (
    <form className="fs-form" onSubmit={submit}>
      <label>{t(language, 'Ismingiz', 'Ваше имя', 'Your name')}<input className="input" required minLength={2} maxLength={80} value={form.name} onChange={set('name')} autoComplete="name" /></label>
      <label>{t(language, 'Lavozim', 'Должность', 'Role')}<input className="input" maxLength={40} value={form.role} onChange={set('role')} placeholder={t(language, 'Direktor, zavuch…', 'Директор, завуч…', 'Director, deputy…')} /></label>
      <label>{t(language, 'Telefon', 'Телефон', 'Phone')}<input className="input" required type="tel" inputMode="tel" maxLength={30} value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
      <label>{t(language, 'Maktab', 'Школа', 'School')}<input className="input" required minLength={2} maxLength={120} value={form.schoolName} onChange={set('schoolName')} /></label>
      <label>{t(language, 'Shahar', 'Город', 'City')}<input className="input" maxLength={80} value={form.city} onChange={set('city')} /></label>
      <label>{t(language, 'O‘quvchilar soni', 'Сколько учеников', 'Number of pupils')}<input className="input" type="number" min={1} max={20000} inputMode="numeric" value={form.pupils} onChange={set('pupils')} /></label>
      <label className="fs-wide">{t(language, 'Izoh', 'Комментарий', 'Comment')}<textarea className="input" rows={3} maxLength={600} value={form.message} onChange={set('message')} /></label>
      <label className="fs-trap" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label>
      {error && <div className="notice fs-wide" role="alert">{error}</div>}
      <button type="submit" className="btn primary fs-wide" disabled={busy}><Send size={15} /> {t(language, 'Yuborish', 'Отправить заявку', 'Send')}</button>
    </form>
  );
}
