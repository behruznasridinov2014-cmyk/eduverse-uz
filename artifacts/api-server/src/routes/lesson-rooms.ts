import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import { randomBytes } from "node:crypto";
import {
  classMembersTable,
  classesTable,
  db,
  lessonRoomParticipantsTable,
  lessonRoomSignalsTable,
  lessonRoomsTable,
  lessonTopicsTable,
  quizAttemptsTable,
  schoolMembersTable,
  usersTable,
  type AccountRole,
} from "@workspace/db";
import { pushNotice, studentsOfClasses, teacherClassIds, withParents } from "../lib/inbox";
import { escapeHtml, notifyUsers, tl } from "../lib/notify";
import { createRateLimiter, requireAuthenticatedRole } from "./auth";
import { logger } from "../lib/logger";
import { userPlan } from "../lib/plans";
import {
  canManageClass,
  cleanText,
  isGlobalAdminRole,
  isValidUuid,
} from "../lib/school-access";

const router: IRouter = Router();
// Paid outside services (AI, video and 3D search): a limit per session against scripted abuse.
const aiLimiter = createRateLimiter(60, 10 * 60 * 1000, "Too many requests. Wait a few minutes.", "ai-heavy", (req: { cookies?: Record<string, unknown>; ip?: string }) => {
  const token = req.cookies?.["eduverse.sid"];
  return typeof token === "string" && token ? `sid:${token.slice(0, 64)}` : `ip:${req.ip ?? "unknown"}`;
});


type RequestUser = { id: string; role: AccountRole };

function user(res: Response): RequestUser {
  return res.locals.authenticatedUser as RequestUser;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(body: unknown, key: string, maxLength = 200): string | undefined {
  if (!isRecord(body)) return undefined;
  return cleanText(body[key], maxLength);
}

function roomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i += 1) code += alphabet[bytes[i]! % alphabet.length];
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

/* -------------------------------------------------------------------------- */
/* WebRTC signalling (stored in PostgreSQL)                                    */
/* -------------------------------------------------------------------------- */

/**
 * Signalling messages are persisted in PostgreSQL with a monotonic `seq`
 * cursor so the WebRTC mesh works across serverless invocations (Vercel) as
 * well as long-lived servers. Every message is addressed to a specific
 * participant or the whole room and expires after a few minutes.
 */
type SignalMessage = {
  seq: number;
  from: string;
  to: string | "all";
  kind: "offer" | "answer" | "ice" | "chat" | "control";
  payload: unknown;
  at: number;
};

const SIGNAL_TTL_MS = 5 * 60 * 1000;

async function appendSignal(
  roomId: string,
  message: Omit<SignalMessage, "seq" | "at">,
): Promise<void> {
  try {
    await db.insert(lessonRoomSignalsTable).values({
      roomId,
      fromId: message.from,
      to: message.to,
      kind: message.kind,
      payload:
        message.payload === undefined || message.payload === null
          ? {}
          : (message.payload as Record<string, unknown>),
    });
    if (Math.random() < 0.15) {
      const cutoff = new Date(Date.now() - SIGNAL_TTL_MS);
      await db
        .delete(lessonRoomSignalsTable)
        .where(lt(lessonRoomSignalsTable.createdAt, cutoff));
    }
  } catch (error) {
    // A dropped signalling message breaks the peer connection, so it has to be
    // visible in the logs instead of disappearing silently.
    logger.error({ err: error, roomId, kind: message.kind }, "cannot store lesson signal");
  }
}

async function readSignals(
  roomId: string,
  since: number,
  viewerId: string,
): Promise<SignalMessage[]> {
  const rows = await db
    .select({
      seq: lessonRoomSignalsTable.seq,
      fromId: lessonRoomSignalsTable.fromId,
      to: lessonRoomSignalsTable.to,
      kind: lessonRoomSignalsTable.kind,
      payload: lessonRoomSignalsTable.payload,
      at: lessonRoomSignalsTable.createdAt,
    })
    .from(lessonRoomSignalsTable)
    .where(
      and(
        eq(lessonRoomSignalsTable.roomId, roomId),
        gt(lessonRoomSignalsTable.seq, since),
        ne(lessonRoomSignalsTable.fromId, viewerId),
        or(eq(lessonRoomSignalsTable.to, "all"), eq(lessonRoomSignalsTable.to, viewerId)),
      ),
    )
    .orderBy(asc(lessonRoomSignalsTable.seq))
    .limit(200);
  return rows.map((row) => ({
    seq: row.seq,
    from: row.fromId,
    to: row.to,
    kind: row.kind as SignalMessage["kind"],
    payload: row.payload,
    at: new Date(row.at).getTime(),
  }));
}

async function dropSignals(roomId: string): Promise<void> {
  try {
    await db.delete(lessonRoomSignalsTable).where(eq(lessonRoomSignalsTable.roomId, roomId));
  } catch (error) {
    logger.error({ err: error, roomId }, "cannot clear lesson signals");
  }
}

/* -------------------------------------------------------------------------- */
/* Authorization helpers                                                       */
/* -------------------------------------------------------------------------- */

