import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createSchool, customFetch } from '@workspace/api-client-react';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, FileSpreadsheet, GraduationCap, History, KeyRound, Lightbulb, MonitorPlay, Phone, Plus, Power, Printer, School, Trash2, UserPlus, Users } from 'lucide-react';
import { DeleteSchoolButton, DeleteSchoolDialog } from './ui/delete-school';
import { GlassSwitch } from './glass-nav';
import './account.css';
import type { Language } from './school-data';
import { friendlyError } from './errors';
import { CredentialCard, CredentialList } from './ui/credentials';
import { SchoolSetupPath } from './school-path';
import { AuditPanel, SchoolPeoplePanel } from './school-requests';
import { SchoolImport } from './school-tools';
import { printLogins } from './ui/print-logins';
import { LoadingBlock } from './ui/loading';
import './class-setup.css';

/*
 * The owner connects a school in one line of steps (owner, 8 Dec 2026):
 *   1. the school  →  2. the director  →  3. deputies (can be skipped)  →  4. logins to hand over.
 * After that the director does the rest in «Классы»: classes (7-Б, 7-Е) → pupils → class teacher.
 * What already exists is never asked again: once the director is there, step 2 only shows a tick.
 * There is no money anywhere here: the price is agreed with the director by phone.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

type Person = { id?: string; name: string; role: string; status?: string; login?: string; phone?: string | null };
type Created = { role: string; name: string; className: string; login: string; password: string; phone?: string };
type StepNo = 1 | 2 | 3 | 4;

function Hint({ children }: { children: React.ReactNode }) {
  return <div className="cw-hint"><Lightbulb size={16} /><span>{children}</span></div>;
}

/** The owner's school wizard. `school` is null while the school is not created yet. */
export function OwnerSchoolWizard({ school, language, onCreated, onPeople, peopleLabel }: {
  school: { id: string; name: string } | null;
  language: Language;
  onCreated: (school: { id: string; name: string }) => void;
  onPeople?: () => void;
  peopleLabel?: string;
}) {
  const [people, setPeople] = useState<Person[] | null>(school ? null : []);
  const [step, setStep] = useState<StepNo>(school ? 2 : 1);
  const [created, setCreated] = useState<Created[]>([]);
  const [deputiesDone, setDeputiesDone] = useState(false);

  const load = useCallback(async () => {
    if (!school) return;
    try {
      const data = await customFetch<{ people: Person[] }>(`/api/schools/${school.id}/people`, { method: 'GET' });
      const active = data.people.filter((person) => (person.status ?? 'active') === 'active');
      setPeople(active);
      return active;
    } catch {
      setPeople([]);
      return [];
    }
  }, [school]);

  // Open on the first step that is not done yet.
  useEffect(() => {
    if (!school) return;
    void load().then((list) => {
      const hasDirector = (list ?? []).some((person) => person.role === 'school_director');
      setStep(hasDirector ? 3 : 2);
    });
  }, [school, load]);

  const director = people?.find((person) => person.role === 'school_director') ?? null;
  const deputies = people?.filter((person) => person.role === 'school_admin') ?? [];
  const done = (item: StepNo) => item === 1 ? Boolean(school) : item === 2 ? Boolean(director) : item === 3 ? deputies.length > 0 || deputiesDone : created.length > 0 && step === 4;
  const canOpen = (item: StepNo) => item === 1 || (Boolean(school) && (item === 2 || Boolean(director)));
  const go = (item: StepNo) => { if (canOpen(item)) { setStep(item); window.scrollTo({ top: 0, behavior: 'smooth' }); } };
  const add = (rows: Created[]) => setCreated((current) => [...current, ...rows]);

  const titles: Record<StepNo, string> = {
    1: t(language, 'Maktab', 'Школа', 'School'),
    2: t(language, 'Direktor', 'Директор', 'Director'),
    3: t(language, 'Zavuch', 'Завуч', 'Deputy'),
    4: t(language, 'Loginlar', 'Логины', 'Logins'),
  };

  return (
    <section className="panel cw-panel cw-wizard owner-wizard">
      <ol className="cw-stepper" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }} aria-label={t(language, 'Qadamlar', 'Шаги', 'Steps')}>
        {([1, 2, 3, 4] as StepNo[]).map((item) => {
          const state = item === step ? 'now' : done(item) ? 'past' : '';
          return (
            <li key={item} className={state}>
              <button type="button" disabled={!canOpen(item) || (item === 1 && Boolean(school))} aria-current={item === step ? 'step' : undefined} onClick={() => go(item)}>
                <span className="cw-dot">{state === 'past' ? <Check size={14} /> : item}</span>
                <span className="cw-step-label">{titles[item]}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="cw-body" key={step}>
        {step === 1 && !school && <StepSchool language={language} onCreated={(value) => { onCreated(value); }} />}
        {step === 2 && school && (people === null ? <LoadingBlock language={language} kind="inline" /> : (
          <StepPerson
            key="director"
            schoolId={school.id}
            language={language}
            role="school_director"
            existing={director ? [director] : []}
            single
            onCreated={(rows) => { add(rows); void load(); }}
            onNext={() => go(3)}
          />
        ))}
        {step === 3 && school && people !== null && (
          <StepPerson
            key="deputy"
            schoolId={school.id}
            language={language}
            role="school_admin"
            existing={deputies}
            onCreated={(rows) => { add(rows); void load(); }}
            onBack={() => go(2)}
            onNext={() => { setDeputiesDone(true); go(4); }}
          />
        )}
        {step === 4 && school && <StepLogins school={school} language={language} created={created} director={director} onBack={() => go(3)} onPeople={onPeople} peopleLabel={peopleLabel} />}
      </div>
    </section>
  );
}

/* Step 1 — the school: name and region. Nothing is filled in for the owner. */
function StepSchool({ language, onCreated }: { language: Language; onCreated: (school: { id: string; name: string }) => void }) {
  const [form, setForm] = useState({ name: '', region: '', district: '', address: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const missing = { name: !form.name.trim(), region: !form.region.trim() };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    if (missing.name || missing.region) return;
    setBusy(true); setError('');
    try {
      const response = await createSchool({ name: form.name.trim(), region: form.region.trim(), district: form.district.trim() || undefined, address: form.address.trim() || undefined });
      if (response?.school?.id) onCreated({ id: response.school.id, name: response.school.name });
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="cw-step" onSubmit={(event) => void submit(event)} noValidate>
      <h3><School size={18} /> {t(language, 'Yangi maktab', 'Новая школа', 'New school')}</h3>
      <Hint>{t(language, 'Nomi va hududini yozing. Keyingi qadamda direktorni qo‘shamiz.', 'Впишите название и регион. На следующем шаге добавим директора.', 'Enter the name and region. Next we add the director.')}</Hint>
      <div className="owner-fields">
        <label className={`cw-field ${tried && missing.name ? 'is-missing' : ''}`}>
          <span className="cw-label">{t(language, 'Maktab nomi', 'Название школы', 'School name')}</span>
          <input className="input" value={form.name} maxLength={160} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={t(language, 'Masalan: «Bilim» xususiy maktabi', 'Например: частная школа «Билим»', 'e.g. Bilim private school')} />
          {tried && missing.name && <small className="field-error">{t(language, 'Maktab nomini yozing', 'Впишите название школы', 'Enter the school name')}</small>}
        </label>
        <label className={`cw-field ${tried && missing.region ? 'is-missing' : ''}`}>
          <span className="cw-label">{t(language, 'Hudud', 'Регион', 'Region')}</span>
          <input className="input" value={form.region} maxLength={120} onChange={(event) => setForm({ ...form, region: event.target.value })} placeholder={t(language, 'Masalan: Toshkent', 'Например: Ташкент', 'e.g. Tashkent')} />
          {tried && missing.region && <small className="field-error">{t(language, 'Hududni yozing', 'Впишите регион', 'Enter the region')}</small>}
        </label>
        <label className="cw-field">
          <span className="cw-label">{t(language, 'Tuman (ixtiyoriy)', 'Район (необязательно)', 'District (optional)')}</span>
          <input className="input" value={form.district} maxLength={120} onChange={(event) => setForm({ ...form, district: event.target.value })} />
        </label>
        <label className="cw-field">
          <span className="cw-label">{t(language, 'Manzil (ixtiyoriy)', 'Адрес (необязательно)', 'Address (optional)')}</span>
          <input className="input" value={form.address} maxLength={240} onChange={(event) => setForm({ ...form, address: event.target.value })} />
        </label>
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="cw-nav">
        <span />
        <button type="submit" className="btn primary" disabled={busy}>{busy ? t(language, 'Yaratilmoqda…', 'Создаём…', 'Creating…') : t(language, 'Maktabni yaratish', 'Создать школу', 'Create the school')} <ArrowRight size={15} /></button>
      </div>
    </form>
  );
}

/* Steps 2 and 3 — the director (one) and deputies (any number). Who is there already shows with a tick. */
function StepPerson({ schoolId, language, role, existing, single = false, onCreated, onBack, onNext }: {
  schoolId: string; language: Language; role: 'school_director' | 'school_admin'; existing: Person[]; single?: boolean;
  onCreated: (rows: Created[]) => void; onBack?: () => void; onNext?: () => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [justMade, setJustMade] = useState<Created[]>([]);
  const [formOpen, setFormOpen] = useState(existing.length === 0);
  const isDirector = role === 'school_director';
  const full = single && existing.length > 0;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    if (!name.trim()) return;
    setBusy(true); setError('');
    try {
      const response = await customFetch<{ created: Created[]; skipped: Array<{ name: string; reason: string }> }>(`/api/schools/${schoolId}/import`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: [{ role, name: name.trim(), phone: phone.trim() || undefined }] }),
      });
      if (response.created.length === 0) {
        const reason = response.skipped[0]?.reason;
        setError(reason === 'director-exists' ? t(language, 'Direktor allaqachon bor.', 'Директор уже есть.', 'The director is already there.')
          : reason === 'exists' ? t(language, 'Bu odam allaqachon maktabda.', 'Этот человек уже есть в школе.', 'This person is already in the school.')
          : t(language, 'Qo‘shilmadi. Qayta urinib ko‘ring.', 'Не добавлено. Попробуйте ещё раз.', 'Not added. Try again.'));
        return;
      }
      setJustMade((current) => [...current, ...response.created]);
      onCreated(response.created);
      setName(''); setPhone(''); setTried(false);
      setFormOpen(false);
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }
  const who = isDirector ? t(language, 'Direktor', 'Директор', 'Director') : t(language, 'Zavuch', 'Завуч', 'Deputy');
  return (
    <div className="cw-step">
      <h3><UserPlus size={18} /> {isDirector ? t(language, 'Maktab direktori', 'Директор школы', 'School director') : t(language, 'Zavuchlar (ixtiyoriy)', 'Завучи (необязательно)', 'Deputies (optional)')}</h3>
      <Hint>{isDirector
        ? t(language, 'Direktor bilan kelishgansiz — uning F.I.Sh. va telefonini yozing. Login va parol darhol chiqadi.', 'Вы договорились с директором — впишите его ФИО и телефон. Логин и пароль появятся сразу.', 'You agreed with the director: enter their name and phone. The login appears at once.')
        : !onNext ? t(language, 'F.I.Sh. va telefonini yozing — login darhol chiqadi.', 'Впишите ФИО и телефон: логин появится сразу.', 'Enter the name and phone; the login appears at once.')
        : t(language, 'Zavuch bo‘lmasa yoki direktor o‘zi qo‘shsa — «Keyingisi»ni bosing.', 'Если завуча нет или директор добавит сам — нажмите «Дальше».', 'No deputy, or the director adds them later? Press “Next”.')}</Hint>
      {existing.length > 0 && (
        <ul className="owner-people">
          {existing.map((person) => (
            <li key={person.id ?? person.name}><Check size={15} /> <b>{person.name}</b> <span className="muted">· {who}{person.login ? ` · ${person.login}` : ''}</span></li>
          ))}
        </ul>
      )}
      {justMade.length > 0 && <CredentialList people={justMade.map((row) => ({ name: row.name, login: row.login, password: row.password, sub: who }))} language={language} />}
      {!full && formOpen && (
        <form className="owner-person-form" onSubmit={(event) => void submit(event)} noValidate>
          <label className={`cw-field ${tried && !name.trim() ? 'is-missing' : ''}`}>
            <span className="cw-label">{t(language, 'F.I.Sh.', 'Фамилия Имя Отчество', 'Full name')}</span>
            <input className="input" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} placeholder={isDirector ? t(language, 'Rahimova Nigora Alisherovna', 'Рахимова Нигора Алишеровна', 'Rahimova Nigora Alisherovna') : t(language, 'Karimov Akmal Tohirovich', 'Каримов Акмал Тохирович', 'Karimov Akmal Tohirovich')} autoFocus />
            {tried && !name.trim() && <small className="field-error">{t(language, 'F.I.Sh. yozing', 'Впишите ФИО', 'Enter the name')}</small>}
          </label>
          <label className="cw-field">
            <span className="cw-label">{t(language, 'Telefon', 'Телефон', 'Phone')}</span>
            <input className="input" type="tel" inputMode="tel" value={phone} maxLength={24} onChange={(event) => setPhone(event.target.value.replace(/[^\d+ ()-]/g, ''))} placeholder="+998 90 123 45 67" />
          </label>
          <button type="submit" className="btn primary" disabled={busy}><UserPlus size={15} /> {busy ? '…' : t(language, `${who}ni qo‘shish`, `Добавить: ${who.toLowerCase()}`, `Add ${who.toLowerCase()}`)}</button>
        </form>
      )}
      {!full && !formOpen && !isDirector && <button type="button" className="btn small" onClick={() => setFormOpen(true)}><Plus size={14} /> {t(language, 'Yana zavuch', 'Ещё завуч', 'Another deputy')}</button>}
      {error && <div className="notice" role="alert">{error}</div>}
      {onNext && <div className="cw-nav">
        {onBack ? <button type="button" className="btn" onClick={onBack}><ArrowLeft size={15} /> {t(language, 'Orqaga', 'Назад', 'Back')}</button> : <span />}
        <button type="button" className="btn primary" disabled={isDirector && existing.length === 0} onClick={onNext}>
          {!isDirector && existing.length === 0 ? t(language, 'O‘tkazib yuborish', 'Пропустить', 'Skip') : t(language, 'Keyingisi', 'Дальше', 'Next')} <ArrowRight size={15} />
        </button>
      </div>}
    </div>
  );
}

/* Step 4 — logins to hand over, and what the director does next. */
function StepLogins({ school, language, created, director, onBack, onPeople, peopleLabel }: { school: { id: string; name: string }; language: Language; created: Created[]; director: Person | null; onBack: () => void; onPeople?: () => void; peopleLabel?: string }) {
  const [error, setError] = useState('');
  const roleText = (role: string) => role === 'school_director' ? t(language, 'Direktor', 'Директор', 'Director') : t(language, 'Zavuch', 'Завуч', 'Deputy');
  const print = () => {
    const ok = printLogins(created.map((row) => ({ name: row.name, login: row.login, password: row.password, group: t(language, 'Rahbariyat', 'Руководство', 'Management'), sub: roleText(row.role) })), `${school.name} — ${t(language, 'loginlar', 'логины', 'logins')}`, language);
    if (!ok) setError(t(language, 'Brauzer yangi oynani to‘sdi. Ruxsat bering va qayta bosing.', 'Браузер заблокировал новое окно. Разрешите его и нажмите ещё раз.', 'The browser blocked the new window. Allow it and try again.'));
  };
  const next = [
    t(language, 'Sinflarni yaratadi (masalan 7-B, 7-E)', 'Создаёт классы (например, 7-Б, 7-Е)', 'Creates the classes (e.g. 7-B, 7-E)'),
    t(language, 'Sinfni tanlab, o‘quvchilar ro‘yxatini qo‘yadi — loginlar o‘zi chiqadi', 'Выбирает класс и вставляет список учеников — логины появятся сами', 'Picks a class and pastes the pupil list; logins appear by themselves'),
    t(language, 'Sinf rahbarini (kuratorni) tayinlaydi', 'Назначает классного руководителя (куратора)', 'Appoints the class teacher'),
    t(language, 'Fan o‘qituvchilari va dars jadvali', 'Учителя по предметам и расписание', 'Subject teachers and the timetable'),
    t(language, 'Maktab darsliklarini qo‘shadi', 'Добавляет учебники школы', 'Adds the school’s textbooks'),
    t(language, 'Sinf rahbari ota-onalarni ulaydi', 'Классный руководитель подключает родителей', 'The class teacher connects the parents'),
  ];
  return (
    <div className="cw-step">
      <h3><Check size={18} /> {t(language, 'Maktab tayyor', 'Школа готова', 'The school is ready')}: {school.name}</h3>
      {created.length > 0 ? (
        <>
          <Hint>{t(language, 'Parollar faqat hozir ko‘rinadi. Chop eting yoki nusxalang va direktorga bering.', 'Пароли видны только сейчас. Распечатайте или скопируйте и передайте директору.', 'Passwords are shown only now. Print or copy them for the director.')}</Hint>
          <button type="button" className="btn primary" onClick={print}><Printer size={15} /> {t(language, 'Loginlarni chop etish', 'Распечатать логины', 'Print logins')}</button>
          <CredentialList people={created.map((row) => ({ name: row.name, login: row.login, password: row.password, sub: roleText(row.role) }))} language={language} />
        </>
      ) : (
        <Hint>{t(language,
          `Direktor: ${director?.name ?? '—'}. Parolni yo‘qotgan bo‘lsa — maktab sahifasida «Yangi parol».`,
          `Директор: ${director?.name ?? '—'}. Если пароль потерян — на странице школы «Новый пароль».`,
          `Director: ${director?.name ?? '—'}. Lost password? «New password» on the school’s page.`)}</Hint>
      )}
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="owner-next">
        <b><GraduationCap size={16} /> {t(language, 'Keyin direktor o‘z kabinetida', 'Дальше директор в своём кабинете', 'Next, the director in their cabinet')}:</b>
        <ol>{next.map((line) => <li key={line}>{line}</li>)}</ol>
      </div>
      <div className="cw-nav">
        <button type="button" className="btn" onClick={onBack}><ArrowLeft size={15} /> {t(language, 'Orqaga', 'Назад', 'Back')}</button>
        {onPeople && <button type="button" className="btn primary" onClick={onPeople}><Check size={15} /> {peopleLabel ?? t(language, 'Tayyor', 'Готово', 'Done')}</button>}
      </div>
    </div>
  );
}

type OverviewRow = { id: string; name: string; region: string; district: string | null; isDemo: boolean; lessonsAnyTime: boolean; disabledAt: string | null; director: { id: string; name: string; login: string; phone: string | null } | null; lessons: number; deputies: number; teachers: number; students: number; classes: number };

/** Where the school is now, in the owner's words: a short tag, whose turn it is and what is expected. */
function stageOf(row: OverviewRow, language: Language): { text: string; tone: string; now: string; mine: boolean } {
  if (row.disabledAt) return { text: t(language, 'O‘chirilgan', 'Отключена', 'Switched off'), tone: 'red', mine: false, now: t(language, 'Maktab o‘chirilgan: hech kim kira olmaydi. Ma’lumotlar saqlangan.', 'Школа отключена: никто не может войти. Данные сохранены.', 'The school is off: nobody can sign in. The data is kept.') };
  if (!row.director) return { text: t(language, 'Direktor yo‘q', 'Нет директора', 'No director'), tone: 'gold', mine: true, now: t(language, 'Direktorni qo‘shing va unga loginni bering.', 'Добавьте директора и отдайте ему логин.', 'Add the director and give them the login.') };
  const wait = (text: string, now: string) => ({ text, now, tone: 'blue', mine: false });
  if (row.classes === 0) return wait(t(language, 'Direktor sinf yaratadi', 'Директор создаёт классы', 'Director creates classes'), t(language, 'Direktor kirib, sinflarni yaratishi kerak. Sizdan hech narsa kerak emas.', 'Директор должен войти и создать классы. От вас ничего не нужно.', 'The director signs in and creates the classes. Nothing is needed from you.'));
  if (row.students === 0) return wait(t(language, 'O‘quvchilar kutilmoqda', 'Ждём учеников', 'Waiting for pupils'), t(language, 'Sinflar bor. Direktor o‘quvchilar ro‘yxatini qo‘shadi.', 'Классы есть. Директор добавляет списки учеников.', 'Classes are there. The director adds the pupil lists.'));
  if (row.lessons === 0) return wait(t(language, 'Jadval kutilmoqda', 'Ждём расписание', 'Waiting for the timetable'), t(language, 'O‘quvchilar bor, dars jadvali yo‘q: jadvalsiz darslar ochilmaydi. Direktor: «Jadval» → «Avtomatik tuzish».', 'Ученики есть, расписания нет: без него уроки не откроются. Директор: «Расписание» → «Составить автоматически».', 'Pupils are in, no timetable yet: lessons do not open without it. Director: “Timetable” → “Make it automatically”.'));
  return { text: t(language, 'Ishlayapti', 'Работает', 'Working'), tone: 'green', mine: false, now: t(language, 'Maktab ishlayapti: darslar jadval bo‘yicha o‘zi ochiladi.', 'Школа работает: уроки открываются сами по расписанию.', 'The school works: lessons open by themselves from the timetable.') };
}

const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** The owner's overview: schools, how far each is set up, and the director's phone. No money. */
export function OwnerOverview({ language, onOpenSchool, onNewSchool }: { language: Language; onOpenSchool: (school: { id: string; name: string }) => void; onNewSchool: () => void }) {
  const [rows, setRows] = useState<OverviewRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void customFetch<{ schools: OverviewRow[] }>('/api/admin/overview', { method: 'GET' })
      .then((data) => setRows(data.schools))
      .catch((requestError) => setError(friendlyError(requestError, language)));
  }, [language]);
  if (error) return <div className="notice" role="alert">{error}</div>;
  if (!rows) return <LoadingBlock language={language} />;
  const real = rows.filter((row) => !row.isDemo);
  const sum = (key: 'students' | 'teachers' | 'classes') => real.reduce((total, row) => total + row[key], 0);
  return (
    <div className="owner-overview">
      <div className="plans-kpis">
        <div className="plans-kpi"><School size={18} /><b>{real.length}</b><span>{t(language, 'Maktablar', 'Школ', 'Schools')}</span></div>
        <div className="plans-kpi"><Users size={18} /><b>{sum('students')}</b><span>{t(language, 'O‘quvchilar', 'Учеников', 'Pupils')}</span></div>
        <div className="plans-kpi"><GraduationCap size={18} /><b>{sum('teachers')}</b><span>{t(language, 'O‘qituvchilar', 'Учителей', 'Teachers')}</span></div>
        <div className="plans-kpi"><BookOpen size={18} /><b>{sum('classes')}</b><span>{t(language, 'Sinflar', 'Классов', 'Classes')}</span></div>
      </div>
      {real.length === 0 && (
        <section className="panel">
          <h3>{t(language, 'Hammasi qanday ishlaydi', 'Как всё устроено', 'How it works')}</h3>
          <ol className="owner-flow">
            <li><b>1</b><span><strong>{t(language, 'Siz', 'Вы', 'You')}</strong>{t(language, 'maktab va direktorni qo‘shasiz, loginni berasiz', 'создаёте школу и директора, отдаёте логин', 'create the school and its director, hand over the login')}</span></li>
            <li><b>2</b><span><strong>{t(language, 'Direktor', 'Директор', 'Director')}</strong>{t(language, 'sinflar, o‘quvchilar, o‘qituvchilar va jadvalni kiritadi', 'вносит классы, учеников, учителей и расписание', 'adds classes, pupils, teachers and the timetable')}</span></li>
            <li><b>3</b><span><strong>{t(language, 'O‘qituvchi va o‘quvchi', 'Учитель и ученик', 'Teacher and pupil')}</strong>{t(language, 'darsni ochadi: mavzu, 3D, test va uy vazifasi tayyor', 'открывают урок: тема, 3D, тест и домашка уже готовы', 'open the lesson: topic, 3D, test and homework are ready')}</span></li>
          </ol>
        </section>
      )}
      <section className="panel plans-list">
        <div className="row-between">
          <h3>{t(language, 'Maktablar', 'Школы', 'Schools')} <span className="tag">{rows.length}</span></h3>
          <button type="button" className="btn primary small" onClick={onNewSchool}><Plus size={14} /> {t(language, 'Yangi maktab', 'Новая школа', 'New school')}</button>
        </div>
        {rows.length === 0 ? (
          <p className="muted">{t(language, 'Hali maktab yo‘q. «Yangi maktab»ni bosing.', 'Школ пока нет. Нажмите «Новая школа».', 'No schools yet. Press “New school”.')}</p>
        ) : (
          <ul>
            {rows.map((row) => {
              const s = stageOf(row, language);
              return (
                <li key={row.id}>
                  <div>
                    <b>{row.name}</b>{row.isDemo && <span className="tag"> {t(language, 'demo', 'демо', 'demo')}</span>}
                    <small className="muted">{[row.region, row.director ? `${t(language, 'Direktor', 'Директор', 'Director')}: ${row.director.name}` : null, t(language, `${row.classes} sinf · ${row.students} o‘quvchi`, `${row.classes} кл. · ${row.students} уч.`, `${row.classes} classes · ${row.students} pupils`)].filter(Boolean).join(' · ')}</small>
                  </div>
                  <span className={`tag ${s.tone}`}>{s.text}</span>
                  {row.director?.phone && <a className="btn small" href={telLink(row.director.phone)}><Phone size={13} /> {row.director.phone}</a>}
                  <span className="owner-row-actions">
                    <button type="button" className="btn small primary" onClick={() => onOpenSchool({ id: row.id, name: row.name })}>{t(language, 'Ochish', 'Открыть', 'Open')}</button>
                    <DeleteSchoolButton school={{ id: row.id, name: row.name }} language={language} onDeleted={() => setRows((current) => current ? current.filter((item) => item.id !== row.id) : current)} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

type SectionKey = 'people' | 'deputy' | 'import' | 'show' | 'history' | 'access';

/** One school for the owner: where it is now, its director, its path, and everything the owner can do with it. */
export function OwnerSchoolPage({ schoolId, fresh, language, onOpen }: { schoolId: string; fresh: boolean; language: Language; onOpen: (path: string) => void }) {
  const [row, setRow] = useState<OverviewRow | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(fresh);
  const [open, setOpen] = useState<SectionKey | null>(null);
  const [card, setCard] = useState<{ name: string; login: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    customFetch<{ schools: OverviewRow[] }>('/api/admin/overview', { method: 'GET' })
      .then((data) => {
        if (!alive) return;
        const found = data.schools.find((item) => item.id === schoolId) ?? null;
        if (found) { setRow(found); setError(''); if (!found.director) setCreating(true); }
        else setError(t(language, 'Maktab topilmadi.', 'Школа не найдена.', 'School not found.'));
      })
      .catch((requestError) => { if (alive) setError(friendlyError(requestError, language)); });
    return () => { alive = false; };
  }, [schoolId, language, revision]);

  async function newPassword(director: { id: string; name: string }) {
    if (!window.confirm(t(language, `${director.name}: yangi parol berilsinmi? Eskisi ishlamaydi.`, `${director.name}: выдать новый пароль? Старый перестанет работать.`, `${director.name}: give a new password? The old one stops working.`))) return;
    setBusy(true); setError('');
    try {
      setCard(await customFetch<{ name: string; login: string; password: string }>(`/api/schools/${schoolId}/members/${director.id}/reset-password`, { method: 'POST' }));
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally { setBusy(false); }
  }

  const back = <button type="button" className="btn small" onClick={() => onOpen('/dashboard')}><ArrowLeft size={14} /> {t(language, 'Barcha maktablar', 'Все школы', 'All schools')}</button>;
  if (!row) return <div className="owner-school">{back}{error ? <div className="notice" role="alert">{error}</div> : <LoadingBlock language={language} />}</div>;
  const school = { id: row.id, name: row.name };
  const now = stageOf(row, language);
  const reload = () => setRevision((value) => value + 1);
  const sections: Array<{ key: SectionKey; icon: ReactNode; title: string; hint: string; body: () => ReactNode }> = [
    { key: 'people', icon: <Users size={18} />, title: t(language, 'Maktab odamlari', 'Люди школы', 'People of the school'), hint: t(language, 'F.I.Sh.ni tuzatish, yangi parol berish, chiqarish', 'Исправить ФИО, выдать новый пароль, отчислить', 'Correct a name, give a new password, expel'), body: () => <SchoolPeoplePanel schoolId={schoolId} language={language} mode="owner" onChanged={reload} /> },
    { key: 'deputy', icon: <UserPlus size={18} />, title: t(language, 'Zavuch qo‘shish', 'Добавить завуча', 'Add a deputy'), hint: t(language, 'Direktorning yordamchisi: jadval va almashtirishlar', 'Помощник директора: расписание и замены', 'Helps the director: timetable and substitutions'), body: () => <StepDeputy schoolId={schoolId} language={language} onAdded={reload} /> },
    { key: 'import', icon: <FileSpreadsheet size={18} />, title: t(language, 'Butun maktabni ro‘yxatdan yuklash', 'Загрузить всю школу списком', 'Load the whole school from a list'), hint: t(language, 'Excel yoki Word: sinflar, o‘quvchilar va o‘qituvchilar birdan', 'Excel или Word: классы, ученики и учителя сразу', 'Excel or Word: classes, pupils and teachers at once'), body: () => <SchoolImport schoolId={schoolId} schoolName={row.name} language={language} /> },
    { key: 'show', icon: <MonitorPlay size={18} />, title: t(language, 'Darsni hozir ko‘rsatish', 'Показать урок прямо сейчас', 'Show a lesson right now'), hint: t(language, 'Direktorga ko‘rsatish uchun: darslar istalgan vaqtda ochiladi', 'Для показа директору: уроки открываются в любое время', 'For a demo: lessons open at any time'), body: () => <TestModeToggle schoolId={schoolId} language={language} /> },
    { key: 'history', icon: <History size={18} />, title: t(language, 'O‘zgarishlar tarixi', 'История изменений', 'History'), hint: t(language, 'Kim, qachon va nimani o‘zgartirdi', 'Кто, когда и что изменил', 'Who changed what, and when'), body: () => <AuditPanel schoolId={schoolId} language={language} /> },
    { key: 'access', icon: <Power size={18} />, title: t(language, 'Maktabni o‘chirib qo‘yish yoki yo‘q qilish', 'Отключить или удалить школу', 'Switch off or delete the school'), hint: t(language, 'O‘chirib qo‘yilsa ma’lumotlar saqlanadi', 'При отключении все данные сохраняются', 'Switching off keeps all the data'), body: () => <SchoolAccessPanel schoolId={schoolId} language={language} onDeleted={() => onOpen('/dashboard')} /> },
  ];
  return (
    <div className="owner-school">
      {back}
      <h1>{row.name}</h1>
      {error && <div className="notice" role="alert">{error}</div>}
      {creating ? (
        <OwnerSchoolWizard school={school} language={language} onCreated={() => undefined} peopleLabel={t(language, 'Maktab sahifasiga', 'К странице школы', 'To the school’s page')} onPeople={() => { setCreating(false); reload(); onOpen(`/admin/school/${schoolId}`); }} />
      ) : (
        <>
          <section className={`panel owner-now tone-${now.tone}`}>
            <div className="owner-now-text">
              <span className={`tag ${now.tone}`}>{now.text}</span>
              <p>{now.now}</p>
              <small className="muted">{[row.region, row.district, t(language, `${row.classes} sinf`, `классов: ${row.classes}`, `${row.classes} classes`), t(language, `${row.students} o‘quvchi`, `учеников: ${row.students}`, `${row.students} pupils`), t(language, `${row.teachers} o‘qituvchi`, `учителей: ${row.teachers}`, `${row.teachers} teachers`)].filter(Boolean).join(' · ')}</small>
            </div>
            {row.director && (
              <div className="owner-director">
                <small className="muted">{t(language, 'Direktor', 'Директор', 'Director')}</small>
                <b>{row.director.name}</b>
                <small>{t(language, 'Login', 'Логин', 'Login')}: <code>{row.director.login}</code></small>
                <span className="owner-row-actions">
                  {row.director.phone && <a className="btn small" href={telLink(row.director.phone)}><Phone size={13} /> {row.director.phone}</a>}
                  <button type="button" className="btn small" disabled={busy} onClick={() => void newPassword(row.director!)}><KeyRound size={13} /> {t(language, 'Yangi parol', 'Новый пароль', 'New password')}</button>
                </span>
              </div>
            )}
          </section>
          {card && (
            <section className="panel reset-card">
              <CredentialCard person={card} language={language} />
              <small className="muted">{t(language, 'Bir marta ko‘rsatiladi. Direktorga yuboring: birinchi kirishda u o‘z parolini qo‘yadi.', 'Показывается один раз. Отправьте директору: при входе он поставит свой пароль.', 'Shown once. Send it to the director: they set their own password at sign-in.')}</small>
              <button type="button" className="btn small" onClick={() => setCard(null)}>{t(language, 'Tayyor', 'Готово', 'Done')}</button>
            </section>
          )}
          <SchoolSetupPath key={revision} schoolId={schoolId} language={language} readOnly />
          <section className="panel owner-sections">
            <h3>{t(language, 'Maktab bilan nima qilish mumkin', 'Что можно сделать со школой', 'What you can do with the school')}</h3>
            <ul>
              {sections.map((section) => (
                <li key={section.key} className={open === section.key ? 'open' : ''}>
                  <button type="button" className="owner-section-head" aria-expanded={open === section.key} onClick={() => setOpen(open === section.key ? null : section.key)}>
                    <span className="owner-section-icon">{section.icon}</span>
                    <span><b>{section.title}</b><small>{section.hint}</small></span>
                    <ChevronDown size={18} className="owner-section-arrow" />
                  </button>
                  {open === section.key && <div className="owner-section-body">{section.body()}</div>}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

/** A deputy added later, without going through the whole wizard again. */
function StepDeputy({ schoolId, language, onAdded }: { schoolId: string; language: Language; onAdded: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const load = useCallback(() => {
    void customFetch<{ people: Person[] }>(`/api/schools/${schoolId}/people`, { method: 'GET' })
      .then((data) => setPeople(data.people.filter((person) => person.role === 'school_admin' && (person.status ?? 'active') === 'active'))).catch(() => setPeople([]));
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  if (!people) return <LoadingBlock language={language} kind="inline" />;
  return <StepPerson schoolId={schoolId} language={language} role="school_admin" existing={people} onCreated={() => { load(); onAdded(); }} />;
}

/**
 * Switching a school off and on (e.g. it has not paid) and deleting it for good.
 * Off: nothing is deleted, but its people cannot sign in. Delete: the owner types the school name.
 */
export function SchoolAccessPanel({ schoolId, language, onDeleted }: { schoolId: string; language: Language; onDeleted: () => void }) {
  const [row, setRow] = useState<OverviewRow | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  useEffect(() => {
    void customFetch<{ schools: OverviewRow[] }>('/api/admin/overview', { method: 'GET' })
      .then((data) => setRow(data.schools.find((item) => item.id === schoolId) ?? null))
      .catch((requestError) => setError(friendlyError(requestError, language)));
  }, [schoolId, language]);
  async function setActive(active: boolean) {
    setError(''); setBusy(true);
    try {
      const result = await customFetch<{ disabledAt: string | null }>(`/api/admin/schools/${schoolId}/active`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active }) });
      setRow((current) => current ? { ...current, disabledAt: result.disabledAt } : current);
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally { setBusy(false); }
  }
  if (!row) return error ? <div className="notice" role="alert">{error}</div> : <LoadingBlock language={language} />;
  const off = Boolean(row.disabledAt);
  const since = row.disabledAt ? new Date(row.disabledAt).toLocaleDateString('ru-RU') : '';
  return (
    <div className="school-access">
      <div className="ios-group">
        <GlassSwitch
          checked={!off}
          disabled={busy}
          onChange={(value) => void setActive(value)}
          label={off ? t(language, 'Maktab o‘chirilgan', 'Школа отключена', 'School is switched off') : t(language, 'Maktab ishlayapti', 'Школа работает', 'School is working')}
          hint={off ? t(language, `${since} dan · odamlar kira olmaydi`, `с ${since} · люди не могут войти`, `since ${since} · people cannot sign in`) : t(language, 'Hamma kira oladi', 'Все могут входить', 'Everyone can sign in')}
        />
      </div>
      <p className="ios-footnote">{t(language, 'O‘chirilsa, direktor, o‘qituvchilar, o‘quvchilar va ota-onalar «Maktab vaqtincha o‘chirilgan» xabarini ko‘radi. Baholar, davomat va hamma narsa saqlanadi. Qayta yoqsangiz, hammasi avvalgidek ishlaydi.', 'Если выключить, директор, учителя, ученики и родители увидят «Школа временно отключена». Оценки, посещаемость и всё остальное сохранятся. Включите снова, и всё заработает как раньше.', 'When switched off, the director, teachers, pupils and parents see “The school is switched off for now”. Grades, attendance and everything else are kept. Switch it on and all works as before.')}</p>
      <div className="ios-group">
        <button type="button" className="ios-row-button destructive" disabled={busy} onClick={() => setAskDelete(true)}>
          <Trash2 size={16} /> {t(language, 'Maktabni butunlay o‘chirish…', 'Удалить школу навсегда…', 'Delete the school for good…')}
        </button>
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      {askDelete && <DeleteSchoolDialog school={{ id: row.id, name: row.name }} language={language} onClose={() => setAskDelete(false)} onDeleted={onDeleted} />}
    </div>
  );
}

/** Test mode for one school: today's lessons open at any time (to show a lesson). */
export function TestModeToggle({ schoolId, language }: { schoolId: string; language: Language }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void customFetch<{ schools: OverviewRow[] }>('/api/admin/overview', { method: 'GET' })
      .then((data) => setOn(Boolean(data.schools.find((row) => row.id === schoolId)?.lessonsAnyTime))).catch(() => setOn(false));
  }, [schoolId]);
  async function toggle(value: boolean) {
    setError('');
    try {
      await customFetch(`/api/admin/schools/${schoolId}/lessons-any-time`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: value }) });
      setOn(value);
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    }
  }
  if (on === null) return null;
  return (
    <>
      <label className="plan-anytime">
        <input type="checkbox" checked={on} onChange={(event) => void toggle(event.target.checked)} />
        <span><b>{t(language, 'Sinov rejimi', 'Тестовый режим', 'Test mode')}</b> · {t(language, 'bugungi darslar istalgan vaqtda ochiq (darsni ko‘rsatish uchun)', 'уроки на сегодня открыты в любое время (чтобы показать урок)', 'today’s lessons are open at any time (to show a lesson)')}</span>
      </label>
      {error && <div className="notice">{error}</div>}
    </>
  );
}
