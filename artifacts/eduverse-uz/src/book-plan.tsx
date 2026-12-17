import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { CalendarRange, CheckCircle2, ChevronDown, ChevronRight, Loader2, Pencil, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import type { Language } from './school-data';
import { Select } from './ui/select';
import { friendlyError } from './errors';
import { LoadingBlock } from './ui/loading';
import { loadSchoolCourse, subjectKey, type BookPlan, type PlanTopic } from './school-course';
import { subjectLabel } from './ui/config';
import { COURSE, subjectTitleOf } from './course-data';
import { runPlans, startBookPlan, usePlanRunner } from './plan-runner';

const CourseScene3D = lazy(() => import('./course').then((m) => ({ default: m.CourseScene3D })));

/*
 * «Prepare lessons» for a school's own PDF book. The platform reads the book and makes the plan:
 * topics by quarters (like the calendar plan in e-maktab), and for each topic the essence,
 * questions with answers, a test, homework and a fitting 3D scene. Teachers then teach from it
 * the same way as from the EDUVERSE books.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

/** 3D scenes the director may pick for a topic (codes like "cell:plant"), sent with the plans. */
let sceneCodes: string[] = [];
let sceneAbout: Record<string, string> = {};

/** A scene's name for the list: the EDUVERSE topic that shows it, else the short English note. */
function sceneLabel(code: string): string {
  for (const book of COURSE) {
    const topic = book.topics.find((item) => sceneCodeOf(item.scene as PlanTopic['scene']) === code);
    if (topic) return `${topic.title} (${subjectTitleOf(book)[1]})`;
  }
  return sceneAbout[code] ?? code;
}

/** "wrong-book:{…}" → what the reader saw on the cover of the PDF. */
export function wrongBookFacts(plan: BookPlan | undefined): { title: string; subject: string; grade: number | null } | null {
  if (!plan || plan.status !== 'failed' || !plan.error?.startsWith('wrong-book:')) return null;
  try { return JSON.parse(plan.error.slice('wrong-book:'.length)); } catch { return { title: '', subject: '', grade: null }; }
}

export function usePlans(schoolId: string | undefined) {
  const [plans, setPlans] = useState<BookPlan[]>([]);
  const [canBuild, setCanBuild] = useState(false);
  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const data = await customFetch<{ plans: BookPlan[]; canBuild: boolean; scenes?: Array<[string, string]> }>(`/api/schools/${schoolId}/book-plans`, { method: 'GET' });
      setPlans(data.plans); setCanBuild(data.canBuild);
      if (data.scenes?.length) { sceneCodes = data.scenes.map(([code]) => code); sceneAbout = Object.fromEntries(data.scenes); }
    } catch { setPlans([]); }
  }, [schoolId]);
  useEffect(() => { void load(); }, [load]);
  return { plans, canBuild, reload: load };
}

