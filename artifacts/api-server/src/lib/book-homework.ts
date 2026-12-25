import { and, eq, inArray } from "drizzle-orm";
import { assignmentsTable, classesTable, classMembersTable, courseProgressTable, db, noticeMarksTable, schoolBookPlansTable, schoolBooksTable, schoolCalendarTable, timetableSlotsTable } from "@workspace/db";
import { sameSubject, type PlanTopic } from "./book-plan";
import { lessonReader } from "../routes/timetable";
import { pushNotice, withParents } from "./inbox";
import { escapeHtml, notifyUsers, subjectPlain, subjectText, tl } from "./notify";
import BOOKS from "./book-topics.json";
import { logger } from "./logger";

/*
 * Homework from the textbook, given by EDUVERSE itself (the teacher writes nothing):
 * when a lesson with a textbook ends, the class gets the homework of that lesson's topic,
 * and the topic is marked as covered on that day, so the next lesson moves to the next topic.
 * The topic of a lesson is the one the class covered that day, else the next after the last covered.
 */

type BookTopic = { key: string; code: string; title: string; homework: string; tasks: string[] };
type Book = { id: string; subject: string; grade: number; topics: BookTopic[] };
const COURSE = BOOKS as Book[];

const SUBJECT_RU: Record<string, string> = { physics: "Физика", chemistry: "Химия", biology: "Биология", math: "Математика" };

/** The EDUVERSE book of exactly this subject and grade (never a book of another grade). */
export function bookFor(subject: string, grade: number): Book | undefined {
  return COURSE.find((book) => book.subject === subject && book.grade === grade);
}

/**
 * The book of a lesson, the same way the site picks it: the school's own book prepared by the
 * platform (its subject, and its grade or no grade) comes first, then the EDUVERSE book of that grade.
 */
export async function lessonBook(schoolId: string, subject: string, grade: number): Promise<Book | undefined> {
  const plans = await db.select({ bookId: schoolBookPlansTable.bookId, status: schoolBookPlansTable.status, topics: schoolBookPlansTable.topics, subject: schoolBooksTable.subject, grade: schoolBooksTable.grade })
    .from(schoolBookPlansTable).innerJoin(schoolBooksTable, eq(schoolBooksTable.id, schoolBookPlansTable.bookId))
    .where(eq(schoolBookPlansTable.schoolId, schoolId));
  const fitting = plans.filter((plan) => sameSubject(plan.subject, subject) || sameSubject(plan.subject, SUBJECT_RU[subject] ?? subject));
  for (const plan of [...fitting.filter((item) => item.grade === grade), ...fitting.filter((item) => !item.grade)]) {
    // Only the topics the site shows (ready ones, or all once the plan is ready), in the same order.
    const topics = (plan.topics as PlanTopic[]).filter((topic) => topic.ready || plan.status === "ready");
    if (!topics.length) continue;
    return {
      id: `school-${plan.bookId}`, subject, grade,
      topics: topics.map((topic) => ({
        key: topic.key, code: topic.code, title: topic.title,
        homework: topic.homework || `§${topic.code} ${topic.title}`,
        tasks: (topic.tasks ?? []).map((task) => task.q).filter(Boolean),
      })),
    };
  }
  return bookFor(subject, grade);
}

export type EndedLesson = { classId: string; schoolId: string; subject: string; grade: number; teacherId: string | null; startsAt: string; endsAt: string; inTimetableSince?: string };

/** "2026-11-21" → the next school day (Sunday skipped) at 20:00 Tashkent. */
/** Homework from the book is due at midnight (Tashkent) of the lesson day; later work is not counted. */
function dueAfter(date: string): Date {
  return new Date(`${date}T23:59:59+05:00`);
}

