import { and, asc, count, eq } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import { db, schoolBookPartsTable, schoolBookPlansTable, schoolBooksTable, schoolCalendarTable, classesTable, schoolMembersTable, timetableSlotsTable, type AccountRole } from "@workspace/db";
import { requireAuthenticatedRole } from "./auth";
import { isGlobalAdminRole, isValidUuid } from "../lib/school-access";
import { writeAudit } from "../lib/audit";
import { isBookPart, readBookUrl } from "../lib/school-books";
import { SCENE_CATALOG, applyAnswer, countPdfPages, editTopic, nextBatch, noAnswer, outlinePrompt, parseJson, placeByQuarters, quarterWeeks, readBookFacts, readOutline, sameSubject, topicsPrompt, wrongBook, type PlanTopic, type SchoolYear, type StepTopic } from "../lib/book-plan";
import { askAboutPdf, bookReaderReady, dailyLimitReached, uploadPdf } from "../lib/book-reader";

/**
 * The school's own textbooks. The director or deputy adds a book (a link to a PDF, or a PDF file
 * up to 40 MB sent in parts of 2.5 MB, so every request stays small); everybody in the school
 * reads it in «Textbooks». Pupils see the books of their grade and the books without a grade.
 */
const router: IRouter = Router();

type Viewer = { id: string; role: AccountRole };
const viewerOf = (res: Response) => res.locals.authenticatedUser as Viewer;
const everyRole = ["student", "teacher", "parent", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"] as const;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** The cover picture: a small JPEG or PNG as a data: address (up to 150 KB). */
const COVER_MAX = 150 * 1024;
function readCover(value: unknown): string | null {
  if (typeof value !== "string" || value.length > COVER_MAX) return null;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : null;
}

export const BOOK_PART_BYTES = 2.5 * 1024 * 1024;
export const BOOK_MAX_BYTES = 40 * 1024 * 1024;
const BOOKS_PER_SCHOOL = 60;
const LANGUAGES = ["uz", "ru", "en"];

async function memberRole(viewer: Viewer, schoolId: string): Promise<string | null> {
  if (isGlobalAdminRole(viewer.role)) return "owner";
  const [row] = await db.select({ role: schoolMembersTable.role }).from(schoolMembersTable)
    .where(and(eq(schoolMembersTable.schoolId, schoolId), eq(schoolMembersTable.userId, viewer.id))).limit(1);
  return row?.role ?? null;
}
const canManage = (role: string | null) => role === "owner" || role === "school_director" || role === "school_admin";

router.get("/schools/:schoolId/books", requireAuthenticatedRole(...everyRole), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  if (!isValidUuid(schoolId)) { res.status(400).json({ error: "Invalid school." }); return; }
  const role = await memberRole(viewerOf(res), schoolId);
  if (!role) { res.status(403).json({ error: "You are not in this school." }); return; }
  const rows = await db.select({
    id: schoolBooksTable.id, title: schoolBooksTable.title, subject: schoolBooksTable.subject, grade: schoolBooksTable.grade,
    language: schoolBooksTable.language, kind: schoolBooksTable.kind, url: schoolBooksTable.url, size: schoolBooksTable.size,
    parts: schoolBooksTable.parts, status: schoolBooksTable.status, cover: schoolBooksTable.cover, createdAt: schoolBooksTable.createdAt,
  }).from(schoolBooksTable).where(eq(schoolBooksTable.schoolId, schoolId)).orderBy(asc(schoolBooksTable.grade), asc(schoolBooksTable.title));
  // A half-sent file is only seen by the people who manage the school (they can delete it).
  res.json({ canManage: canManage(role), books: rows.filter((row) => row.status === "ready" || canManage(role)) });
});

