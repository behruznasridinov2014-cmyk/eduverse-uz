import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, Check, ChevronRight, FileImage, GraduationCap, Lightbulb, Plus, Printer, Search, UserPlus, Users } from 'lucide-react';
import type { Language } from './school-data';
import { friendlyError } from './errors';
import { Select } from './ui/select';
import { TEACHER_SUBJECTS, subjectLabel } from './ui/config';
import { CredentialList } from './ui/credentials';
import { printLogins } from './ui/print-logins';
import { readListFile } from './ui/office-text';
import { parseSchoolList } from './school-list';
import { SubjectPicker } from './school-requests';
import { StepBooks } from './class-books';
import './class-setup.css';

/*
 * «Sinflar» — the director's class wizard, in the owner's order (8 Dec 2026):
 *   1. the classes and their language — several at once (7-Б, 7-Е)
 *   2. the pupils of one class (a list, or pupils already in the school) — logins show at once
 *   3. the class teacher (curator)
 *   4. a teacher for every subject (add a missing teacher right there)
 *   5. textbooks: a PDF per subject → lessons prepared by themselves (class-books.tsx);
 *   6. done: print the logins, fill in the timetable.
 * Every step can be skipped and opened again later from the class card.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

type ClassRow = { id: string; name: string; grade: number; academicYear: string; teachLanguage: string | null; homeroomTeacherId: string | null; pupils: number; subjects: Array<{ subject: string; teacherId: string }> };
type Teacher = { id: string; name: string; subjects: string[] };
type Pupil = { id: string; name: string; classId: string | null };
type Setup = { classes: ClassRow[]; teachers: Teacher[]; pupils: Pupil[]; academicYear: string };
type Created = { role: string; name: string; className: string; login: string; password: string; userId?: string };
type StepNo = 1 | 2 | 3 | 4 | 5 | 6;

const LETTERS = ['А', 'Б', 'В', 'Г', 'Д', 'Е'];
const LETTERS_LATIN = ['A', 'B', 'V', 'G', 'D', 'E'];
/** 7-Б and 7-B are the same class, whichever alphabet it was typed in. */
const sameClass = (name: string) => name.toUpperCase().replace(/[АБВГДЕ]/g, (letter) => LETTERS_LATIN[LETTERS.indexOf(letter)]!);
const GRADES = Array.from({ length: 11 }, (_, i) => i + 1);

function nextStep(row: ClassRow): StepNo {
  if (!row.teachLanguage) return 1;
  if (!row.pupils) return 2;
  if (!row.homeroomTeacherId) return 3;
  if (!row.subjects.length) return 4;
  return 6;
}