/** The button on a book card and, while working, the progress line. */
export function PlanButton({ schoolId, bookId, plan, canBuild, manage, language, onOpen, onChanged }: {
  schoolId: string; bookId: string; plan: BookPlan | undefined; canBuild: boolean; manage: boolean; language: Language;
  onOpen: () => void; onChanged: () => void;
}) {
  const [error, setError] = useState('');
  const [perWeek, setPerWeek] = useState(plan ? String(plan.lessonsPerWeek) : '');
  const [asking, setAsking] = useState(false);
  const [starting, setStarting] = useState(false);
  const runner = usePlanRunner();
  const mine = runner?.bookId === bookId ? runner : null;
  const wasMine = useRef(false);
  // The runner finished this book: show the new topics.
  useEffect(() => { if (wasMine.current && !mine) onChanged(); wasMine.current = Boolean(mine); }, [mine]); // eslint-disable-line react-hooks/exhaustive-deps
  const readyCount = plan?.topics.filter((topic) => topic.ready).length ?? 0;
  const busy = starting || Boolean(mine);
  const progress = mine
    ? (mine.status === 'outline' || mine.status === 'failed' || mine.total === 0
      ? t(language, 'Kitob mundarijasi o‘qilmoqda… (1–2 daqiqa)', 'Читаем оглавление книги… (1–2 минуты)', 'Reading the contents… (1–2 minutes)')
      : t(language, `Mavzular tayyorlanmoqda: ${mine.done} / ${mine.total}`, `Готовим темы: ${mine.done} из ${mine.total}`, `Preparing topics: ${mine.done} of ${mine.total}`))
    : t(language, 'Boshlanmoqda…', 'Начинаем…', 'Starting…');

  async function run(start: boolean) {
    setError(''); setAsking(false); setStarting(true);
    try {
      if (start) await startBookPlan(schoolId, bookId, perWeek ? Number(perWeek) : undefined);
      else void runPlans(schoolId, true);
      onChanged();
    } catch (runError) {
      setError(friendlyError(runError, language));
    } finally {
      setStarting(false);
    }
  }

  if (!plan && !manage) return null;
  const facts = wrongBookFacts(plan);
  const wrong = facts ? { ...facts, subject: facts.subject ? subjectLabel(subjectKey(facts.subject), language) : '' } : null;
  if (busy) return <div className="book-plan-progress" role="status"><Loader2 size={15} className="spin" /> {progress || t(language, 'Tayyorlanmoqda…', 'Готовим…', 'Preparing…')}</div>;
  return (
    <div className="book-plan-actions">
      {plan && plan.topics.length > 0 && (
        <button type="button" className="btn small primary" onClick={onOpen}><CalendarRange size={14} /> {t(language, `Mavzular · ${plan.topics.length}`, `Темы по четвертям · ${plan.topics.length}`, `Topics by term · ${plan.topics.length}`)}</button>
      )}
      {manage && wrong && (
        <div className="notice" role="alert">
          {t(language,
            `Bu PDF boshqa kitobga o‘xshaydi${wrong.title ? `: «${wrong.title}»` : ''}${wrong.subject ? `, ${wrong.subject}` : ''}${wrong.grade ? `, ${wrong.grade}-sinf` : ''}. To‘g‘ri PDF yuklang yoki kitobning fani va sinfini to‘g‘rilab «Davom ettirish»ni bosing.`,
            `Этот PDF похож на другую книгу${wrong.title ? `: «${wrong.title}»` : ''}${wrong.subject ? `, ${wrong.subject}` : ''}${wrong.grade ? `, ${wrong.grade} класс` : ''}. Загрузите нужный PDF или исправьте предмет и класс книги и нажмите «Продолжить».`,
            `This PDF looks like another book${wrong.title ? `: “${wrong.title}”` : ''}${wrong.subject ? `, ${wrong.subject}` : ''}${wrong.grade ? `, grade ${wrong.grade}` : ''}. Upload the right PDF, or correct the book's subject and grade and press «Continue».`)}
        </div>
      )}
      {manage && plan && plan.status !== 'ready' && plan.error === 'daily-limit' && (
        <small className="muted" role="status">
          {t(language,
            'Bugun kitob o‘qish chegarasi tugadi. Tayyorlash ertaga o‘zi davom etadi.',
            'На сегодня лимит чтения книг закончился. Подготовка продолжится сама завтра.',
            'Today’s book reading limit is used up. Preparing goes on by itself tomorrow.')}
        </small>
      )}
      {manage && plan && plan.status !== 'ready' && (
        <button type="button" className="btn small" disabled={!canBuild} onClick={() => void run(false)}><Sparkles size={14} /> {t(language, `Davom ettirish (${readyCount}/${plan.topics.length || '…'})`, `Продолжить (${readyCount} из ${plan.topics.length || '…'})`, `Continue (${readyCount}/${plan.topics.length || '…'})`)}</button>
      )}
      {manage && !plan && !asking && (
        <button type="button" className="btn small primary" disabled={!canBuild} onClick={() => setAsking(true)}><Sparkles size={14} /> {t(language, 'Darslarni tayyorlash', 'Подготовить уроки', 'Prepare lessons')}</button>
      )}
      {manage && asking && (
        <div className="book-plan-ask">
          <span>{t(language, 'Haftasiga necha dars?', 'Сколько уроков в неделю?', 'Lessons a week?')}</span>
          <Select className="input" value={perWeek} onChange={(event) => setPerWeek(event.target.value)} style={{ maxWidth: 170 }}>
            <option value="">{t(language, 'Jadval bo‘yicha', 'По расписанию', 'From the timetable')}</option>
            {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
          <button type="button" className="btn small primary" onClick={() => void run(true)}><Sparkles size={14} /> {t(language, 'Boshlash', 'Начать', 'Start')}</button>
          <button type="button" className="btn small" onClick={() => setAsking(false)}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
        </div>
      )}
      {manage && !canBuild && !plan && <small className="muted">{t(language, 'Kitobdan dars tayyorlash hali yoqilmagan.', 'Подготовка уроков по книге пока не включена.', 'Preparing lessons from a book is not switched on yet.')}</small>}
      {error && <small className="notice" role="alert">{error}</small>}
    </div>
  );
}

const QUARTERS = [1, 2, 3, 4];

/** The plan of one book: quarters → topics; a topic opens with its essence, 3D, questions and homework. */
export function PlanView({ schoolId, plan, manage, language, onClose, onChanged }: { schoolId: string; plan: BookPlan; manage: boolean; language: Language; onClose: () => void; onChanged: () => void }) {
  const [quarter, setQuarter] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const topics = plan.topics.filter((topic) => topic.quarter === quarter);
  async function changePace(value: number) {
    setBusy(true); setError('');
    try {
      await customFetch(`/api/schools/${schoolId}/books/${plan.bookId}/plan`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value === 0 ? { auto: true } : { lessonsPerWeek: value }) });
      await loadSchoolCourse(schoolId, true);
      onChanged();
    } catch (requestError) { setError(friendlyError(requestError, language)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(t(language, 'Tayyorlangan mavzular o‘chirilsinmi? Kitobning o‘zi qoladi.', 'Удалить подготовленные темы? Сама книга останется.', 'Delete the prepared topics? The book itself stays.'))) return;
    setBusy(true);
    await customFetch(`/api/schools/${schoolId}/books/${plan.bookId}/plan`, { method: 'DELETE' }).catch(() => {});
    await loadSchoolCourse(schoolId, true);
    setBusy(false);
    onChanged(); onClose();
  }
  return (
    <section className="panel book-plan">
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div className="eyebrow">{t(language, 'Kalendar-mavzu reja', 'Календарно-тематический план', 'Calendar plan')}</div>
          <h3 style={{ margin: 0 }}>{plan.title}</h3>
          <small className="muted">{t(language, `${plan.topics.length} mavzu · haftasiga ${plan.lessonsPerWeek} dars`, `${plan.topics.length} тем · ${plan.lessonsPerWeek} урока в неделю`, `${plan.topics.length} topics · ${plan.lessonsPerWeek} lessons a week`)}</small>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {manage && (
            <Select className="input" value={plan.paceAuto !== false ? '0' : String(plan.lessonsPerWeek)} disabled={busy} onChange={(event) => void changePace(Number(event.target.value))} aria-label={t(language, 'Haftasiga darslar', 'Уроков в неделю', 'Lessons a week')} style={{ maxWidth: 190 }}>
              <option value="0">{t(language, `Jadval bo‘yicha (${plan.lessonsPerWeek})`, `По расписанию (${plan.lessonsPerWeek})`, `From the timetable (${plan.lessonsPerWeek})`)}</option>
              {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{t(language, `haftasiga ${n}`, `${n} в неделю`, `${n} a week`)}</option>)}
            </Select>
          )}
          {manage && <button type="button" className="btn small" disabled={busy} onClick={() => void remove()} aria-label={t(language, 'O‘chirish', 'Удалить', 'Delete')}><Trash2 size={14} /></button>}
          <button type="button" className="btn small" onClick={onClose}>{t(language, 'Yopish', 'Закрыть', 'Close')}</button>
        </div>
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="book-plan-quarters" role="tablist">
        {QUARTERS.map((q) => (
          <button key={q} type="button" role="tab" aria-selected={q === quarter} className={`btn small ${q === quarter ? 'primary' : ''}`} onClick={() => { setQuarter(q); setOpen(null); }}>
            {t(language, `${q}-chorak`, `${q} четверть`, `Term ${q}`)} <span className="tag">{plan.topics.filter((topic) => topic.quarter === q).length}</span>
          </button>
        ))}
      </div>
      {topics.length === 0
        ? <p className="muted">{t(language, 'Bu chorakka mavzu tushmadi.', 'На эту четверть тем нет.', 'No topics in this term.')}</p>
        : <ol className="book-plan-list">
          {topics.map((topic) => (
            <li key={topic.key} className={open === topic.key ? 'open' : ''}>
              <button type="button" className="book-plan-row" onClick={() => setOpen(open === topic.key ? null : topic.key)} aria-expanded={open === topic.key}>
                <span className="book-plan-week">{t(language, `${topic.week}-hafta`, `${topic.week} нед.`, `Wk ${topic.week}`)}</span>
                <span className="book-plan-title"><b>§{topic.code} {topic.title}</b><small className="muted">{[topic.chapter, topic.page ? t(language, `${topic.page}-bet`, `стр. ${topic.page}`, `p. ${topic.page}`) : '', topic.hours > 1 ? t(language, `${topic.hours} soat`, `${topic.hours} ч.`, `${topic.hours} h`) : ''].filter(Boolean).join(' · ')}</small></span>
                {topic.ready ? <CheckCircle2 size={15} className="book-plan-ok" /> : <RotateCcw size={14} className="muted" />}
                {open === topic.key ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
              {open === topic.key && <TopicDetails topic={topic} manage={manage} language={language} schoolId={schoolId} bookId={plan.bookId} onSaved={async () => { await loadSchoolCourse(schoolId, true); onChanged(); }} />}
            </li>
          ))}
        </ol>}
    </section>
  );
}

