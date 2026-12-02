import './bank.css';
import { useMemo, useState } from 'react';
import { createAssignment, type User } from '@workspace/api-client-react';
import { ArrowLeft, Box, CheckCircle2, ClipboardList, Eye, EyeOff, ListChecks, Printer, Search, Send } from 'lucide-react';
import { COURSE, SUBJECT_LABEL, type CourseBook, type CourseTopic } from './course-data';
import { CourseScene3D } from './course';
import { topicQuestions, trueFalse } from './lesson-engine';
import type { Language, SchoolData } from './school-data';
import { Select } from './ui/select';
import { DateField } from './ui/date-field';
import { LensRow } from './glass-nav';
import { friendlyError } from './errors';

/*
 * The lesson bank: every textbook topic with its ready 3D scene, a ready test (multiple choice and
 * true/false) and tasks with answers. The teacher prints the test or gives it to a class as
 * homework in two clicks; nothing has to be made by hand.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
const SUBJECT_RU: Record<string, string> = { physics: 'Физика', chemistry: 'Химия', biology: 'Биология', math: 'Математика' };
const SUBJECT_EN: Record<string, string> = { physics: 'Physics', chemistry: 'Chemistry', biology: 'Biology', math: 'Mathematics' };
type Subject = CourseBook['subject'];
type Entry = { book: CourseBook; topic: CourseTopic };

const label = (language: Language, subject: Subject) => t(language, ...SUBJECT_LABEL[subject]);
const ALL: Entry[] = COURSE.flatMap((book) => book.topics.map((topic) => ({ book, topic })));

export function LessonBankPage({ user, school, language }: { user: User; school: SchoolData; language: Language }) {
  const [subject, setSubject] = useState<Subject | ''>('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Entry | null>(null);
  const subjects = [...new Set(COURSE.map((book) => book.subject))];
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL.filter((item) => (!subject || item.book.subject === subject)
      && (!q || `${item.topic.code} ${item.topic.title} ${item.topic.chapter}`.toLowerCase().includes(q)));
  }, [subject, query]);
  const questions = ALL.reduce((sum, item) => sum + Math.min(item.topic.tasks.length, 8) + Math.min(item.topic.facts.length, 6), 0);

  if (open) return <BankTopic entry={open} user={user} school={school} language={language} onBack={() => setOpen(null)} />;
  return (
    <div className="bank">
      <section className="panel bank-hero">
        <h2>{t(language, 'Tayyor darslar banki', 'Банк готовых уроков', 'Ready lesson bank')}</h2>
        <p className="muted">{t(language,
          'O‘zbekiston darsliklari bo‘yicha har bir mavzu: 3D model, tayyor test va javobli masalalar. Hech narsa yaratish shart emas.',
          'Каждая тема по учебникам Узбекистана: 3D-модель, готовый тест и задачи с ответами. Ничего не нужно создавать самому.',
          'Every topic of the Uzbek textbooks: a 3D model, a ready test and tasks with answers. Nothing to make by hand.')}</p>
        <div className="bank-stats">
          <span><b>{ALL.length}</b> {t(language, 'mavzu', 'тем', 'topics')}</span>
          <span><b>{ALL.length}</b> {t(language, '3D model', '3D-моделей', '3D models')}</span>
          <span><b>{questions}</b> {t(language, 'test savoli', 'вопросов теста', 'test questions')}</span>
        </div>
      </section>
      <div className="bank-toolbar">
        <LensRow>
          <button type="button" className={subject === '' ? 'on' : ''} onClick={() => setSubject('')}>{t(language, 'Hammasi', 'Все', 'All')}</button>
          {subjects.map((key) => <button key={key} type="button" className={subject === key ? 'on' : ''} onClick={() => setSubject(key)}>{label(language, key)}</button>)}
        </LensRow>
        <label className="bank-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t(language, 'Mavzu yoki paragraf', 'Тема или параграф', 'Topic or paragraph')} aria-label={t(language, 'Qidirish', 'Поиск', 'Search')} />
        </label>
      </div>
      {list.length === 0 ? <p className="muted">{t(language, 'Hech narsa topilmadi.', 'Ничего не найдено.', 'Nothing found.')}</p> : (
        <ul className="bank-grid">
          {list.map((item) => (
            <li key={item.topic.key}>
              <button type="button" className={`bank-card subj-${item.book.subject}`} onClick={() => { setOpen(item); window.scrollTo({ top: 0 }); }}>
                <span className="bank-card-top"><span className="tag">{label(language, item.book.subject)} · {item.book.grade}</span><span className="muted">§{item.topic.code}</span></span>
                <b>{item.topic.title}</b>
                <span className="muted bank-chapter">{item.topic.chapter}</span>
                <span className="bank-badges">
                  <span><Box size={13} /> 3D</span>
                  <span><ListChecks size={13} /> {t(language, 'Test', 'Тест', 'Test')} {Math.min(item.topic.tasks.length, 8)}</span>
                  <span><ClipboardList size={13} /> {t(language, 'Masala', 'Задачи', 'Tasks')} {item.topic.tasks.length}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BankTopic({ entry, user, school, language, onBack }: { entry: Entry; user: User; school: SchoolData; language: Language; onBack: () => void }) {
  const { book, topic } = entry;
  const [answers, setAnswers] = useState(false);
  const [show3d, setShow3d] = useState(false);
  const test = useMemo(() => topicQuestions(topic, 8, 'bank'), [topic]);
  const yesNo = useMemo(() => trueFalse(topic, 6), [topic]);
  const letters = ['A', 'B', 'C', 'D'];
  return (
    <div className="bank bank-topic">
      <div className="bank-topic-head no-print">
        <button type="button" className="btn small" onClick={onBack}><ArrowLeft size={14} /> {t(language, 'Bankka', 'К банку', 'Back')}</button>
        <div className="row">
          <button type="button" className="btn small" onClick={() => setAnswers(!answers)}>{answers ? <EyeOff size={14} /> : <Eye size={14} />} {answers ? t(language, 'Javoblarni yashirish', 'Скрыть ответы', 'Hide answers') : t(language, 'Javoblar', 'Показать ответы', 'Show answers')}</button>
          <button type="button" className="btn small" onClick={() => window.print()}><Printer size={14} /> {t(language, 'Testni chop etish', 'Печать теста', 'Print the test')}</button>
        </div>
      </div>
      <section className="panel">
        <span className="tag">{label(language, book.subject)} · {book.grade} · §{topic.code}</span>
        <h2 className="bank-title">{topic.title}</h2>
        <p className="muted no-print">{topic.chapter}</p>
        <p className="no-print">{topic.essence}</p>
      </section>
      <section className="panel no-print">
        <div className="section-head"><h2><Box size={16} /> {t(language, '3D model', '3D-модель', '3D model')}</h2></div>
        {show3d ? <CourseScene3D scene={topic.scene} language={language} /> : (
          <button type="button" className="btn primary" onClick={() => setShow3d(true)}><Box size={15} /> {t(language, '3D ni ochish', 'Открыть 3D', 'Open 3D')}</button>
        )}
        {topic.sceneHint && <p className="muted bank-hint">{topic.sceneHint}</p>}
      </section>
      <section className="panel bank-test">
        <div className="section-head"><h2><ListChecks size={16} /> {t(language, 'Test', 'Тест', 'Test')} · {topic.title}</h2></div>
        <p className="print-only">{t(language, 'F.I.Sh.', 'Ф.И.О.', 'Name')}: ____________________ &nbsp; {t(language, 'Sinf', 'Класс', 'Class')}: ______</p>
        <ol className="bank-questions">
          {test.map((q) => (
            <li key={q.id}>
              <p>{q.prompt}</p>
              <ol className="bank-choices">
                {q.choices.map((choice, index) => <li key={index} className={answers && index === q.correct ? 'right' : ''}><b>{letters[index]})</b> {choice}</li>)}
              </ol>
            </li>
          ))}
        </ol>
        {yesNo.length > 0 && <>
          <h3>{t(language, 'To‘g‘ri yoki noto‘g‘ri?', 'Верно или неверно?', 'True or false?')}</h3>
          <ol className="bank-questions" start={test.length + 1}>
            {yesNo.map((item) => <li key={item.id}><p>{item.text} <span className="bank-yn">{answers ? (item.answer ? `✓ ${t(language, 'to‘g‘ri', 'верно', 'true')}` : `✗ ${t(language, 'noto‘g‘ri', 'неверно', 'false')}`) : t(language, '□ ha  □ yo‘q', '□ да  □ нет', '□ yes  □ no')}</span></p></li>)}
          </ol>
        </>}
      </section>
      <section className="panel no-print">
        <div className="section-head"><h2><ClipboardList size={16} /> {t(language, 'Masalalar va javoblar', 'Задачи с ответами', 'Tasks with answers')}</h2></div>
        <ol className="bank-questions">
          {topic.tasks.map((task, index) => <li key={index}><p>{task.q}</p>{answers && <p className="bank-answer">{task.a}</p>}</li>)}
        </ol>
        {topic.homework && <p><b>{t(language, 'Uy vazifasi', 'Домашнее задание', 'Homework')}:</b> {topic.homework}</p>}
      </section>
      {user.role === 'teacher' && <GiveTest entry={entry} school={school} language={language} />}
    </div>
  );
}

/** Gives the topic's tasks to one class as homework (pupils answer in «Homework»). */
function GiveTest({ entry, school, language }: { entry: Entry; school: SchoolData; language: Language }) {
  const { book, topic } = entry;
  const [classId, setClassId] = useState(school.classes[0]?.id ?? '');
  const [due, setDue] = useState(() => new Date(Date.now() + 86400000 + 5 * 3600 * 1000).toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  if (!school.classes.length) return null;
  async function give() {
    setBusy(true); setMessage(''); setError('');
    try {
      await createAssignment(classId, {
        title: `${t(language, 'Test', 'Тест', 'Test')}: §${topic.code} ${topic.title}`.slice(0, 160),
        subject: language === 'English' ? SUBJECT_EN[book.subject]! : SUBJECT_RU[book.subject]!,
        description: topic.tasks.slice(0, 8).map((task, index) => `${index + 1}. ${task.q}`).join('\n\n'),
        dueAt: due ? new Date(`${due}T20:00:00`).toISOString() : null,
        topicId: `course:${topic.key}`,
        topicTitle: `§${topic.code} ${topic.title}`,
      });
      setMessage(t(language, 'Berildi. O‘quvchilar «Vazifalar»da ko‘radi, ota-onalar xabar oladi.', 'Задано. Ученики увидят в «Заданиях», родители получат уведомление.', 'Given. Pupils see it in Homework; parents are notified.'));
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel no-print">
      <div className="section-head"><h2><Send size={16} /> {t(language, 'Sinfga berish', 'Задать классу', 'Give to a class')}</h2></div>
      <div className="bank-give">
        <label>{t(language, 'Sinf', 'Класс', 'Class')}
          <Select className="input" value={classId} onChange={(event) => setClassId(event.target.value)}>
            {school.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </label>
        <label>{t(language, 'Muddat', 'Срок', 'Due')}<DateField className="input" type="date" value={due} onChange={(event) => setDue(event.target.value)} /></label>
        <button type="button" className="btn primary" disabled={busy || !classId} onClick={() => void give()}><CheckCircle2 size={15} /> {t(language, 'Berish', 'Задать', 'Give')}</button>
      </div>
      {message && <div className="notice" role="status">{message}</div>}
      {error && <div className="notice" role="alert">{error}</div>}
    </section>
  );
}