async function schoolRole(userId: string, schoolId: string): Promise<string | null> {
  const [row] = await db
    .select({ role: schoolMembersTable.role })
    .from(schoolMembersTable)
    .where(and(eq(schoolMembersTable.schoolId, schoolId), eq(schoolMembersTable.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

async function classRole(userId: string, classId: string): Promise<string | null> {
  const [row] = await db
    .select({ role: classMembersTable.role })
    .from(classMembersTable)
    .where(and(eq(classMembersTable.classId, classId), eq(classMembersTable.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

async function canManage(userId: string, role: AccountRole, classId: string | null): Promise<boolean> {
  if (isGlobalAdminRole(role)) return true;
  if (!classId) {
    // Without a class there is nothing to manage — the host of the room is
    // checked separately, otherwise any teacher could end or grade a room of
    // another school.
    return false;
  }
  const [ctx] = await db
    .select({ schoolId: classesTable.schoolId })
    .from(classesTable)
    .where(eq(classesTable.id, classId))
    .limit(1);
  if (!ctx) return false;
  const [sRole, cRole] = await Promise.all([
    schoolRole(userId, ctx.schoolId),
    classRole(userId, classId),
  ]);
  return canManageClass(role, sRole, cRole);
}

/**
 * Membership check for a lesson room.
 *
 * Without it every signed-in account could read the chat, the participants and
 * the results of every other school's lesson, and could join a room it does
 * not belong to.
 */
async function isParticipant(userId: string, roomId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: lessonRoomParticipantsTable.id })
    .from(lessonRoomParticipantsTable)
    .where(
      and(
        eq(lessonRoomParticipantsTable.roomId, roomId),
        eq(lessonRoomParticipantsTable.userId, userId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Membership check for a lesson room.
 *
 * Without it every signed-in account could read the chat, the participants and
 * the results of every other school's lesson, and could join a room it does
 * not belong to.
 */
/**
 * Who may open a lesson room.
 *
 * With a class the teacher has to manage that class. Without a class the room
 * is an open room (the join code is the secret) and every teacher of the
 * platform may open one.
 */
async function canOpenRoom(userId: string, role: AccountRole, classId: string | null): Promise<boolean> {
  if (classId) return canManage(userId, role, classId);
  if (isGlobalAdminRole(role)) return true;
  return role === "teacher" || role === "school_director" || role === "school_admin";
}

/**
 * Membership check for a lesson room.
 *
 * Without it every signed-in account could read the chat, the participants and
 * the results of every other school's lesson, and could join a room it does
 * not belong to.
 */
async function canAccessRoom(viewer: RequestUser, room: { id: string; hostId: string; classId: string | null; schoolId: string | null }): Promise<boolean> {
  if (room.hostId === viewer.id) return true;
  if (isGlobalAdminRole(viewer.role)) return true;
  if (room.classId && (await classRole(viewer.id, room.classId))) return true;
  if (room.schoolId && (await schoolRole(viewer.id, room.schoolId))) return true;
  // A room without a class and without a school is an open room: the join code
  // is the secret. Everybody who joined it stays a participant.
  if (!room.classId && !room.schoolId && (await isParticipant(viewer.id, room.id))) return true;
  return false;
}

async function roomById(roomId: string) {
  if (!isValidUuid(roomId)) return null;
  const [row] = await db
    .select()
    .from(lessonRoomsTable)
    .where(eq(lessonRoomsTable.id, roomId))
    .limit(1);
  return row ?? null;
}

async function participants(roomId: string) {
  return db
    .select({
      userId: lessonRoomParticipantsTable.userId,
      role: lessonRoomParticipantsTable.role,
      username: usersTable.username,
      cameraOn: lessonRoomParticipantsTable.cameraOn,
      micOn: lessonRoomParticipantsTable.micOn,
      sharingScreen: lessonRoomParticipantsTable.sharingScreen,
      testPrompt: lessonRoomParticipantsTable.testPrompt,
      testChoices: lessonRoomParticipantsTable.testChoices,
      testCorrect: lessonRoomParticipantsTable.testCorrect,
      testExplanation: lessonRoomParticipantsTable.testExplanation,
      testAnswer: lessonRoomParticipantsTable.testAnswer,
      testScore: lessonRoomParticipantsTable.testScore,
      joinedAt: lessonRoomParticipantsTable.joinedAt,
      leftAt: lessonRoomParticipantsTable.leftAt,
    })
    .from(lessonRoomParticipantsTable)
    .innerJoin(usersTable, eq(lessonRoomParticipantsTable.userId, usersTable.id))
    .where(and(eq(lessonRoomParticipantsTable.roomId, roomId), isNull(lessonRoomParticipantsTable.leftAt)))
    .orderBy(asc(lessonRoomParticipantsTable.joinedAt));
}

/* -------------------------------------------------------------------------- */
/* ICE / TURN servers                                                          */
/* -------------------------------------------------------------------------- */

type IceServer = { urls: string | string[]; username?: string; credential?: string };
let iceCache: { expires: number; servers: IceServer[] } | null = null;

/**
 * Relay servers are configured on the server so credentials never ship in the
 * browser bundle. Options, in order: Cloudflare Realtime TURN
 * (CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN) or any static TURN
 * server (TURN_URLS comma separated + TURN_USERNAME + TURN_CREDENTIAL).
 * Without either the client falls back to public STUN only.
 */
async function loadIceServers(): Promise<{ servers: IceServer[]; relay: boolean }> {
  if (iceCache && iceCache.expires > Date.now()) {
    return { servers: iceCache.servers, relay: true };
  }
  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID;
  const token = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (keyId && token) {
    try {
      const response = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ ttl: 86400 }),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (response.ok) {
        const body = (await response.json()) as { iceServers?: IceServer[] };
        const servers = Array.isArray(body.iceServers) ? body.iceServers : [];
        if (servers.length) {
          iceCache = { expires: Date.now() + 6 * 60 * 60 * 1000, servers };
          return { servers, relay: true };
        }
      }
      logger.warn({ status: response.status }, "Cloudflare TURN credentials request failed");
    } catch (error) {
      logger.warn({ err: error }, "Cloudflare TURN credentials request failed");
    }
  }
  const urls = (process.env.TURN_URLS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (urls.length) {
    return {
      servers: [
        {
          urls,
          ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
          ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
        },
      ],
      relay: true,
    };
  }
  return { servers: [], relay: false };
}

router.get(
  "/ice-servers",
  requireAuthenticatedRole(
    "student", "teacher", "school_director", "school_admin",
    "education_admin", "ministry_admin", "platform_superadmin",
  ),
  async (_req, res) => {
    const result = await loadIceServers();
    res.set("Cache-Control", "private, no-store");
    res.json({ iceServers: result.servers, relay: result.relay });
  },
);

/* -------------------------------------------------------------------------- */
/* Rooms                                                                       */
/* -------------------------------------------------------------------------- */

router.get(
  "/rooms",
  requireAuthenticatedRole(
    "student", "teacher", "school_director", "school_admin",
    "education_admin", "ministry_admin", "platform_superadmin",
  ),
  async (req, res) => {
    const viewer = user(res);
    if (viewer.role === "student" || viewer.role === "parent") {
      // A student only sees the lessons of their own classes and school.
      const rows = await db
        .select()
        .from(lessonRoomsTable)
        .where(
          and(
            eq(lessonRoomsTable.status, "open"),
            or(
              inArray(
                lessonRoomsTable.classId,
                db
                  .select({ classId: classMembersTable.classId })
                  .from(classMembersTable)
                  .where(eq(classMembersTable.userId, viewer.id)),
              ),
              inArray(
                lessonRoomsTable.schoolId,
                db
                  .select({ schoolId: schoolMembersTable.schoolId })
                  .from(schoolMembersTable)
                  .where(eq(schoolMembersTable.userId, viewer.id)),
              ),
            ),
          ),
        )
        .orderBy(desc(lessonRoomsTable.createdAt))
        .limit(40);
      res.json({ rooms: rows });
      return;
    }
    // Staff: their own rooms, rooms of their classes and of their schools. EDUVERSE owners see all.
    const global = viewer.role === "education_admin" || viewer.role === "ministry_admin" || viewer.role === "platform_superadmin";
    const rows = await db
      .select()
      .from(lessonRoomsTable)
      .where(global ? undefined : or(
        eq(lessonRoomsTable.hostId, viewer.id),
        inArray(lessonRoomsTable.classId, db.select({ classId: classMembersTable.classId }).from(classMembersTable).where(eq(classMembersTable.userId, viewer.id))),
        inArray(lessonRoomsTable.schoolId, db.select({ schoolId: schoolMembersTable.schoolId }).from(schoolMembersTable).where(eq(schoolMembersTable.userId, viewer.id))),
      ))
      .orderBy(desc(lessonRoomsTable.createdAt))
      .limit(40);
    res.json({ rooms: rows.map((room) => (room.hostId === viewer.id || global ? room : { ...room, code: "" })) });
  },
);

router.post(
  "/rooms",
  requireAuthenticatedRole("teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const host = user(res);
    const topicId = readString(req.body, "topicId", 64);
    const classId = readString(req.body, "classId", 64);
    if (topicId && !isValidUuid(topicId)) {
      res.status(400).json({ error: "Invalid topic identifier." });
      return;
    }
    if (classId && !isValidUuid(classId)) {
      res.status(400).json({ error: "Invalid class identifier." });
      return;
    }
    if (!(await canOpenRoom(host.id, host.role, classId ?? null))) {
      res.status(403).json({ error: "You cannot open a lesson for this class." });
      return;
    }
    // Online lessons are part of EDUVERSE Pro (or a running pilot).
    if (!(await userPlan(host.id, host.role)).pro) {
      res.status(402).json({ error: "Online lessons are available on the EDUVERSE Pro plan or during a pilot." });
      return;
    }

    let subject = readString(req.body, "subject", 60) ?? "";
    let title = readString(req.body, "title", 180) ?? "";
    let schoolId: string | null = null;
    if (topicId) {
      const [topic] = await db
        .select()
        .from(lessonTopicsTable)
        .where(eq(lessonTopicsTable.id, topicId))
        .limit(1);
      if (topic) {
        subject = topic.subject;
        title = topic.title;
        schoolId = topic.schoolId;
      }
    }
    if (classId && !schoolId) {
      const [ctx] = await db
        .select({ schoolId: classesTable.schoolId })
        .from(classesTable)
        .where(eq(classesTable.id, classId))
        .limit(1);
      schoolId = ctx?.schoolId ?? null;
    }

    const [room] = await db
      .insert(lessonRoomsTable)
      .values({
        code: roomCode(),
        topicId: topicId ?? null,
        classId: classId ?? null,
        schoolId,
        hostId: host.id,
        subject,
        title: title || "Живой урок",
        status: "open",
      })
      .returning();
    if (host.role === "teacher") {
      const students = await studentsOfClasses(classId ? [classId] : await teacherClassIds(host.id));
      await pushNotice(students, "lessons", (lang) => `${tl(lang, "Onlayn dars boshlandi", "Начался онлайн-урок", "An online lesson has started")}: ${room?.title ?? ""}`, (lang) => `${tl(lang, "Kod", "Код", "Code")}: ${room?.code ?? ""}`, "/lesson");
      await notifyUsers(await withParents(students), (lang) => `🎥 <b>${tl(lang, "Onlayn dars boshlandi", "Начался онлайн-урок", "An online lesson has started")}</b>\n📖 ${escapeHtml(room?.title ?? "")}\n\n${tl(lang, "Kirish", "Войти на урок", "Join")}: https://eduverse-uz1.vercel.app/lesson`);
    }
    res.status(201).json({ room });
  },
);

router.get(
  "/rooms/:roomId",
  requireAuthenticatedRole(
    "student", "teacher", "school_director", "school_admin",
    "education_admin", "ministry_admin", "platform_superadmin",
  ),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (!(await canAccessRoom(viewer, room))) {
      res.status(403).json({ error: "You are not a member of this lesson." });
      return;
    }
    res.json({
      room,
      participants: await participants(room.id),
      serverTime: new Date().toISOString(),
    });
  },
);

router.get(
  "/rooms/by-code/:code",
  requireAuthenticatedRole(
    "student", "teacher", "school_director", "school_admin",
    "education_admin", "ministry_admin", "platform_superadmin",
  ),
  async (req, res) => {
    const viewer = user(res);
    const code = String(req.params.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(code)) {
      res.status(400).json({ error: "Enter a valid join code." });
      return;
    }
    const [room] = await db
      .select()
      .from(lessonRoomsTable)
      .where(eq(lessonRoomsTable.code, code))
      .limit(1);
    if (!room) {
      res.status(404).json({ error: "No lesson matches that code." });
      return;
    }
    if (room.status === "ended") {
      res.status(410).json({ error: "This lesson has ended." });
      return;
    }
    const openRoom = !room.classId && !room.schoolId;
    if (!openRoom && !(await canAccessRoom(viewer, room))) {
      res.status(403).json({ error: "You are not a member of this lesson." });
      return;
    }
    res.json({ room });
  },
);

/**
 * The teacher joins as host. This also flips the room to "live" and seeds the
 * topic if one was attached.
 */
router.post(
  "/rooms/:roomId/join",
  requireAuthenticatedRole(
    "student", "teacher", "school_director", "school_admin",
    "education_admin", "ministry_admin", "platform_superadmin",
  ),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (room.status === "ended") {
      res.status(410).json({ error: "This lesson has ended." });
      return;
    }
    const isHost = room.hostId === viewer.id;
    if (!isHost) {
      // Everybody who is not the host has to belong to the class or the school
      // of the lesson. A room without a class and without a school is open for
      // everybody who knows the join code.
      const openRoom = !room.classId && !room.schoolId;
      if (!openRoom && !(await canAccessRoom(viewer, room))) {
        res.status(403).json({ error: "You are not a member of this lesson." });
        return;
      }
    }

    await db
      .insert(lessonRoomParticipantsTable)
      .values({ roomId: room.id, userId: viewer.id, role: isHost ? "teacher" : viewer.role })
      .onConflictDoUpdate({
        target: [lessonRoomParticipantsTable.roomId, lessonRoomParticipantsTable.userId],
        set: { leftAt: null, joinedAt: new Date() },
      });
    if (isHost && room.status === "open") {
      await db
        .update(lessonRoomsTable)
        .set({ status: "live" })
        .where(eq(lessonRoomsTable.id, room.id));
    }
    await appendSignal(room.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "joined" } });
    res.json({ room, participants: await participants(room.id) });
  },
);

/** The teacher ends every lesson they still have open (one click). */
router.post(
  "/rooms/end-all",
  requireAuthenticatedRole("teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (_req, res) => {
    const viewer = user(res);
    const open = await db
      .select({ id: lessonRoomsTable.id })
      .from(lessonRoomsTable)
      .where(and(eq(lessonRoomsTable.hostId, viewer.id), ne(lessonRoomsTable.status, "ended")));
    for (const row of open) {
      await db.update(lessonRoomsTable).set({ status: "ended", endedAt: new Date() }).where(eq(lessonRoomsTable.id, row.id));
      await appendSignal(row.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "ended" } });
      await dropSignals(row.id);
    }
    res.json({ ended: open.length });
  },
);

router.post(
  "/rooms/:roomId/leave",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    const left = await db
      .update(lessonRoomParticipantsTable)
      .set({ leftAt: new Date() })
      .where(
        and(
          eq(lessonRoomParticipantsTable.roomId, room.id),
          eq(lessonRoomParticipantsTable.userId, viewer.id),
        ),
      )
      .returning({ id: lessonRoomParticipantsTable.id });
    // Only somebody who really was in the lesson can tell the others that they left.
    if (left.length > 0) await appendSignal(room.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "left" } });
    res.status(204).end();
  },
);