function TopicDetails({ topic, manage, language, schoolId, bookId, onSaved }: { topic: PlanTopic; manage: boolean; language: Language; schoolId: string; bookId: string; onSaved: () => Promise<void> }) {
  const [show3d, setShow3d] = useState(false);
  const [editing, setEditing] = useState(false);
  if (editing) return <TopicEditor topic={topic} language={language} schoolId={schoolId} bookId={bookId} onClose={() => setEditing(false)} onSaved={async () => { await onSaved(); setEditing(false); }} />;
  if (!topic.ready && manage) return <div className="book-plan-detail"><p className="muted">{t(language, 'Bu mavzu hali tayyorlanmagan.', 'Эта тема ещё не подготовлена.', 'This topic is not prepared yet.')}</p><button type="button" className="btn small" onClick={() => setEditing(true)}><Pencil size={14} /> {t(language, 'O‘zim yozaman', 'Заполнить вручную', 'Fill in by hand')}</button></div>;
  if (!topic.ready) return <p className="muted book-plan-detail">{t(language, 'Bu mavzu hali tayyorlanmagan.', 'Эта тема ещё не подготовлена.', 'This topic is not prepared yet.')}</p>;
  return (
    <div className="book-plan-detail">
      {topic.essence && <p>{topic.essence}</p>}
      {topic.hook && <p><b>{t(language, 'Darsni boshlash uchun savol:', 'Вопрос для начала урока:', 'Opening question:')}</b> {topic.hook}</p>}
      {topic.scene
        ? <div>
          <button type="button" className={`btn small ${show3d ? '' : 'primary'}`} onClick={() => setShow3d((value) => !value)}>🧊 {show3d ? t(language, '3D ni yopish', 'Закрыть 3D', 'Close 3D') : t(language, '3D ni ochish', 'Открыть 3D', 'Open 3D')}</button>
          {topic.sceneHint && <small className="muted"> {topic.sceneHint}</small>}
          {show3d && <Suspense fallback={<LoadingBlock language={language} kind="3d" />}><CourseScene3D scene={topic.scene} language={language} /></Suspense>}
        </div>
        : <small className="muted">{t(language, '3D yo‘q — darslik rasmlari bilan ishlang.', 'Без 3D — работайте с рисунками учебника.', 'No 3D: use the textbook pictures.')}</small>}
      {manage && topic.tasks.length > 0 && (
        <details><summary>{t(language, `Savollar · ${topic.tasks.length}`, `Вопросы · ${topic.tasks.length}`, `Questions · ${topic.tasks.length}`)}</summary>
          <ol>{topic.tasks.map((task, index) => <li key={index}>{task.q} <small className="muted">— {task.a}</small></li>)}</ol>
        </details>
      )}
      {manage && topic.test.length > 0 && (
        <details><summary>{t(language, `Test · ${topic.test.length}`, `Тест · ${topic.test.length}`, `Test · ${topic.test.length}`)}</summary>
          <ol>{topic.test.map((item, index) => <li key={index}>{item.q}<ul>{item.choices.map((choice, i) => <li key={i} className={i === item.correct ? 'book-plan-right' : ''}>{choice}{i === item.correct ? ' ✓' : ''}</li>)}</ul></li>)}</ol>
        </details>
      )}
      {topic.homework && <p><b>{t(language, 'Uy vazifasi:', 'Домашнее задание:', 'Homework:')}</b> {topic.homework}</p>}
      {manage && <div><button type="button" className="btn small" onClick={() => setEditing(true)}><Pencil size={14} /> {t(language, 'Tahrirlash', 'Изменить', 'Edit')}</button></div>}
    </div>
  );
}

