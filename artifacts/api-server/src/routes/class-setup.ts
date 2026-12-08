import { and, eq, inArray, sql } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import {
  classMembersTable,
  classSubjectTeachersTable,
  classesTable,
  db,
  schoolMembersTable,
  usersTable,
  type AccountRole,
} from "@workspace/db";
import { requireAuthenticatedRole } from "./auth";
import { isGlobalAdminRole, isUniqueConstraintViolation, isValidUuid } from "../lib/school-access";
import { academicYearOf, classNameOf, readSubject, readTeachLanguage } from "../lib/class-setup";
import { writeAudit } from "../lib/audit";

/**
 * The director's (or deputy's) class wizard, step by step:
 *   1. create the class and choose its language (Uzbek / Russian);
 *   2. choose the class teacher (классный руководитель);
 *   3. put pupils into it (new pupils are added through «Add people»);
 *   4. choose a teacher for every subject.
 * A teacher never changes any of this. Nothing here deletes a person: a pupil only moves
 * between classes of the same school, a subject only changes its teacher.
 */
const router: IRouter = Router();

type Viewer = { id: string; role: AccountRole };
const viewerOf = (res: Response) => res.locals.authenticatedUser as Viewer;
const STAFF = ["school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"] as const;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

async function schoolRoleOf(userId: string, schoolId: string): Promise<string | null> {
  const [row] = await db.select({ role: schoolMembersTable.role }).from(schoolMembersTable)
    .where(and(eq(schoolMembersTable.schoolId, schoolId), eq(schoolMembersTable.userId, userId))).limit(1);
  return row?.role ?? null;
}

/** The school id when the viewer may set up its classes; otherwise answers and returns null. */
async function staffSchool(req: { params: Record<string, unknown> }, res: Response): Promise<string | null> {
  const schoolId = String(req.params.schoolId);
  if (!isValidUuid(schoolId)) { res.status(400).json({ error: "Invalid school." }); return null; }
  const viewer = viewerOf(res);
  if (isGlobalAdminRole(viewer.role)) return schoolId;
  const role = await schoolRoleOf(viewer.id, schoolId);
  if (role !== "school_director" && role !== "school_admin") { res.status(403).json({ error: "Only the director or deputy sets up classes." }); return null; }
  return schoolId;
}

async function classIn(schoolId: string, classId: string) {
  if (!isValidUuid(classId)) return null;
  const [row] = await db.select({ id: classesTable.id, name: classesTable.name }).from(classesTable)
    .where(and(eq(classesTable.id, classId), eq(classesTable.schoolId, schoolId))).limit(1);
  return row ?? null;
}

/** An active teacher of this school. */
async function teacherIn(schoolId: string, teacherId: unknown) {
  if (typeof teacherId !== "string" || !isValidUuid(teacherId)) return null;
  const [row] = await db.select({ id: usersTable.id, name: usersTable.username, subjects: usersTable.subjects })
    .from(schoolMembersTable).innerJoin(usersTable, eq(usersTable.id, schoolMembersTable.userId))
    .where(and(eq(schoolMembersTable.schoolId, schoolId), eq(schoolMembersTable.userId, teacherId), eq(schoolMembersTable.role, "teacher"), eq(usersTable.status, "active")))
    .limit(1);
  return row ?? null;
}

/** The teacher works with the class: lessons, attendance, homework of this class open for them. */
async function addTeacherToClass(classId: string, teacherId: string) {
  await db.insert(classMembersTable).values({ classId, userId: teacherId, role: "teacher" }).onConflictDoNothing();
}

/* Everything the wizard shows: classes with their state, teachers, pupils. */
router.get("/schools/:schoolId/class-setup", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const schoolId = await staffSchool(req, res);
  if (!schoolId) return;
  const classes = await db.select({
    id: classesTable.id, name: classesTable.name, grade: classesTable.grade, academicYear: classesTable.academicYear,
    teachLanguage: classesTable.teachLanguage, homeroomTeacherId: classesTable.homeroomTeacherId,
  }).from(classesTable).where(eq(classesTable.schoolId, schoolId)).orderBy(classesTable.grade, classesTable.name);
  const classIds = classes.map((row) => row.id);
  const people = await db.select({ id: usersTable.id, name: usersTable.username, role: schoolMembersTable.role, subjects: usersTable.subjects, status: usersTable.status })
    .from(schoolMembersTable).innerJoin(usersTable, eq(usersTable.id, schoolMembersTable.userId))
    .where(and(eq(schoolMembersTable.schoolId, schoolId), inArray(schoolMembersTable.role, ["teacher", "student"])))
    .orderBy(usersTable.username);
  const active = people.filter((person) => person.status === "active");
  const memberships = classIds.length
    ? await db.select({ classId: classMembersTable.classId, userId: classMembersTable.userId, role: classMembersTable.role }).from(classMembersTable).where(inArray(classMembersTable.classId, classIds))
    : [];
  const subjects = classIds.length
    ? await db.select({ classId: classSubjectTeachersTable.classId, subject: classSubjectTeachersTable.subject, teacherId: classSubjectTeachersTable.teacherId }).from(classSubjectTeachersTable).where(inArray(classSubjectTeachersTable.classId, classIds))
    : [];
  const activeIds = new Set(active.map((person) => person.id));
  const classOfPupil = new Map<string, string>();
  for (const row of memberships) if (row.role === "student" && activeIds.has(row.userId)) classOfPupil.set(row.userId, row.classId);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({
    classes: classes.map((row) => ({
      ...row,
      pupils: memberships.filter((m) => m.classId === row.id && m.role === "student" && activeIds.has(m.userId)).length,
      subjects: subjects.filter((s) => s.classId === row.id).map(({ subject, teacherId }) => ({ subject, teacherId })),
    })),
    teachers: active.filter((person) => person.role === "teacher").map(({ id, name, subjects: list }) => ({ id, name, subjects: Array.isArray(list) ? list : [] })),
    pupils: active.filter((person) => person.role === "student").map(({ id, name }) => ({ id, name, classId: classOfPupil.get(id) ?? null })),
    academicYear: academicYearOf(new Date()),
  });
});