router.post("/schools/:schoolId/books", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  if (!isValidUuid(schoolId)) { res.status(400).json({ error: "Invalid school." }); return; }
  const viewer = viewerOf(res);
  if (!canManage(await memberRole(viewer, schoolId))) { res.status(403).json({ error: "Only the director or deputy adds books." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const title = clean(body.title, 160);
  if (title.length < 2) { res.status(400).json({ error: "Write the name of the book." }); return; }
  const gradeValue = Number(body.grade);
  const grade = Number.isInteger(gradeValue) && gradeValue >= 1 && gradeValue <= 11 ? gradeValue : null;
  const language = LANGUAGES.includes(String(body.language)) ? String(body.language) : "uz";
  const subject = clean(body.subject, 60);
  const cover = readCover(body.cover);
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(schoolBooksTable).where(eq(schoolBooksTable.schoolId, schoolId));
  if (total >= BOOKS_PER_SCHOOL) { res.status(400).json({ error: `A school keeps up to ${BOOKS_PER_SCHOOL} books. Delete an old one first.` }); return; }
  let values: typeof schoolBooksTable.$inferInsert;
  if (body.kind === "file") {
    const size = Number(body.size);
    if (!Number.isInteger(size) || size < 1 || size > BOOK_MAX_BYTES) { res.status(400).json({ error: "The PDF must be up to 40 MB." }); return; }
    values = { schoolId, title, subject, grade, language, kind: "file", size, parts: Math.ceil(size / BOOK_PART_BYTES), status: "uploading", cover, createdBy: viewer.id };
  } else {
    const url = readBookUrl(body.url);
    if (!url) { res.status(400).json({ error: "Paste a link that starts with https://" }); return; }
    values = { schoolId, title, subject, grade, language, kind: "link", url, status: "ready", createdBy: viewer.id };
  }
  const [row] = await db.insert(schoolBooksTable).values(values).returning({ id: schoolBooksTable.id, parts: schoolBooksTable.parts });
  await writeAudit(schoolId, viewer.id, "book:add", null, { title, kind: values.kind });
  res.status(201).json({ id: row!.id, parts: row!.parts, partBytes: BOOK_PART_BYTES });
});

async function bookOf(schoolId: string, bookId: string) {
  if (!isValidUuid(schoolId) || !isValidUuid(bookId)) return null;
  const [row] = await db.select().from(schoolBooksTable).where(and(eq(schoolBooksTable.id, bookId), eq(schoolBooksTable.schoolId, schoolId))).limit(1);
  return row ?? null;
}

router.put("/schools/:schoolId/books/:bookId/parts/:position", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const book = await bookOf(schoolId, String(req.params.bookId));
  if (!book || book.kind !== "file") { res.status(404).json({ error: "Book not found." }); return; }
  if (!canManage(await memberRole(viewerOf(res), schoolId))) { res.status(403).json({ error: "Only the director or deputy adds books." }); return; }
  const position = Number(req.params.position);
  const data = isRecord(req.body) && typeof req.body.data === "string" ? req.body.data : "";
  if (!Number.isInteger(position) || position < 0 || position >= book.parts) { res.status(400).json({ error: "Wrong part." }); return; }
  // Base64 only, and not bigger than one part.
  if (!isBookPart(data, BOOK_PART_BYTES)) { res.status(400).json({ error: "Wrong part." }); return; }
  if (position === 0 && !Buffer.from(data.slice(0, 8), "base64").toString("latin1").startsWith("%PDF")) { res.status(400).json({ error: "This is not a PDF file." }); return; }
  await db.insert(schoolBookPartsTable).values({ bookId: book.id, position, data })
    .onConflictDoUpdate({ target: [schoolBookPartsTable.bookId, schoolBookPartsTable.position], set: { data } });
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(schoolBookPartsTable).where(eq(schoolBookPartsTable.bookId, book.id));
  const ready = total >= book.parts;
  if (ready && book.status !== "ready") await db.update(schoolBooksTable).set({ status: "ready" }).where(eq(schoolBooksTable.id, book.id));
  res.json({ received: total, ready });
});

router.get("/schools/:schoolId/books/:bookId/parts/:position", requireAuthenticatedRole(...everyRole), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const book = await bookOf(schoolId, String(req.params.bookId));
  if (!book || book.kind !== "file") { res.status(404).json({ error: "Book not found." }); return; }
  if (!(await memberRole(viewerOf(res), schoolId))) { res.status(403).json({ error: "You are not in this school." }); return; }
  const position = Number(req.params.position);
  if (!Number.isInteger(position)) { res.status(400).json({ error: "Wrong part." }); return; }
  const [part] = await db.select({ data: schoolBookPartsTable.data }).from(schoolBookPartsTable)
    .where(and(eq(schoolBookPartsTable.bookId, book.id), eq(schoolBookPartsTable.position, position))).limit(1);
  if (!part) { res.status(404).json({ error: "Part not found." }); return; }
  res.setHeader("Cache-Control", "private, max-age=86400");
  res.json({ data: part.data, parts: book.parts });
});

