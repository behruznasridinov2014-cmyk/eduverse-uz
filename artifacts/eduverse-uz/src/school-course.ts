import { useEffect, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { SCHOOL_COURSE, type CourseBook, type CourseScene, type CourseTopic } from './course-data';
import { TEACHER_SUBJECTS } from './ui/config';

/*
 * Books the school uploaded itself, with topics the platform prepared from the PDF (by quarters,
 * with questions, a test, homework and a 3D scene). After sign-in they are loaded once and put
 * next to the EDUVERSE books, so lessons, 3D, tests and homework work the same way for them.
 */

export type PlanTopic = {
  key: string; n: number; code: string; title: string; chapter: string; page: number; hours: number; quarter: number; week: number; ready: boolean;
  essence: string; facts: string[]; hook: string; life: string; scene: CourseScene | null; sceneHint: string;
  tasks: Array<{ q: string; a: string }>; test: Array<{ q: string; choices: string[]; correct: number }>; homework: string;
};
export type BookPlan = {
  bookId: string; status: 'outline' | 'topics' | 'ready' | 'failed'; lessonsPerWeek: number; paceAuto?: boolean; pages: number; topics: PlanTopic[]; error: string | null;
  title: string; subject: string; grade: number | null; language: string; parts: number;
};

const SLUG: Record<string, string> = { physics: 'Физика', chemistry: 'Химия', biology: 'Биология', math: 'Математика', mathematics: 'Математика', algebra: 'Алгебра', geometry: 'Геометрия', history: 'История', geography: 'География', informatics: 'Информатика', english: 'Английский язык', russian: 'Русский язык', uzbek: 'Узбекский язык', literature: 'Литература', 'native language': 'Родной язык' };
const OWN_SUBJECT: Record<string, CourseBook['subject']> = { 'Физика': 'physics', 'Химия': 'chemistry', 'Биология': 'biology', 'Математика': 'math', 'Алгебра': 'math', 'Геометрия': 'math' };

/** One name for a subject, whatever way it was written ("physics", "Fizika", "Физика"). */
export function subjectKey(value: string): string {
  const clean = value.trim();
  const slug = SLUG[clean.toLowerCase()];
  if (slug) return slug;
  const row = TEACHER_SUBJECTS.find((item) => item.some((name) => name.toLowerCase() === clean.toLowerCase()));
  return row ? row[1] : clean;
}

/** A plan whose topics are ready (at least partly) → a course book like the EDUVERSE ones. */
export function planToBook(plan: BookPlan, schoolId: string): CourseBook | null {
  const topics = plan.topics.filter((topic) => topic.ready || plan.status === 'ready');
  if (!topics.length) return null;
  const subject = subjectKey(plan.subject);
  const row = TEACHER_SUBJECTS.find((item) => item[1] === subject);
  const noScene: CourseScene = { kind: 'none' };
  return {
    id: `school-${plan.bookId}`,
    subject: OWN_SUBJECT[subject] ?? 'other',
    subjectTitle: row ? [row[0], row[1], row[2]] : [plan.subject || plan.title, plan.subject || plan.title, plan.subject || plan.title],
    school: { schoolId, bookId: plan.bookId, parts: plan.parts, subject },
    grade: plan.grade ?? 0,
    title: plan.title,
    bookId: `school-${plan.bookId}`,
    pdfOffset: 0,
    pdfPages: plan.pages || 9999,
    lessonsPerWeek: plan.lessonsPerWeek,
    topics: topics.map((topic): CourseTopic => ({
      key: topic.key, code: topic.code, title: topic.title, chapter: topic.chapter || plan.title, page: topic.page,
      essence: topic.essence || topic.title, facts: topic.facts, scene: topic.scene ?? noScene, sceneHint: topic.sceneHint,
      tasks: topic.tasks, homework: topic.homework, life: topic.life, hook: topic.hook || undefined, fromBook: true,
      test: topic.test, quarter: topic.quarter, week: topic.week,
    })),
  };
}

let lastPlans: BookPlan[] = [];
const listeners = new Set<() => void>();
let loadedFor = '';

export async function loadSchoolCourse(schoolId: string | undefined, force = false): Promise<BookPlan[]> {
  if (!schoolId) { SCHOOL_COURSE.length = 0; lastPlans = []; listeners.forEach((listener) => listener()); return []; }
  if (!force && loadedFor === schoolId) return lastPlans;
  loadedFor = schoolId;
  try {
    const data = await customFetch<{ plans: BookPlan[] }>(`/api/schools/${schoolId}/book-plans`, { method: 'GET' });
    lastPlans = data.plans;
  } catch {
    lastPlans = [];
  }
  SCHOOL_COURSE.length = 0;
  for (const plan of lastPlans) { const book = planToBook(plan, schoolId); if (book) SCHOOL_COURSE.push(book); }
  listeners.forEach((listener) => listener());
  return lastPlans;
}

/** Loads the school's books once; the number changes whenever they change (to draw again). */
export function useSchoolCourse(schoolId: string | undefined): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((value) => value + 1);
    listeners.add(listener);
    void loadSchoolCourse(schoolId);
    return () => { listeners.delete(listener); };
  }, [schoolId]);
  return version;
}

/** The school's own book for a lesson (its subject and grade), if the school prepared one. */
export function schoolBookFor(subject: string, grade: number): CourseBook | undefined {
  const key = subjectKey(subject);
  return SCHOOL_COURSE.find((book) => book.school?.subject === key && book.grade === grade)
    ?? SCHOOL_COURSE.find((book) => book.school?.subject === key && !book.grade);
}

/** The PDF of a school book, put together from its parts. */
export async function loadSchoolBookPdf(schoolId: string, bookId: string, parts: number, onPart?: (got: number) => void): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < parts; i += 1) {
    const part = await customFetch<{ data: string }>(`/api/schools/${schoolId}/books/${bookId}/parts/${i}`, { method: 'GET' });
    const text = atob(part.data);
    const bytes = new Uint8Array(text.length);
    for (let j = 0; j < text.length; j += 1) bytes[j] = text.charCodeAt(j);
    chunks.push(bytes);
    onPart?.(i + 1);
  }
  const all = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
  return all;
}
