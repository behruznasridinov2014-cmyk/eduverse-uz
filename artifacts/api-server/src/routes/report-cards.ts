import { and, asc, desc, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import {
  absenceNoticesTable,
  assignmentSubmissionsTable,
  assignmentsTable,
  attendanceTable,
  classMembersTable,
  classesTable,
  db,
  journalMarksTable,
  parentLinksTable,
  schoolCalendarTable,
  schoolMembersTable,
  schoolsTable,
  summativePointsTable,
  summativeWorksTable,
  timetableSlotsTable,
  usersTable,
  type AccountRole,
} from "@workspace/db";
import { createRateLimiter, requireAuthenticatedRole } from "./auth";
import { classAccess, subjectsFor } from "./journal";
import { tashkentNow } from "./timetable";
import { writeAudit } from "../lib/audit";
import { gradeOf } from "../lib/grade";
import { pushNotice, withParents } from "../lib/inbox";
import { dateText, escapeHtml, notifyFamily, subjectPlain, subjectText, tl, type NoticeLang } from "../lib/notify";
import { MIN_FORMATIVE, forecast, plannedBsb, quarterAt, quarterResult, quarterSpan, quartersOf, retakeCap, schoolYearOf, yearResult, type Quarter, type Work, type WorkKind } from "../lib/report-card";
import { cleanText, isGlobalAdminRole, isValidUuid } from "../lib/school-access";

/*
 * The quarter report card («табель») of the 100-point system, grades 5–11:
 *  - the subject teacher sets the БСБ and ЧСБ of a quarter and enters points;
 *  - the pupil, the parents, the class teacher and the management see the card with a forecast;
 *  - the management sees what is not filled in yet and reminds the teacher;
 *  - a parent warns that the child will be away, the class teacher accepts it.
 */
const router: IRouter = Router();
type Viewer = { id: string; role: AccountRole };
const viewerOf = (res: Response) => res.locals.authenticatedUser as Viewer;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const MANAGERS = ["school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"] as const;
const STAFF = ["teacher", ...MANAGERS] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;
const limiter = createRateLimiter(300, 10 * 60 * 1000, "Too many changes. Try again later.", "report-cards");
const noticeLimiter = createRateLimiter(30, 60 * 60 * 1000, "Too many requests. Try again later.", "absence-notices");
const noStore = (res: Response) => res.setHeader("Cache-Control", "private, no-store");
const quarterOf = (value: unknown): number | null => { const number = Number(value); return Number.isInteger(number) && number >= 1 && number <= 4 ? number : null; };
const workName = (lang: NoticeLang, kind: string, number: number) => (kind === "chsb" ? tl(lang, "ChSB", "ЧСБ", "Quarter test") : `${tl(lang, "BSB", "БСБ", "Chapter test")} ${number}`);
/** One name for a subject however it is stored («math», «Математика»). */
const sameSubject = (value: string) => subjectPlain("ru", value).trim().toLowerCase();
/** Rows by a key, so a big school is not searched through again for every pupil and subject. */
function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) { const key = keyOf(row); const list = map.get(key); if (list) list.push(row); else map.set(key, [row]); }
  return map;
}

async function calendarOf(schoolId: string, today: string) {
  const [row] = await db.select({ quarters: schoolCalendarTable.quarters }).from(schoolCalendarTable).where(eq(schoolCalendarTable.schoolId, schoolId)).limit(1);
  const year = schoolYearOf(today);
  const quarters = quartersOf(year, row?.quarters as Quarter[] | undefined);
  return { year, quarters, current: quarterAt(quarters, today) };
}

async function schoolRole(viewer: Viewer, schoolId: string): Promise<string | null> {
  const [row] = await db.select({ role: schoolMembersTable.role }).from(schoolMembersTable)
    .where(and(eq(schoolMembersTable.schoolId, schoolId), eq(schoolMembersTable.userId, viewer.id))).limit(1);
  return row?.role ?? null;
}
async function managesSchool(viewer: Viewer, schoolId: string): Promise<boolean> {
  if (isGlobalAdminRole(viewer.role)) return true;
  const role = await schoolRole(viewer, schoolId);
  return role === "school_director" || role === "school_admin";
}
/** The whole class's cards: its class teacher and the management of its school. */
async function classForCards(viewer: Viewer, classId: string) {
  if (!isValidUuid(classId)) return null;
  const [klass] = await db.select({ id: classesTable.id, schoolId: classesTable.schoolId, homeroom: classesTable.homeroomTeacherId }).from(classesTable).where(eq(classesTable.id, classId)).limit(1);
  if (!klass) return null;
  return klass.homeroom === viewer.id || await managesSchool(viewer, klass.schoolId) ? klass : null;
}
const isMyChild = async (parentId: string, studentId: string) => (await db.select({ id: parentLinksTable.id }).from(parentLinksTable)
  .where(and(eq(parentLinksTable.parentId, parentId), eq(parentLinksTable.studentId, studentId))).limit(1)).length > 0;

/* -------------------------------------------------------------------------- */
/* Reading: everything a card needs, for one pupil, a class or the whole school */
/* -------------------------------------------------------------------------- */

type LoadedWork = { id: string; classId: string; subject: string; quarter: number; kind: WorkKind; number: number; title: string; max: number };
type PointRow = Omit<LoadedWork, "kind"> & { kind: string; studentId: string; points: number | null; absent: boolean; retake: string };
type AbsenceRow = { studentId: string; date: string; subject: string; status: string };
type Slot = { classId: string; subject: string; weekday: number; teacherId: string | null };