/** The director corrects a book: its name, subject, grade, language or cover. */
router.patch("/schools/:schoolId/books/:bookId", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const book = await bookOf(schoolId, String(req.params.bookId));
  if (!book) { res.status(404).json({ error: "Book not found." }); return; }
  const viewer = viewerOf(res);
  if (!canManage(await memberRole(viewer, schoolId))) { res.status(403).json({ error: "Only the director or deputy changes books." }); return; }
  const body = isRecord(req.body) ? req.body : {};
  const set: Partial<typeof schoolBooksTable.$inferInsert> = {};
  if (body.title !== undefined) { const title = clean(body.title, 160); if (title.length < 2) { res.status(400).json({ error: "Write the name of the book." }); return; } set.title = title; }
  if (body.subject !== undefined) set.subject = clean(body.subject, 60);
  if (body.grade !== undefined) { const value = Number(body.grade); set.grade = Number.isInteger(value) && value >= 1 && value <= 11 ? value : null; }
  if (body.language !== undefined && LANGUAGES.includes(String(body.language))) set.language = String(body.language);
  if (body.cover !== undefined) { const cover = readCover(body.cover); if (body.cover && !cover) { res.status(400).json({ error: "The cover must be a picture up to 150 KB." }); return; } set.cover = cover; }
  if (!Object.keys(set).length) { res.status(400).json({ error: "Nothing to change." }); return; }
  await db.update(schoolBooksTable).set(set).where(eq(schoolBooksTable.id, book.id));
  await writeAudit(schoolId, viewer.id, "book:edit", null, { title: set.title ?? book.title });
  res.json({ ok: true });
});

router.delete("/schools/:schoolId/books/:bookId", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  const book = await bookOf(schoolId, String(req.params.bookId));
  if (!book) { res.status(404).json({ error: "Book not found." }); return; }
  const viewer = viewerOf(res);
  if (!canManage(await memberRole(viewer, schoolId))) { res.status(403).json({ error: "Only the director or deputy removes books." }); return; }
  await db.delete(schoolBooksTable).where(eq(schoolBooksTable.id, book.id));
  await writeAudit(schoolId, viewer.id, "book:remove", null, { title: book.title });
  res.json({ ok: true });
});

/* -------------------------------------------------------------------------- */
/* Lesson plan from the book: the platform reads the PDF and prepares topics.   */
/* -------------------------------------------------------------------------- */

// Each request must end within the hosting limit (60 s), so a step does little: give the PDF, or
// read the contents, or prepare three topics.
// Two topics a step: three often took longer than the reader's time (checked on real books, 17 Dec).
const TOPICS_PER_STEP = 2;
const running = new Set<string>();
type Plan = typeof schoolBookPlansTable.$inferSelect;

