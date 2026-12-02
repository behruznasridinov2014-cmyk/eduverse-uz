import { useState } from 'react';
import { customFetch, type User } from '@workspace/api-client-react';
import { BookOpen, Check, NotebookPen, Pencil } from 'lucide-react';
import type { Language } from './school-data';
import type { TodayLesson } from './today';
import { friendlyError } from './errors';

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

/** The school day of a lesson in Tashkent (the lesson time is stored in UTC). */
export const lessonDate = (lesson: TodayLesson) => new Date(lesson.startsAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });

/**
 * A lesson of a subject without a textbook on the platform: the teacher writes the topic
 * (as in the class journal), the pupil and the parent see it.
 */
export function LessonTopicText({ lesson, user, language, onOpen }: { lesson: TodayLesson; user: User; language: Language; onOpen: (path: string) => void }) {
  const canWrite = user.role === 'teacher' || user.role === 'school_director' || user.role === 'school_admin';
  const [saved, setSaved] = useState(lesson.topicText ?? '');
  const [draft, setDraft] = useState(lesson.topicText ?? '');
  const [editing, setEditing] = useState(canWrite && !lesson.topicText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setError('');
    try {
      const response = await customFetch<{ topicText: string | null }>(`/api/classes/${lesson.classId}/day-topic`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: lessonDate(lesson), period: lesson.period, title: draft }),
      });
      setSaved(response.topicText ?? ''); setDraft(response.topicText ?? ''); setEditing(!response.topicText);
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel lesson-topic-text">
      <span className="eyebrow"><BookOpen size={14} /> {t(language, 'Dars mavzusi', 'Тема урока', 'Lesson topic')}</span>
      {editing ? (
        <form className="lesson-topic-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <input className="input" value={draft} maxLength={200} onChange={(event) => setDraft(event.target.value)} placeholder={t(language, 'Masalan: Ot. Otning ma’nosiga ko‘ra turlari', 'Например: Имя существительное. Разряды по значению', 'For example: Nouns. Kinds by meaning')} autoFocus />
          <button type="submit" className="btn primary" disabled={busy || (!draft.trim() && !saved)}><Check size={15} /> {t(language, 'Saqlash', 'Сохранить', 'Save')}</button>
        </form>
      ) : (
        <div className="lesson-topic-show">
          <h2>{saved || t(language, 'O‘qituvchi hali mavzuni yozmagan', 'Учитель ещё не написал тему', 'The teacher has not written the topic yet')}</h2>
          {canWrite && <button type="button" className="btn small" onClick={() => setEditing(true)}><Pencil size={14} /> {t(language, 'O‘zgartirish', 'Изменить', 'Change')}</button>}
        </div>
      )}
      <p className="muted">{canWrite
        ? t(language, 'Bu fan uchun platformada darslik yo‘q. Mavzuni yozing — o‘quvchilar va ota-onalar dars kartasida ko‘radi.', 'Для этого предмета на платформе нет учебника. Напишите тему — ученики и родители увидят её на карточке урока.', 'There is no textbook for this subject here. Write the topic: pupils and parents see it on the lesson card.')
        : t(language, 'Uy vazifasini «Uy vazifalari» bo‘limida topasiz.', 'Домашнее задание — в разделе «Домашние задания».', 'Homework is in «Homework».')}</p>
      {error && <div className="notice" role="alert">{error}</div>}
      {user.role === 'student' && <button type="button" className="btn" onClick={() => onOpen('/classes')}><NotebookPen size={15} /> {t(language, 'Uy vazifalari', 'Домашние задания', 'Homework')}</button>}
    </section>
  );
}