async function loadCards(schoolId: string, classIds: string[], onlyStudent?: string) {
  const today = tashkentNow().date;
  const { year, quarters, current } = await calendarOf(schoolId, today);
  const spans = quarters.map((_, index) => quarterSpan(quarters, index + 1, year));
  const [from, to] = [spans[0]!.from, spans[3]!.to];
  const quarterFor = (date: string) => spans.findIndex((span) => date >= span.from && date <= span.to) + 1;

  const [classes, members, slots] = await Promise.all([
    db.select({ id: classesTable.id, name: classesTable.name, grade: classesTable.grade, homeroomTeacherId: classesTable.homeroomTeacherId }).from(classesTable).where(inArray(classesTable.id, classIds)).orderBy(asc(classesTable.grade), asc(classesTable.name)),
    db.select({ classId: classMembersTable.classId, id: usersTable.id, name: usersTable.username, status: usersTable.status }).from(classMembersTable).innerJoin(usersTable, eq(usersTable.id, classMembersTable.userId))
      .where(and(inArray(classMembersTable.classId, classIds), eq(classMembersTable.role, "student"), ...(onlyStudent ? [eq(usersTable.id, onlyStudent)] : []))).orderBy(asc(usersTable.username)),
    db.select({ classId: timetableSlotsTable.classId, subject: timetableSlotsTable.subject, weekday: timetableSlotsTable.weekday, teacherId: timetableSlotsTable.teacherId }).from(timetableSlotsTable).where(inArray(timetableSlotsTable.classId, classIds)) as Promise<Slot[]>,
  ]);
  const students = members.filter((row) => row.status === "active");
  const ids = [...new Set(students.map((row) => row.id))];
  const teacherIds = [...new Set([...slots.map((slot) => slot.teacherId), ...classes.map((item) => item.homeroomTeacherId)].filter((id): id is string => Boolean(id)))];
  const workColumns = { id: summativeWorksTable.id, classId: summativeWorksTable.classId, subject: summativeWorksTable.subject, quarter: summativeWorksTable.quarter, kind: summativeWorksTable.kind, number: summativeWorksTable.number, title: summativeWorksTable.title, max: summativeWorksTable.maxPoints };
  const [teachers, journal, homework, absences, ownWorks, points] = await Promise.all([
    teacherIds.length ? db.select({ id: usersTable.id, name: usersTable.username }).from(usersTable).where(inArray(usersTable.id, teacherIds)) : [],
    // A pupil who changed class inside the school keeps the marks of the old class.
    ids.length ? db.select({ studentId: journalMarksTable.studentId, subject: journalMarksTable.subject, date: journalMarksTable.date, mark: journalMarksTable.mark }).from(journalMarksTable)
      .innerJoin(classesTable, eq(classesTable.id, journalMarksTable.classId))
      .where(and(eq(classesTable.schoolId, schoolId), inArray(journalMarksTable.studentId, ids), gte(journalMarksTable.date, from), lte(journalMarksTable.date, to), isNotNull(journalMarksTable.mark))) : [],
    ids.length ? db.select({ studentId: assignmentSubmissionsTable.studentId, score: assignmentSubmissionsTable.score, subject: assignmentsTable.subject, dueAt: assignmentsTable.dueAt, createdAt: assignmentsTable.createdAt }).from(assignmentSubmissionsTable)
      .innerJoin(assignmentsTable, eq(assignmentsTable.id, assignmentSubmissionsTable.assignmentId)).innerJoin(classesTable, eq(classesTable.id, assignmentsTable.classId))
      .where(and(eq(classesTable.schoolId, schoolId), inArray(assignmentSubmissionsTable.studentId, ids), isNotNull(assignmentSubmissionsTable.score), gte(assignmentsTable.createdAt, new Date(`${from}T00:00:00+05:00`)))) : [],
    ids.length ? db.select({ studentId: attendanceTable.studentId, date: attendanceTable.attendanceDate, subject: attendanceTable.subject, status: attendanceTable.status }).from(attendanceTable)
      .where(and(inArray(attendanceTable.studentId, ids), inArray(attendanceTable.status, ["absent", "excused"]), gte(attendanceTable.attendanceDate, from), lte(attendanceTable.attendanceDate, today))) : [] as AbsenceRow[],
    db.select(workColumns).from(summativeWorksTable).where(and(inArray(summativeWorksTable.classId, classIds), eq(summativeWorksTable.year, year))) as Promise<LoadedWork[]>,
    ids.length ? db.select({ ...workColumns, studentId: summativePointsTable.studentId, points: summativePointsTable.points, absent: summativePointsTable.absent, retake: summativePointsTable.retake }).from(summativePointsTable)
      .innerJoin(summativeWorksTable, eq(summativeWorksTable.id, summativePointsTable.workId)).innerJoin(classesTable, eq(classesTable.id, summativeWorksTable.classId))
      .where(and(eq(classesTable.schoolId, schoolId), inArray(summativePointsTable.studentId, ids), eq(summativeWorksTable.year, year))) : [] as PointRow[],
  ]);
  const teacherName = new Map(teachers.map((row) => [row.id, row.name]));

  // pupil → subject → quarter → marks of the ordinary lessons and homework
  const marks = new Map<string, number[]>();
  const names = new Map<string, Map<string, string>>(); // pupil → one name of a subject → how it is stored
  const addMark = (studentId: string, subject: string, date: string, mark: number) => {
    const quarter = quarterFor(date);
    if (!quarter) return;
    const key = `${studentId}|${sameSubject(subject)}|${quarter}`;
    const list = marks.get(key); if (list) list.push(mark); else marks.set(key, [mark]);
    let own = names.get(studentId); if (!own) { own = new Map(); names.set(studentId, own); }
    if (!own.has(sameSubject(subject))) own.set(sameSubject(subject), subject);
  };
  for (const row of journal) if (!row.subject.startsWith("behavior:")) addMark(row.studentId, row.subject.replace(/^homework:/, ""), row.date, row.mark!);
  for (const row of homework) addMark(row.studentId, row.subject, tashkentNow(row.dueAt ?? row.createdAt).date, gradeOf(row.score!));
  const pointsOf = groupBy(points, (row) => `${row.studentId}|${sameSubject(row.subject)}|${row.quarter}`);
  const worksOf = groupBy(ownWorks, (row) => `${row.classId}|${sameSubject(row.subject)}|${row.quarter}`);
  const worksOfClass = groupBy(ownWorks, (row) => row.classId);
  const absencesOf = groupBy(absences, (row) => `${row.studentId}|${quarterFor(String(row.date).slice(0, 10))}`);
  const classById = new Map(classes.map((row) => [row.id, row]));

  const plan = new Map(classes.map((klass) => {
    const subjects = new Map<string, { subject: string; hours: number; teachers: Set<string> }>();
    const day = new Map<number, number>();
    for (const slot of slots) if (slot.classId === klass.id) {
      const key = sameSubject(slot.subject);
      const item = subjects.get(key) ?? { subject: slot.subject, hours: 0, teachers: new Set<string>() };
      item.hours += 1; if (slot.teacherId) item.teachers.add(slot.teacherId);
      subjects.set(key, item); day.set(slot.weekday, (day.get(slot.weekday) ?? 0) + 1);
    }
    return [klass.id, { subjects, day }] as const;
  }));

  const cards = students.map((student) => {
    const klass = classById.get(student.classId)!;
    const { subjects, day } = plan.get(klass.id)!;
    const all = new Map<string, string>([...subjects].map(([key, item]) => [key, item.subject]));
    for (const work of worksOfClass.get(klass.id) ?? []) if (!all.has(sameSubject(work.subject))) all.set(sameSubject(work.subject), work.subject);
    for (const [key, subject] of names.get(student.id) ?? []) if (!all.has(key)) all.set(key, subject);
    const rows = [...all].map(([key, subject]) => {
      const perQuarter = [1, 2, 3, 4].map((quarter) => {
        const own = worksOf.get(`${klass.id}|${key}|${quarter}`) ?? [];
        const got = pointsOf.get(`${student.id}|${key}|${quarter}`) ?? [];
        const here = got.filter((row) => row.classId === klass.id);
        // Came from another class of the school after its works: the results of that class count.
        const works = (here.length || !got.length ? own : got).map((work) => {
          const result = got.find((row) => row.id === work.id);
          return { id: work.id, kind: work.kind as WorkKind, number: work.number, title: work.title, max: work.max, points: result?.points ?? null, absent: result?.absent ?? false, retake: result?.retake ?? "" };
        }).sort((a, b) => a.kind.localeCompare(b.kind) || a.number - b.number);
        const list = marks.get(`${student.id}|${key}|${quarter}`) ?? [];
        const plain: Work[] = works;
        return { quarter, ...quarterResult(list, plain), works, need: quarter === current ? forecast(list, plain) : null };
      });
      const info = subjects.get(key);
      return { subject, hours: info?.hours ?? 0, teacher: [...(info?.teachers ?? [])].map((id) => teacherName.get(id) ?? "").filter(Boolean).join(", "), quarters: perQuarter, year: yearResult(perQuarter.map((item) => item.total)) };
    });
    const missed = [1, 2, 3, 4].map((quarter) => {
      const own = absencesOf.get(`${student.id}|${quarter}`) ?? [];
      let absent = 0; let excused = 0;
      for (const date of new Set(own.map((row) => String(row.date).slice(0, 10)))) {
        const rowsOfDay = own.filter((row) => String(row.date).slice(0, 10) === date);
        const lessons = rowsOfDay.filter((row) => row.subject);
        // One mark for the whole day stands for the lessons of that day.
        if (lessons.length) for (const row of lessons) { if (row.status === "excused") excused += 1; else absent += 1; }
        else { const count = day.get(new Date(`${date}T12:00:00Z`).getUTCDay() || 7) ?? 1; if (rowsOfDay[0]!.status === "excused") excused += count; else absent += count; }
      }
      return { quarter, absent, excused };
    });
    return { student: { id: student.id, name: student.name }, classId: klass.id, className: klass.name, scale: klass.grade >= 5 ? 100 : 10, homeroom: klass.homeroomTeacherId ? teacherName.get(klass.homeroomTeacherId) ?? "" : "", subjects: rows, missed };
  });
  return { year, quarters, current, classes, plan, works: ownWorks, teacherName, cards };
}
type Loaded = Awaited<ReturnType<typeof loadCards>>;