router.post(
  "/rooms/:roomId/end",
  requireAuthenticatedRole("teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (room.hostId !== viewer.id && !(await canManage(viewer.id, viewer.role, room.classId))) {
      res.status(403).json({ error: "Only the host can end this lesson." });
      return;
    }
    await db
      .update(lessonRoomsTable)
      .set({ status: "ended", endedAt: new Date() })
      .where(eq(lessonRoomsTable.id, room.id));
    await appendSignal(room.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "ended" } });
    await dropSignals(room.id);
    res.json({ ended: true });
  },
);

router.post(
  "/rooms/:roomId/presence",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    const patch: Record<string, boolean> = {};
    if (isRecord(req.body) && typeof req.body.cameraOn === "boolean") patch.cameraOn = req.body.cameraOn;
    if (isRecord(req.body) && typeof req.body.micOn === "boolean") patch.micOn = req.body.micOn;
    if (isRecord(req.body) && typeof req.body.sharingScreen === "boolean") patch.sharingScreen = req.body.sharingScreen;
    if (Object.keys(patch).length > 0) {
      await db
        .update(lessonRoomParticipantsTable)
        .set(patch)
        .where(
          and(
            eq(lessonRoomParticipantsTable.roomId, room.id),
            eq(lessonRoomParticipantsTable.userId, viewer.id),
          ),
        );
    }
    res.json({ ok: true });
  },
);