router.get("/schools/:schoolId/book-plans", requireAuthenticatedRole(...everyRole), async (req, res) => {
  const schoolId = String(req.params.schoolId);
  if (!isValidUuid(schoolId)) { res.status(400).json({ error: "Invalid school." }); return; }
  if (!(await memberRole(viewerOf(res), schoolId))) { res.status(403).json({ error: "You are not in this school." }); return; }
  const rows = await db.select({
    bookId: schoolBookPlansTable.bookId, status: schoolBookPlansTable.status, lessonsPerWeek: schoolBookPlansTable.lessonsPerWeek,
    pages: schoolBookPlansTable.pages, topics: schoolBookPlansTable.topics, error: schoolBookPlansTable.error, updatedAt: schoolBookPlansTable.updatedAt,
    paceAuto: schoolBookPlansTable.paceAuto,
    title: schoolBooksTable.title, subject: schoolBooksTable.subject, grade: schoolBooksTable.grade, language: schoolBooksTable.language, parts: schoolBooksTable.parts,
  }).from(schoolBookPlansTable).innerJoin(schoolBooksTable, eq(schoolBooksTable.id, schoolBookPlansTable.bookId))
    .where(eq(schoolBookPlansTable.schoolId, schoolId));
  res.json({ canBuild: bookReaderReady(), plans: rows, scenes: SCENE_CATALOG });
});

async function managerBook(req: { params: Record<string, unknown> }, res: Response) {
  const schoolId = String(req.params.schoolId);
  const book = await bookOf(schoolId, String(req.params.bookId));
  if (!book) { res.status(404).json({ error: "Book not found." }); return null; }
  if (!canManage(await memberRole(viewerOf(res), schoolId))) { res.status(403).json({ error: "Only the director or deputy prepares lessons from a book." }); return null; }
  return book;
}

/** School weeks of each quarter from the school's calendar (holidays cut out). */
async function weeksOf(schoolId: string): Promise<number[]> {
  const [row] = await db.select({ quarters: schoolCalendarTable.quarters, holidays: schoolCalendarTable.holidays }).from(schoolCalendarTable).where(eq(schoolCalendarTable.schoolId, schoolId)).limit(1);
  return quarterWeeks(row ? ({ quarters: row.quarters, holidays: row.holidays } as SchoolYear) : null);
}

/**
 * Lessons a week of a book's subject, from the timetable: the most any class of that grade has.
 * Null when the timetable has none yet.
 */
async function timetablePerWeek(schoolId: string, subject: string, grade: number | null): Promise<number | null> {
  if (!subject) return null;
  const rows = await db.select({ classId: timetableSlotsTable.classId, subject: timetableSlotsTable.subject, grade: classesTable.grade })
    .from(timetableSlotsTable).innerJoin(classesTable, eq(classesTable.id, timetableSlotsTable.classId))
    .where(eq(timetableSlotsTable.schoolId, schoolId));
  const perClass = new Map<string, number>();
  for (const row of rows) {
    if (!sameSubject(row.subject, subject)) continue;
    if (grade && row.grade !== grade) continue;
    perClass.set(row.classId, (perClass.get(row.classId) ?? 0) + 1);
  }
  const most = Math.max(0, ...perClass.values());
  return most > 0 ? Math.min(10, most) : null;
}

/**
 * The school's timetable changed: plans that follow the timetable take its lessons a week (the
 * most any class of the book's grade has) and are placed by quarters again.
 */
