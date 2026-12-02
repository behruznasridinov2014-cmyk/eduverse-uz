import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import {
  attendanceTable,
  classMembersTable,
  classesTable,
  db,
  parentLinksTable,
  schoolMembersTable,
  sessionsTable,
  usersTable,
  type AccountRole,
} from "@workspace/db";
import { normalizeUsername, requireAuthenticatedRole } from "./auth";
import { hashPassword, importPeople, readablePassword } from "./school-tools";
import { cleanText, isValidUuid } from "../lib/school-access";
import { writeAudit } from "../lib/audit";

/**
 * The class teacher (классный руководитель), like in eMaktab, for THEIR class only:
 *  - creates a parent's account and gives the login (or links a parent already in the school);
 *  - gives a new one-time password to a pupil or a parent of the class;
 *  - marks an absence as excused (with the reason).
 * The director chooses the class teacher in «Классы». Staff passwords stay with the director.
 */
const router: IRouter = Router();
type Viewer = { id: string; role: AccountRole };
const viewerOf = (res: Response) => res.locals.authenticatedUser as Viewer;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The class if the viewer is its class teacher. */
async function myClass(viewer: Viewer, classId: string) {
  if (!isValidUuid(classId)) return null;
  const [row] = await db.select({ id: classesTable.id, name: classesTable.name, schoolId: classesTable.schoolId }).from(classesTable)
    .where(and(eq(classesTable.id, classId), eq(classesTable.homeroomTeacherId, viewer.id))).limit(1);
  return row ?? null;
}

async function pupilIds(classId: string): Promise<string[]> {
  const rows = await db.select({ id: classMembersTable.userId }).from(classMembersTable).innerJoin(usersTable, eq(usersTable.id, classMembersTable.userId))
    .where(and(eq(classMembersTable.classId, classId), eq(classMembersTable.role, "student"), eq(usersTable.status, "active")));
  return rows.map((row) => row.id);
}

const isoDay = (date: Date) => new Date(date.getTime() + 5 * 3600_000).toISOString().slice(0, 10);

/* The classes I lead, with pupils, their parents and the absences of the last two weeks. */
router.get("/me/homeroom", requireAuthenticatedRole("teacher"), async (_req, res) => {
  const viewer = viewerOf(res);
  const classes = await db.select({ id: classesTable.id, name: classesTable.name }).from(classesTable)
    .where(eq(classesTable.homeroomTeacherId, viewer.id)).orderBy(classesTable.grade, classesTable.name);
  const since = isoDay(new Date(Date.now() - 14 * 86400_000));
  const result = [];
  for (const klass of classes) {
    const ids = await pupilIds(klass.id);
    const pupils = ids.length ? await db.select({ id: usersTable.id, name: usersTable.username, login: usersTable.login }).from(usersTable).where(inArray(usersTable.id, ids)).orderBy(usersTable.username) : [];
    const links = ids.length ? await db.select({ studentId: parentLinksTable.studentId, id: usersTable.id, name: usersTable.username, login: usersTable.login, phone: usersTable.phone })
      .from(parentLinksTable).innerJoin(usersTable, eq(usersTable.id, parentLinksTable.parentId))
      .where(and(inArray(parentLinksTable.studentId, ids), eq(usersTable.status, "active"))) : [];
    const absences = ids.length ? await db.select({ studentId: attendanceTable.studentId, date: attendanceTable.attendanceDate, subject: attendanceTable.subject, status: attendanceTable.status, note: attendanceTable.note })
      .from(attendanceTable)
      .where(and(eq(attendanceTable.classId, klass.id), inArray(attendanceTable.studentId, ids), inArray(attendanceTable.status, ["absent", "excused"]), gte(attendanceTable.attendanceDate, since)))
      .orderBy(desc(attendanceTable.attendanceDate)).limit(300) : [];
    result.push({
      ...klass,
      pupils: pupils.map((pupil) => ({ ...pupil, parents: links.filter((link) => link.studentId === pupil.id).map(({ studentId: _s, ...parent }) => parent) })),
      absences,
    });
  }
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ classes: result });
});