/* -------------------------------------------------------------------------- */
/* Topic shown in the lesson (3D object, facts)                                */
/* -------------------------------------------------------------------------- */

/**
 * Everybody in the lesson sees the topic of the room, even when the topic is
 * bound to a class the viewer does not belong to: being in the room is enough.
 */
router.get(
  "/rooms/:roomId/topic",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (!(await canAccessRoom(viewer, room)) && !(await isParticipant(viewer.id, room.id))) {
      res.status(403).json({ error: "You are not a member of this lesson." });
      return;
    }
    if (!room.topicId) {
      res.json({ topic: null, courseKey: room.courseKey ?? null });
      return;
    }
    const [topic] = await db
      .select()
      .from(lessonTopicsTable)
      .where(eq(lessonTopicsTable.id, room.topicId))
      .limit(1);
    res.json({ topic: topic ?? null, courseKey: room.courseKey ?? null });
  },
);

/** The host switches the topic during the lesson; every participant follows. */
router.put(
  "/rooms/:roomId/topic",
  requireAuthenticatedRole("teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (room.hostId !== viewer.id && !(await canManage(viewer.id, viewer.role, room.classId))) {
      res.status(403).json({ error: "Only the host can change the lesson topic." });
      return;
    }
    const courseKeyRaw = readString(req.body, "courseKey", 40);
    if (courseKeyRaw !== undefined) {
      if (!/^[a-z0-9][a-z0-9.\-]{1,39}$/.test(courseKeyRaw)) {
        res.status(400).json({ error: "Invalid course topic." });
        return;
      }
      const courseTitle = readString(req.body, "title", 180) ?? "";
      await db
        .update(lessonRoomsTable)
        .set({ courseKey: courseKeyRaw, topicId: null, ...(courseTitle ? { title: courseTitle } : {}) })
        .where(eq(lessonRoomsTable.id, room.id));
      await appendSignal(room.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "topic", courseKey: courseKeyRaw } });
      res.json({ topic: null, courseKey: courseKeyRaw });
      return;
    }
    const topicId = readString(req.body, "topicId", 64) ?? null;
    if (topicId && !isValidUuid(topicId)) {
      res.status(400).json({ error: "Invalid topic identifier." });
      return;
    }
    let topic: typeof lessonTopicsTable.$inferSelect | null = null;
    if (topicId) {
      const [row] = await db
        .select()
        .from(lessonTopicsTable)
        .where(eq(lessonTopicsTable.id, topicId))
        .limit(1);
      if (!row) {
        res.status(404).json({ error: "Topic not found." });
        return;
      }
      topic = row;
    }
    await db
      .update(lessonRoomsTable)
      .set({
        topicId,
        courseKey: null,
        ...(topic ? { subject: topic.subject, title: topic.title } : {}),
      })
      .where(eq(lessonRoomsTable.id, room.id));
    await appendSignal(room.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "topic", topicId } });
    res.json({ topic });
  },
);

