import { and, eq, gt, gte, inArray, isNotNull, like, lt, lte, or } from "drizzle-orm";
import {
  assignmentSubmissionsTable,
  assignmentsTable,
  attendanceTable,
  classMembersTable,
  db,
  journalMarksTable,
  noticeMarksTable,
  parentLinksTable,
  schoolMembersTable,
  schoolsTable,
  telegramNotifyTable,
  usersTable,
} from "@workspace/db";
import { logger } from "./logger";
import { isoWeek } from "./billing";
import { pushNotice, usersWanting } from "./inbox";
import { escapeHtml, notifyUsers, type NoticeLang } from "./notify";
import { mailConfigured, sendMail } from "./mailer";
import { directorReportText, parentDigestEmpty, parentDigestText, type DirectorReport, type ParentDigest } from "./digest-text";

/*
 * Regular reports, sent without a timer on the hosting: any request of a signed-in person
 * (GET /api/me/plan, which every page asks) calls runDueDigests(). It does a little work each
 * time (a time budget), marks every sent report in notice_marks, and stops cheaply once the
 * day's or week's work is done. A cron service may also call GET /api/cron/digests.
 *
 *  - Parents: every school day after 19:00 (Tashkent) one summary per child in Telegram.
 *  - Directors and deputies: on Friday after 16:00 (or Saturday) the week of the school.
 */

