import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createSchool, customFetch } from '@workspace/api-client-react';
import { ArrowLeft, ArrowRight, BookOpen, Check, GraduationCap, Lightbulb, Phone, Plus, Power, Printer, School, Trash2, UserPlus, Users } from 'lucide-react';
import type { Language } from './school-data';
import { friendlyError } from './errors';
import { CredentialList } from './ui/credentials';
import { printLogins } from './ui/print-logins';
import { LoadingBlock } from './ui/loading';
import './class-setup.css';

/*
 * The owner connects a school in one line of steps (owner, 8 Dec 2026):
 *   1. the school  →  2. the director  →  3. deputies (can be skipped)  →  4. logins to hand over.
 * After that the director does the rest in «Школа → Классы»: classes (7-Б, 7-Е) → pupils → class teacher.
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
export function OwnerSchoolWizard({ school, language, onCreated, onPeople }: {
  school: { id: string; name: string } | null;
  language: Language;
  onCreated: (school: { id: string; name: string }) => void;
  onPeople?: () => void;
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
        {step === 4 && school && <StepLogins school={school} language={language} created={created} director={director} onBack={() => go(3)} onPeople={onPeople} />}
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
  onCreated: (rows: Created[]) => void; onBack?: () => void; onNext: () => void;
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
            <input className="input" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} placeholder={isDirector ? 'Рахимова Нигора Алишеровна' : 'Каримов Акмал Тохирович'} autoFocus />
            {tried && !name.trim() && <small className="field-error">{t(language, 'F.I.Sh. yozing', 'Впишите ФИО', 'Enter the name')}</small>}
          </label>
          <label className="cw-field">
            <span className="cw-label"><Phone size={13} /> {t(language, 'Telefon', 'Телефон', 'Phone')}</span>
            <input className="input" type="tel" inputMode="tel" value={phone} maxLength={24} onChange={(event) => setPhone(event.target.value.replace(/[^\d+ ()-]/g, ''))} placeholder="+998 90 123 45 67" />
          </label>
          <button type="submit" className="btn primary" disabled={busy}><UserPlus size={15} /> {busy ? '…' : t(language, `${who}ni qo‘shish`, `Добавить: ${who.toLowerCase()}`, `Add ${who.toLowerCase()}`)}</button>
        </form>
      )}
      {!full && !formOpen && !isDirector && <button type="button" className="btn small" onClick={() => setFormOpen(true)}><Plus size={14} /> {t(language, 'Yana zavuch', 'Ещё завуч', 'Another deputy')}</button>}
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="cw-nav">
        {onBack ? <button type="button" className="btn" onClick={onBack}><ArrowLeft size={15} /> {t(language, 'Orqaga', 'Назад', 'Back')}</button> : <span />}
        <button type="button" className="btn primary" disabled={isDirector && existing.length === 0} onClick={onNext}>
          {!isDirector && existing.length === 0 ? t(language, 'O‘tkazib yuborish', 'Пропустить', 'Skip') : t(language, 'Keyingisi', 'Дальше', 'Next')} <ArrowRight size={15} />
        </button>
      </div>
    </div>
  );
}

/* Step 4 — logins to hand over, and what the director does next. */
function StepLogins({ school, language, created, director, onBack, onPeople }: { school: { id: string; name: string }; language: Language; created: Created[]; director: Person | null; onBack: () => void; onPeople?: () => void }) {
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
          `Direktor: ${director?.name ?? '—'}. Parolni yo‘qotgan bo‘lsa — «Maktab odamlari»da «Yangi parol».`,
          `Директор: ${director?.name ?? '—'}. Если пароль потерян — «Люди школы» → «Новый пароль».`,
          `Director: ${director?.name ?? '—'}. Lost password? «People of the school» → «New password».`)}</Hint>
      )}
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="owner-next">
        <b><GraduationCap size={16} /> {t(language, 'Keyin direktor o‘z kabinetida', 'Дальше директор в своём кабинете', 'Next, the director in their cabinet')}:</b>
        <ol>{next.map((line) => <li key={line}>{line}</li>)}</ol>
      </div>
      <div className="cw-nav">
        <button type="button" className="btn" onClick={onBack}><ArrowLeft size={15} /> {t(language, 'Orqaga', 'Назад', 'Back')}</button>
        {onPeople && <button type="button" className="btn primary" onClick={onPeople}><Users size={15} /> {t(language, 'Maktab odamlari', 'Люди школы', 'People of the school')}</button>}
      </div>
    </div>
  );
}