/* -------------------------------------------------------------------------- */
/* Per-student individual tests (AI-generated)                                 */
/* -------------------------------------------------------------------------- */

type TestItem = { prompt: string; choices: string[]; correct: string; explanation: string; answer: string | null };

function readItems(value: unknown): TestItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is TestItem =>
    isRecord(item) && typeof item.prompt === "string" && Array.isArray(item.choices) && typeof item.correct === "string");
}

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomBytes(1)[0]! % (i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/** The student never receives the right answer before answering. */
function studentView(items: TestItem[]) {
  return items.map((item) => ({
    prompt: item.prompt,
    choices: item.choices,
    answer: item.answer ?? null,
    correct: item.answer ? item.correct : null,
    explanation: item.answer ? item.explanation : null,
  }));
}

function scoreOf(items: TestItem[]): number {
  if (!items.length) return 0;
  const right = items.filter((item) => item.answer !== null && item.answer.trim() === item.correct.trim()).length;
  return Math.round((right / items.length) * 100);
}

router.get(
  "/rooms/:roomId/my-test",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    const [me] = await db
      .select()
      .from(lessonRoomParticipantsTable)
      .where(
        and(
          eq(lessonRoomParticipantsTable.roomId, room.id),
          eq(lessonRoomParticipantsTable.userId, viewer.id),
        ),
      )
      .limit(1);
    const items = readItems(me?.testItems);
    const done = items.length > 0 && items.every((item) => item.answer !== null);
    res.json({
      items: studentView(items),
      question: null,
      answer: done ? "done" : null,
      score: done ? scoreOf(items) : null,
    });
  },
);