const DAY = 86400000;
const local = (ms = Date.now()) => {
  const d = new Date(ms + 5 * 3600_000);
  return { date: d.toISOString().slice(0, 10), weekday: d.getUTCDay() === 0 ? 7 : d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
};
const baseSubject = (subject: string) => subject.replace(/^(homework|behavior):/, "");

let lastCheck = 0;
let running = false;

/** Sends what is due now, within a small time budget. Never throws. */
export async function runDueDigests(budgetMs = 2500, force = false): Promise<void> {
  const now = Date.now();
  if (running || (!force && now - lastCheck < 60_000)) return;
  lastCheck = now;
  running = true;
  const deadline = now + budgetMs;
  try {
    const today = local(now);
    if (today.weekday === 5 && today.minutes >= 16 * 60 || today.weekday === 6) await directorWeekly(today.date, deadline);
    if (today.weekday <= 6 && today.minutes >= 19 * 60 && Date.now() < deadline) await parentEvening(today.date, deadline);
  } catch (error) {
    logger.error({ err: error }, "regular reports failed");
  } finally {
    running = false;
  }
}

/** Puts a mark; true only for the one caller that put it first. */
async function claim(key: string): Promise<boolean> {
  const [row] = await db.insert(noticeMarksTable).values({ key }).onConflictDoNothing().returning({ key: noticeMarksTable.key });
  return Boolean(row);
}
async function isMarked(key: string): Promise<boolean> {
  const [row] = await db.select({ key: noticeMarksTable.key }).from(noticeMarksTable).where(eq(noticeMarksTable.key, key)).limit(1);
  return Boolean(row);
}

/* -------------------------------------------------------------------------- */
/* Director: the week of the school                                             */
/* -------------------------------------------------------------------------- */

export async function buildDirectorReport(schoolId: string): Promise<DirectorReport | null> {
  const [school] = await db.select({ name: schoolsTable.name }).from(schoolsTable).where(eq(schoolsTable.id, schoolId)).limit(1);
  if (!school) return null;
  const { schoolAnalytics } = await import("../routes/ecosystem");
  const a = await schoolAnalytics(schoolId, "week");
  const names = new Map(a.teachers.map((row) => [row.id, row.name]));
  const emptyBy = new Map<string, number>();
  for (const row of a.emptyJournals) if (row.teacherId) emptyBy.set(row.teacherId, (emptyBy.get(row.teacherId) ?? 0) + 1);
  const weak = a.perClass.filter((item) => a.attentionClasses.includes(item.id))
    .sort((x, y) => (x.average ?? 99) - (y.average ?? 99));
  return {
    schoolName: school.name,
    from: a.from, to: a.to,
    average: a.totals.average, averagePrev: a.totals.averagePrev,
    attendance: a.totals.attendancePercent, attendancePrev: a.totals.attendancePrev,
    absences: a.perClass.reduce((sum, item) => sum + item.absences, 0),
    weakClasses: weak.map((item) => ({ name: item.name, average: item.average, attendance: item.attendancePercent })),
    emptyJournals: [...emptyBy.entries()].map(([id, count]) => ({ name: names.get(id) ?? "—", count })).sort((x, y) => y.count - x.count),
    unchecked: a.totals.unchecked,
    uncheckedBy: a.teachers.filter((row) => row.unchecked > 0).map((row) => ({ name: row.name, count: row.unchecked })).sort((x, y) => y.count - x.count),
    attention: a.attention.length,
  };
}

const mailOf = (row: { email: string | null; googleEmail: string | null }) => {
  const mail = (row.email || row.googleEmail || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : null;
};
const asHtml = (text: string) => `<div style="font-family:sans-serif;font-size:16px;line-height:1.55">${text.split("\n").map((line) => line || "&nbsp;").join("<br>")}</div>`;

/**
 * Sends the weekly report of one school to the given people (Telegram, the bell, e-mail).
 * `respectPrefs` = false when the person pressed "Send now" themselves.
 */
export async function sendDirectorReport(schoolId: string, userIds: string[], respectPrefs = true): Promise<{ telegram: number; email: number }> {
  const report = await buildDirectorReport(schoolId);
  if (!report || !userIds.length) return { telegram: 0, email: 0 };
  const targets = respectPrefs ? await usersWanting(userIds, "digest") : userIds;
  if (!targets.length) return { telegram: 0, email: 0 };
  const telegram = await notifyUsers(targets, (lang) => directorReportText(lang, report));
  const avg = report.average !== null ? report.average : "—";
  const att = report.attendance !== null ? `${report.attendance}%` : "—";
  if (respectPrefs) await pushNotice(targets, "digest", "Отчёт за неделю · Haftalik hisobot", `${report.schoolName}: средняя ${avg}, посещаемость ${att}`, "/analytics");
  let email = 0;
  if (mailConfigured()) {
    const people = await db.select({ email: usersTable.email, googleEmail: usersTable.googleEmail }).from(usersTable).where(inArray(usersTable.id, targets));
    const addresses = [...new Set(people.map(mailOf).filter((mail): mail is string => Boolean(mail)))];
    const html = asHtml(directorReportText("ru", report));
    const sent = await Promise.all(addresses.map((address) => sendMail(address, `Отчёт за неделю · ${escapeHtml(report.schoolName)}`, html)));
    email = sent.filter(Boolean).length;
  }
  return { telegram, email };
}

async function directorWeekly(date: string, deadline: number): Promise<void> {
  const week = isoWeek(date);
  if (await isMarked(`dw-done:${week}`)) return;
  const schools = await db.select({ id: schoolsTable.id }).from(schoolsTable);
  const done = await db.select({ key: noticeMarksTable.key }).from(noticeMarksTable).where(like(noticeMarksTable.key, `dw:${week}:%`));
  const sent = new Set(done.map((row) => row.key));
  const left = schools.filter((school) => !sent.has(`dw:${week}:${school.id}`));
  for (const school of left) {
    if (Date.now() > deadline) return;
    if (!(await claim(`dw:${week}:${school.id}`))) continue;
    const managers = await db.select({ id: schoolMembersTable.userId }).from(schoolMembersTable)
      .where(and(eq(schoolMembersTable.schoolId, school.id), inArray(schoolMembersTable.role, ["school_director", "school_admin"])));
    try {
      await sendDirectorReport(school.id, managers.map((row) => row.id));
    } catch (error) {
      logger.warn({ err: error }, "weekly school report not sent");
    }
  }
  await claim(`dw-done:${week}`);
}

/* -------------------------------------------------------------------------- */
/* Parents: the evening summary of each child                                   */
/* -------------------------------------------------------------------------- */

export async function buildParentDigest(studentId: string, date: string, now = Date.now()): Promise<ParentDigest | null> {
  const [pupil] = await db.select({ name: usersTable.username, status: usersTable.status }).from(usersTable).where(eq(usersTable.id, studentId)).limit(1);
  if (!pupil || pupil.status !== "active") return null;
  const classes = await db.select({ id: classMembersTable.classId }).from(classMembersTable)
    .where(and(eq(classMembersTable.userId, studentId), eq(classMembersTable.role, "student")));
  const classIds = classes.map((row) => row.id);
  const startOfDay = new Date(`${date}T00:00:00+05:00`);
  const [marks, attendance, homework, overdueRows] = await Promise.all([
    db.select({ subject: journalMarksTable.subject, mark: journalMarksTable.mark, absent: journalMarksTable.absent }).from(journalMarksTable)
      .where(and(eq(journalMarksTable.studentId, studentId), eq(journalMarksTable.date, date))),
    db.select({ subject: attendanceTable.subject, status: attendanceTable.status }).from(attendanceTable)
      .where(and(eq(attendanceTable.studentId, studentId), eq(attendanceTable.attendanceDate, date))),
    classIds.length
      ? db.select({ id: assignmentsTable.id, subject: assignmentsTable.subject, title: assignmentsTable.title }).from(assignmentsTable)
        .where(and(inArray(assignmentsTable.classId, classIds), or(
          and(gt(assignmentsTable.dueAt, new Date(now)), lte(assignmentsTable.dueAt, new Date(startOfDay.getTime() + 2 * DAY))),
          gte(assignmentsTable.createdAt, startOfDay),
        )))
      : Promise.resolve([] as Array<{ id: string; subject: string; title: string }>),
    classIds.length
      ? db.select({ id: assignmentsTable.id }).from(assignmentsTable)
        .where(and(inArray(assignmentsTable.classId, classIds), lt(assignmentsTable.dueAt, new Date(now)), gte(assignmentsTable.dueAt, new Date(now - 14 * DAY))))
      : Promise.resolve([] as Array<{ id: string }>),
  ]);
  const ids = [...new Set([...homework.map((row) => row.id), ...overdueRows.map((row) => row.id)])];
  const handed = ids.length
    ? new Set((await db.select({ id: assignmentSubmissionsTable.assignmentId }).from(assignmentSubmissionsTable)
      .where(and(eq(assignmentSubmissionsTable.studentId, studentId), inArray(assignmentSubmissionsTable.assignmentId, ids)))).map((row) => row.id))
    : new Set<string>();
  const absent = new Set<string>();
  for (const row of attendance) if (row.status === "absent") absent.add(row.subject || "—");
  for (const row of marks) if (row.absent) absent.add(baseSubject(row.subject));
  const seen = new Set<string>();
  return {
    pupil: pupil.name,
    date,
    marks: marks.filter((row) => row.mark !== null).map((row) => ({
      subject: baseSubject(row.subject),
      mark: row.mark!,
      kind: row.subject.startsWith("homework:") ? "homework" as const : row.subject.startsWith("behavior:") ? "behavior" as const : "lesson" as const,
    })),
    absent: [...absent].filter((item) => item !== "—"),
    late: attendance.filter((row) => row.status === "late").map((row) => row.subject).filter(Boolean),
    homework: homework.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true))).map((row) => ({ subject: row.subject, title: row.title, done: handed.has(row.id) })),
    overdue: overdueRows.filter((row) => !handed.has(row.id)).length,
  };
}