type OverviewRow = { id: string; name: string; region: string; district: string | null; isDemo: boolean; lessonsAnyTime: boolean; disabledAt: string | null; director: { name: string; phone: string | null } | null; deputies: number; teachers: number; students: number; classes: number };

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
  const stage = (row: OverviewRow) => row.disabledAt ? { text: t(language, 'O‘chirilgan', 'Отключена', 'Switched off'), tone: 'red' }
    : !row.director ? { text: t(language, 'Direktor yo‘q', 'Нет директора', 'No director'), tone: 'gold' }
    : row.classes === 0 ? { text: t(language, 'Direktor sinflarni yaratadi', 'Директор создаёт классы', 'Director creates classes'), tone: 'blue' }
    : row.students === 0 ? { text: t(language, 'O‘quvchilar kutilmoqda', 'Ждём учеников', 'Waiting for pupils'), tone: 'blue' }
    : { text: t(language, 'Ishlayapti', 'Работает', 'Working'), tone: 'green' };
  return (
    <div className="owner-overview">
      <div className="plans-kpis">
        <div className="plans-kpi"><School size={18} /><b>{real.length}</b><span>{t(language, 'Maktablar', 'Школ', 'Schools')}</span></div>
        <div className="plans-kpi"><Users size={18} /><b>{sum('students')}</b><span>{t(language, 'O‘quvchilar', 'Учеников', 'Pupils')}</span></div>
        <div className="plans-kpi"><GraduationCap size={18} /><b>{sum('teachers')}</b><span>{t(language, 'O‘qituvchilar', 'Учителей', 'Teachers')}</span></div>
        <div className="plans-kpi"><BookOpen size={18} /><b>{sum('classes')}</b><span>{t(language, 'Sinflar', 'Классов', 'Classes')}</span></div>
      </div>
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
              const s = stage(row);
              return (
                <li key={row.id}>
                  <div>
                    <b>{row.name}</b>{row.isDemo && <span className="tag"> {t(language, 'demo', 'демо', 'demo')}</span>}
                    <small className="muted">{[row.region, row.director ? `${t(language, 'Direktor', 'Директор', 'Director')}: ${row.director.name}` : null, t(language, `${row.classes} sinf · ${row.students} o‘quvchi`, `${row.classes} кл. · ${row.students} уч.`, `${row.classes} classes · ${row.students} pupils`)].filter(Boolean).join(' · ')}</small>
                  </div>
                  <span className={`tag ${s.tone}`}>{s.text}</span>
                  {row.director?.phone && <a className="btn small" href={telLink(row.director.phone)}><Phone size={13} /> {row.director.phone}</a>}
                  <button type="button" className="btn small primary" onClick={() => onOpenSchool({ id: row.id, name: row.name })}>{t(language, 'Ochish', 'Открыть', 'Open')}</button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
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
  const [typed, setTyped] = useState('');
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
  async function remove() {
    setError(''); setBusy(true);
    try {
      await customFetch(`/api/admin/schools/${schoolId}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmName: typed }) });
      onDeleted();
    } catch (requestError) {
      setError(friendlyError(requestError, language));
      setBusy(false);
    }
  }
  if (!row) return error ? <div className="notice" role="alert">{error}</div> : <LoadingBlock language={language} />;
  const off = Boolean(row.disabledAt);
  const people = row.deputies + row.teachers + row.students + (row.director ? 1 : 0);
  const nameMatches = typed.trim() === row.name.trim();
  return (
    <div className="school-access">
      <div className={`notice ${off ? '' : 'soft'}`} role="status">
        {off
          ? t(language, `Maktab o‘chirilgan (${new Date(row.disabledAt!).toLocaleDateString('ru-RU')}). Odamlar kira olmaydi, ma’lumotlar saqlangan.`, `Школа отключена (с ${new Date(row.disabledAt!).toLocaleDateString('ru-RU')}). Люди не могут войти, все данные сохранены.`, `The school is switched off (since ${new Date(row.disabledAt!).toLocaleDateString('en-GB')}). People cannot sign in; all data is kept.`)
          : t(language, 'Maktab ishlayapti.', 'Школа работает.', 'The school is working.')}
      </div>
      <p className="muted">{t(language, 'O‘chirilsa, direktor, o‘qituvchilar, o‘quvchilar va ota-onalar «Maktab vaqtincha o‘chirilgan» xabarini ko‘radi. Baholar, davomat va hamma narsa saqlanadi. Qayta yoqsangiz, hammasi avvalgidek ishlaydi.', 'Если отключить, директор, учителя, ученики и родители увидят «Школа временно отключена». Оценки, посещаемость и всё остальное сохранятся. Включите снова — всё заработает как раньше.', 'When switched off, the director, teachers, pupils and parents see “The school is switched off for now”. Grades, attendance and everything else are kept. Switch it on and all works as before.')}</p>
      <div className="row-between" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'flex-start' }}>
        {off
          ? <button type="button" className="btn primary" disabled={busy} onClick={() => void setActive(true)}><Power size={15} /> {t(language, 'Maktabni yoqish', 'Включить школу', 'Switch the school on')}</button>
          : <button type="button" className="btn" disabled={busy} onClick={() => void setActive(false)}><Power size={15} /> {t(language, 'Maktabni o‘chirish (vaqtincha)', 'Отключить школу (временно)', 'Switch the school off (for now)')}</button>}
        {!askDelete && <button type="button" className="btn danger" disabled={busy} onClick={() => { setAskDelete(true); setTyped(''); }}><Trash2 size={15} /> {t(language, 'Maktabni butunlay o‘chirish', 'Удалить школу навсегда', 'Delete the school for good')}</button>}
      </div>
      {askDelete && (
        <div className="panel school-delete" role="group">
          <b>{t(language, 'Butunlay o‘chirish qaytarilmaydi', 'Удаление нельзя отменить', 'Deleting cannot be undone')}</b>
          <p>{t(language, `Maktab, uning sinflari, darslari, baholari, davomati va faqat shu maktabdagi ${people} kishining akkaunti o‘chadi. Pul to‘lamagan bo‘lsa, «Vaqtincha o‘chirish» yetarli.`, `Удалятся школа, её классы, уроки, оценки, посещаемость и аккаунты ${people} человек, которые есть только в этой школе. Если школа просто не оплатила, хватит «Отключить».`, `The school, its classes, lessons, grades, attendance and the accounts of ${people} people who are only in this school will be deleted. If the school simply has not paid, “Switch off” is enough.`)}</p>
          <label className="auth-field">
            <span>{t(language, 'Tasdiqlash uchun maktab nomini yozing:', 'Для подтверждения впишите название школы:', 'To confirm, type the school name:')} <b>{row.name}</b></span>
            <input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
          </label>
          <div className="row-between" style={{ gap: 8, justifyContent: 'flex-start' }}>
            <button type="button" className="btn danger" disabled={busy || !nameMatches} onClick={() => void remove()}><Trash2 size={15} /> {t(language, 'O‘chirish', 'Удалить', 'Delete')}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setAskDelete(false)}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
          </div>
        </div>
      )}
      {error && <div className="notice" role="alert">{error}</div>}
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