/* A parent for a pupil of my class: a new account, or a parent already in the school by the same name. */
router.post("/me/homeroom/:classId/parents", requireAuthenticatedRole("teacher"), async (req, res) => {
  const viewer = viewerOf(res);
  const klass = await myClass(viewer, String(req.params.classId));
  if (!klass) { res.status(403).json({ error: "Only the class teacher of this class can do this." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const studentId = typeof body.studentId === "string" ? body.studentId : "";
  const name = cleanText(body.name, 80)?.replace(/\s+/g, " ");
  const phone = cleanText(body.phone, 30) ?? undefined;
  if (!(await pupilIds(klass.id)).includes(studentId)) { res.status(400).json({ error: "This pupil is not in your class." }); return; }
  if (!name || name.split(" ").length < 2) { res.status(400).json({ error: "Write the parent's surname and name." }); return; }
  const [pupil] = await db.select({ name: usersTable.username }).from(usersTable).where(eq(usersTable.id, studentId)).limit(1);
  // A parent of a brother or sister is already in the school: link, do not create twice.
  const [existing] = await db.select({ id: usersTable.id, name: usersTable.username, login: usersTable.login }).from(usersTable)
    .innerJoin(schoolMembersTable, eq(schoolMembersTable.userId, usersTable.id))
    .where(and(eq(schoolMembersTable.schoolId, klass.schoolId), eq(usersTable.role, "parent"), eq(usersTable.usernameNormalized, normalizeUsername(name)), eq(usersTable.status, "active")))
    .limit(1);
  if (existing) {
    await db.insert(parentLinksTable).values({ parentId: existing.id, studentId, createdBy: viewer.id }).onConflictDoNothing();
    await writeAudit(klass.schoolId, viewer.id, "homeroom:parent-link", existing.id, { className: klass.name, child: pupil?.name });
    res.json({ linked: { name: existing.name, login: existing.login } });
    return;
  }
  const result = await importPeople(klass.schoolId, [{ role: "parent", name, phone, childName: pupil?.name ?? "" }], viewer.id);
  const created = result.created[0];
  if (!created) { res.status(400).json({ error: "Could not add the parent." }); return; }
  // The exact child, even if two pupils share a name.
  await db.insert(parentLinksTable).values({ parentId: created.userId, studentId, createdBy: viewer.id }).onConflictDoNothing();
  await writeAudit(klass.schoolId, viewer.id, "homeroom:parent", created.userId, { className: klass.name, child: pupil?.name, login: created.login });
  res.status(201).json({ created: { name: created.name, login: created.login, password: created.password } });
});

/* A new one-time password for a pupil of my class or a parent of one of them. */
router.post("/me/homeroom/:classId/reset-password", requireAuthenticatedRole("teacher"), async (req, res) => {
  const viewer = viewerOf(res);
  const klass = await myClass(viewer, String(req.params.classId));
  if (!klass) { res.status(403).json({ error: "Only the class teacher of this class can do this." }); return; }
  const userId = isRecord(req.body) && typeof req.body.userId === "string" ? req.body.userId : "";
  if (!isValidUuid(userId)) { res.status(400).json({ error: "Choose the person." }); return; }
  const ids = await pupilIds(klass.id);
  const [target] = await db.select({ id: usersTable.id, name: usersTable.username, login: usersTable.login, role: usersTable.role }).from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  let allowed = Boolean(target) && target!.role === "student" && ids.includes(userId);
  if (!allowed && target?.role === "parent" && ids.length) {
    const [link] = await db.select({ id: parentLinksTable.parentId }).from(parentLinksTable).where(and(eq(parentLinksTable.parentId, userId), inArray(parentLinksTable.studentId, ids))).limit(1);
    allowed = Boolean(link);
  }
  if (!allowed || !target) { res.status(403).json({ error: "Only pupils of your class and their parents." }); return; }
  const password = readablePassword();
  await db.transaction(async (tx) => {
    await tx.update(usersTable).set({ passwordHash: await hashPassword(password), mustChangePassword: true, updatedAt: new Date() }).where(eq(usersTable.id, target.id));
    await tx.delete(sessionsTable).where(eq(sessionsTable.userId, target.id));
  });
  await writeAudit(klass.schoolId, viewer.id, "homeroom:password", target.id, { className: klass.name, name: target.name });
  res.json({ name: target.name, login: target.login, password });
});

/* An absence becomes excused (illness, family…): every lesson of that day, or one lesson. */
router.post("/me/homeroom/:classId/excuse", requireAuthenticatedRole("teacher"), async (req, res) => {
  const viewer = viewerOf(res);
  const klass = await myClass(viewer, String(req.params.classId));
  if (!klass) { res.status(403).json({ error: "Only the class teacher of this class can do this." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const studentId = typeof body.studentId === "string" ? body.studentId : "";
  const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  const reason = cleanText(body.reason, 120) ?? "";
  const subject = typeof body.subject === "string" ? cleanText(body.subject, 40) ?? "" : null;
  const undo = body.undo === true;
  if (!(await pupilIds(klass.id)).includes(studentId)) { res.status(400).json({ error: "This pupil is not in your class." }); return; }
  if (!date) { res.status(400).json({ error: "Choose the date." }); return; }
  if (!undo && reason.length < 2) { res.status(400).json({ error: "Write the reason." }); return; }
  const where = and(eq(attendanceTable.classId, klass.id), eq(attendanceTable.studentId, studentId), eq(attendanceTable.attendanceDate, date),
    eq(attendanceTable.status, undo ? "excused" : "absent"), ...(subject !== null ? [eq(attendanceTable.subject, subject)] : []));
  const changed = await db.update(attendanceTable)
    .set(undo ? { status: "absent", note: "", updatedAt: new Date() } : { status: "excused", note: reason, updatedAt: new Date() })
    .where(where).returning({ id: attendanceTable.id });
  // Known in advance (a note from the doctor before the day): one mark for the whole day.
  if (!undo && changed.length === 0) {
    await db.insert(attendanceTable).values({ classId: klass.id, studentId, markedBy: viewer.id, attendanceDate: date, subject: "", status: "excused", note: reason })
      .onConflictDoUpdate({ target: [attendanceTable.classId, attendanceTable.studentId, attendanceTable.attendanceDate, attendanceTable.subject], set: { status: "excused", note: reason, markedBy: viewer.id, updatedAt: new Date() } });
  }
  await writeAudit(klass.schoolId, viewer.id, undo ? "homeroom:unexcuse" : "homeroom:excuse", studentId, { className: klass.name, date, reason });
  res.json({ changed: Math.max(changed.length, undo ? 0 : 1) });
});

export default router;
