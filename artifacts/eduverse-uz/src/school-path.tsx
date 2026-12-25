import { useEffect, useState } from 'react';
import { ArrowRight, Check, Route } from 'lucide-react';
import { customFetch } from '@workspace/api-client-react';
import type { Language } from './school-data';

/*
 * «Подключение школы» — one path, the same for everybody:
 *   EDUVERSE: school + director  →  director: classes → pupils → class teacher →
 *   a teacher for every subject → timetable → books  →  class teacher: parents.
 * Every step shows from real numbers whether it is done; the first open step is the next one.
 * The director's steps open the right page; the owner only watches (the school does it itself).
 */

type PathData = { teachers: number; classes: number; withHomeroom: number; pupils: number; withSubjects: number; slots: number; pupilsWithParent: number; books?: number };
export type PathTarget = 'add' | 'classes' | 'people' | 'schedule' | 'books';

/** Where each step (and each old «Школа» tab) lives in the director's menu. */
export function pathOf(target: string | null): string {
  if (target === 'classes') return '/classes';
  if (target === 'schedule' || target === 'calendar') return '/schedule';
  if (target === 'people') return '/school/people';
  if (target === 'add') return '/school/people?add=1';
  if (target === 'books') return '/school/books';
  return '/dashboard';
}

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

type Step = { who: string; title: string; hint: string; done: boolean; target?: PathTarget; count?: string; optional?: boolean };

/* The owner's order (8 Dec 2026): classes (7-Б, 7-Е) → pupils of a class → class teacher → subjects → timetable → books → parents. */
function stepsOf(data: PathData, language: Language): Step[] {
  const school = t(language, 'Direktor', 'Директор', 'Director');
  return [
    { who: 'EDUVERSE', title: t(language, 'Maktab va direktor', 'Школа и директор', 'School and director'), hint: t(language, 'EDUVERSE yaratadi va direktorga login beradi.', 'Создаёт EDUVERSE и отдаёт директору логин.', 'EDUVERSE creates them and gives the director a login.'), done: true },
    { who: school, title: t(language, 'Sinflar', 'Классы', 'Classes'), hint: t(language, 'Masalan 7-B, 7-E — bir nechtasi birdan.', 'Например 7-Б, 7-Е — можно сразу несколько.', 'e.g. 7-B, 7-E — several at once.'), done: data.classes > 0, target: 'classes', count: String(data.classes) },
    { who: school, title: t(language, 'O‘quvchilar ro‘yxati', 'Списки учеников', 'Pupil lists'), hint: t(language, 'Sinfni tanlab ro‘yxatni qo‘ying — loginlar o‘zi chiqadi.', 'Выберите класс и вставьте список — логины появятся сами.', 'Pick a class and paste the list; logins appear by themselves.'), done: data.pupils > 0, target: 'classes', count: String(data.pupils) },
    { who: school, title: t(language, 'Sinf rahbarlari', 'Классные руководители', 'Class teachers'), hint: t(language, 'Har sinfga kurator. Ro‘yxatda yo‘q bo‘lsa — shu yerda qo‘shasiz.', 'Куратор для каждого класса. Нет в списке — добавите прямо там.', 'A curator for each class; add a missing teacher right there.'), done: data.classes > 0 && data.withHomeroom >= data.classes, target: 'classes', count: data.classes ? `${data.withHomeroom}/${data.classes}` : '0' },
    { who: school, title: t(language, 'Fan o‘qituvchilari', 'Учителя по предметам', 'Subject teachers'), hint: t(language, 'Sinfda qaysi fanni kim o‘qitadi.', 'Кто ведёт какой предмет в классе.', 'Who teaches which subject in the class.'), done: data.classes > 0 && data.withSubjects >= data.classes, target: 'classes', count: data.classes ? `${data.withSubjects}/${data.classes}` : '0' },
    { who: school, title: t(language, 'Dars jadvali', 'Расписание', 'Timetable'), hint: t(language, 'Shundan keyin o‘qituvchi va o‘quvchilar darslarini ko‘radi.', 'После этого учителя и ученики видят свои уроки.', 'Then teachers and pupils see their lessons.'), done: data.slots > 0, target: 'schedule' },
    { who: school, title: t(language, 'Maktab darsliklari', 'Учебники школы', 'School textbooks'), hint: t(language, 'PDF yoki havola — hamma «Darsliklar»da ko‘radi. Ixtiyoriy.', 'PDF или ссылка — все увидят в «Учебниках». По желанию.', 'PDF or link — everyone sees it in Textbooks. Optional.'), done: (data.books ?? 0) > 0, target: 'books', count: String(data.books ?? 0), optional: true },
    { who: t(language, 'Sinf rahbari', 'Классный руководитель', 'Class teacher'), title: t(language, 'Ota-onalarni ulash', 'Подключить родителей', 'Connect the parents'), hint: t(language, '«Mening sinfim»da ota-onani qo‘shadi va login beradi.', 'В «Мой класс» добавляет родителей и выдаёт им логины.', 'Adds parents in «My class» and gives them logins.'), done: data.pupils > 0 && data.pupilsWithParent >= data.pupils, target: 'people', count: data.pupils ? `${data.pupilsWithParent}/${data.pupils}` : undefined },
  ];
}

