import { and, eq, sql } from "drizzle-orm";
import { db, schoolBookPlansTable, schoolBooksTable } from "@workspace/db";
import type { PlanTopic } from "./book-plan";

/**
 * A topic of a school's own book (keys `sb<book>-<n>`, made by the lesson plan from the PDF).
 * Lesson results, the teacher's own blocks and pupils' questions use these keys just like the
 * EDUVERSE topics, so the server must know them too.
 */
export type SchoolTopic = { book: { id: string; subject: string; grade: number; schoolId: string }; topic: { key: string; code: string; title: string; essence?: string } };

export const isSchoolTopicKey = (key: string) => /^sb[0-9a-f]{10}-\d{1,3}$/.test(key);

export async function schoolTopicOf(key: string, schoolId?: string): Promise<SchoolTopic | null> {
  if (!isSchoolTopicKey(key)) return null;
  const rows = await db.select({ bookId: schoolBookPlansTable.bookId, schoolId: schoolBookPlansTable.schoolId, topics: schoolBookPlansTable.topics, subject: schoolBooksTable.subject, grade: schoolBooksTable.grade })
    .from(schoolBookPlansTable).innerJoin(schoolBooksTable, eq(schoolBooksTable.id, schoolBookPlansTable.bookId))
    .where(and(sql`${schoolBookPlansTable.topics} @> ${JSON.stringify([{ key }])}::jsonb`, schoolId ? eq(schoolBookPlansTable.schoolId, schoolId) : undefined))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const topic = (row.topics as PlanTopic[]).find((item) => item.key === key);
  if (!topic) return null;
  return {
    book: { id: `school-${row.bookId}`, subject: row.subject, grade: row.grade ?? 0, schoolId: row.schoolId },
    topic: { key: topic.key, code: topic.code, title: topic.title, essence: topic.essence },
  };
}