router.put(
  "/rooms/:roomId/my-test",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    const [me] = await db
      .select()
      .from(lessonRoomParticipantsTable)
      .where(
        and(
          eq(lessonRoomParticipantsTable.roomId, room.id),
          eq(lessonRoomParticipantsTable.userId, viewer.id),
        ),
      )
      .limit(1);
    if (!me) {
      res.status(409).json({ error: "Join the lesson before answering the test." });
      return;
    }
    const items = readItems(me.testItems);
    const answer = readString(req.body, "answer", 300);
    const indexRaw = isRecord(req.body) ? Number(req.body.index ?? 0) : 0;
    const index = Number.isInteger(indexRaw) ? indexRaw : 0;
    const item = items[index];
    if (!answer || !item) {
      res.status(400).json({ error: "An answer is required." });
      return;
    }
    if (item.answer !== null) {
      res.status(409).json({ error: "This question is already answered." });
      return;
    }
    item.answer = answer;
    const correct = answer.trim() === item.correct.trim();
    const done = items.every((entry) => entry.answer !== null);
    await db
      .update(lessonRoomParticipantsTable)
      .set({ testItems: items, testAnswer: done ? "done" : null, testScore: scoreOf(items) })
      .where(eq(lessonRoomParticipantsTable.id, me.id));
    await appendSignal(room.id, { from: viewer.id, to: room.hostId, kind: "control", payload: { event: "test-progress" } });
    res.json({ correct, score: scoreOf(items), explanation: item.explanation, items: studentView(items), done });
  },
);

router.post(
  "/rooms/:roomId/tests",
  requireAuthenticatedRole("teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  aiLimiter, async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (room.hostId !== viewer.id && !(await canManage(viewer.id, viewer.role, room.classId))) {
      res.status(403).json({ error: "Only the host can generate class tests." });
      return;
    }
    const question = isRecord(req.body) ? req.body.question : undefined;
    const choices = isRecord(question) && Array.isArray(question.choices)
      ? question.choices.filter((c): c is string => typeof c === "string").slice(0, 4)
      : [];
    const prompt = isRecord(question) ? cleanText(question.prompt, 400) : undefined;
    const correct = isRecord(question) ? cleanText(question.correct, 200) : undefined;
    const explanation = isRecord(question) ? cleanText(question.explanation, 600) ?? "" : "";
    if (!prompt || choices.length !== 4 || !correct || !choices.includes(correct)) {
      res.status(400).json({ error: "A valid question with four choices and one correct answer is required." });
      return;
    }
    await db
      .update(lessonRoomParticipantsTable)
      .set({
        testPrompt: prompt,
        testChoices: choices,
        testCorrect: correct,
        testExplanation: explanation,
        testAnswer: null,
        testScore: null,
      })
      .where(
        and(
          eq(lessonRoomParticipantsTable.roomId, room.id),
          eq(lessonRoomParticipantsTable.role, "student"),
        ),
      );
    await appendSignal(room.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "test-started" } });
    res.json({ assigned: true });
  },
);

/**
 * Teacher assigns a unique, AI-generated question to every joined student. The
 * questions are persisted per participant so each student sees only theirs.
 */