export async function retimeSchool(schoolId: string): Promise<void> {
  const weeks = await weeksOf(schoolId);
  const plans = await db.select({ id: schoolBookPlansTable.id, topics: schoolBookPlansTable.topics, lessonsPerWeek: schoolBookPlansTable.lessonsPerWeek, paceAuto: schoolBookPlansTable.paceAuto, subject: schoolBooksTable.subject, grade: schoolBooksTable.grade })
    .from(schoolBookPlansTable).innerJoin(schoolBooksTable, eq(schoolBooksTable.id, schoolBookPlansTable.bookId))
    .where(eq(schoolBookPlansTable.schoolId, schoolId));
  for (const plan of plans) {
    if (!plan.paceAuto) continue;
    const perWeek = await timetablePerWeek(schoolId, plan.subject, plan.grade);
    if (!perWeek || perWeek === plan.lessonsPerWeek) continue;
    const topics = plan.topics as PlanTopic[];
    await db.update(schoolBookPlansTable).set({ lessonsPerWeek: perWeek, topics: topics.length ? placeByQuarters(topics, perWeek, weeks) : topics, updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
  }
}

/** The school's calendar changed: every book plan is placed by quarters again. */
export async function replanSchool(schoolId: string): Promise<void> {
  const weeks = await weeksOf(schoolId);
  const plans = await db.select({ id: schoolBookPlansTable.id, topics: schoolBookPlansTable.topics, lessonsPerWeek: schoolBookPlansTable.lessonsPerWeek })
    .from(schoolBookPlansTable).where(eq(schoolBookPlansTable.schoolId, schoolId));
  for (const plan of plans) {
    const topics = plan.topics as PlanTopic[];
    if (!topics.length) continue;
    await db.update(schoolBookPlansTable).set({ topics: placeByQuarters(topics, plan.lessonsPerWeek, weeks), updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
  }
}

/** Starts (or starts again) the plan of a book. The page then calls «step» until it is ready. */
router.post("/schools/:schoolId/books/:bookId/plan", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const book = await managerBook(req, res);
  if (!book) return;
  if (book.kind !== "file" || book.status !== "ready") { res.status(400).json({ error: "Lessons are prepared from a PDF file that is fully sent." }); return; }
  if (!bookReaderReady()) { res.status(503).json({ error: "Reading books is not switched on yet." }); return; }
  // Lessons a week: as asked, else from the timetable, else two.
  const asked = Math.round(Number(isRecord(req.body) ? req.body.lessonsPerWeek : NaN));
  const perWeek = Number.isInteger(asked) && asked >= 1 && asked <= 10 ? asked : (await timetablePerWeek(book.schoolId, book.subject, book.grade)) ?? 2;
  const viewer = viewerOf(res);
  const fresh = { status: "outline", lessonsPerWeek: perWeek, paceAuto: !(Number.isInteger(asked) && asked >= 1 && asked <= 10), topics: [], error: null, createdBy: viewer.id, updatedAt: new Date() };
  await db.insert(schoolBookPlansTable).values({ bookId: book.id, schoolId: book.schoolId, ...fresh })
    .onConflictDoUpdate({ target: schoolBookPlansTable.bookId, set: fresh });
  await writeAudit(book.schoolId, viewer.id, "book:plan", null, { title: book.title });
  res.status(201).json({ status: "outline", done: 0, total: 0 });
});

/** Gives the PDF to the reader when it has no fresh copy. */
const fileIsFresh = (plan: Plan) => Boolean(plan.fileUri && plan.fileUntil && plan.fileUntil.getTime() > Date.now() + 10 * 60 * 1000);
async function ensureFile(plan: Plan, book: typeof schoolBooksTable.$inferSelect): Promise<string | null> {
  if (fileIsFresh(plan)) return plan.fileUri;
  const parts = await db.select({ data: schoolBookPartsTable.data }).from(schoolBookPartsTable)
    .where(eq(schoolBookPartsTable.bookId, book.id)).orderBy(asc(schoolBookPartsTable.position));
  if (parts.length < book.parts) return null;
  const pdf = Buffer.concat(parts.map((part) => Buffer.from(part.data, "base64")));
  const stored = await uploadPdf(pdf, `${book.title}.pdf`);
  if (!stored) return null;
  await db.update(schoolBookPlansTable).set({ fileUri: stored.uri, fileUntil: stored.until, pages: countPdfPages(pdf) || plan.pages }).where(eq(schoolBookPlansTable.id, plan.id));
  plan.fileUri = stored.uri; plan.fileUntil = stored.until; plan.pages = countPdfPages(pdf) || plan.pages;
  return stored.uri;
}

async function ask(plan: Plan, book: typeof schoolBooksTable.$inferSelect, prompt: string, maxTokens: number): Promise<string | null> {
  let uri = await ensureFile(plan, book);
  if (!uri) return null;
  let answer = await askAboutPdf(uri, prompt, maxTokens);
  if (answer.expired) {
    plan.fileUntil = null;
    uri = await ensureFile(plan, book);
    if (!uri) return null;
    answer = await askAboutPdf(uri, prompt, maxTokens);
  }
  return answer.text;
}

/** Today's reading allowance is used up: the plan waits (it goes on by itself on a later visit). */
async function limitReached(planId: string, res: Response): Promise<void> {
  await db.update(schoolBookPlansTable).set({ error: "daily-limit", updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, planId));
  res.status(429).json({ error: "daily-limit" });
}

const progressOf = (topics: PlanTopic[]) => ({ done: topics.filter((item) => item.ready).length, total: topics.length });

/** One short step: first the table of contents, then a few topics at a time. */
router.post("/schools/:schoolId/books/:bookId/plan/step", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const book = await managerBook(req, res);
  if (!book) return;
  const [plan] = await db.select().from(schoolBookPlansTable).where(eq(schoolBookPlansTable.bookId, book.id)).limit(1);
  if (!plan) { res.status(404).json({ error: "Start preparing the lessons first." }); return; }
  if (plan.status === "ready") { res.json({ status: "ready", ...progressOf(plan.topics as PlanTopic[]) }); return; }
  if (running.has(book.id)) { res.status(409).json({ error: "The book is being read now. Wait a little." }); return; }
  running.add(book.id);
  try {
    if (!fileIsFresh(plan)) {
      // Giving a big PDF takes a while: it is a step of its own.
      if (!(await ensureFile(plan, book))) { res.status(502).json({ error: "The book could not be read now. Try again in a minute." }); return; }
      res.json({ status: plan.status === "failed" && (plan.topics as PlanTopic[]).length === 0 ? "outline" : plan.status, ...progressOf(plan.topics as PlanTopic[]) });
      return;
    }
    if (plan.status === "outline" || (plan.status === "failed" && (plan.topics as PlanTopic[]).length === 0)) {
      const raw = await ask(plan, book, outlinePrompt(book), 24000);
      const parsed = parseJson(raw);
      // Another book than the director said (another subject or grade): stop, say what it is.
      const facts = readBookFacts(parsed);
      if (wrongBook(facts, book)) {
        await db.update(schoolBookPlansTable).set({ status: "failed", error: `wrong-book:${JSON.stringify(facts)}`, updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
        res.status(422).json({ error: "This PDF looks like another book.", facts });
        return;
      }
      // The real title from the cover replaces the name made up from the subject and grade.
      if (facts?.title && facts.title.length >= 3) await db.update(schoolBooksTable).set({ title: facts.title }).where(eq(schoolBooksTable.id, book.id));
      const topics = placeByQuarters(readOutline(parsed, book.id, plan.pages), plan.lessonsPerWeek, await weeksOf(book.schoolId));
      if (topics.length === 0) {
        // No answer at all (the reader is overloaded): stay at «outline» and try again later;
        // an answer without topics means the book cannot be read: wait for the director.
        if (!raw && dailyLimitReached()) { await limitReached(plan.id, res); return; }
        await db.update(schoolBookPlansTable).set(raw ? { status: "failed", error: "no-topics", updatedAt: new Date() } : { error: "no-answer", updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
        res.status(502).json({ error: raw ? "No lesson topics were found in this book." : "The book could not be read now. Try again in a minute." });
        return;
      }
      await db.update(schoolBookPlansTable).set({ status: "topics", topics, error: null, updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
      res.json({ status: "topics", ...progressOf(topics) });
      return;
    }
    const topics = plan.topics as StepTopic[];
    const batch = nextBatch(topics, TOPICS_PER_STEP);
    if (batch.length) {
      // 12k tokens is plenty for two topics and stops an answer that loops from eating the step.
      const raw = parseJson(await ask(plan, book, topicsPrompt(book, batch), 12000));
      const answers = isRecord(raw) && Array.isArray(raw.topics) ? raw.topics : Array.isArray(raw) ? raw : [];
      // No answer (the reader is overloaded): the topics are not marked done; after two misses they
      // are asked one by one, and one that never gets an answer keeps its title only.
      if (answers.length === 0) {
        if (dailyLimitReached()) { await limitReached(plan.id, res); return; }
        const closed = noAnswer(batch);
        const status = topics.every((item) => item.ready) ? "ready" : "topics";
        await db.update(schoolBookPlansTable).set({ status, topics, updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
        if (closed) res.json({ status, ...progressOf(topics) });
        else res.status(502).json({ error: "The book could not be read now. Try again in a minute.", ...progressOf(topics) });
        return;
      }
      for (const topic of batch) {
        // A topic left out of (or weak in) two real answers keeps what came; the director can correct it.
        applyAnswer(topic, answers.find((item) => isRecord(item) && Number(item.n) === topic.n), book.language);
      }
    }
    const status = topics.every((item) => item.ready) ? "ready" : "topics";
    await db.update(schoolBookPlansTable).set({ status, topics, error: null, updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
    res.json({ status, ...progressOf(topics) });
  } finally {
    running.delete(book.id);
  }
});

/** Lessons a week changed: the topics are placed by quarters again. */
router.put("/schools/:schoolId/books/:bookId/plan", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const book = await managerBook(req, res);
  if (!book) return;
  const [plan] = await db.select().from(schoolBookPlansTable).where(eq(schoolBookPlansTable.bookId, book.id)).limit(1);
  if (!plan) { res.status(404).json({ error: "No plan yet." }); return; }
  // {auto: true}: lessons a week follow the timetable again.
  const auto = isRecord(req.body) && req.body.auto === true;
  const perWeek = auto
    ? (await timetablePerWeek(book.schoolId, book.subject, book.grade)) ?? plan.lessonsPerWeek
    : Math.round(Number(isRecord(req.body) ? req.body.lessonsPerWeek : NaN));
  if (!Number.isInteger(perWeek) || perWeek < 1 || perWeek > 10) { res.status(400).json({ error: "Lessons a week: from 1 to 10." }); return; }
  const topics = placeByQuarters(plan.topics as PlanTopic[], perWeek, await weeksOf(book.schoolId));
  await db.update(schoolBookPlansTable).set({ lessonsPerWeek: perWeek, paceAuto: auto, topics, updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
  res.json({ lessonsPerWeek: perWeek, paceAuto: auto, topics });
});

/** The director corrects one prepared topic by hand (title, idea, questions, test, homework, 3D). */
router.put("/schools/:schoolId/books/:bookId/plan/topics/:n", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const book = await managerBook(req, res);
  if (!book) return;
  const [plan] = await db.select().from(schoolBookPlansTable).where(eq(schoolBookPlansTable.bookId, book.id)).limit(1);
  if (!plan) { res.status(404).json({ error: "No plan yet." }); return; }
  const n = Number(req.params.n);
  const topics = plan.topics as PlanTopic[];
  const topic = topics.find((item) => item.n === n);
  if (!topic) { res.status(404).json({ error: "Topic not found." }); return; }
  const error = editTopic(topic, req.body);
  if (error) { res.status(400).json({ error }); return; }
  const status = plan.status === "topics" && topics.every((item) => item.ready) ? "ready" : plan.status;
  await db.update(schoolBookPlansTable).set({ topics, status, updatedAt: new Date() }).where(eq(schoolBookPlansTable.id, plan.id));
  await writeAudit(book.schoolId, viewerOf(res).id, "book:topic", null, { title: book.title, n });
  res.json({ topic });
});

router.delete("/schools/:schoolId/books/:bookId/plan", requireAuthenticatedRole("school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"), async (req, res) => {
  const book = await managerBook(req, res);
  if (!book) return;
  await db.delete(schoolBookPlansTable).where(eq(schoolBookPlansTable.bookId, book.id));
  res.json({ ok: true });
});

export default router;
