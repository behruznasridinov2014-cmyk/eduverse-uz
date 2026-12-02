import { and, asc, count, eq } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import { db, schoolBookPartsTable, schoolBooksTable, schoolMembersTable, type AccountRole } from "@workspace/db";
import { requireAuthenticatedRole } from "./auth";
import { isGlobalAdminRole, isValidUuid } from "../lib/school-access";
import { writeAudit } from "../lib/audit";
import { isBookPart, readBookUrl } from "../lib/school-books";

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
    parts: schoolBooksTable.parts, status: schoolBooksTable.status, createdAt: schoolBooksTable.createdAt,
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
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(schoolBooksTable).where(eq(schoolBooksTable.schoolId, schoolId));
  if (total >= BOOKS_PER_SCHOOL) { res.status(400).json({ error: `A school keeps up to ${BOOKS_PER_SCHOOL} books. Delete an old one first.` }); return; }
  let values: typeof schoolBooksTable.$inferInsert;
  if (body.kind === "file") {
    const size = Number(body.size);
    if (!Number.isInteger(size) || size < 1 || size > BOOK_MAX_BYTES) { res.status(400).json({ error: "The PDF must be up to 40 MB." }); return; }
    values = { schoolId, title, subject, grade, language, kind: "file", size, parts: Math.ceil(size / BOOK_PART_BYTES), status: "uploading", createdBy: viewer.id };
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

export default router;