async function cardAnswer(schoolId: string, loaded: Loaded, cards: Loaded["cards"]) {
  const [school] = await db.select({ name: schoolsTable.name }).from(schoolsTable).where(eq(schoolsTable.id, schoolId)).limit(1);
  return { school: school?.name ?? "", year: loaded.year, quarters: loaded.quarters, current: loaded.current, cards };
}
async function pupilCard(studentId: string) {
  const [klass] = await db.select({ id: classesTable.id, schoolId: classesTable.schoolId }).from(classMembersTable).innerJoin(classesTable, eq(classesTable.id, classMembersTable.classId))
    .where(and(eq(classMembersTable.userId, studentId), eq(classMembersTable.role, "student"))).orderBy(desc(classesTable.grade)).limit(1);
  if (!klass) return { school: "", year: schoolYearOf(tashkentNow().date), quarters: [], current: 1, cards: [] };
  const loaded = await loadCards(klass.schoolId, [klass.id], studentId);
  return cardAnswer(klass.schoolId, loaded, loaded.cards);
}

router.get("/me/report-card", requireAuthenticatedRole("student"), async (_req, res) => {
  noStore(res);
  res.json(await pupilCard(viewerOf(res).id));
});
router.get("/me/children/:studentId/report-card", requireAuthenticatedRole("parent"), async (req, res) => {
  const studentId = String(req.params.studentId);
  if (!isValidUuid(studentId)) { res.status(400).json({ error: "Invalid pupil." }); return; }
  if (!(await isMyChild(viewerOf(res).id, studentId))) { res.status(403).json({ error: "This is not your child." }); return; }
  noStore(res);
  res.json(await pupilCard(studentId));
});

