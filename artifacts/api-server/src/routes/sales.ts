import { createHash } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import { db, schoolLeadsTable, schoolMembersTable, usersTable, type AccountRole } from "@workspace/db";
import { createRateLimiter, requireAllowedOrigin, requireAuthenticatedRole } from "./auth";
import { isGlobalAdminRole, isValidUuid } from "../lib/school-access";
import { pushNotice } from "../lib/inbox";
import { mailConfigured, sendMail } from "../lib/mailer";
import { escapeHtml } from "../lib/notify";
import { runDueDigests, sendDirectorReport } from "../lib/digests";
import { logger } from "../lib/logger";

/*
 * Selling EDUVERSE to schools:
 *  - the public page /for-schools: what the demo looks like and a request from a school;
 *  - the owner's list of these requests;
 *  - the director's weekly report "send now";
 *  - an optional cron call for the regular reports.
 */

const router: IRouter = Router();
type Viewer = { id: string; role: AccountRole };
const viewerOf = (res: Response) => res.locals.authenticatedUser as Viewer;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "");
const OWNER_ROLES = ["education_admin", "ministry_admin", "platform_superadmin"] as const;
const LEAD_STATUSES = ["new", "called", "pilot", "won", "lost"];

const leadLimiter = createRateLimiter(5, 60 * 60 * 1000, "Too many requests. Try again in an hour.", "school-lead");
const reportLimiter = createRateLimiter(6, 60 * 60 * 1000, "The report was already sent. Try again later.", "weekly-report-now");

/** What the public page needs: is there a demo site to open. */
router.get("/public/sales", (_req, res) => {
  const here = process.env.PUBLIC_DEMO === "1";
  const url = here ? "" : (process.env.PUBLIC_DEMO_URL ?? "https://eduverse-demo-two.vercel.app").replace(/\/+$/, "");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json({ demo: here ? "here" : url ? "link" : "none", demoUrl: url });
});

/** A school asks for EDUVERSE: saved for the owner, who gets it in the bell, Telegram and e-mail. */
router.post("/public/school-leads", requireAllowedOrigin, leadLimiter, async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  // A hidden field people never fill: bots do.
  if (str(body.website, 100)) { res.status(201).json({ ok: true }); return; }
  const name = str(body.name, 80);
  const phone = str(body.phone, 30);
  const schoolName = str(body.schoolName, 120);
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2 || schoolName.length < 2 || digits.length < 9 || digits.length > 15) {
    res.status(400).json({ error: "Write your name, the school and a phone number." });
    return;
  }
  const pupilsRaw = Number(body.pupils);
  const lead = {
    name, phone, schoolName,
    role: str(body.role, 40) || null,
    city: str(body.city, 80) || null,
    pupils: Number.isInteger(pupilsRaw) && pupilsRaw > 0 && pupilsRaw < 20000 ? pupilsRaw : null,
    message: str(body.message, 600) || null,
    ipHash: createHash("sha256").update(`${req.ip ?? ""}:eduverse-lead`).digest("hex").slice(0, 32),
  };
  const [row] = await db.insert(schoolLeadsTable).values(lead).returning({ id: schoolLeadsTable.id });
  try {
    const owners = await db.select({ id: usersTable.id, email: usersTable.email, googleEmail: usersTable.googleEmail }).from(usersTable).where(eq(usersTable.role, "platform_superadmin"));
    const title = `Новая заявка школы · ${schoolName}`;
    const text = [`${name}${lead.role ? ` (${lead.role})` : ""}`, `Тел.: ${phone}`, lead.city ? `Город: ${lead.city}` : "", lead.pupils ? `Учеников: ${lead.pupils}` : "", lead.message ?? ""].filter(Boolean).join("\n");
    await pushNotice(owners.map((owner) => owner.id), "announcements", title, text, "/admin?tab=leads", { telegram: true });
    if (mailConfigured()) {
      const html = `<div style="font-family:sans-serif;font-size:16px;line-height:1.5"><p><b>${escapeHtml(title)}</b></p><p>${escapeHtml(text).replace(/\n/g, "<br>")}</p></div>`;
      const addresses = [...new Set(owners.map((owner) => (owner.email || owner.googleEmail || "").trim()).filter((mail) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)))];
      await Promise.all(addresses.map((address) => sendMail(address, title, html)));
    }
  } catch (error) {
    logger.warn({ err: error }, "school lead notice not sent");
  }
  res.status(201).json({ ok: true, id: row?.id });
});

router.get("/admin/school-leads", requireAuthenticatedRole(...OWNER_ROLES), async (_req, res) => {
  const rows = await db.select().from(schoolLeadsTable).orderBy(desc(schoolLeadsTable.createdAt)).limit(300);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ leads: rows.map(({ ipHash: _ip, ...rest }) => rest) });
});

router.put("/admin/school-leads/:id", requireAuthenticatedRole(...OWNER_ROLES), async (req, res) => {
  const id = String(req.params.id ?? "");
  const status = isRecord(req.body) ? String(req.body.status ?? "") : "";
  if (!isValidUuid(id) || !LEAD_STATUSES.includes(status)) { res.status(400).json({ error: "Invalid request." }); return; }
  const [row] = await db.update(schoolLeadsTable).set({ status, updatedAt: new Date() }).where(eq(schoolLeadsTable.id, id)).returning({ id: schoolLeadsTable.id });
  if (!row) { res.status(404).json({ error: "Not found." }); return; }
  res.json({ ok: true });
});

/** The director or deputy gets this week's report now (Telegram and e-mail). */
router.post("/schools/:schoolId/weekly-report/send", requireAuthenticatedRole("school_director", "school_admin", ...OWNER_ROLES), reportLimiter, async (req, res) => {
  const schoolId = String(req.params.schoolId ?? "");
  if (!isValidUuid(schoolId)) { res.status(400).json({ error: "Invalid school." }); return; }
  const viewer = viewerOf(res);
  if (!isGlobalAdminRole(viewer.role)) {
    const [member] = await db.select({ role: schoolMembersTable.role }).from(schoolMembersTable)
      .where(and(eq(schoolMembersTable.schoolId, schoolId), eq(schoolMembersTable.userId, viewer.id), inArray(schoolMembersTable.role, ["school_director", "school_admin"]))).limit(1);
    if (!member) { res.status(403).json({ error: "Only the school administration gets this report." }); return; }
  }
  const result = await sendDirectorReport(schoolId, [viewer.id], false);
  res.json(result);
});

/** For an outside timer (optional): sends the due reports. Needs the CRON_SECRET header. */
router.get("/cron/digests", async (req, res) => {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16 || req.get("authorization") !== `Bearer ${secret}`) { res.status(401).json({ error: "No." }); return; }
  await runDueDigests(8000, true);
  res.json({ ok: true });
});

export default router;