async function enroll(schoolId: string, rows: Array<Record<string, unknown>>): Promise<{ created: Created[]; skipped: Array<{ name: string; reason: string }> }> {
  const all = { created: [] as Created[], skipped: [] as Array<{ name: string; reason: string }> };
  // Pupils first, parents after, so the parents find their children; parts of 100.
  const ordered = [...rows.filter((row) => row.role !== 'parent'), ...rows.filter((row) => row.role === 'parent')];
  for (let i = 0; i < ordered.length; i += 100) {
    const part = await customFetch<{ result?: { created?: Created[]; skipped?: Array<{ name: string; reason: string }> } }>(`/api/schools/${schoolId}/requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'enroll', rows: ordered.slice(i, i + 100) }) });
    all.created.push(...(part.result?.created ?? []));
    all.skipped.push(...(part.result?.skipped ?? []));
  }
  return all;
}

const json = (body: unknown) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function Hint({ children }: { children: ReactNode }) {
  return <div className="cw-hint"><Lightbulb size={16} /><span>{children}</span></div>;
}

export function ClassSetup({ schoolId, language, onChanged }: { schoolId: string; language: Language; onChanged?: () => void }) {
  const [data, setData] = useState<Setup | null>(null);
  const [loadError, setLoadError] = useState('');
  const [openId, setOpenId] = useState<string | 'new' | null>(null);
  const [step, setStep] = useState<StepNo>(1);
  const [created, setCreated] = useState<Created[]>([]);

  const load = useCallback(async () => {
    try {
      const next = await customFetch<Setup>(`/api/schools/${schoolId}/class-setup`, { method: 'GET' });
      setData(next);
      setLoadError('');
      return next;
    } catch (error) {
      setLoadError(friendlyError(error, language));
      return null;
    }
  }, [schoolId, language]);
  useEffect(() => { void load(); }, [load]);

  const open = (row: ClassRow | 'new', at?: StepNo) => {
    setOpenId(row === 'new' ? 'new' : row.id);
    setStep(row === 'new' ? 1 : at ?? nextStep(row));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const close = () => { setOpenId(null); void load(); onChanged?.(); };
  const addCreated = (people: Created[]) => setCreated((current) => [...current, ...people]);

  if (!data) return loadError ? <div className="notice" role="alert">{loadError}</div> : <div className="panel cw-panel"><p className="muted">{t(language, 'Yuklanmoqda…', 'Загружаем…', 'Loading…')}</p></div>;

  const current = openId && openId !== 'new' ? data.classes.find((row) => row.id === openId) ?? null : null;
  if (openId) {
    return (
      <ClassWizard
        key={openId}
        schoolId={schoolId}
        language={language}
        data={data}
        row={current}
        step={step}
        setStep={setStep}
        reload={load}
        onCreatedClass={(id) => setOpenId(id)}
        created={created}
        addCreated={addCreated}
        onClose={close}
        onAnother={() => { setOpenId('new'); setStep(1); }}
      />
    );
  }

  const teacherName = (id: string | null) => data.teachers.find((teacher) => teacher.id === id)?.name ?? '';
  return (
    <section className="panel cw-panel">
      <div className="cw-list-head">
        <div>
          <h2><Users size={17} /> {t(language, 'Sinflar', 'Классы', 'Classes')}</h2>
          <p className="muted cw-sub">{t(language, `${data.academicYear}–${Number(data.academicYear) + 1} o‘quv yili`, `${data.academicYear}–${Number(data.academicYear) + 1} учебный год`, `School year ${data.academicYear}–${Number(data.academicYear) + 1}`)}</p>
        </div>
        <button type="button" className="btn primary" onClick={() => open('new')}><Plus size={16} /> {t(language, 'Yangi sinf', 'Новый класс', 'New class')}</button>
      </div>
      <ol className="cw-order">
        <li><b>1</b>{t(language, 'Sinf va til', 'Класс и язык', 'Class and language')}</li>
        <li><b>2</b>{t(language, 'O‘quvchilar', 'Ученики', 'Pupils')}</li>
        <li><b>3</b>{t(language, 'Sinf rahbari', 'Кл. руководитель', 'Class teacher')}</li>
        <li><b>4</b>{t(language, 'Fan o‘qituvchilari', 'Учителя по предметам', 'Subject teachers')}</li>
        <li><b>5</b>{t(language, 'Darsliklar', 'Учебники', 'Textbooks')}</li>
      </ol>
      {data.classes.length === 0 ? (
        <div className="cw-empty">
          <GraduationCap size={28} />
          <b>{t(language, 'Hali sinf yo‘q', 'Классов пока нет', 'No classes yet')}</b>
          <span className="muted">{t(language, 'Birinchi sinfni yarating — keyin yordamchi qadam-baqadam olib boradi.', 'Создайте первый класс — дальше мастер проведёт по шагам.', 'Create the first class; the wizard leads you step by step.')}</span>
          <button type="button" className="btn primary" onClick={() => open('new')}><Plus size={16} /> {t(language, 'Sinf yaratish', 'Создать класс', 'Create a class')}</button>
        </div>
      ) : (
        <>
        {data.classes.some((row) => nextStep(row) !== 6) && <Hint>{t(language, 'Sinfni bosing — keyingi qadam ochiladi (o‘quvchilar ro‘yxati, keyin sinf rahbari).', 'Нажмите на класс — откроется следующий шаг (список учеников, потом классный руководитель).', 'Press a class to open its next step (pupil list, then class teacher).')}</Hint>}
        <div className="cw-cards">
          {data.classes.map((row) => {
            const at = nextStep(row);
            const done = at === 6;
            return (
              <button type="button" key={row.id} className={`cw-card ${done ? 'done' : ''}`} onClick={() => open(row)}>
                <span className="cw-card-top">
                  <b className="cw-card-name">{row.name}</b>
                  {row.teachLanguage ? <span className="tag blue">{row.teachLanguage === 'uz' ? 'UZ' : 'RU'}</span> : <span className="tag gold">{t(language, 'til?', 'язык?', 'language?')}</span>}
                </span>
                <span className="cw-card-line"><GraduationCap size={14} /> {teacherName(row.homeroomTeacherId) || <i>{t(language, 'Sinf rahbari yo‘q', 'Нет кл. руководителя', 'No class teacher')}</i>}</span>
                <span className="cw-card-line">
                  <span><Users size={14} /> {t(language, `${row.pupils} o‘quvchi`, `Учеников: ${row.pupils}`, `${row.pupils} pupils`)}</span>
                  <span><BookOpen size={14} /> {t(language, `${row.subjects.length} fan`, `Предметов: ${row.subjects.length}`, `${row.subjects.length} subjects`)}</span>
                </span>
                <span className={`cw-card-next ${done ? 'ok' : ''}`}>
                  {done ? <><Check size={14} /> {t(language, 'Tayyor', 'Готово', 'Ready')}</> : <>{t(language, 'Keyingi qadam', 'Следующий шаг', 'Next step')}: {stepTitle(language, at)}</>}
                  <ChevronRight size={15} />
                </span>
              </button>
            );
          })}
        </div>
        </>
      )}
      {created.length > 0 && <CreatedBlock created={created} language={language} />}
    </section>
  );
}

function stepTitle(language: Language, step: StepNo): string {
  return [
    t(language, 'Sinf va til', 'Класс и язык', 'Class and language'),
    t(language, 'O‘quvchilar', 'Ученики', 'Pupils'),
    t(language, 'Sinf rahbari', 'Классный руководитель', 'Class teacher'),
    t(language, 'Fan o‘qituvchilari', 'Учителя по предметам', 'Subject teachers'),
    t(language, 'Darsliklar', 'Учебники', 'Textbooks'),
    t(language, 'Tayyor', 'Готово', 'Done'),
  ][step - 1];
}

function CreatedBlock({ created, language }: { created: Created[]; language: Language }) {
  const roleText = (role: string) => (role === 'teacher' ? t(language, 'O‘qituvchi', 'Учитель', 'Teacher') : role === 'parent' ? t(language, 'Ota-ona', 'Родитель', 'Parent') : t(language, 'O‘quvchi', 'Ученик', 'Pupil'));
  return (
    <div className="cw-created">
      <button type="button" className="btn primary" onClick={() => printLogins(created.map((person) => ({ name: person.name, login: person.login, password: person.password, group: person.className || roleText(person.role), sub: roleText(person.role) })), 'EDUVERSE', language)}>
        <Printer size={16} /> {t(language, `Loginlarni chop etish (${created.length})`, `Распечатать логины (${created.length})`, `Print logins (${created.length})`)}
      </button>
      <CredentialList people={created.map((person) => ({ name: person.name, login: person.login, password: person.password, sub: [person.className, roleText(person.role)].filter(Boolean).join(' · ') }))} language={language} />
    </div>
  );
}

function ClassWizard({ schoolId, language, data, row, step, setStep, reload, onCreatedClass, created, addCreated, onClose, onAnother }: {
  schoolId: string; language: Language; data: Setup; row: ClassRow | null; step: StepNo; setStep: (step: StepNo) => void;
  reload: () => Promise<Setup | null>; onCreatedClass: (id: string) => void; created: Created[]; addCreated: (people: Created[]) => void; onClose: () => void; onAnother: () => void;
}) {
  const steps: StepNo[] = [1, 2, 3, 4, 5, 6];
  const go = (next: StepNo) => { if (row || next === 1) { setStep(next); window.scrollTo({ top: 0, behavior: 'smooth' }); } };
  return (
    <section className="panel cw-panel cw-wizard">
      <div className="cw-wizard-head">
        <button type="button" className="btn small" onClick={onClose}><ArrowLeft size={14} /> {t(language, 'Barcha sinflar', 'Все классы', 'All classes')}</button>
        <b className="cw-wizard-title">{row ? row.name : t(language, 'Yangi sinf', 'Новый класс', 'New class')}</b>
      </div>
      <ol className="cw-stepper" aria-label={t(language, 'Qadamlar', 'Шаги', 'Steps')}>
        {steps.map((item) => {
          const complete = Boolean(row) && (item === 1 ? Boolean(row?.teachLanguage) : item === 2 ? (row?.pupils ?? 0) > 0 : item === 3 ? Boolean(row?.homeroomTeacherId) : item === 4 ? (row?.subjects.length ?? 0) > 0 : false);
          const state = item === step ? 'now' : complete ? 'past' : '';
          return (
            <li key={item} className={state}>
              <button type="button" disabled={!row && item !== 1} aria-current={item === step ? 'step' : undefined} onClick={() => go(item)}>
                <span className="cw-dot">{state === 'past' ? <Check size={14} /> : item}</span>
                <span className="cw-step-label">{stepTitle(language, item)}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="cw-body" key={step}>
        {step === 1 && <StepClass schoolId={schoolId} language={language} row={row} classes={data.classes} onDone={async (id) => { await reload(); onCreatedClass(id); go(2); setStep(2); }} onMany={onClose} />}
        {step === 2 && row && <StepPupils schoolId={schoolId} language={language} row={row} data={data} reload={reload} addCreated={addCreated} onBack={() => go(1)} onNext={() => go(3)} />}
        {step === 3 && row && <StepHomeroom schoolId={schoolId} language={language} row={row} teachers={data.teachers} reload={reload} addCreated={addCreated} onBack={() => go(2)} onNext={() => go(4)} />}
        {step === 4 && row && <StepSubjects schoolId={schoolId} language={language} row={row} teachers={data.teachers} reload={reload} addCreated={addCreated} onBack={() => go(3)} onNext={() => go(5)} />}
        {step === 5 && row && <><StepBooks schoolId={schoolId} language={language} row={row} /><StepNav language={language} onBack={() => go(4)} onNext={() => go(6)} /></>}
        {step === 6 && row && <StepDone language={language} row={row} teachers={data.teachers} created={created} onAnother={onAnother} onClose={onClose} onStep={go} />}
      </div>
    </section>
  );
}

function StepNav({ language, onBack, onNext, nextLabel, busy, nextDisabled }: { language: Language; onBack?: () => void; onNext: () => void; nextLabel?: string; busy?: boolean; nextDisabled?: boolean }) {
  return (
    <div className="cw-nav">
      {onBack ? <button type="button" className="btn" onClick={onBack}><ArrowLeft size={15} /> {t(language, 'Orqaga', 'Назад', 'Back')}</button> : <span />}
      <button type="button" className="btn primary" disabled={busy || nextDisabled} onClick={onNext}>{nextLabel ?? t(language, 'Keyingisi', 'Дальше', 'Next')} <ArrowRight size={15} /></button>
    </div>
  );
}

/* Step 1 — grade, letters, language. Several letters make several classes at once (7-Б, 7-Е).
   For a class that exists only the language changes. */
function StepClass({ schoolId, language, row, classes, onDone, onMany }: { schoolId: string; language: Language; row: ClassRow | null; classes: ClassRow[]; onDone: (id: string) => Promise<void>; onMany: () => void }) {
  const [grade, setGrade] = useState<number | null>(row?.grade ?? null);
  const [letters, setLetters] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [teach, setTeach] = useState<string>(row?.teachLanguage ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = [...letters, ...(other.trim() && !letters.includes(other.trim().toUpperCase()) ? [other.trim().toUpperCase()] : [])];
  const names = grade ? (chosen.length ? chosen.map((letter) => `${grade}-${letter}`) : [String(grade)]) : [];
  const has = (name: string) => classes.some((item) => sameClass(item.name) === sameClass(name));
  const fresh = names.filter((name) => !has(name));
  const taken = (value: string) => Boolean(grade) && has(`${grade}-${value}`);
  const toggleLetter = (value: string) => setLetters((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]));

  async function save() {
    setBusy(true); setError('');
    try {
      if (row) {
        if (teach && teach !== row.teachLanguage) await customFetch(`/api/schools/${schoolId}/class-setup/classes/${row.id}`, { method: 'PATCH', ...json({ teachLanguage: teach }) });
        await onDone(row.id);
        return;
      }
      const ids: string[] = [];
      for (const name of fresh) {
        const letter = name.includes('-') ? name.split('-')[1] : '';
        const response = await customFetch<{ class: { id: string } }>(`/api/schools/${schoolId}/class-setup/classes`, { method: 'POST', ...json({ grade, letter, teachLanguage: teach }) });
        ids.push(response.class.id);
      }
      // One class: go straight to its pupils. Several: back to the list, where the director picks a class.
      if (ids.length === 1) await onDone(ids[0]!);
      else onMany();
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cw-step">
      <h3>{row ? t(language, 'Sinf va o‘qitish tili', 'Класс и язык обучения', 'Class and language') : t(language, 'Qaysi sinflarni yaratamiz?', 'Какие классы создаём?', 'Which classes?')}</h3>
      <Hint>{row
        ? t(language, 'O‘qitish tilini tanlang.', 'Выберите язык обучения.', 'Pick the language of teaching.')
        : t(language, 'Raqamni va bir nechta harfni tanlang — masalan 7 va B, E: 7-B va 7-E birdan yaratiladi. Keyin sinfni tanlab, o‘quvchilar ro‘yxatini qo‘shasiz.', 'Выберите номер и одну или несколько букв — например 7 и Б, Е: сразу создадутся 7-Б и 7-Е. Потом выберете класс и добавите список учеников.', 'Pick the number and one or more letters, e.g. 7 and B, E: 7-B and 7-E are created at once. Then pick a class and add its pupils.')}</Hint>
      {!row && (
        <>
          <div className="cw-field">
            <span className="cw-label">{t(language, 'Sinf', 'Класс', 'Grade')}</span>
            <div className="cw-grid-grades">
              {GRADES.map((item) => <button type="button" key={item} className={`cw-pick ${grade === item ? 'on' : ''}`} aria-pressed={grade === item} onClick={() => setGrade(item)}>{item}</button>)}
            </div>
          </div>
          <div className="cw-field">
            <span className="cw-label">{t(language, 'Harflar (bir nechtasini tanlash mumkin)', 'Буквы (можно несколько)', 'Letters (several allowed)')}</span>
            <div className="cw-letters">
              {(language === 'Русский' ? LETTERS : LETTERS_LATIN).map((item) => <button type="button" key={item} className={`cw-pick ${letters.includes(item) ? 'on' : ''}`} aria-pressed={letters.includes(item)} disabled={taken(item)} onClick={() => toggleLetter(item)}>{item}</button>)}
              <input className="input cw-letter-input" value={other} onChange={(event) => setOther(event.target.value.replace(/[^\p{L}]/gu, '').slice(0, 1))} placeholder={t(language, 'boshqa', 'другая', 'other')} aria-label={t(language, 'Boshqa harf', 'Другая буква', 'Other letter')} />
            </div>
          </div>
        </>
      )}
      <div className="cw-field">
        <span className="cw-label">{t(language, 'O‘qitish tili', 'Язык обучения', 'Language of teaching')}</span>
        <div className="cw-lang">
          <button type="button" className={`cw-lang-card ${teach === 'uz' ? 'on' : ''}`} aria-pressed={teach === 'uz'} onClick={() => setTeach('uz')}>
            <b>O‘zbek</b><small>{t(language, 'o‘zbek tilida', 'на узбекском', 'in Uzbek')}</small>{teach === 'uz' && <Check size={16} />}
          </button>
          <button type="button" className={`cw-lang-card ${teach === 'ru' ? 'on' : ''}`} aria-pressed={teach === 'ru'} onClick={() => setTeach('ru')}>
            <b>Русский</b><small>{t(language, 'rus tilida', 'на русском', 'in Russian')}</small>{teach === 'ru' && <Check size={16} />}
          </button>
        </div>
      </div>
      {names.length > 0 && !row && (
        <div className={`cw-preview ${fresh.length === 0 ? 'bad' : ''}`}>
          {fresh.length === 0
            ? t(language, `${names.join(', ')} allaqachon bor.`, `${names.join(', ')} уже есть.`, `${names.join(', ')} already exist.`)
            : <>{t(language, 'Yaratiladi', 'Будут созданы', 'Will be created')}: <b>{fresh.join(', ')}</b>{teach && <> · {teach === 'uz' ? t(language, 'o‘zbek tilida', 'узбекский', 'Uzbek') : t(language, 'rus tilida', 'русский', 'Russian')}</>}</>}
        </div>
      )}
      {!teach && (row || names.length > 0) && <p className="muted cw-need">{t(language, 'O‘qitish tilini tanlang.', 'Выберите язык обучения.', 'Pick the language of teaching.')}</p>}
      {error && <div className="notice" role="alert">{error}</div>}
      <StepNav language={language} busy={busy} nextDisabled={!teach || (!row && fresh.length === 0)} onNext={() => void save()}
        nextLabel={row ? t(language, 'Saqlash va davom etish', 'Сохранить и дальше', 'Save and continue') : fresh.length > 1 ? t(language, `${fresh.length} ta sinf yaratish`, `Создать классы: ${fresh.length}`, `Create ${fresh.length} classes`) : t(language, 'Sinfni yaratish', 'Создать класс', 'Create the class')} />
    </div>
  );
}

/* A teacher who is not in the school yet: full name, phone, subjects → account at once. */
function NewTeacher({ schoolId, language, fixedSubject, onCreated, onCancel }: { schoolId: string; language: Language; fixedSubject?: string; onCreated: (teacher: Created) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [subjects, setSubjects] = useState<string[]>(fixedSubject ? [fixedSubject] : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const words = name.trim().split(/\s+/).filter(Boolean).length;
  async function save() {
    setBusy(true); setError('');
    try {
      const result = await enroll(schoolId, [{ role: 'teacher', name: name.trim().replace(/\s+/g, ' '), phone: phone.trim() || undefined, subjects }]);
      const teacher = result.created.find((person) => person.role === 'teacher');
      if (!teacher) { setError(t(language, 'Bunday o‘qituvchi allaqachon bor — ro‘yxatdan tanlang.', 'Такой учитель уже есть — выберите его из списка.', 'This teacher already exists; pick them from the list.')); return; }
      onCreated(teacher);
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cw-new-teacher">
      <b><UserPlus size={15} /> {t(language, 'Yangi o‘qituvchi', 'Новый учитель', 'New teacher')}</b>
      <input className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder={t(language, 'Familiya Ism Otasining ismi', 'Фамилия Имя Отчество', 'Surname Name Patronymic')} autoComplete="off" />
      <input className="input" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder={t(language, 'Telefon (ixtiyoriy)', 'Телефон (необязательно)', 'Phone (optional)')} />
      <span className="cw-label">{t(language, 'Qaysi fanlarni o‘qitadi', 'Какие предметы ведёт', 'Subjects')}</span>
      <SubjectPicker value={subjects} onChange={setSubjects} language={language} />
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="cw-nav">
        <button type="button" className="btn" onClick={onCancel}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
        <button type="button" className="btn primary" disabled={busy || words < 2 || !subjects.length} onClick={() => void save()}><UserPlus size={15} /> {t(language, 'Qo‘shish', 'Добавить', 'Add')}</button>
      </div>
      <small className="muted">{t(language, 'Login va parol darhol beriladi — oxirgi qadamda chop etasiz.', 'Логин и пароль появятся сразу — распечатаете на последнем шаге.', 'The login is ready at once; print it on the last step.')}</small>
    </div>
  );
}

/* Step 3 — the class teacher (curator). */
function StepHomeroom({ schoolId, language, row, teachers, reload, addCreated, onBack, onNext }: { schoolId: string; language: Language; row: ClassRow; teachers: Teacher[]; reload: () => Promise<Setup | null>; addCreated: (people: Created[]) => void; onBack: () => void; onNext: () => void }) {
  const [chosen, setChosen] = useState<string>(row.homeroomTeacherId ?? '');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = teachers.filter((teacher) => !query.trim() || teacher.name.toLowerCase().includes(query.trim().toLowerCase()));

  async function save() {
    if (chosen === (row.homeroomTeacherId ?? '')) { onNext(); return; }
    setBusy(true); setError('');
    try {
      await customFetch(`/api/schools/${schoolId}/class-setup/classes/${row.id}`, { method: 'PATCH', ...json({ homeroomTeacherId: chosen || null }) });
      await reload();
      onNext();
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cw-step">
      <h3>{t(language, `${row.name} sinf rahbari`, `Классный руководитель ${row.name}`, `Class teacher of ${row.name}`)}</h3>
      <Hint>{t(language, 'Sinf rahbari ota-onalarni qo‘shadi va login beradi, o‘quvchi va ota-onaga yangi parol beradi, sababli qoldirishlarni belgilaydi. Ro‘yxatda bo‘lmasa — «Yangi o‘qituvchi».', 'Классный руководитель добавляет родителей и выдаёт им логины, даёт новый пароль ученикам и родителям, отмечает уважительные пропуски. Нет в списке — «Новый учитель».', 'The class teacher adds parents and gives logins, resets pupil and parent passwords, marks excused absences. Not in the list? Use «New teacher».')}</Hint>
      {adding ? (
        <NewTeacher schoolId={schoolId} language={language} onCancel={() => setAdding(false)} onCreated={async (teacher) => { addCreated([teacher]); setAdding(false); await reload(); if (teacher.userId) setChosen(teacher.userId); }} />
      ) : (
        <>
          {teachers.length > 6 && (
            <label className="cw-search"><Search size={15} /><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t(language, 'O‘qituvchini qidirish', 'Найти учителя', 'Find a teacher')} /></label>
          )}
          {teachers.length === 0 ? (
            <p className="muted">{t(language, 'Maktabda hali o‘qituvchi yo‘q. Birinchisini qo‘shing.', 'В школе ещё нет учителей. Добавьте первого.', 'No teachers yet. Add the first one.')}</p>
          ) : (
            <div className="cw-choices" role="radiogroup">
              {list.map((teacher) => (
                <button type="button" role="radio" aria-checked={chosen === teacher.id} key={teacher.id} className={`cw-choice ${chosen === teacher.id ? 'on' : ''}`} onClick={() => setChosen(chosen === teacher.id ? '' : teacher.id)}>
                  <span className="cw-radio">{chosen === teacher.id && <Check size={13} />}</span>
                  <span className="cw-choice-text"><b>{teacher.name}</b>{teacher.subjects.length > 0 && <small>{teacher.subjects.map((subject) => subjectLabel(subject, language)).join(', ')}</small>}</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" className="btn cw-add" onClick={() => setAdding(true)}><Plus size={15} /> {t(language, 'Yangi o‘qituvchi', 'Новый учитель', 'New teacher')}</button>
        </>
      )}
      {error && <div className="notice" role="alert">{error}</div>}
      {!adding && <StepNav language={language} busy={busy} onBack={onBack} onNext={() => void save()} nextLabel={chosen ? t(language, 'Saqlash va davom etish', 'Сохранить и дальше', 'Save and continue') : t(language, 'O‘tkazib yuborish', 'Пропустить', 'Skip')} />}
    </div>
  );
}

/* Step 2 — pupils: a new list for this class, or pupils already in the school. Logins show right away. */
function StepPupils({ schoolId, language, row, data, reload, addCreated, onBack, onNext }: { schoolId: string; language: Language; row: ClassRow; data: Setup; reload: () => Promise<Setup | null>; addCreated: (people: Created[]) => void; onBack: () => void; onNext: () => void }) {
  const withoutClass = data.pupils.filter((pupil) => !pupil.classId);
  const others = data.pupils.filter((pupil) => pupil.classId && pupil.classId !== row.id);
  const [mode, setMode] = useState<'new' | 'school'>(withoutClass.length ? 'school' : 'new');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [showOthers, setShowOthers] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [made, setMade] = useState<Created[]>([]);
  const classNameOf = (id: string | null) => data.classes.find((item) => item.id === id)?.name ?? '';

  // Every name of the list goes into this class, whatever class lines the file has.
  const parsed = useMemo(() => {
    const table = parseSchoolList(`${row.name}\n${text}`);
    const rows = table.rows.filter((item) => item.role === 'student' || item.role === 'parent').map((item) => (item.role === 'student' ? { ...item, className: row.name } : item));
    return { rows, pupils: rows.filter((item) => item.role === 'student').length, parents: rows.filter((item) => item.role === 'parent').length, errors: table.errors };
  }, [text, row.name]);

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setError('');
    try { setText(await readListFile(file)); setFileName(file.name); }
    catch (readError) {
      setError((readError as Error).message === 'old-format'
        ? t(language, 'Bu eski format. Faylni .xlsx yoki .docx qilib saqlang.', 'Это старый формат. Сохраните файл как .xlsx или .docx.', 'Old format. Save it as .xlsx or .docx.')
        : t(language, 'Faylni o‘qib bo‘lmadi. Ro‘yxatni nusxalab qo‘ying.', 'Не получилось прочитать файл. Скопируйте список и вставьте.', 'Could not read the file. Paste the list instead.'));
    }
  }

  async function addList() {
    if (!parsed.rows.length) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await enroll(schoolId, parsed.rows as Array<Record<string, unknown>>);
      addCreated(result.created);
      setMade((current) => [...current, ...result.created]);
      setText(''); setFileName('');
      await reload();
      // Parents made from the list are counted apart from the pupils.
      const parents = result.created.filter((item) => item.role === 'parent').length;
      const pupils = result.created.length - parents;
      setMessage(t(language, `Qo‘shildi: ${pupils} o‘quvchi${parents ? `, ${parents} ota-ona` : ''}.`, `Добавлено: учеников ${pupils}${parents ? `, родителей ${parents}` : ''}.`, `Added: ${pupils} pupils${parents ? `, ${parents} parents` : ''}.`)
        + (result.skipped.length ? ' ' + t(language, `Allaqachon bor: ${result.skipped.length}.`, `Уже были: ${result.skipped.length}.`, `Already there: ${result.skipped.length}.`) : ''));
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }

  async function move() {
    if (!picked.length) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await customFetch<{ moved: number }>(`/api/schools/${schoolId}/class-setup/classes/${row.id}/pupils`, { method: 'POST', ...json({ userIds: picked }) });
      setPicked([]);
      await reload();
      setMessage(t(language, `${row.name} sinfiga o‘tkazildi: ${result.moved}.`, `Переведено в ${row.name}: ${result.moved}.`, `Moved to ${row.name}: ${result.moved}.`));
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }

  const pool = (showOthers ? [...withoutClass, ...others] : withoutClass).filter((pupil) => !query.trim() || pupil.name.toLowerCase().includes(query.trim().toLowerCase()));
  const toggle = (id: string) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <div className="cw-step">
      <h3>{t(language, `${row.name} o‘quvchilari`, `Ученики ${row.name}`, `Pupils of ${row.name}`)} <span className="tag green">{row.pupils}</span></h3>
      <Hint>{t(language, 'Yangi o‘quvchilarni ro‘yxat bilan qo‘shing yoki maktabda borlarini shu sinfga o‘tkazing. Baholar va davomat saqlanadi.', 'Добавьте новых учеников списком или переведите в этот класс тех, кто уже есть в школе. Оценки и давомат сохраняются.', 'Add new pupils as a list or move pupils already in the school. Marks and attendance stay.')}</Hint>
      <div className="cw-segment" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>{t(language, 'Yangi o‘quvchilar', 'Новые ученики', 'New pupils')}</button>
        <button type="button" role="tab" aria-selected={mode === 'school'} className={mode === 'school' ? 'on' : ''} onClick={() => setMode('school')}>{t(language, 'Maktabda borlar', 'Уже в школе', 'Already in school')}{withoutClass.length > 0 && <span className="cw-count">{withoutClass.length}</span>}</button>
      </div>
      {mode === 'new' ? (
        <div className="cw-form">
          <label className="btn cw-file">
            <FileImage size={15} /> {t(language, 'Fayldan (Excel, Word)', 'Из файла (Excel, Word)', 'From a file (Excel, Word)')}
            <input type="file" accept=".xlsx,.docx,.csv,.txt,.tsv" hidden onChange={(event) => { void loadFile(event.target.files?.[0]); event.target.value = ''; }} />
          </label>
          {fileName && <span className="tag">{fileName}</span>}
          <label className="cw-field">
            <span className="cw-label">{t(language, 'Har bir o‘quvchi — yangi qatorda. Vergul bilan: ota-ona telefoni va F.I.Sh.', 'Каждый ученик — с новой строки. Через запятую: телефон и ФИО родителя.', 'One pupil per line. After a comma: parent phone and name.')}</span>
            <textarea className="import-area" rows={6} value={text} onChange={(event) => { setText(event.target.value); setFileName(''); }} spellCheck={false}
              placeholder={t(language, 'Karimov Aziz Rustamovich, +998 90 123 45 67, Karimov Rustam\nAliyeva Madina Shuhratovna\n…', 'Каримов Азиз Рустамович, +998 90 123 45 67, Каримов Рустам\nАлиева Мадина Шухратовна\n…', 'Karimov Aziz Rustamovich, +998 90 123 45 67, Karimov Rustam\nAliyeva Madina Shuhratovna\n…')} />
          </label>
          {text.trim() && (
            <div className="import-summary">
              <span className="tag green">{t(language, 'O‘quvchilar', 'Учеников', 'Pupils')}: <b>{parsed.pupils}</b></span>
              {parsed.parents > 0 && <span className="tag">{t(language, 'Ota-onalar', 'Родителей', 'Parents')}: <b>{parsed.parents}</b></span>}
              {parsed.errors.length > 0 && <span className="tag gold">{t(language, 'Tushunilmagan qatorlar', 'Непонятные строки', 'Unreadable rows')}: {parsed.errors.slice(0, 8).join(', ')}</span>}
            </div>
          )}
          <button type="button" className="btn primary cw-wide" disabled={busy || !parsed.pupils} onClick={() => void addList()}><UserPlus size={15} /> {t(language, `${row.name} ga qo‘shish: ${parsed.pupils}`, `Добавить в ${row.name}: ${parsed.pupils}`, `Add to ${row.name}: ${parsed.pupils}`)}</button>
        </div>
      ) : (
        <div className="cw-form">
          {data.pupils.length > 8 && <label className="cw-search"><Search size={15} /><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t(language, 'O‘quvchini qidirish', 'Найти ученика', 'Find a pupil')} /></label>}
          {pool.length === 0 ? (
            <p className="muted">{withoutClass.length === 0 ? t(language, 'Sinfsiz o‘quvchi yo‘q.', 'Учеников без класса нет.', 'No pupils without a class.') : t(language, 'Topilmadi.', 'Не найдено.', 'Nothing found.')}</p>
          ) : (
            <>
              <button type="button" className="btn small cw-all" onClick={() => setPicked(picked.length === pool.length ? [] : pool.map((pupil) => pupil.id))}>{picked.length === pool.length ? t(language, 'Hammasini olib tashlash', 'Снять все', 'Clear all') : t(language, 'Hammasini tanlash', 'Выбрать всех', 'Select all')}</button>
              <div className="cw-choices">
                {pool.map((pupil) => (
                  <button type="button" role="checkbox" aria-checked={picked.includes(pupil.id)} key={pupil.id} className={`cw-choice ${picked.includes(pupil.id) ? 'on' : ''}`} onClick={() => toggle(pupil.id)}>
                    <span className="cw-check">{picked.includes(pupil.id) && <Check size={13} />}</span>
                    <span className="cw-choice-text"><b>{pupil.name}</b>{pupil.classId && <small>{t(language, 'Hozir', 'Сейчас', 'Now')}: {classNameOf(pupil.classId)}</small>}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {others.length > 0 && <label className="add-check"><input type="checkbox" checked={showOthers} onChange={(event) => setShowOthers(event.target.checked)} /> {t(language, 'Boshqa sinflardagilarni ham ko‘rsatish', 'Показать учеников других классов', 'Show pupils of other classes')}</label>}
          <button type="button" className="btn primary cw-wide" disabled={busy || !picked.length} onClick={() => void move()}><ArrowRight size={15} /> {t(language, `${row.name} ga o‘tkazish: ${picked.length}`, `Перевести в ${row.name}: ${picked.length}`, `Move to ${row.name}: ${picked.length}`)}</button>
        </div>
      )}
      {message && <div className="notice success">{message}</div>}
      {error && <div className="notice" role="alert">{error}</div>}
      {made.length > 0 && <CreatedBlock created={made} language={language} />}
      <StepNav language={language} onBack={onBack} onNext={onNext} nextLabel={row.pupils ? t(language, 'Keyingisi', 'Дальше', 'Next') : t(language, 'Keyinroq', 'Позже', 'Later')} />
    </div>
  );
}

/* Step 4 — a teacher for each subject; teachers missing from the school are added right here. */
function StepSubjects({ schoolId, language, row, teachers, reload, addCreated, onBack, onNext }: { schoolId: string; language: Language; row: ClassRow; teachers: Teacher[]; reload: () => Promise<Setup | null>; addCreated: (people: Created[]) => void; onBack: () => void; onNext: () => void }) {
  const [adding, setAdding] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string>('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const teacherOf = new Map(row.subjects.map((item) => [item.subject, item.teacherId]));
  const known = TEACHER_SUBJECTS.map((item) => item[1]);
  // Subjects already given in this class that are not in the usual list stay visible too.
  const extra = row.subjects.map((item) => item.subject).filter((subject) => !known.includes(subject));
  const taught = new Set(teachers.flatMap((teacher) => teacher.subjects));
  const subjects = [...known, ...extra].filter((subject) => showAll || teacherOf.has(subject) || taught.has(subject));
  const hidden = known.length + extra.length - subjects.length;

  async function assign(subject: string, teacherId: string) {
    setBusy(subject); setError('');
    try {
      await customFetch(`/api/schools/${schoolId}/class-setup/classes/${row.id}/subjects`, { method: 'PUT', ...json({ subject, teacherId: teacherId || null }) });
      await reload();
      setSavedAt(subject);
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy('');
    }
  }

  const optionsFor = (subject: string) => {
    const fit = teachers.filter((teacher) => teacher.subjects.includes(subject));
    const rest = teachers.filter((teacher) => !teacher.subjects.includes(subject));
    return [
      { value: '', label: t(language, '— tanlanmagan —', '— не назначен —', '— not chosen —') },
      ...(fit.length && rest.length ? [{ value: '__fit', label: t(language, 'Shu fan o‘qituvchilari', 'Ведут этот предмет', 'Teach this subject'), group: true }] : []),
      ...fit.map((teacher) => ({ value: teacher.id, label: teacher.name })),
      ...(fit.length && rest.length ? [{ value: '__rest', label: t(language, 'Boshqa o‘qituvchilar', 'Другие учителя', 'Other teachers'), group: true }] : []),
      ...rest.map((teacher) => ({ value: teacher.id, label: teacher.name })),
    ];
  };

  return (
    <div className="cw-step">
      <h3>{t(language, `${row.name}: fan o‘qituvchilari`, `${row.name}: учителя по предметам`, `${row.name}: subject teachers`)}</h3>
      <Hint>{t(language, 'Avval kerakli o‘qituvchilar maktabda borligini tekshiring (yo‘q bo‘lsa — «Yangi o‘qituvchi»). Keyin har bir fanga o‘qituvchini tanlang — darhol saqlanadi.', 'Сначала проверьте, что нужные учителя есть в школе (нет — «Новый учитель»). Потом выберите учителя для каждого предмета — сохраняется сразу.', 'First make sure the teachers are in the school (if not, «New teacher»). Then choose a teacher for each subject; it saves at once.')}</Hint>
      {adding !== null ? (
        <NewTeacher schoolId={schoolId} language={language} fixedSubject={adding || undefined} onCancel={() => setAdding(null)} onCreated={async (teacher) => {
          addCreated([teacher]);
          const subject = adding;
          setAdding(null);
          if (subject && teacher.userId) await assign(subject, teacher.userId); else await reload();
        }} />
      ) : (
        <>
          <button type="button" className="btn cw-add" onClick={() => setAdding('')}><Plus size={15} /> {t(language, 'Yangi o‘qituvchi', 'Новый учитель', 'New teacher')}</button>
          <div className="cw-subjects">
            {subjects.map((subject) => (
              <div key={subject} className={`cw-subject ${teacherOf.has(subject) ? 'set' : ''}`}>
                <span className="cw-subject-name">{teacherOf.has(subject) ? <Check size={14} /> : <BookOpen size={14} />} {subjectLabel(subject, language)}</span>
                <div className="cw-subject-pick">
                  <Select className="input" value={teacherOf.get(subject) ?? ''} disabled={busy === subject || teachers.length === 0} options={optionsFor(subject)} aria-label={subjectLabel(subject, language)}
                    onChange={(_event, value) => { if (!value.startsWith('__')) void assign(subject, value); }} />
                  <button type="button" className="btn small" title={t(language, 'Bu fanga yangi o‘qituvchi', 'Новый учитель для этого предмета', 'New teacher for this subject')} aria-label={t(language, 'Yangi o‘qituvchi', 'Новый учитель', 'New teacher')} onClick={() => setAdding(subject)}><UserPlus size={14} /></button>
                </div>
                {savedAt === subject && busy !== subject && <small className="cw-saved"><Check size={12} /> {t(language, 'Saqlandi', 'Сохранено', 'Saved')}</small>}
              </div>
            ))}
          </div>
          {hidden > 0 && <button type="button" className="btn small cw-all" onClick={() => setShowAll(true)}><Plus size={13} /> {t(language, `Boshqa fanlar (${hidden})`, `Другие предметы (${hidden})`, `Other subjects (${hidden})`)}</button>}
        </>
      )}
      {error && <div className="notice" role="alert">{error}</div>}
      {adding === null && <StepNav language={language} onBack={onBack} onNext={onNext} nextLabel={t(language, 'Yakunlash', 'Завершить', 'Finish')} />}
    </div>
  );
}

/* Step 6 — what is ready, what to do next. */
function StepDone({ language, row, teachers, created, onAnother, onClose, onStep }: { language: Language; row: ClassRow; teachers: Teacher[]; created: Created[]; onAnother: () => void; onClose: () => void; onStep: (step: StepNo) => void }) {
  const homeroom = teachers.find((teacher) => teacher.id === row.homeroomTeacherId)?.name;
  const items: Array<[boolean, string, StepNo]> = [
    [Boolean(row.teachLanguage), `${t(language, 'Sinf', 'Класс', 'Class')} ${row.name} · ${row.teachLanguage === 'uz' ? t(language, 'o‘zbek tilida', 'узбекский', 'Uzbek') : row.teachLanguage === 'ru' ? t(language, 'rus tilida', 'русский', 'Russian') : t(language, 'til tanlanmagan', 'язык не выбран', 'no language')}`, 1],
    [row.pupils > 0, t(language, `O‘quvchilar: ${row.pupils}`, `Учеников: ${row.pupils}`, `Pupils: ${row.pupils}`), 2],
    [Boolean(homeroom), homeroom ? `${t(language, 'Sinf rahbari', 'Кл. руководитель', 'Class teacher')}: ${homeroom}` : t(language, 'Sinf rahbari tanlanmagan', 'Кл. руководитель не выбран', 'No class teacher'), 3],
    [row.subjects.length > 0, t(language, `Fanlar: ${row.subjects.length}`, `Предметов с учителем: ${row.subjects.length}`, `Subjects with a teacher: ${row.subjects.length}`), 4],
  ];
  return (
    <div className="cw-step">
      <h3>{items.every(([ok]) => ok) ? t(language, `${row.name} tayyor`, `Класс ${row.name} готов`, `${row.name} is ready`) : t(language, `${row.name}: deyarli tayyor`, `Класс ${row.name}: почти готов`, `${row.name}: almost ready`)}</h3>
      <ul className="cw-summary">
        {items.map(([ok, text, at]) => (
          <li key={at} className={ok ? 'ok' : ''}>
            <span className="cw-dot">{ok ? <Check size={13} /> : at}</span>
            <span>{text}</span>
            {!ok && <button type="button" className="btn small" onClick={() => onStep(at)}>{t(language, 'To‘ldirish', 'Заполнить', 'Fill in')}</button>}
          </li>
        ))}
      </ul>
      {created.length > 0 ? <CreatedBlock created={created} language={language} /> : <Hint>{t(language, 'Yangi loginlar yo‘q. Parolni unutganlarga — «Odamlar» bo‘limida «Yangi parol».', 'Новых логинов нет. Тем, кто забыл пароль, — «Люди» → «Новый пароль».', 'No new logins. Forgot a password? «People» → «New password».')}</Hint>}
      <div className="cw-finish">
        <button type="button" className="btn" onClick={() => onStep(5)}><BookOpen size={15} /> {t(language, 'Darsliklar va reja', 'Учебники и план', 'Textbooks and plan')}</button>
        <a className="btn primary" href="/schedule"><CalendarDays size={15} /> {t(language, 'Dars jadvalini to‘ldirish', 'Заполнить расписание', 'Fill in the timetable')}</a>
        <button type="button" className="btn" onClick={onAnother}><Plus size={15} /> {t(language, 'Yana sinf yaratish', 'Создать ещё класс', 'Create another class')}</button>
        <button type="button" className="btn" onClick={onClose}>{t(language, 'Barcha sinflar', 'Все классы', 'All classes')}</button>
      </div>
    </div>
  );
}