/** Gives the book homework for today's lessons that have ended. Safe to call many times. */
async function createHomework(date: string, lessons: EndedLesson[], now: number): Promise<void> {
  const books = new Map<string, Book | undefined>();
  const ended: Array<EndedLesson & { book: Book }> = [];
  for (const lesson of lessons) {
    if (!lesson.teacherId || Date.parse(lesson.endsAt) > now) continue;
    // A lesson added to the timetable after it took place gives nothing (no overdue homework at once).
    if (lesson.inTimetableSince && Date.parse(lesson.inTimetableSince) > Date.parse(lesson.startsAt)) continue;
    const bookKey = `${lesson.schoolId}:${lesson.subject}:${lesson.grade}`;
    if (!books.has(bookKey)) books.set(bookKey, await lessonBook(lesson.schoolId, lesson.subject, lesson.grade));
    const book = books.get(bookKey);
    if (book) ended.push({ ...lesson, book });
  }
  if (!ended.length) return;
  try {
    const classIds = [...new Set(ended.map((lesson) => lesson.classId))];
    const progress = await db.select({ classId: courseProgressTable.classId, topicKey: courseProgressTable.topicKey, doneOn: courseProgressTable.doneOn })
      .from(courseProgressTable).where(inArray(courseProgressTable.classId, classIds));
    const handled = new Set<string>();
    for (const lesson of ended) {
      const book = lesson.book;
      const key = `${lesson.classId}:${book.id}`;
      if (handled.has(key)) continue;
      handled.add(key);
      const rows = progress.filter((row) => row.classId === lesson.classId);
      const covered = new Set(rows.map((row) => row.topicKey));
      const today = book.topics.find((topic) => rows.some((row) => row.topicKey === topic.key && row.doneOn === date));
      const last = book.topics.reduce((index, topic, i) => (covered.has(topic.key) ? i : index), -1);
      const topic = today ?? book.topics[last + 1];
      if (!topic) continue;
      if (!today) {
        await db.insert(courseProgressTable).values({ classId: lesson.classId, topicKey: topic.key, doneOn: date, markedBy: lesson.teacherId })
          .onConflictDoNothing();
      }
      const autoKey = `book:${lesson.classId}:${topic.key}`;
      const [exists] = await db.select({ id: assignmentsTable.id }).from(assignmentsTable)
        .where(and(eq(assignmentsTable.classId, lesson.classId), eq(assignmentsTable.autoKey, autoKey))).limit(1);
      if (exists) continue;
      const [cancelled] = await db.select({ key: noticeMarksTable.key }).from(noticeMarksTable).where(eq(noticeMarksTable.key, `hw-cancel:${autoKey}`)).limit(1);
      if (cancelled) continue;
      const tasks = topic.tasks.slice(0, 3).map((task, index) => `${index + 1}. ${task}`).join("\n");
      const [created] = await db.insert(assignmentsTable).values({
        classId: lesson.classId,
        createdBy: lesson.teacherId!,
        title: `§${topic.code} ${topic.title}`.slice(0, 160),
        subject: SUBJECT_RU[lesson.subject] ?? lesson.subject,
        description: `${topic.homework}${tasks ? `\n\nИз учебника:\n${tasks}` : ""}`,
        topicId: `course:${topic.key}`,
        topicTitle: `§${topic.code} ${topic.title}`,
        autoKey,
        dueAt: dueAfter(date),
        status: "assigned",
      }).onConflictDoNothing().returning({ id: assignmentsTable.id });
      if (created) await bellHomework(lesson.classId, `§${topic.code} ${topic.title}`, topic.homework, SUBJECT_RU[lesson.subject] ?? lesson.subject);
    }
    // Telegram gets ONE message per class a day, after the class's last lesson: all homework of the day.
  } catch (error) {
    logger.warn({ err: error }, "book homework was not given");
  }
}

async function pupilsAndParents(classId: string): Promise<string[]> {
  const pupils = (await db.select({ id: classMembersTable.userId }).from(classMembersTable)
    .where(and(eq(classMembersTable.classId, classId), eq(classMembersTable.role, "student")))).map((row) => row.id);
  return pupils.length ? withParents(pupils) : [];
}