type TestRow = { q: string; choices: string[]; correct: number };

/** The director corrects a prepared topic: title, main idea, homework, test and the 3D scene. */
function TopicEditor({ topic, language, schoolId, bookId, onClose, onSaved }: { topic: PlanTopic; language: Language; schoolId: string; bookId: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [title, setTitle] = useState(topic.title);
  const [essence, setEssence] = useState(topic.essence);
  const [homework, setHomework] = useState(topic.homework);
  const [scene, setScene] = useState(sceneCodeOf(topic.scene));
  const [test, setTest] = useState<TestRow[]>(topic.test.map((item) => ({ q: item.q, choices: [...item.choices, '', '', '', ''].slice(0, 4), correct: item.correct })));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const codes = sceneCodes.includes(scene) || !scene ? sceneCodes : [scene, ...sceneCodes];
  const setRow = (index: number, change: Partial<TestRow>) => setTest((rows) => rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  async function save() {
    setSaving(true); setError('');
    try {
      const rows = test.filter((row) => row.q.trim()).map((row) => {
        // Empty options are dropped; the right one keeps its mark.
        const kept = row.choices.map((choice, i) => ({ choice: choice.trim(), i })).filter((item) => item.choice);
        return { q: row.q.trim(), choices: kept.map((item) => item.choice), correct: kept.findIndex((item) => item.i === row.correct) };
      });
      await customFetch(`/api/schools/${schoolId}/books/${bookId}/plan/topics/${topic.n}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, essence, homework, scene, test: rows }) });
      await onSaved();
    } catch (saveError) { setError(friendlyError(saveError, language)); } finally { setSaving(false); }
  }
  return (
    <div className="book-plan-detail book-plan-edit">
      <label className="field"><span>{t(language, 'Mavzu nomi', 'Название темы', 'Topic title')}</span><input className="input" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="field"><span>{t(language, 'Asosiy fikr', 'Главное в теме', 'Main idea')}</span><textarea className="input" rows={4} value={essence} onChange={(event) => setEssence(event.target.value)} /></label>
      <label className="field"><span>{t(language, 'Uy vazifasi', 'Домашнее задание', 'Homework')}</span><textarea className="input" rows={2} value={homework} onChange={(event) => setHomework(event.target.value)} /></label>
      <label className="field"><span>3D</span>
        <Select className="input" value={scene} onChange={(event) => setScene(event.target.value)}>
          <option value="">{t(language, '3D yo‘q', 'Без 3D', 'No 3D')}</option>
          {codes.map((code) => <option key={code} value={code}>{sceneLabel(code)}</option>)}
        </Select>
      </label>
      <div className="field"><span>{t(language, 'Test (to‘g‘ri javobni belgilang)', 'Тест (отметьте правильный ответ)', 'Test (mark the right answer)')}</span>
        {test.map((row, index) => (
          <fieldset key={index} className="book-plan-q">
            <div className="row" style={{ gap: 6 }}>
              <input className="input" value={row.q} placeholder={t(language, 'Savol', 'Вопрос', 'Question')} onChange={(event) => setRow(index, { q: event.target.value })} />
              <button type="button" className="btn small" aria-label={t(language, 'O‘chirish', 'Удалить', 'Delete')} onClick={() => setTest((rows) => rows.filter((_, i) => i !== index))}><X size={14} /></button>
            </div>
            {row.choices.map((choice, i) => (
              <label key={i} className="row" style={{ gap: 6 }}>
                <input type="radio" name={`right-${topic.key}-${index}`} checked={row.correct === i} onChange={() => setRow(index, { correct: i })} />
                <input className="input" value={choice} placeholder={`${String.fromCharCode(65 + i)}`} onChange={(event) => setRow(index, { choices: row.choices.map((item, j) => (j === i ? event.target.value : item)) })} />
              </label>
            ))}
          </fieldset>
        ))}
        {test.length < 8 && <button type="button" className="btn small" onClick={() => setTest((rows) => [...rows, { q: '', choices: ['', '', '', ''], correct: 0 }])}><Plus size={14} /> {t(language, 'Savol qo‘shish', 'Добавить вопрос', 'Add a question')}</button>}
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="btn small primary" disabled={saving} onClick={() => void save()}>{saving ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />} {t(language, 'Saqlash', 'Сохранить', 'Save')}</button>
        <button type="button" className="btn small" disabled={saving} onClick={onClose}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
      </div>
    </div>
  );
}

/** A scene object back to its code ("cell:plant"). */
function sceneCodeOf(scene: PlanTopic['scene']): string {
  if (!scene) return '';
  switch (scene.kind) {
    case 'own': return scene.mode ? `${scene.scene}:${scene.mode}` : scene.scene;
    case 'molecule': return `molecule:${scene.id}`;
    case 'reaction': return `reaction:${scene.a}+${scene.b}`;
    case 'solid': return `solid:${scene.solid}`;
    case 'none': return '';
    default: return scene.kind;
  }
}