/** The class teacher and the management: every pupil's quarter marks in one table. */
router.get("/classes/:classId/report-cards", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const klass = await classForCards(viewerOf(res), String(req.params.classId));
  if (!klass) { res.status(403).json({ error: "Only the class teacher and the management see the report cards." }); return; }
  const loaded = await loadCards(klass.schoolId, [klass.id]);
  noStore(res);
  res.json(await cardAnswer(klass.schoolId, loaded, loaded.cards));
});

/* -------------------------------------------------------------------------- */
/* The subject teacher: works of the quarter and points                         */
/* -------------------------------------------------------------------------- */

router.get("/classes/:classId/summative", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const classId = String(req.params.classId);
  if (!isValidUuid(classId)) { res.status(400).json({ error: "Invalid class." }); return; }
  const viewer = viewerOf(res);
  const allowed = await classAccess(viewer, classId);
  if (!allowed) { res.status(403).json({ error: "Not your class." }); return; }
  const { subjects } = await subjectsFor(viewer, classId, allowed.manager);
  const wanted = String(req.query.subject ?? "");
  const subject = subjects.includes(wanted) ? wanted : subjects[0] ?? "";
  const loaded = await loadCards(allowed.schoolId, [classId]);
  const quarter = quarterOf(req.query.quarter) ?? loaded.current;
  const key = sameSubject(subject);
  const works = subject ? loaded.works.filter((work) => work.quarter === quarter && sameSubject(work.subject) === key).sort((a, b) => a.kind.localeCompare(b.kind) || a.number - b.number) : [];
  const hours = loaded.plan.get(classId)?.subjects.get(key)?.hours ?? 0;
  noStore(res);
  res.json({
    subject, subjects, quarter, current: loaded.current, quarters: loaded.quarters, year: loaded.year,
    grade: loaded.classes[0]?.grade ?? 0, planned: plannedBsb(hours), hours,
    works: works.map(({ classId: _class, subject: _subject, quarter: _quarter, ...work }) => work),
    students: loaded.cards.map((card) => {
      const row = card.subjects.find((item) => sameSubject(item.subject) === key)?.quarters[quarter - 1];
      return {
        ...card.student,
        formative: row?.formative ?? null, marks: row?.marks ?? 0, bsb: row?.bsb ?? null, chsb: row?.chsb ?? null, total: row?.total ?? null, five: row?.five ?? null, sofar: row?.sofar ?? null,
        points: (row?.works ?? []).filter((work) => works.some((item) => item.id === work.id)).map(({ id, points, absent, retake }) => ({ workId: id, points, absent, retake })),
      };
    }),
  });
});

