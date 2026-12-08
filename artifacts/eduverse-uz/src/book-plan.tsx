import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { CalendarRange, CheckCircle2, ChevronDown, ChevronRight, Loader2, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import type { Language } from './school-data';
import { Select } from './ui/select';
import { friendlyError } from './errors';
import { LoadingBlock } from './ui/loading';
import { loadSchoolCourse, type BookPlan, type PlanTopic } from './school-course';

const CourseScene3D = lazy(() => import('./course').then((m) => ({ default: m.CourseScene3D })));

/*
 * «Prepare lessons» for a school's own PDF book. The platform reads the book and makes the plan:
 * topics by quarters (like the calendar plan in e-maktab), and for each topic the essence,
 * questions with answers, a test, homework and a fitting 3D scene. Teachers then teach from it
 * the same way as from the EDUVERSE books.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function usePlans(schoolId: string | undefined) {
  const [plans, setPlans] = useState<BookPlan[]>([]);
  const [canBuild, setCanBuild] = useState(false);
  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const data = await customFetch<{ plans: BookPlan[]; canBuild: boolean }>(`/api/schools/${schoolId}/book-plans`, { method: 'GET' });
      setPlans(data.plans); setCanBuild(data.canBuild);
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
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [perWeek, setPerWeek] = useState(String(plan?.lessonsPerWeek ?? 2));
  const [asking, setAsking] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const readyCount = plan?.topics.filter((topic) => topic.ready).length ?? 0;

  async function run(start: boolean) {
    setBusy(true); setError(''); setAsking(false);
    try {
      if (start) {
        setProgress(t(language, 'Boshlanmoqda…', 'Начинаем…', 'Starting…'));
        await customFetch(`/api/schools/${schoolId}/books/${bookId}/plan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lessonsPerWeek: Number(perWeek) }) });
      }
      let status: string = start ? 'outline' : plan?.status ?? 'outline';
      let fails = 0;
      while (status !== 'ready' && alive.current) {
        if (status === 'outline' || status === 'failed') setProgress(t(language, 'Kitob mundarijasi o‘qilmoqda… (1–2 daqiqa)', 'Читаем оглавление книги… (1–2 минуты)', 'Reading the contents… (1–2 minutes)'));
        try {
          const step = await customFetch<{ status: string; done: number; total: number }>(`/api/schools/${schoolId}/books/${bookId}/plan/step`, { method: 'POST' });
          status = step.status; fails = 0;
          setProgress(t(language, `Mavzular tayyorlanmoqda: ${step.done} / ${step.total}`, `Готовим темы: ${step.done} из ${step.total}`, `Preparing topics: ${step.done} of ${step.total}`));
          if (step.done > 0 && step.done % 8 < 4) void loadSchoolCourse(schoolId, true);
        } catch (stepError) {
          fails += 1;
          if (fails >= 3) throw stepError;
          await wait(8000);
        }
      }
      await loadSchoolCourse(schoolId, true);
    } catch (runError) {
      if (alive.current) setError(friendlyError(runError, language));
    } finally {
      if (alive.current) { setBusy(false); setProgress(''); }
      onChanged();
    }
  }

  if (!plan && !manage) return null;
  if (busy) return <div className="book-plan-progress" role="status"><Loader2 size={15} className="spin" /> {progress || t(language, 'Tayyorlanmoqda…', 'Готовим…', 'Preparing…')}</div>;
  return (
    <div className="book-plan-actions">
      {plan && plan.topics.length > 0 && (
        <button type="button" className="btn small primary" onClick={onOpen}><CalendarRange size={14} /> {t(language, `Mavzular · ${plan.topics.length}`, `Темы по четвертям · ${plan.topics.length}`, `Topics by term · ${plan.topics.length}`)}</button>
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
          <Select className="input" value={perWeek} onChange={(event) => setPerWeek(event.target.value)} style={{ maxWidth: 90 }}>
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
      await customFetch(`/api/schools/${schoolId}/books/${plan.bookId}/plan`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lessonsPerWeek: value }) });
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
            <Select className="input" value={String(plan.lessonsPerWeek)} disabled={busy} onChange={(event) => void changePace(Number(event.target.value))} aria-label={t(language, 'Haftasiga darslar', 'Уроков в неделю', 'Lessons a week')} style={{ maxWidth: 150 }}>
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
              {open === topic.key && <TopicDetails topic={topic} manage={manage} language={language} />}
            </li>
          ))}
        </ol>}
    </section>
  );
}

function TopicDetails({ topic, manage, language }: { topic: PlanTopic; manage: boolean; language: Language }) {
  const [show3d, setShow3d] = useState(false);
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
    </div>
  );
}