router.post(
  "/rooms/:roomId/tests/individual",
  requireAuthenticatedRole("teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  aiLimiter, async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (room.hostId !== viewer.id && !(await canManage(viewer.id, viewer.role, room.classId))) {
      res.status(403).json({ error: "Only the host can generate individual tests." });
      return;
    }
    const students = await db
      .select({
        participantId: lessonRoomParticipantsTable.id,
        userId: lessonRoomParticipantsTable.userId,
        username: usersTable.username,
      })
      .from(lessonRoomParticipantsTable)
      .innerJoin(usersTable, eq(lessonRoomParticipantsTable.userId, usersTable.id))
      .where(
        and(
          eq(lessonRoomParticipantsTable.roomId, room.id),
          eq(lessonRoomParticipantsTable.role, "student"),
          isNull(lessonRoomParticipantsTable.leftAt),
        ),
      );
    if (students.length === 0) {
      res.status(409).json({ error: "No students have joined this lesson yet." });
      return;
    }

    // One pool of questions for the lesson topic; every student gets a
    // different selection in a different order.
    const { generateTopicTest } = await import("../lib/ai-content");
    const pool = await generateTopicTest(room.subject || "География", 7, room.title, 8);
    const perStudent = Math.min(5, pool.length);
    let assigned = 0;
    for (const student of students) {
      const items: TestItem[] = shuffled(pool).slice(0, perStudent).map((question) => ({
        prompt: question.prompt,
        choices: shuffled(question.choices),
        correct: question.correct,
        explanation: question.explanation,
        answer: null,
      }));
      await db
        .update(lessonRoomParticipantsTable)
        .set({ testItems: items, testAnswer: null, testScore: null })
        .where(eq(lessonRoomParticipantsTable.id, student.participantId));
      assigned += 1;
    }
    await appendSignal(room.id, { from: viewer.id, to: "all", kind: "control", payload: { event: "individual-tests-started" } });
    res.json({ assigned });
  },
);

/* -------------------------------------------------------------------------- */
/* Gamified results + automatic grade                                          */
/* -------------------------------------------------------------------------- */

router.get(
  "/rooms/:roomId/results",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (!(await canAccessRoom(viewer, room))) {
      res.status(403).json({ error: "You are not a member of this lesson." });
      return;
    }
    const rows = await db
      .select({
        userId: lessonRoomParticipantsTable.userId,
        username: usersTable.username,
        score: lessonRoomParticipantsTable.testScore,
        answer: lessonRoomParticipantsTable.testAnswer,
        role: lessonRoomParticipantsTable.role,
        items: lessonRoomParticipantsTable.testItems,
      })
      .from(lessonRoomParticipantsTable)
      .innerJoin(usersTable, eq(lessonRoomParticipantsTable.userId, usersTable.id))
      .where(eq(lessonRoomParticipantsTable.roomId, room.id));
    // Only the teacher sees what every student answered.
    const detailed = room.hostId === viewer.id || (await canManage(viewer.id, viewer.role, room.classId));
    const students = rows
      .filter((r) => r.role === "student")
      .map((r) => {
        const items = readItems(r.items);
        return {
          studentId: r.userId,
          studentName: r.username,
          score: r.score ?? 0,
          answered: r.answer !== null,
          total: items.length,
          answeredCount: items.filter((item) => item.answer !== null).length,
          correctCount: items.filter((item) => item.answer !== null && item.answer.trim() === item.correct.trim()).length,
          items: detailed
            ? items.map((item) => ({
                prompt: item.prompt,
                answer: item.answer,
                correct: item.correct,
                isCorrect: item.answer !== null && item.answer.trim() === item.correct.trim(),
              }))
            : [],
        };
      })
      .sort((a, b) => b.score - a.score);
    const attempts = await db
      .select()
      .from(quizAttemptsTable)
      .where(eq(quizAttemptsTable.roomId, room.id))
      .orderBy(desc(quizAttemptsTable.score))
      .limit(3);
    res.json({ room, ranking: students, bonusWinners: attempts });
  },
);

router.post(
  "/rooms/:roomId/results",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (!(await canAccessRoom(viewer, room))) {
      res.status(403).json({ error: "This lesson is not for your class." });
      return;
    }
    const score = isRecord(req.body) && Number.isFinite(Number(req.body.score)) ? Number(req.body.score) : 0;
    const total = isRecord(req.body) && Number.isFinite(Number(req.body.total)) ? Number(req.body.total) : 0;
    const answers = isRecord(req.body) && Array.isArray(req.body.answers) ? req.body.answers : [];
    const grade = total > 0 ? Math.max(2, Math.min(5, Math.round((score / total) * 4) + 1)) : null;
    const [attempt] = await db
      .insert(quizAttemptsTable)
      .values({
        roomId: room.id,
        topicId: room.topicId,
        studentId: viewer.id,
        score: Math.max(0, Math.min(total, score)),
        total: Math.max(0, total),
        grade,
        answers,
      })
      .returning();
    res.status(201).json({ attempt });
  },
);

/**
 * Award the top scorer a grade in the linked class assignment (teacher action),
 * mirroring "the teacher takes the winner and gives a good mark".
 */