/** Set a work or correct its name and its most points. */
router.put("/classes/:classId/summative/works", requireAuthenticatedRole(...STAFF), limiter, async (req, res) => {
  const classId = String(req.params.classId);
  if (!isValidUuid(classId)) { res.status(400).json({ error: "Invalid class." }); return; }
  const viewer = viewerOf(res);
  const allowed = await classAccess(viewer, classId);
  if (!allowed) { res.status(403).json({ error: "Not your class." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const quarter = quarterOf(body.quarter);
  const kind = body.kind === "bsb" || body.kind === "chsb" ? body.kind : null;
  const number = kind === "chsb" ? 1 : Number(body.number);
  const max = Number(body.max);
  if (!quarter || !kind || !Number.isInteger(number) || number < 1 || number > 3) { res.status(400).json({ error: "Invalid work." }); return; }
  if (!Number.isInteger(max) || max < 5 || max > 100) { res.status(400).json({ error: "The most points are from 5 to 100." }); return; }
  const { subjects } = await subjectsFor(viewer, classId, allowed.manager);
  if (!subjects.includes(subject)) { res.status(403).json({ error: "You do not teach this subject in this class." }); return; }
  const [klass] = await db.select({ grade: classesTable.grade }).from(classesTable).where(eq(classesTable.id, classId)).limit(1);
  if ((klass?.grade ?? 0) < 5) { res.status(400).json({ error: "The 100-point system is for grades 5–11." }); return; }
  const today = tashkentNow().date;
  const { year, quarters } = await calendarOf(allowed.schoolId, today);
  if (quarters[quarter - 1]!.start > today) { res.status(400).json({ error: "This quarter has not started yet." }); return; }
  const where = and(eq(summativeWorksTable.classId, classId), eq(summativeWorksTable.subject, subject), eq(summativeWorksTable.year, year), eq(summativeWorksTable.quarter, quarter), eq(summativeWorksTable.kind, kind), eq(summativeWorksTable.number, number));
  const [existing] = await db.select({ id: summativeWorksTable.id }).from(summativeWorksTable).where(where).limit(1);
  if (existing) {
    const [top] = await db.select({ points: summativePointsTable.points }).from(summativePointsTable).where(and(eq(summativePointsTable.workId, existing.id), isNotNull(summativePointsTable.points))).orderBy(desc(summativePointsTable.points)).limit(1);
    if ((top?.points ?? 0) > max) { res.status(400).json({ error: "A pupil already has more points than this." }); return; }
  }
  const title = cleanText(body.title, 120) ?? "";
  const [work] = await db.insert(summativeWorksTable).values({ classId, subject, year, quarter, kind, number, title, maxPoints: max, createdBy: viewer.id })
    .onConflictDoUpdate({ target: [summativeWorksTable.classId, summativeWorksTable.subject, summativeWorksTable.year, summativeWorksTable.quarter, summativeWorksTable.kind, summativeWorksTable.number], set: { title, maxPoints: max, updatedAt: new Date() } })
    .returning({ id: summativeWorksTable.id });
  res.status(existing ? 200 : 201).json({ id: work!.id });
});

/** The work the viewer may change: their own subject, or the management. */
async function workFor(viewer: Viewer, classId: string, workId: string) {
  if (!isValidUuid(classId) || !isValidUuid(workId)) return null;
  const allowed = await classAccess(viewer, classId);
  if (!allowed) return null;
  const [work] = await db.select().from(summativeWorksTable).where(and(eq(summativeWorksTable.id, workId), eq(summativeWorksTable.classId, classId))).limit(1);
  if (!work) return null;
  const { subjects } = await subjectsFor(viewer, classId, allowed.manager);
  return subjects.includes(work.subject) ? { ...work, schoolId: allowed.schoolId } : null;
}

router.delete("/classes/:classId/summative/works/:workId", requireAuthenticatedRole(...STAFF), limiter, async (req, res) => {
  const viewer = viewerOf(res);
  const work = await workFor(viewer, String(req.params.classId), String(req.params.workId));
  if (!work) { res.status(403).json({ error: "You do not teach this subject in this class." }); return; }
  const removed = await db.select({ id: summativePointsTable.id }).from(summativePointsTable).where(eq(summativePointsTable.workId, work.id));
  await db.delete(summativeWorksTable).where(eq(summativeWorksTable.id, work.id));
  await writeAudit(work.schoolId, viewer.id, "summative:delete", null, { classId: work.classId, subject: work.subject, quarter: work.quarter, kind: work.kind, number: work.number, results: removed.length });
  res.json({ deleted: true });
});

router.put("/classes/:classId/summative/works/:workId/points", requireAuthenticatedRole(...STAFF), limiter, async (req, res) => {
  const viewer = viewerOf(res);
  const work = await workFor(viewer, String(req.params.classId), String(req.params.workId));
  if (!work) { res.status(403).json({ error: "You do not teach this subject in this class." }); return; }
  const raw = isRecord(req.body) && Array.isArray(req.body.points) ? req.body.points : [];
  if (raw.length === 0 || raw.length > 100) { res.status(400).json({ error: "Invalid points." }); return; }
  const rows = new Map<string, { points: number | null; absent: boolean; retake: "" | "valid" | "invalid" }>();
  for (const item of raw) {
    if (!isRecord(item) || !isValidUuid(item.studentId)) { res.status(400).json({ error: "Invalid points." }); return; }
    const absent = item.absent === true;
    const points = absent || item.points === null || item.points === undefined ? null : Number(item.points);
    if (points !== null && (!Number.isInteger(points) || points < 0 || points > work.maxPoints)) { res.status(400).json({ error: "The points are more than the work allows." }); return; }
    rows.set(item.studentId, { points, absent, retake: item.retake === "valid" || item.retake === "invalid" ? item.retake : "" });
  }
  const ids = [...rows.keys()];
  const [members, before] = await Promise.all([
    db.select({ id: classMembersTable.userId }).from(classMembersTable).where(and(eq(classMembersTable.classId, work.classId), eq(classMembersTable.role, "student"), inArray(classMembersTable.userId, ids))),
    db.select({ studentId: summativePointsTable.studentId, points: summativePointsTable.points, absent: summativePointsTable.absent, retake: summativePointsTable.retake }).from(summativePointsTable).where(and(eq(summativePointsTable.workId, work.id), inArray(summativePointsTable.studentId, ids))),
  ]);
  if (new Set(members.map((row) => row.id)).size !== ids.length) { res.status(404).json({ error: "This pupil is not in the class." }); return; }
  const old = new Map(before.map((row) => [row.studentId, row]));
  for (const [studentId, row] of rows) {
    if (!row.retake) continue;
    const was = old.get(studentId);
    if (row.points === null || !was || !(was.absent || was.retake || (was.points !== null && was.points * 100 < work.maxPoints * 30))) { res.status(400).json({ error: "A retake is for a pupil who was absent or got under 30 %." }); return; }
    if (row.retake === "invalid") row.points = Math.min(row.points, retakeCap(work.maxPoints));
  }
  await db.transaction(async (tx) => {
    const cleared = ids.filter((id) => rows.get(id)!.points === null && !rows.get(id)!.absent);
    if (cleared.length) await tx.delete(summativePointsTable).where(and(eq(summativePointsTable.workId, work.id), inArray(summativePointsTable.studentId, cleared)));
    for (const studentId of ids) {
      const row = rows.get(studentId)!;
      if (row.points === null && !row.absent) continue;
      await tx.insert(summativePointsTable).values({ workId: work.id, studentId, ...row, markedBy: viewer.id })
        .onConflictDoUpdate({ target: [summativePointsTable.workId, summativePointsTable.studentId], set: { ...row, markedBy: viewer.id, updatedAt: new Date() } });
    }
  });
  // The family hears about a new result once; saving the same number again says nothing.
  const news = ids.filter((id) => { const row = rows.get(id)!; const was = old.get(id); return (row.points !== null || row.absent) && (!was || was.points !== row.points || was.absent !== row.absent); });
  for (let at = 0; at < news.length; at += 8) {
    await Promise.all(news.slice(at, at + 8).map(async (studentId) => {
      const row = rows.get(studentId)!;
      const text = (lang: NoticeLang) => row.absent ? tl(lang, "topshirmagan, qayta topshirish kerak", "не писал(а), нужна пересдача", "missed, a retake is needed") : tl(lang, `${work.maxPoints} dan ${row.points} ball`, `${row.points} из ${work.maxPoints} баллов`, `${row.points} of ${work.maxPoints} points`);
      await notifyFamily(studentId, (lang, name) => `📝 <b>${workName(lang, work.kind, work.number)}: ${text(lang)}</b>\n👤 ${name}\n📖 ${subjectText(lang, work.subject)}${work.title ? ` · ${escapeHtml(work.title)}` : ""}`, true);
      await pushNotice(await withParents([studentId]), "grades", (lang) => `${workName(lang, work.kind, work.number)}: ${text(lang)}`, (lang) => `${subjectPlain(lang, work.subject)}${work.title ? ` · ${work.title}` : ""}`, "/grades");
    }));
  }
  res.json({ saved: ids.length });
});

/* -------------------------------------------------------------------------- */
/* The management: is the quarter ready                                         */
/* -------------------------------------------------------------------------- */

router.get("/schools/:schoolId/quarter-control", requireAuthenticatedRole(...MANAGERS), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  if (!isValidUuid(schoolId)) { res.status(400).json({ error: "Invalid school." }); return; }
  if (!(await managesSchool(viewerOf(res), schoolId))) { res.status(403).json({ error: "You cannot manage this school." }); return; }
  const classIds = (await db.select({ id: classesTable.id }).from(classesTable).where(and(eq(classesTable.schoolId, schoolId), gte(classesTable.grade, 5)))).map((row) => row.id);
  noStore(res);
  if (!classIds.length) { const calendar = await calendarOf(schoolId, tashkentNow().date); res.json({ quarter: calendar.current, current: calendar.current, quarters: calendar.quarters, rows: [] }); return; }
  const loaded = await loadCards(schoolId, classIds);
  const quarter = quarterOf(req.query.quarter) ?? loaded.current;
  const rows = loaded.classes.flatMap((klass) => {
    const pupils = loaded.cards.filter((card) => card.classId === klass.id);
    if (!pupils.length) return [];
    return [...loaded.plan.get(klass.id)!.subjects].map(([key, info]) => {
      const works = loaded.works.filter((work) => work.classId === klass.id && work.quarter === quarter && sameSubject(work.subject) === key);
      const results = pupils.map((card) => card.subjects.find((item) => sameSubject(item.subject) === key)!.quarters[quarter - 1]!);
      const totals = results.map((row) => row.total).filter((total): total is number => total !== null);
      const planned = plannedBsb(info.hours);
      const bsb = works.filter((work) => work.kind === "bsb").length;
      const chsb = works.some((work) => work.kind === "chsb");
      const missing = results.reduce((sum, row) => sum + row.works.filter((work) => work.points === null).length, 0);
      const fewMarks = results.filter((row) => row.marks < MIN_FORMATIVE).length;
      // One lesson a week may be marked once in half a year: the 1st and 3rd quarter can stay empty.
      const optional = info.hours === 1 && quarter % 2 === 1 && works.length === 0;
      return {
        classId: klass.id, className: klass.name, subject: info.subject, teacher: [...info.teachers].map((id) => loaded.teacherName.get(id) ?? "").filter(Boolean).join(", "),
        planned, bsb, chsb, missing, fewMarks, pupils: pupils.length, closed: totals.length, optional,
        ready: optional || (bsb >= planned && chsb && missing === 0),
        average: totals.length ? Math.round(totals.reduce((sum, total) => sum + total, 0) / totals.length) : null,
        quality: totals.length ? Math.round((totals.filter((total) => total >= 66).length / totals.length) * 100) : null,
      };
    });
  });
  res.json({ quarter, current: loaded.current, quarters: loaded.quarters, rows });
});

/** «Напомнить»: the teacher gets a notice in the bell and in Telegram. */
router.post("/schools/:schoolId/quarter-control/remind", requireAuthenticatedRole(...MANAGERS), limiter, async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const body = isRecord(req.body) ? req.body : {};
  const quarter = quarterOf(body.quarter);
  const subject = typeof body.subject === "string" ? body.subject : "";
  if (!isValidUuid(schoolId) || !isValidUuid(body.classId) || !quarter) { res.status(400).json({ error: "Invalid class." }); return; }
  if (!(await managesSchool(viewerOf(res), schoolId))) { res.status(403).json({ error: "You cannot manage this school." }); return; }
  const [klass] = await db.select({ name: classesTable.name }).from(classesTable).where(and(eq(classesTable.id, body.classId), eq(classesTable.schoolId, schoolId))).limit(1);
  const slots = klass ? await db.selectDistinct({ teacherId: timetableSlotsTable.teacherId }).from(timetableSlotsTable).where(and(eq(timetableSlotsTable.classId, body.classId), eq(timetableSlotsTable.subject, subject), isNotNull(timetableSlotsTable.teacherId))) : [];
  if (!klass || !slots.length) { res.status(404).json({ error: "This lesson has no teacher yet." }); return; }
  await pushNotice(slots.map((slot) => slot.teacherId!), "announcements",
    (lang) => tl(lang, `${quarter}-chorak ballarini to‘ldiring`, `Заполните баллы за ${quarter} четверть`, `Fill in the points of quarter ${quarter}`),
    (lang) => `${klass.name} · ${subjectPlain(lang, subject)}`, "/teacher", { telegram: true });
  res.json({ sent: slots.length });
});

/* -------------------------------------------------------------------------- */
/* «Ребёнка не будет»                                                           */
/* -------------------------------------------------------------------------- */

const REASONS = ["illness", "family", "event", "other"] as const;
type Reason = (typeof REASONS)[number];
const REASON_NAME: Record<Reason, [string, string, string]> = {
  illness: ["Kasallik", "Болезнь", "Illness"], family: ["Oilaviy sabab", "Семейные обстоятельства", "Family reasons"],
  event: ["Musobaqa / olimpiada", "Соревнование / олимпиада", "Competition"], other: ["Boshqa sabab", "Другая причина", "Other reason"],
};
const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const realDate = (value: unknown): value is string => typeof value === "string" && DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && plusDays(value, 0) === value;
const spanText = (from: string, to: string) => (from === to ? dateText(from) : `${dateText(from)} – ${dateText(to)}`);

router.get("/me/children/:studentId/absence-notices", requireAuthenticatedRole("parent"), async (req, res) => {
  const studentId = String(req.params.studentId);
  if (!isValidUuid(studentId)) { res.status(400).json({ error: "Invalid pupil." }); return; }
  if (!(await isMyChild(viewerOf(res).id, studentId))) { res.status(403).json({ error: "This is not your child." }); return; }
  const notices = await db.select({ id: absenceNoticesTable.id, from: absenceNoticesTable.fromDate, to: absenceNoticesTable.toDate, reason: absenceNoticesTable.reason, note: absenceNoticesTable.note, status: absenceNoticesTable.status })
    .from(absenceNoticesTable).where(eq(absenceNoticesTable.studentId, studentId)).orderBy(desc(absenceNoticesTable.createdAt)).limit(10);
  noStore(res);
  res.json({ notices });
});

router.post("/me/children/:studentId/absence-notices", requireAuthenticatedRole("parent"), noticeLimiter, async (req, res) => {
  const viewer = viewerOf(res);
  const studentId = String(req.params.studentId);
  if (!isValidUuid(studentId)) { res.status(400).json({ error: "Invalid pupil." }); return; }
  if (!(await isMyChild(viewer.id, studentId))) { res.status(403).json({ error: "This is not your child." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const today = tashkentNow().date;
  const [from, to] = [body.from, body.to ?? body.from];
  if (!realDate(from) || !realDate(to) || from > to) { res.status(400).json({ error: "Choose the date." }); return; }
  if (from < today || from > plusDays(today, 60) || to > plusDays(from, 13)) { res.status(400).json({ error: "From today, at most 14 days." }); return; }
  const reason = REASONS.find((item) => item === body.reason);
  if (!reason) { res.status(400).json({ error: "Choose the reason." }); return; }
  const [klass] = await db.select({ id: classesTable.id, name: classesTable.name, schoolId: classesTable.schoolId, homeroom: classesTable.homeroomTeacherId }).from(classMembersTable).innerJoin(classesTable, eq(classesTable.id, classMembersTable.classId))
    .where(and(eq(classMembersTable.userId, studentId), eq(classMembersTable.role, "student"))).orderBy(desc(classesTable.grade)).limit(1);
  if (!klass) { res.status(400).json({ error: "The child is not in a class yet." }); return; }
  const [clash] = await db.select({ id: absenceNoticesTable.id }).from(absenceNoticesTable)
    .where(and(eq(absenceNoticesTable.studentId, studentId), inArray(absenceNoticesTable.status, ["sent", "accepted"]), lte(absenceNoticesTable.fromDate, to), gte(absenceNoticesTable.toDate, from))).limit(1);
  if (clash) { res.status(409).json({ error: "You have already told about these days." }); return; }
  const note = cleanText(body.note, 200) ?? "";
  const [saved] = await db.insert(absenceNoticesTable).values({ classId: klass.id, studentId, parentId: viewer.id, fromDate: from, toDate: to, reason, note }).returning({ id: absenceNoticesTable.id });
  // The class teacher; if the class has none yet, the management of the school.
  const targets = klass.homeroom ? [klass.homeroom] : (await db.select({ id: schoolMembersTable.userId }).from(schoolMembersTable).where(and(eq(schoolMembersTable.schoolId, klass.schoolId), inArray(schoolMembersTable.role, ["school_director", "school_admin"])))).map((row) => row.id);
  const [pupil] = await db.select({ name: usersTable.username }).from(usersTable).where(eq(usersTable.id, studentId)).limit(1);
  await pushNotice(targets, "messages", (lang) => tl(lang, `Darsga kelmaydi: ${pupil?.name}`, `Не будет на уроках: ${pupil?.name}`, `Will be away: ${pupil?.name}`),
    (lang) => `${klass.name} · ${spanText(from, to)} · ${tl(lang, ...REASON_NAME[reason])}`, klass.homeroom ? "/teacher" : "/attendance", { telegram: true });
  res.status(201).json({ id: saved!.id });
});

router.delete("/me/children/:studentId/absence-notices/:noticeId", requireAuthenticatedRole("parent"), async (req, res) => {
  const [studentId, noticeId] = [String(req.params.studentId), String(req.params.noticeId)];
  if (!isValidUuid(studentId) || !isValidUuid(noticeId) || !(await isMyChild(viewerOf(res).id, studentId))) { res.status(403).json({ error: "This is not your child." }); return; }
  const removed = await db.delete(absenceNoticesTable).where(and(eq(absenceNoticesTable.id, noticeId), eq(absenceNoticesTable.studentId, studentId), eq(absenceNoticesTable.status, "sent"))).returning({ id: absenceNoticesTable.id });
  if (!removed.length) { res.status(409).json({ error: "The class teacher has already answered." }); return; }
  res.json({ deleted: true });
});

/** Waiting and recent notices the viewer may answer: of their own class, or of the whole school for the management. */
router.get("/me/absence-notices", requireAuthenticatedRole("teacher", "school_director", "school_admin"), async (_req, res) => {
  const viewer = viewerOf(res);
  const managed = (await db.select({ id: schoolMembersTable.schoolId }).from(schoolMembersTable).where(and(eq(schoolMembersTable.userId, viewer.id), inArray(schoolMembersTable.role, ["school_director", "school_admin"])))).map((row) => row.id);
  const scope = managed.length ? inArray(classesTable.schoolId, managed) : eq(classesTable.homeroomTeacherId, viewer.id);
  const notices = await db.select({ id: absenceNoticesTable.id, classId: classesTable.id, className: classesTable.name, pupil: usersTable.username, from: absenceNoticesTable.fromDate, to: absenceNoticesTable.toDate, reason: absenceNoticesTable.reason, note: absenceNoticesTable.note, status: absenceNoticesTable.status })
    .from(absenceNoticesTable).innerJoin(classesTable, eq(classesTable.id, absenceNoticesTable.classId)).innerJoin(usersTable, eq(usersTable.id, absenceNoticesTable.studentId))
    .where(and(scope, gte(absenceNoticesTable.toDate, plusDays(tashkentNow().date, -7)))).orderBy(asc(absenceNoticesTable.fromDate)).limit(200);
  noStore(res);
  res.json({ notices });
});

router.post("/me/absence-notices/:noticeId", requireAuthenticatedRole("teacher", "school_director", "school_admin"), limiter, async (req, res) => {
  const viewer = viewerOf(res);
  const noticeId = String(req.params.noticeId);
  const accept = isRecord(req.body) ? req.body.accept : undefined;
  if (!isValidUuid(noticeId) || typeof accept !== "boolean") { res.status(400).json({ error: "Invalid notice." }); return; }
  const [notice] = await db.select().from(absenceNoticesTable).where(eq(absenceNoticesTable.id, noticeId)).limit(1);
  const klass = notice ? await classForCards(viewer, notice.classId) : null;
  if (!notice || !klass) { res.status(403).json({ error: "Only the class teacher of this class can do this." }); return; }
  const reason = notice.reason as Reason;
  const done = await db.transaction(async (tx) => {
    const updated = await tx.update(absenceNoticesTable).set({ status: accept ? "accepted" : "declined", decidedBy: viewer.id, decidedAt: new Date() })
      .where(and(eq(absenceNoticesTable.id, noticeId), eq(absenceNoticesTable.status, "sent"))).returning({ id: absenceNoticesTable.id });
    if (!updated.length) return false;
    if (accept) {
      const note = REASON_NAME[reason]?.[1] ?? "";
      for (let date = notice.fromDate; date <= notice.toDate; date = plusDays(date, 1)) {
        if (new Date(`${date}T12:00:00Z`).getUTCDay() === 0) continue;
        // Lessons already marked «absent» become excused; the day itself is marked in advance.
        await tx.update(attendanceTable).set({ status: "excused", note, updatedAt: new Date() }).where(and(eq(attendanceTable.classId, notice.classId), eq(attendanceTable.studentId, notice.studentId), eq(attendanceTable.attendanceDate, date), eq(attendanceTable.status, "absent")));
        await tx.insert(attendanceTable).values({ classId: notice.classId, studentId: notice.studentId, markedBy: viewer.id, attendanceDate: date, subject: "", status: "excused", note })
          .onConflictDoUpdate({ target: [attendanceTable.classId, attendanceTable.studentId, attendanceTable.attendanceDate, attendanceTable.subject], set: { status: "excused", note, markedBy: viewer.id, updatedAt: new Date() } });
      }
    }
    return true;
  });
  if (!done) { res.status(409).json({ error: "This notice has already been answered." }); return; }
  if (notice.parentId) await pushNotice([notice.parentId], "messages",
    (lang) => accept ? tl(lang, "Sinf rahbari qabul qildi: sababli", "Классный руководитель принял: пропуск уважительный", "Accepted: the absence is excused") : tl(lang, "Sinf rahbari qabul qilmadi", "Классный руководитель не принял", "Not accepted"),
    () => spanText(notice.fromDate, notice.toDate), accept ? "/parent" : "/messages", { telegram: true });
  res.json({ status: accept ? "accepted" : "declined" });
});

export default router;