/** The bell on the site shows each new homework (quiet, no Telegram). */
async function bellHomework(classId: string, title: string, homework: string, subject: string): Promise<void> {
  try {
    const people = await pupilsAndParents(classId);
    if (people.length) await pushNotice(people, "homework", (lang) => `${tl(lang, "Uy vazifasi", "Домашнее задание", "Homework")}: ${subjectPlain(lang, subject)}`, `${title} — ${homework}`, "/classes");
  } catch (error) {
    logger.warn({ err: error }, "homework notice was not sent");
  }
}

/** One Telegram message per class and day, once the last lesson of the class is over. */
async function sendDaySummary(classId: string, date: string): Promise<void> {
  try {
    const done = await db.select({ topicKey: courseProgressTable.topicKey }).from(courseProgressTable)
      .where(and(eq(courseProgressTable.classId, classId), eq(courseProgressTable.doneOn, date)));
    if (!done.length) return;
    const tasks = await db.select({ title: assignmentsTable.title, subject: assignmentsTable.subject, description: assignmentsTable.description })
      .from(assignmentsTable)
      .where(and(eq(assignmentsTable.classId, classId), inArray(assignmentsTable.autoKey, done.map((row) => `book:${classId}:${row.topicKey}`))));
    if (!tasks.length) return;
    const [mark] = await db.insert(noticeMarksTable).values({ key: `hw-day:${classId}:${date}` }).onConflictDoNothing().returning({ key: noticeMarksTable.key });
    if (!mark) return; // already sent today
    const people = await pupilsAndParents(classId);
    const day = date.split("-").reverse().join(".");
    await notifyUsers(people, (lang) => [
      `📚 <b>${tl(lang, "Bugungi uy vazifasi", "Домашнее задание", "Today’s homework")}</b> · ${day}`,
      "",
      ...tasks.map((task) => `• <b>${subjectText(lang, task.subject)}</b>: ${escapeHtml(task.description.split("\n")[0]!.slice(0, 90))}`),
      "",
      `${tl(lang, "00:00 gacha topshiring", "Сдать до 00:00", "Hand in by 00:00")}: https://eduverse-uz1.vercel.app/classes`,
    ].join("\n"));
  } catch (error) {
    logger.warn({ err: error }, "homework summary was not sent");
  }
}


/** True when the date is inside one of the school's holidays (school calendar). */
async function isHoliday(classId: string, date: string): Promise<boolean> {
  const [row] = await db.select({ holidays: schoolCalendarTable.holidays }).from(schoolCalendarTable)
    .innerJoin(classesTable, eq(classesTable.schoolId, schoolCalendarTable.schoolId))
    .where(eq(classesTable.id, classId)).limit(1);
  const list = Array.isArray(row?.holidays) ? row!.holidays as Array<{ from?: unknown; to?: unknown }> : [];
  return list.some((item) => typeof item.from === "string" && typeof item.to === "string" && date >= item.from && date <= item.to);
}

/**
 * Gives the textbook homework of one school day for the given classes, using ALL lessons of each
 * class (not only the ones the viewer sees). When the class's last lesson is over, the families get
 * one Telegram summary and the day is marked done, so later page loads cost one quick query.
 */
export async function giveBookHomework(date: string, classIds: string[], now = Date.now()): Promise<void> {
  for (const classId of [...new Set(classIds)]) {
    try {
      const doneKey = `hw-done:${classId}:${date}`;
      const [done] = await db.select({ key: noticeMarksTable.key }).from(noticeMarksTable).where(eq(noticeMarksTable.key, doneKey)).limit(1);
      if (done) continue;
      if (await isHoliday(classId, date)) {
        await db.insert(noticeMarksTable).values({ key: doneKey }).onConflictDoNothing();
        continue;
      }
      const weekday = new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
      const classLessons = await lessonReader(eq(timetableSlotsTable.classId, classId))(date, weekday);
      await createHomework(date, classLessons, now);
      if (classLessons.length && classLessons.every((lesson) => Date.parse(lesson.endsAt) <= now)) {
        await sendDaySummary(classId, date);
        await db.insert(noticeMarksTable).values({ key: doneKey }).onConflictDoNothing();
      }
    } catch (error) {
      logger.warn({ err: error }, "book homework of a class failed");
    }
  }
}