router.post(
  "/rooms/:roomId/award",
  requireAuthenticatedRole("teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (room.hostId !== viewer.id && !(await canManage(viewer.id, viewer.role, room.classId))) {
      res.status(403).json({ error: "Only the host can award a grade in this lesson." });
      return;
    }
    const studentId = readString(req.body, "studentId", 64);
    const assignmentId = readString(req.body, "assignmentId", 64);
    const gradeRaw = isRecord(req.body) ? Number(req.body.grade) : Number.NaN;
    const grade = Number.isInteger(gradeRaw) && gradeRaw >= 2 && gradeRaw <= 5 ? gradeRaw : 5;
    if (!studentId || !isValidUuid(studentId) || !assignmentId || !isValidUuid(assignmentId)) {
      res.status(400).json({ error: "A valid student and assignment are required." });
      return;
    }
    if (!room.classId) {
      res.status(400).json({ error: "This lesson is not linked to a class." });
      return;
    }
    const enabled = process.env.EDUVERSE_ALLOW_AUTO_GRADING !== "0";
    if (!enabled) {
      res.status(403).json({ error: "Automatic grading is disabled on this deployment." });
      return;
    }
    // The grade may only be given for an assignment of the class of this
    // lesson and only to a member of that class.
    const { assignmentSubmissionsTable, assignmentsTable } = await import("@workspace/db");
    const [assignment] = await db
      .select({ classId: assignmentsTable.classId })
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, assignmentId))
      .limit(1);
    if (!assignment || assignment.classId !== room.classId) {
      res.status(403).json({ error: "The assignment does not belong to the class of this lesson." });
      return;
    }
    const [member] = await db
      .select({ id: classMembersTable.id })
      .from(classMembersTable)
      .where(
        and(
          eq(classMembersTable.classId, room.classId),
          eq(classMembersTable.userId, studentId),
        ),
      )
      .limit(1);
    if (!member) {
      res.status(403).json({ error: "The student is not a member of the class of this lesson." });
      return;
    }
    await db
      .insert(assignmentSubmissionsTable)
      .values({
        assignmentId,
        studentId,
        status: "checked",
        content: `Награда за 1 место в игровом тесте (урок: ${room.title}).`,
        score: grade * 20,
        feedback: "Отличный результат в игровом тесте по теме урока.",
      })
      .onConflictDoUpdate({
        target: [assignmentSubmissionsTable.assignmentId, assignmentSubmissionsTable.studentId],
        set: {
          status: "checked",
          score: grade * 20,
          feedback: "Отличный результат в игровом тесте по теме урока.",
          updatedAt: new Date(),
        },
      });
    res.json({ awarded: true, grade });
  },
);

/* -------------------------------------------------------------------------- */
/* WebRTC signalling long-poll                                                 */
/* -------------------------------------------------------------------------- */

router.post(
  "/rooms/:roomId/signal",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (!(await canAccessRoom(viewer, room))) {
      res.status(403).json({ error: "You are not a member of this lesson." });
      return;
    }
    const kind = readString(req.body, "kind", 20);
    const to = readString(req.body, "to", 64) ?? "all";
    if (!kind || !["offer", "answer", "ice", "chat", "control"].includes(kind)) {
      res.status(400).json({ error: "Unsupported signalling message." });
      return;
    }
    const payload = isRecord(req.body) ? req.body.payload ?? null : null;
    // The payload is stored in the database and sent to every participant — it
    // has to stay small and may only contain the expected fields.
    if (payload !== null && JSON.stringify(payload).length > 32_000) {
      res.status(413).json({ error: "The signalling message is too large." });
      return;
    }
    if (kind === "chat") {
      const text = isRecord(payload) ? readString(payload, "text", 500) : undefined;
      if (!text) {
        res.status(400).json({ error: "A chat message needs a text." });
        return;
      }
    }
    await appendSignal(room.id, {
      from: viewer.id,
      to,
      kind: kind as "offer" | "answer" | "ice" | "chat" | "control",
      payload,
    });
    res.json({ ok: true });
  },
);

router.get(
  "/rooms/:roomId/signal",
  requireAuthenticatedRole("student", "teacher", "school_director", "school_admin", "education_admin", "ministry_admin", "platform_superadmin"),
  async (req, res) => {
    const viewer = user(res);
    const room = await roomById(String(req.params.roomId));
    if (!room) {
      res.status(404).json({ error: "Lesson room not found." });
      return;
    }
    if (!(await canAccessRoom(viewer, room))) {
      res.status(403).json({ error: "You are not a member of this lesson." });
      return;
    }
    const since = Number(req.query.since ?? 0);
    const cursor = Number.isFinite(since) ? since : 0;
    // Long poll: the request is held until a message arrives. Without it every
    // offer would need a full poll cycle (seconds on a serverless deployment)
    // and the microphone would only be heard after a noticeable delay.
    const waitMs = Math.min(
      Math.max(Number(req.query.wait ?? "6000") || 0, 0),
      20_000,
    );
    const deadline = Date.now() + waitMs;
    let messages = await readSignals(room.id, cursor, viewer.id);
    while (messages.length === 0 && waitMs > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      messages = await readSignals(room.id, cursor, viewer.id);
    }
    const lastSeq = messages.length > 0 ? messages[messages.length - 1]!.seq : cursor;
    res.json({
      messages,
      lastSeq,
      participants: await participants(room.id),
      roomStatus: room.status,
    });
  },
);

export default router;
