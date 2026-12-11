import { lazy, Suspense, useEffect, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { BookOpen, CalendarDays, Check, Plus, Sparkles } from 'lucide-react';
import type { Language } from './school-data';
import { subjectLabel } from './ui/config';
import { LoadingBlock } from './ui/loading';
import { COURSE } from './course-data';
import { subjectKey } from './school-course';
import { AddBook, useSchoolBooks } from './school-books';
import { PlanButton, PlanView, usePlans } from './book-plan';
import type { SchoolCalendar } from './course';

const SchoolCalendarPanel = lazy(() => import('./school-calendar').then((m) => ({ default: m.SchoolCalendarPanel })));

/*
 * The class wizard's step «Textbooks»: for every subject of the class the director adds the
 * PDF book right here (subject, grade and language filled in). The site then prepares the lessons
 * by itself: topics by quarters (with the school's holidays), slides, questions, a test,
 * homework and a 3D scene. The holidays are set on the same step.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

type ClassInfo = { name: string; grade: number; teachLanguage: string | null; subjects: Array<{ subject: string }> };

/** Subjects of the class that have a book (the school's own or a ready EDUVERSE one). */
export function useClassBooks(schoolId: string, row: ClassInfo) {
  const { books, reload } = useSchoolBooks(schoolId);
  const { plans, canBuild, reload: reloadPlans } = usePlans(schoolId);
  const subjects = [...new Set(row.subjects.map((item) => item.subject))];
  const items = subjects.map((subject) => {
    const key = subjectKey(subject);
    const own = (books ?? []).filter((book) => book.kind === 'file' && subjectKey(book.subject) === key && (book.grade === row.grade || !book.grade));
    const ready = COURSE.some((book) => book.grade === row.grade && subjectKey(book.subject) === key);
    return { subject, own, ready };
  });
  return { items, books, plans, canBuild, reload: () => { void reload(); void reloadPlans(); } };
}

export function StepBooks({ schoolId, language, row }: { schoolId: string; language: Language; row: ClassInfo }) {
  const { items, books, plans, canBuild, reload } = useClassBooks(schoolId, row);
  const [adding, setAdding] = useState<string | null>(null);
  const [planOf, setPlanOf] = useState<string | null>(null);
  const [calendar, setCalendar] = useState<SchoolCalendar | null | undefined>(undefined);
  const [calendarOpen, setCalendarOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    customFetch<{ calendar: SchoolCalendar | null }>(`/api/schools/${schoolId}/calendar`, { method: 'GET' })
      .then((data) => { if (alive) setCalendar(data.calendar); })
      .catch(() => { if (alive) setCalendar(null); });
    return () => { alive = false; };
  }, [schoolId, calendarOpen]);
  const lang = row.teachLanguage === 'ru' ? 'ru' : 'uz';
  const openPlan = plans.find((plan) => plan.bookId === planOf);

  if (books === null) return <LoadingBlock language={language} />;
  return (
    <div className="cw-step cw-books">
      <h3>{t(language, `${row.name} darsliklari`, `Учебники класса ${row.name}`, `Textbooks of ${row.name}`)}</h3>
      <div className="cw-hint"><Sparkles size={16} /><span>{t(language,
        'Har bir fanga PDF darslik qo‘shing. Sayt o‘zi choraklar bo‘yicha mavzular, slaydlar, savollar, test, uy vazifasi va 3D tayyorlaydi — kitob o‘quv yili oxirigacha tugaydi.',
        'Добавьте PDF учебника по каждому предмету. Сайт сам сделает темы по четвертям, слайды, вопросы, тест, домашку и 3D — так, чтобы книга закончилась к концу года.',
        'Add a PDF textbook for every subject. The site makes topics by term, slides, questions, a test, homework and 3D itself, so the book ends by the end of the year.')}</span></div>

      <section className={`cw-calendar ${calendar ? 'ok' : ''}`}>
        <div className="cw-calendar-head">
          <span className="cw-dot">{calendar ? <Check size={13} /> : <CalendarDays size={14} />}</span>
          <div>
            <b>{t(language, 'Choraklar va ta’tillar', 'Четверти и каникулы', 'Terms and holidays')}</b>
            <small className="muted">{calendar === undefined ? '…'
              : calendar ? t(language, `Belgilangan: ${calendar.holidays.length} ta dam olish kuni. O‘zgarsa, reja o‘zi qayta hisoblanadi.`, `Указаны: выходных и каникул — ${calendar.holidays.length}. Измените — план пересчитается сам.`, `Set: ${calendar.holidays.length} days off. Change them and the plan is counted again.`)
              : t(language, 'Hali ko‘rsatilmagan — odatiy o‘quv yili olinadi. Ta’tillarni ko‘rsating.', 'Ещё не указаны — берётся обычный учебный год. Укажите каникулы школы.', 'Not set yet: the usual school year is used. Set the school holidays.')}</small>
          </div>
          <button type="button" className={`btn small ${calendar ? '' : 'primary'}`} onClick={() => setCalendarOpen((value) => !value)}>
            <CalendarDays size={14} /> {calendarOpen ? t(language, 'Yopish', 'Закрыть', 'Close') : calendar ? t(language, 'O‘zgartirish', 'Изменить', 'Change') : t(language, 'Ta’tillarni ko‘rsatish', 'Указать каникулы', 'Set holidays')}
          </button>
        </div>
        {calendarOpen && <Suspense fallback={<LoadingBlock language={language} kind="inline" />}><SchoolCalendarPanel schoolId={schoolId} language={language} /></Suspense>}
      </section>

      {items.length === 0
        ? <p className="muted">{t(language, 'Avval fanlarni tanlang (oldingi qadam).', 'Сначала выберите предметы (предыдущий шаг).', 'Choose the subjects first (previous step).')}</p>
        : <ul className="cw-book-list">
          {items.map(({ subject, own, ready }) => (
            <li key={subject} className={own.length || ready ? 'ok' : ''}>
              <div className="cw-book-row">
                <span className="cw-dot">{own.length || ready ? <Check size={13} /> : <BookOpen size={13} />}</span>
                <div className="cw-book-text">
                  <b>{subjectLabel(subject, language)}</b>
                  <small className="muted">
                    {own.length ? own.map((book) => book.title).join(', ')
                      : ready ? t(language, 'EDUVERSE darslari tayyor (mavzular, slaydlar, test, 3D)', 'Готовые уроки EDUVERSE (темы, слайды, тест, 3D)', 'EDUVERSE lessons ready (topics, slides, test, 3D)')
                      : t(language, 'Darslik yo‘q', 'Учебника нет', 'No textbook')}
                  </small>
                </div>
                {adding !== subject && (
                  <button type="button" className={`btn small ${own.length || ready ? '' : 'primary'}`} onClick={() => setAdding(subject)}>
                    <Plus size={14} /> {own.length || ready ? t(language, 'Boshqa kitob', 'Свой учебник', 'Own book') : t(language, 'PDF qo‘shish', 'Добавить PDF', 'Add a PDF')}
                  </button>
                )}
              </div>
              {own.filter((book) => book.status === 'ready').map((book) => (
                <div key={book.id} className="cw-book-plan">
                  <PlanButton schoolId={schoolId} bookId={book.id} plan={plans.find((plan) => plan.bookId === book.id)} canBuild={canBuild} manage language={language} onOpen={() => setPlanOf(book.id)} onChanged={reload} />
                </div>
              ))}
              {adding === subject && (
                <AddBook
                  schoolId={schoolId}
                  language={language}
                  heading={t(language, `${subjectLabel(subject, language)} — darslik`, `${subjectLabel(subject, language)} — учебник`, `${subjectLabel(subject, language)} textbook`)}
                  initial={{ subject, grade: row.grade, lang, title: `${subjectLabel(subject, language)} ${t(language, `${row.grade}-sinf`, `${row.grade} класс`, `grade ${row.grade}`)}` }}
                  onAdded={() => { setAdding(null); reload(); }}
                />
              )}
            </li>
          ))}
        </ul>}
      {openPlan && <PlanView schoolId={schoolId} plan={openPlan} manage language={language} onClose={() => setPlanOf(null)} onChanged={reload} />}
    </div>
  );
}