/* Step 1: a new class — grade, letter and the language of instruction. */
router.post("/schools/:schoolId/class-setup/classes", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const schoolId = await staffSchool(req, res);
  if (!schoolId) return;
  const body = isRecord(req.body) ? req.body : {};
  const name = classNameOf(body.grade, body.letter);
  const teachLanguage = readTeachLanguage(body.teachLanguage);
  if (!name) { res.status(400).json({ error: "Choose the grade (1–11) and the letter." }); return; }
  if (!teachLanguage) { res.status(400).json({ error: "Choose the language: Uzbek or Russian." }); return; }
  const grade = Number.parseInt(name, 10);
  try {
    const [created] = await db.insert(classesTable).values({ schoolId, name, grade, academicYear: academicYearOf(new Date()), teachLanguage })
      .returning({ id: classesTable.id, name: classesTable.name });
    await writeAudit(schoolId, viewerOf(res).id, "class:create", null, { name, teachLanguage });
    res.status(201).json({ class: created });
  } catch (error) {
    if (isUniqueConstraintViolation(error)) { res.status(409).json({ error: "This class already exists." }); return; }
    throw error;
  }
});

/* Steps 1–2 later: change the language or the class teacher (null takes the class teacher off). */
router.patch("/schools/:schoolId/class-setup/classes/:classId", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const schoolId = await staffSchool(req, res);
  if (!schoolId) return;
  const schoolClass = await classIn(schoolId, String(req.params.classId));
  if (!schoolClass) { res.status(404).json({ error: "Class not found." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const set: { teachLanguage?: string; homeroomTeacherId?: string | null } = {};
  if ("teachLanguage" in body) {
    const language = readTeachLanguage(body.teachLanguage);
    if (!language) { res.status(400).json({ error: "Choose the language: Uzbek or Russian." }); return; }
    set.teachLanguage = language;
  }
  let homeroomName = "";
  if ("homeroomTeacherId" in body) {
    if (body.homeroomTeacherId === null) set.homeroomTeacherId = null;
    else {
      const teacher = await teacherIn(schoolId, body.homeroomTeacherId);
      if (!teacher) { res.status(400).json({ error: "Choose a teacher of your school." }); return; }
      set.homeroomTeacherId = teacher.id;
      homeroomName = teacher.name;
    }
  }
  if (!Object.keys(set).length) { res.status(400).json({ error: "Nothing to change." }); return; }
  await db.update(classesTable).set(set).where(eq(classesTable.id, schoolClass.id));
  if (set.homeroomTeacherId) await addTeacherToClass(schoolClass.id, set.homeroomTeacherId);
  await writeAudit(schoolId, viewerOf(res).id, "class:edit", set.homeroomTeacherId ?? null, { name: schoolClass.name, ...("teachLanguage" in set ? { teachLanguage: set.teachLanguage } : {}), ...("homeroomTeacherId" in set ? { homeroom: homeroomName || null } : {}) });
  res.json({ ok: true });
});

/* Step 3: put pupils who are already in the school into this class (a pupil sits in one class). */
router.post("/schools/:schoolId/class-setup/classes/:classId/pupils", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const schoolId = await staffSchool(req, res);
  if (!schoolId) return;
  const schoolClass = await classIn(schoolId, String(req.params.classId));
  if (!schoolClass) { res.status(404).json({ error: "Class not found." }); return; }
  const raw = isRecord(req.body) && Array.isArray(req.body.userIds) ? req.body.userIds : [];
  const wanted = [...new Set(raw.filter((id): id is string => typeof id === "string" && isValidUuid(id)))].slice(0, 200);
  if (!wanted.length) { res.status(400).json({ error: "Choose the pupils." }); return; }
  const pupils = await db.select({ id: usersTable.id }).from(schoolMembersTable).innerJoin(usersTable, eq(usersTable.id, schoolMembersTable.userId))
    .where(and(eq(schoolMembersTable.schoolId, schoolId), eq(schoolMembersTable.role, "student"), inArray(schoolMembersTable.userId, wanted)));
  const ids = pupils.map((row) => row.id);
  if (!ids.length) { res.status(400).json({ error: "These pupils are not in your school." }); return; }
  const otherClasses = (await db.select({ id: classesTable.id }).from(classesTable).where(and(eq(classesTable.schoolId, schoolId), sql`${classesTable.id} <> ${schoolClass.id}`))).map((row) => row.id);
  await db.transaction(async (tx) => {
    if (otherClasses.length) await tx.delete(classMembersTable).where(and(inArray(classMembersTable.userId, ids), inArray(classMembersTable.classId, otherClasses), eq(classMembersTable.role, "student")));
    await tx.insert(classMembersTable).values(ids.map((userId) => ({ classId: schoolClass.id, userId, role: "student" as const }))).onConflictDoNothing();
  });
  await writeAudit(schoolId, viewerOf(res).id, "class:pupils", null, { name: schoolClass.name, count: ids.length });
  res.json({ moved: ids.length });
});

/* Step 4: the teacher of one subject in this class (teacherId null takes the subject off). */
router.put("/schools/:schoolId/class-setup/classes/:classId/subjects", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const schoolId = await staffSchool(req, res);
  if (!schoolId) return;
  const schoolClass = await classIn(schoolId, String(req.params.classId));
  if (!schoolClass) { res.status(404).json({ error: "Class not found." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const subject = readSubject(body.subject);
  if (!subject) { res.status(400).json({ error: "Choose the subject." }); return; }
  if (body.teacherId === null) {
    await db.delete(classSubjectTeachersTable).where(and(eq(classSubjectTeachersTable.classId, schoolClass.id), eq(classSubjectTeachersTable.subject, subject)));
    await writeAudit(schoolId, viewerOf(res).id, "class:subject", null, { name: schoolClass.name, subject, teacher: null });
    res.json({ ok: true });
    return;
  }
  const teacher = await teacherIn(schoolId, body.teacherId);
  if (!teacher) { res.status(400).json({ error: "Choose a teacher of your school." }); return; }
  await db.insert(classSubjectTeachersTable).values({ schoolId, classId: schoolClass.id, subject, teacherId: teacher.id })
    .onConflictDoUpdate({ target: [classSubjectTeachersTable.classId, classSubjectTeachersTable.subject], set: { teacherId: teacher.id } });
  await addTeacherToClass(schoolClass.id, teacher.id);
  // The subject joins the teacher's own list, so their lessons and journal show it.
  const own = Array.isArray(teacher.subjects) ? (teacher.subjects as string[]) : [];
  if (!own.includes(subject) && own.length < 20) await db.update(usersTable).set({ subjects: [...own, subject], updatedAt: new Date() }).where(eq(usersTable.id, teacher.id));
  await writeAudit(schoolId, viewerOf(res).id, "class:subject", teacher.id, { name: schoolClass.name, subject, teacher: teacher.name });
  res.json({ ok: true });
});

/**
 * «Подключение школы» — how far the school is on the one path:
 * EDUVERSE creates the school and the director → the director creates classes → puts pupils in →
 * picks the class teacher → gives every subject a teacher → fills the timetable → adds books →
 * class teachers connect the parents. Only numbers, so the card shows what is done and what is next.
 */
router.get("/schools/:schoolId/setup-path", requireAuthenticatedRole(...STAFF), async (req, res) => {
  const schoolId = await staffSchool(req, res);
  if (!schoolId) return;
  const result = await db.execute(sql`
    select
      (select count(*) from school_members m join users u on u.id = m.user_id where m.school_id = ${schoolId} and m.role = 'teacher' and u.status = 'active')::int as teachers,
      (select count(*) from school_classes c where c.school_id = ${schoolId})::int as classes,
      (select count(*) from school_classes c where c.school_id = ${schoolId} and c.homeroom_teacher_id is not null)::int as "withHomeroom",
      (select count(distinct cm.user_id) from class_members cm join school_classes c on c.id = cm.class_id join users u on u.id = cm.user_id
         where c.school_id = ${schoolId} and cm.role = 'student' and u.status = 'active')::int as pupils,
      (select count(distinct cst.class_id) from class_subject_teachers cst where cst.school_id = ${schoolId})::int as "withSubjects",
      (select count(*) from timetable_slots ts where ts.school_id = ${schoolId})::int as slots,
      (select count(distinct pl.student_id) from parent_links pl join class_members cm on cm.user_id = pl.student_id and cm.role = 'student'
         join school_classes c on c.id = cm.class_id where c.school_id = ${schoolId})::int as "pupilsWithParent",
      (select count(*) from school_books b where b.school_id = ${schoolId})::int as books
  `);
  const row = (result.rows?.[0] ?? {}) as Record<string, number>;
  const n = (key: string) => Number(row[key] ?? 0);
  res.json({
    teachers: n("teachers"), classes: n("classes"), withHomeroom: n("withHomeroom"), pupils: n("pupils"),
    withSubjects: n("withSubjects"), slots: n("slots"), pupilsWithParent: n("pupilsWithParent"), books: n("books"),
  });
});

export default router;