export function SchoolSetupPath({ schoolId, language, onOpen, hideWhenDone = false, readOnly = false }: {
  schoolId: string; language: Language; onOpen?: (target: PathTarget) => void; hideWhenDone?: boolean; readOnly?: boolean;
}) {
  const [data, setData] = useState<PathData | null>(null);
  useEffect(() => {
    let alive = true;
    customFetch<PathData>(`/api/schools/${schoolId}/setup-path`, { method: 'GET' }).then((value) => { if (alive) setData(value); }).catch(() => {});
    return () => { alive = false; };
  }, [schoolId]);
  if (!data) return null;
  const steps = stepsOf(data, language);
  const done = steps.filter((step) => step.done).length;
  // Optional steps (books) do not keep the card on the director's home page.
  if (hideWhenDone && steps.every((step) => step.done || step.optional)) return null;
  const next = steps.findIndex((step) => !step.done && !step.optional);
  return (
    <section className="panel home-guide school-path" aria-label={t(language, 'Maktabni ulash', 'Подключение школы', 'Setting up the school')}>
      <div className="home-guide-head">
        <span className="home-guide-icon"><Route size={18} /></span>
        <div>
          <h2>{t(language, 'Maktabni ulash', 'Подключение школы', 'Setting up the school')} <span className="tag">{done}/{steps.length}</span></h2>
          <p>{readOnly
            ? t(language, 'Maktab va direktor tayyor bo‘lsa, qolganini maktab o‘zi qiladi. Bu yerda u qayerdaligini ko‘rasiz.', 'Когда школа и директор созданы, остальное школа делает сама. Здесь видно, на каком она шаге.', 'Once the school and director exist, the school does the rest. Here you see where it is.')
            : t(language, 'Tartib bilan boring: har qadam keyingisini ochadi. Belgilar o‘zi qo‘yiladi.', 'Идите по порядку: каждый шаг открывает следующий. Галочки ставятся сами.', 'Go in order: each step opens the next. Ticks appear by themselves.')}</p>
        </div>
      </div>
      <ol className="home-guide-steps school-path-steps">
        {steps.map((step, n) => {
          const body = (
            <>
              <span className="home-guide-num">{step.done ? <Check size={14} /> : n + 1}</span>
              <span className="home-guide-text">
                <small className="school-path-who">{step.who}</small>
                <b>{step.title}{step.count !== undefined && <span className="school-path-count">{"\u00a0·\u00a0"}{step.count}</span>}</b>
                <small>{step.hint}</small>
              </span>
              {!readOnly && step.target && <ArrowRight size={16} className="home-guide-go" />}
            </>
          );
          return (
            <li key={n} className={n === next ? 'is-next' : ''}>
              {!readOnly && step.target && onOpen
                ? <button type="button" className={step.done ? 'done' : ''} onClick={() => onOpen(step.target!)}>{body}</button>
                : <div className={`school-path-static ${step.done ? 'done' : ''}`}>{body}</div>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