async function parentEvening(date: string, deadline: number): Promise<void> {
  if (await isMarked(`pd-done:${date}`)) return;
  // Only parents who connected the bot get it (the bell would be too much every day).
  const parents = await db.select({ id: usersTable.id }).from(telegramNotifyTable)
    .innerJoin(usersTable, eq(usersTable.id, telegramNotifyTable.userId))
    .where(and(isNotNull(telegramNotifyTable.chatId), eq(usersTable.role, "parent")));
  const done = new Set((await db.select({ key: noticeMarksTable.key }).from(noticeMarksTable).where(like(noticeMarksTable.key, `pd:${date}:%`))).map((row) => row.key));
  const wanting = new Set(await usersWanting(parents.map((row) => row.id), "digest"));
  for (const parent of parents) {
    if (done.has(`pd:${date}:${parent.id}`)) continue;
    if (Date.now() > deadline) return;
    if (!(await claim(`pd:${date}:${parent.id}`))) continue;
    if (!wanting.has(parent.id)) continue;
    try {
      const children = await db.select({ id: parentLinksTable.studentId }).from(parentLinksTable).where(eq(parentLinksTable.parentId, parent.id));
      for (const child of children) {
        const digest = await buildParentDigest(child.id, date);
        if (!digest || parentDigestEmpty(digest)) continue;
        await notifyUsers([parent.id], (lang: NoticeLang) => parentDigestText(lang, digest));
      }
    } catch (error) {
      logger.warn({ err: error }, "parent evening summary not sent");
    }
  }
  await claim(`pd-done:${date}`);
}
