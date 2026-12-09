import { and, eq, gt, isNull, lt, ne, or, sql, type AnyColumn } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import {
  Router,
  type IRouter,
  type Request,
  type RequestHandler,
  type Response,
} from "express";

import {
  db,
  rateLimitBucketsTable,
  qrLoginSessionsTable,
  sessionsTable,
  twoFactorChallengesTable,
  twoFactorRecoveryTable,
  telegramOutboxTable,
  usersTable,
  type AccountRole,
} from "@workspace/db";
import { checkNewDevice, sessionMeta } from "../lib/inbox";
import {
  createSessionToken,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "../lib/auth-crypto";
import {
  buildBindLink,
  devEchoCodes,
  telegramBotConfigured,
  telegramBotUsername,
  telegramWebhookSecret,
} from "../lib/telegram";
import { enqueueTelegramMessage } from "../lib/telegram-outbox";
import {
  buildOtpauthUrl,
  createChallengeToken,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashChallengeToken,
  hashRecoveryCode,
  twoFactorKeyIsConfigured,
  totp,
  verifyTotpStep,
} from "../lib/two-factor";
import { logger } from "../lib/logger";
import { writeAudit } from "../lib/audit";
import {
  isActiveTelegramBindNonce,
  matchesTelegramWebhookSecret,
  telegramBindNonceFromMessage,
} from "../lib/telegram-security";

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
/** Study statuses that cannot sign in (graduates keep access). */
const ACCOUNT_BLOCKED = ["expelled", "transferred", "disabled"];

/**
 * The owner switched the school off (it has not paid): its people cannot use EDUVERSE,
 * but nothing is deleted. A person is shut out only when every school they belong to is off,
 * and the platform's own admins never are.
 */
export const SCHOOL_OFF_MESSAGE = "The school is switched off for now. Contact the EDUVERSE administration.";
const OWNER_ACCOUNT_ROLES: AccountRole[] = ["platform_superadmin", "education_admin", "ministry_admin"];
const schoolOffFor = (userId: AnyColumn | string) => sql<boolean>`(exists (select 1 from school_members sm where sm.user_id = ${userId}) and not exists (select 1 from school_members sm join schools s on s.id = sm.school_id where sm.user_id = ${userId} and s.disabled_at is null))`;
export async function schoolIsOff(userId: string, role: AccountRole): Promise<boolean> {
  if (OWNER_ACCOUNT_ROLES.includes(role)) return false;
  const result = await db.execute(sql`select ${schoolOffFor(userId)} as off`);
  const row = (result as unknown as { rows: Array<{ off: boolean }> }).rows[0];
  return Boolean(row?.off);
}
/** Without “remember me” the cookie dies with the browser; the server copy lives at most 12 hours. */
const SHORT_SESSION_MS = 12 * 60 * 60 * 1000;
const isProduction = process.env.NODE_ENV === "production";
const allowPublicRegistration = process.env.EDUVERSE_ALLOW_PUBLIC_REGISTRATION === "1";
const sessionCookieName = "eduverse.sid";
const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_DURATION_MS,
};
const configuredOrigins = new Set(
  (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
const registrationRateLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_REGISTRATION_RATE_LIMIT ?? "5") || 5,
  60 * 60 * 1000,
  "Too many registration attempts. Try again later.",
  "registration",
);
const loginRateLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_LOGIN_RATE_LIMIT ?? "20") || 20,
  15 * 60 * 1000,
  "Too many sign-in attempts. Try again later.",
  "login",
  signInKey,
);
// A second limiter stops one address from trying many different accounts.
const loginAddressLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_LOGIN_IP_RATE_LIMIT ?? "200") || 200,
  15 * 60 * 1000,
  "Too many sign-in attempts from this network. Try again later.",
  "login-address",
);
const twoFactorChallengeDurationMs = 5 * 60 * 1000;
const twoFactorBindNonceDurationMs = 15 * 60 * 1000;
const twoFactorRateWindowMs = 15 * 60 * 1000;
const RATE_LIMIT_BUCKET_CLEANUP_MS = 10 * 60 * 1000;
let nextRateLimitCleanupAt = 0;

type User = typeof usersTable.$inferSelect;

function publicUser(user: User) {
  return {
    id: user.id,
    username: user.username,
    login: user.login,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];
  return typeof field === "string" ? field : undefined;
}

function hasOnlyFields(value: unknown, allowedFields: string[]): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).every((field) => allowedFields.includes(field))
  );
}

export function normalizeUsername(username: string): string {
  return username.normalize("NFKC").toLowerCase();
}

export function normalizeLogin(login: string): string {
  return login.toLowerCase();
}

function isUniqueConstraintViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === "23505") return true;
  return "cause" in error && isUniqueConstraintViolation(error.cause);
}

function requestOriginIsAllowed(req: Request, origin: string): boolean {
  if (configuredOrigins.has(origin)) return true;

  try {
    // Behind a proxy (Vercel) the public host is in `x-forwarded-host`.
    const host = req.get("x-forwarded-host") || req.get("host") || "";
    const proto = req.get("x-forwarded-proto") || req.protocol;
    return new URL(origin).origin === `${proto}://${host}`;
  } catch {
    return false;
  }
}

export const requireAllowedOrigin: RequestHandler = (req, res, next) => {
  const origin = req.get("origin");
  if (!origin || requestOriginIsAllowed(req, origin)) {
    next();
    return;
  }

  res.status(403).json({ error: "Request origin is not allowed." });
};
/**
 * Rate limiting.
 *
 * The buckets live in PostgreSQL, so the limit is shared between all serverless
 * instances of a deployment (an in-memory counter would be reset on every cold
 * start and could be bypassed by spreading the requests over instances).
 * Authenticated requests are counted per account, anonymous ones per IP.
 */
export function createRateLimiter(
  limit: number,
  windowMs: number,
  message: string,
  scope = message,
  keyOf?: (req: Request) => string,
): RequestHandler {
  return (req, res, next) => {
    void (async () => {
      const identifier = keyOf ? keyOf(req) : rateLimitIdentifier(req);
      const retryAfterSeconds = await consumeRateLimitBucket(scope, identifier, limit, windowMs);
      if (retryAfterSeconds === null) {
        next();
        return;
      }
      sendRateLimitResponse(res, message, retryAfterSeconds);
    })().catch((error: unknown) => {
      // A failing rate limit must never take the API down.
      logger.error({ err: error, scope }, "Rate limit check failed");
      next();
    });
  };
}

/**
 * The key a request is counted with: the signed-in account when there is one,
 * otherwise the client address. `X-Forwarded-For` is only trusted because the
 * deployment runs behind a proxy that sets it (TRUST_PROXY=1).
 */
function rateLimitIdentifier(req: Request): string {
  const authenticated = (req as Request & { user?: { id?: string } }).user;
  if (authenticated?.id) return `user:${authenticated.id}`;
  return `ip:${clientAddress(req)}`;
}

function clientAddress(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  const address = typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : "";
  return address || req.ip || "unknown";
}

/**
 * Sign-in attempts are counted per account *and* address. A school shares one
 * public address, so counting the address alone would lock out a whole class.
 */
function signInKey(req: Request): string {
  const body = req.body as { login?: unknown } | undefined;
  const login = typeof body?.login === "string" ? body.login.trim().toLowerCase() : "";
  return `signin:${login}|${clientAddress(req)}`;
}

async function consumeRateLimitBucket(
  scope: string,
  identifier: string,
  limit: number,
  windowMs: number,
): Promise<number | null> {
  const now = new Date();
  const key = createHash("sha256").update(`${scope}\0${identifier}`).digest("hex");
  const cutoff = new Date(now.getTime() - windowMs);

  if (Date.now() >= nextRateLimitCleanupAt) {
    nextRateLimitCleanupAt = Date.now() + RATE_LIMIT_BUCKET_CLEANUP_MS;
    void db
      .delete(rateLimitBucketsTable)
      .where(lt(rateLimitBucketsTable.windowStartedAt, new Date(Date.now() - 24 * 60 * 60 * 1000)))
      .catch((error: unknown) => {
        logger.error({ err: error }, "Rate-limit bucket cleanup failed");
      });
  }

  const [bucket] = await db
    .insert(rateLimitBucketsTable)
    .values({ key, count: 1, windowStartedAt: now })
    .onConflictDoUpdate({
      target: rateLimitBucketsTable.key,
      set: {
        count: sql`CASE WHEN ${rateLimitBucketsTable.windowStartedAt} <= ${cutoff} THEN 1 ELSE LEAST(${rateLimitBucketsTable.count} + 1, ${limit + 1}) END`,
        windowStartedAt: sql`CASE WHEN ${rateLimitBucketsTable.windowStartedAt} <= ${cutoff} THEN ${now} ELSE ${rateLimitBucketsTable.windowStartedAt} END`,
      },
    })
    .returning({
      count: rateLimitBucketsTable.count,
      windowStartedAt: rateLimitBucketsTable.windowStartedAt,
    });
  if (!bucket) throw new Error("Rate-limit bucket upsert did not return a row.");
  if (bucket.count <= limit) return null;

  return Math.max(
    1,
    Math.ceil((bucket.windowStartedAt.getTime() + windowMs - now.getTime()) / 1000),
  );
}

function sendRateLimitResponse(
  res: Response,
  message: string,
  retryAfterSeconds: number,
): void {
  res.setHeader("Retry-After", String(retryAfterSeconds));
  res.status(429).json({ error: message });
}

async function applyUserRateLimit(
  userId: string,
  scope: string,
  limit: number,
  windowMs: number,
  res: Response,
  message: string,
): Promise<boolean> {
  const retryAfterSeconds = await consumeRateLimitBucket(
    scope,
    userId,
    limit,
    windowMs,
  );
  if (retryAfterSeconds === null) return true;
  sendRateLimitResponse(res, message, retryAfterSeconds);
  return false;
}

export function getAuthSecurityConfiguration() {
  return {
    sessionCookieHttpOnly: cookieOptions.httpOnly,
    sessionCookieSameSite: cookieOptions.sameSite,
    sessionCookieSecure: cookieOptions.secure,
    production: isProduction,
    loginRateLimitEnabled: typeof loginRateLimiter === "function",
    loginRateLimitScope: "postgresql-shared" as const,
  };
}

function setSessionCookie(res: Response, token: string, remember = true): void {
  if (remember) {
    res.cookie(sessionCookieName, token, cookieOptions);
    return;
  }
  const { maxAge: _maxAge, ...browserSession } = cookieOptions;
  res.cookie(sessionCookieName, token, browserSession);
}

function clearSessionCookie(res: Response): void {
  res.clearCookie(sessionCookieName, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
  });
}

async function authenticatedUserForRequest(req: Request): Promise<User | null> {
  const token = readSessionToken(req);
  if (!token) return null;
  const [user] = await db
    .select({ account: usersTable, schoolOff: schoolOffFor(usersTable.id) })
    .from(sessionsTable)
    .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
    .where(
      and(
        eq(sessionsTable.tokenHash, hashSessionToken(token)),
        isNull(sessionsTable.revokedAt),
        gt(sessionsTable.expiresAt, new Date()),
      ),
    )
    .limit(1);
  // Expelled, transferred or disabled accounts lose access at once.
  if (user && ACCOUNT_BLOCKED.includes(user.account.status)) return null;
  // A switched-off school: its people are signed out until the owner switches it on.
  if (user && user.schoolOff && !OWNER_ACCOUNT_ROLES.includes(user.account.role)) return null;
  return user?.account ?? null;
}

function challengeTokenFrom(value: unknown): string | undefined {
  const token = getString(value, "challengeToken");
  return token && token.length <= 128 ? token : undefined;
}

function telegramSetupIsConfigured(): boolean {
  return telegramBotConfigured() && Boolean(telegramBotUsername()) && Boolean(telegramWebhookSecret());
}

function readSessionToken(req: Request): string | undefined {
  const token: unknown = req.cookies?.[sessionCookieName];
  return typeof token === "string" && token.length <= 128 ? token : undefined;
}

export function requireAuthenticatedRole(
  ...allowedRoles: AccountRole[]
): RequestHandler {
  return async (req, res, next) => {
    const token = readSessionToken(req);
    if (!token) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    const [user] = await db
      .select({
        id: usersTable.id,
        role: usersTable.role,
        sessionId: sessionsTable.id,
        lastSeenAt: sessionsTable.lastSeenAt,
        device: sessionsTable.device,
        schoolOff: schoolOffFor(usersTable.id),
      })
      .from(sessionsTable)
      .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
      .where(
        and(
          eq(sessionsTable.tokenHash, hashSessionToken(token)),
          isNull(sessionsTable.revokedAt),
          gt(sessionsTable.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!user) {
      clearSessionCookie(res);
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    if (user.schoolOff && !OWNER_ACCOUNT_ROLES.includes(user.role)) {
      // The session stays: when the school is switched on again it simply works.
      res.status(401).json({ error: SCHOOL_OFF_MESSAGE, code: "school_off" });
      return;
    }

    if (!allowedRoles.includes(user.role)) {
      res.status(403).json({ error: "You do not have permission to access this resource." });
      return;
    }

    // "Last seen" for the devices list (at most every 5 minutes); the first request
    // of a new session also checks whether the device is new for this account.
    const now = Date.now();
    if (!user.lastSeenAt || now - user.lastSeenAt.getTime() > 5 * 60 * 1000) {
      await db.update(sessionsTable).set({ lastSeenAt: new Date(now) }).where(eq(sessionsTable.id, user.sessionId)).catch(() => {});
      if (!user.lastSeenAt) await checkNewDevice(user.id, user.sessionId, user.device);
    }
    res.locals.authenticatedUser = { id: user.id, role: user.role };
    res.locals.sessionId = user.sessionId;
    next();
  };
}

const router: IRouter = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post(
  "/auth/register",
  requireAllowedOrigin,
  registrationRateLimiter,
  async (req, res) => {
    if (!allowPublicRegistration) {
      res.status(403).json({ error: "Public registration is closed. Ask your school administrator for an account." });
      return;
    }

    if (
      !hasOnlyFields(req.body, [
        "username",
        "login",
        "password",
        "confirmPassword",
      ])
    ) {
      res.status(400).json({ error: "Unexpected registration fields." });
      return;
    }

    const username = getString(req.body, "username")?.trim();
    const login = getString(req.body, "login")?.trim();
    const password = getString(req.body, "password");
    const confirmPassword = getString(req.body, "confirmPassword");

    if (
      !username ||
      username.length < 2 ||
      username.length > 40 ||
      !/^[\p{L}\p{N}_. -]+$/u.test(username)
    ) {
      res.status(400).json({
        error: "Username must be 2вЂ“40 letters, numbers, spaces, dots, _ or -.",
      });
      return;
    }

    if (!login || !/^[a-zA-Z0-9._-]{3,32}$/.test(login)) {
      res.status(400).json({
        error: "Login must be 3вЂ“32 letters, numbers, dots, _ or -.",
      });
      return;
    }

    if (!password || password.length < 8 || password.length > 128) {
      res.status(400).json({
        error: "Password must be between 8 and 128 characters.",
      });
      return;
    }

    if (password !== confirmPassword) {
      res.status(400).json({ error: "Passwords do not match." });
      return;
    }

    const passwordHash = await hashPassword(password);
    const sessionToken = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

    try {
      const user = await db.transaction(async (transaction) => {
        const [createdUser] = await transaction
          .insert(usersTable)
          .values({
            username,
            usernameNormalized: normalizeUsername(username),
            login,
            loginNormalized: normalizeLogin(login),
            passwordHash,
          })
          .returning();

        if (!createdUser) {
          throw new Error("User insert did not return a row.");
        }

        await transaction.insert(sessionsTable).values({
          userId: createdUser.id,
          tokenHash: hashSessionToken(sessionToken),
          ...sessionMeta(req),
          expiresAt,
        });

        return createdUser;
      });

      setSessionCookie(res, sessionToken);
      res.status(201).json({ user: publicUser(user) });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        res.status(409).json({ error: "Username or login is already taken." });
        return;
      }

      throw error;
    }
  },
);

router.post(
  "/auth/login",
  requireAllowedOrigin,
  loginRateLimiter,
  loginAddressLimiter,
  async (req, res) => {
    if (!hasOnlyFields(req.body, ["login", "password", "remember"])) {
      res.status(400).json({ error: "Unexpected sign-in fields." });
      return;
    }

    const login = getString(req.body, "login")?.trim();
    const password = getString(req.body, "password");

    if (
      !login ||
      !/^[a-zA-Z0-9._-]{3,32}$/.test(login) ||
      !password ||
      password.length < 8 ||
      password.length > 128
    ) {
      res.status(400).json({ error: "Enter a valid login and password." });
      return;
    }

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.loginNormalized, normalizeLogin(login)))
      .limit(1);

    const passwordHash = user?.passwordHash ?? (await DUMMY_PASSWORD_HASH);
    const passwordIsValid = await verifyPassword(password, passwordHash);
    if (!user || !passwordIsValid) {
      res.status(401).json({ error: "Login or password is incorrect." });
      return;
    }
    if (ACCOUNT_BLOCKED.includes(user.status)) {
      res.status(403).json({ error: "This account is closed by the school. Contact the school administration." });
      return;
    }
    if (await schoolIsOff(user.id, user.role)) {
      res.status(403).json({ error: SCHOOL_OFF_MESSAGE, code: "school_off" });
      return;
    }

    if (user.twoFactorEnabled) {
      if (!user.twoFactorSecret) {
        res.status(503).json({ error: "Two-factor authentication is not configured correctly." });
        return;
      }
      if (process.env.NODE_ENV === "production" && !twoFactorKeyIsConfigured()) {
        res.status(503).json({ error: "Two-factor encryption is not configured on the server." });
        return;
      }
      if (
        !(await applyUserRateLimit(
          user.id,
          "two-factor-login-user",
          5,
          twoFactorRateWindowMs,
          res,
          "Too many verification attempts. Try again later.",
        ))
      ) {
        return;
      }

      const challengeToken = createChallengeToken();
      const expiresAt = new Date(Date.now() + twoFactorChallengeDurationMs);
      await db
        .delete(twoFactorChallengesTable)
        .where(lt(twoFactorChallengesTable.expiresAt, new Date()));
      const [challenge] = await db
        .insert(twoFactorChallengesTable)
        .values({
          userId: user.id,
          tokenHash: hashChallengeToken(challengeToken),
          expiresAt,
        })
        .returning({ id: twoFactorChallengesTable.id });
      if (!challenge) throw new Error("Two-factor challenge insert did not return a row.");

      const code = totp(decryptSecret(user.twoFactorSecret));
      const queued = telegramBotConfigured();
      if (queued && user.twoFactorTelegramId) {
        await enqueueTelegramMessage({
          chatId: user.twoFactorTelegramId,
          text: `EDUVERSE sign-in code: <code>${code}</code>`,
          deduplicationKey: `login:${challenge.id}`,
          expiresAt: new Date(Date.now() + 60_000),
        });
      }

      res.status(202).json({
        twoFactorRequired: true,
        challengeToken,
        expiresAt: expiresAt.toISOString(),
        ...(devEchoCodes() ? { devCode: code } : {}),
      });
      return;
    }

    // Curators (EDUVERSE staff) are appointed by the owner in the hosting settings:
    // EDUVERSE_CURATOR_LOGINS="login1,login2". No password ever leaves the owner.
    const curatorLogins = (process.env.EDUVERSE_CURATOR_LOGINS ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (curatorLogins.includes(user.loginNormalized) && user.role !== "platform_superadmin") {
      await db.update(usersTable).set({ role: "platform_superadmin", updatedAt: new Date() }).where(eq(usersTable.id, user.id));
      user.role = "platform_superadmin";
    }

    const remember = (req.body as { remember?: unknown }).remember === true;
    const sessionToken = createSessionToken();
    await db.insert(sessionsTable).values({
      userId: user.id,
      tokenHash: hashSessionToken(sessionToken),
      ...sessionMeta(req),
      expiresAt: new Date(Date.now() + (remember ? SESSION_DURATION_MS : SHORT_SESSION_MS)),
    });

    setSessionCookie(res, sessionToken, remember);
    res.json({ user: publicUser(user) });
  },
);

router.get("/auth/me", async (req, res) => {
  const token = readSessionToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  const [user] = await db
    .select({
      id: usersTable.id,
      username: usersTable.username,
      login: usersTable.login,
      role: usersTable.role,
      createdAt: usersTable.createdAt,
      status: usersTable.status,
      schoolOff: schoolOffFor(usersTable.id),
    })
    .from(sessionsTable)
    .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
    .where(
      and(
        eq(sessionsTable.tokenHash, hashSessionToken(token)),
        isNull(sessionsTable.revokedAt),
        gt(sessionsTable.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!user) {
    clearSessionCookie(res);
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (ACCOUNT_BLOCKED.includes(user.status)) {
    clearSessionCookie(res);
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (user.schoolOff && !OWNER_ACCOUNT_ROLES.includes(user.role)) {
    // The cookie stays: once the owner switches the school on, the same sign-in works again.
    res.status(401).json({ error: SCHOOL_OFF_MESSAGE, code: "school_off" });
    return;
  }

  const { status: _status, schoolOff: _schoolOff, ...visible } = user;
  res.json({ user: visible });
});

router.post("/auth/logout", requireAllowedOrigin, async (req, res) => {
  const token = readSessionToken(req);
  if (token) {
    await db
      .delete(sessionsTable)
      .where(eq(sessionsTable.tokenHash, hashSessionToken(token)));
  }

  clearSessionCookie(res);
  res.status(204).end();
});

/* -------------------------------------------------------------------------- */
/* Telegram two-factor authentication                                         */
/* -------------------------------------------------------------------------- */

const twoFactorSetupLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_2FA_SETUP_RATE_LIMIT ?? "10") || 10,
  15 * 60 * 1000,
  "Too many requests. Try again later.",
  "two-factor-setup",
);
const twoFactorCodeLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_2FA_RATE_LIMIT ?? "5") || 5,
  15 * 60 * 1000,
  "Too many verification attempts. Try again later.",
  "two-factor-code",
);

router.get("/auth/2fa/status", async (req, res) => {
  const user = await authenticatedUserForRequest(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  res.json({
    enabled: user.twoFactorEnabled,
    telegramConnected: Boolean(user.twoFactorTelegramId),
    telegramAvailable: telegramSetupIsConfigured() || devEchoCodes(),
    authenticatorAvailable: true,
    setupLink:
      user.twoFactorPendingNonce &&
      user.twoFactorPendingExpiresAt &&
      user.twoFactorPendingExpiresAt.getTime() > Date.now()
        ? buildBindLink(user.twoFactorPendingNonce)
        : null,
  });
});

router.post("/auth/2fa/setup", requireAllowedOrigin, twoFactorSetupLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, [])) {
    res.status(400).json({ error: "Unexpected two-factor setup fields." });
    return;
  }
  const user = await authenticatedUserForRequest(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (user.twoFactorEnabled) {
    res.status(409).json({ error: "Two-factor authentication is already enabled." });
    return;
  }
  if (
    !(await applyUserRateLimit(
      user.id,
      "two-factor-setup-user",
5,
      twoFactorRateWindowMs,
      res,
      "Try again shortly.",
    ))
  ) {
    return;
  }
  if (process.env.NODE_ENV === "production" && !twoFactorKeyIsConfigured()) {
    res.status(503).json({ error: "Two-factor encryption is not configured on the server." });
    return;
  }
  const localSetup = devEchoCodes() && !telegramSetupIsConfigured();
  const telegramAvailable = telegramSetupIsConfigured();

  const secret = generateTotpSecret();
  const nonce = localSetup ? null : telegramAvailable ? randomBytes(32).toString("base64url") : null;
  const pendingExpiresAt = nonce
    ? new Date(Date.now() + twoFactorBindNonceDurationMs)
    : null;
  const bindLink = nonce ? buildBindLink(nonce) : null;
  const otpauthUrl = buildOtpauthUrl(secret, user.username || user.login);
  const [prepared] = await db
    .update(usersTable)
    .set({
      twoFactorSecret: encryptSecret(secret),
      twoFactorTelegramId: localSetup ? `dev:${user.id}` : null,
      twoFactorPendingNonce: nonce,
      twoFactorPendingExpiresAt: pendingExpiresAt,
      updatedAt: new Date(),
    })
    .where(and(eq(usersTable.id, user.id), eq(usersTable.twoFactorEnabled, false)))
    .returning({ id: usersTable.id });
  if (!prepared) {
    res.status(409).json({ error: "Two-factor setup is already in progress or enabled." });
    return;
  }

  res.json({
    otpauthUrl,
    secret,
    telegramAvailable,
    bindLink,
    ...(localSetup ? { devCode: totp(secret) } : {}),
  });
});

router.post("/auth/2fa/setup/resend", requireAllowedOrigin, twoFactorSetupLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, [])) {
    res.status(400).json({ error: "Unexpected two-factor setup fields." });
    return;
  }
  const user = await authenticatedUserForRequest(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (user.twoFactorEnabled || !user.twoFactorSecret) {
    res.status(409).json({ error: "Complete two-factor setup before requesting a code." });
    return;
  }
  if (
    !(await applyUserRateLimit(
      user.id,
      "two-factor-setup-user",
5,
      twoFactorRateWindowMs,
      res,
      "Try again shortly.",
    ))
  ) {
    return;
  }
  const code = totp(decryptSecret(user.twoFactorSecret));
  const queued = telegramBotConfigured();
  if (queued && user.twoFactorTelegramId) {
    await enqueueTelegramMessage({
      chatId: user.twoFactorTelegramId,
      text: `EDUVERSE setup code: <code>${code}</code>`,
      deduplicationKey: `setup:${user.id}:${randomBytes(16).toString("hex")}`,
      expiresAt: new Date(Date.now() + 60_000),
    });
  }
  res.json({ sent: queued && Boolean(user.twoFactorTelegramId), ...(devEchoCodes() ? { devCode: code } : {}) });
});

router.post("/auth/2fa/enable", requireAllowedOrigin, twoFactorCodeLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, ["code"])) {
    res.status(400).json({ error: "Unexpected two-factor confirmation fields." });
    return;
  }
  const user = await authenticatedUserForRequest(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (
    !(await applyUserRateLimit(
      user.id,
      "two-factor-code-user",
5,
      twoFactorRateWindowMs,
      res,
      "Try again shortly.",
    ))
  ) {
    return;
  }
  const code = getString(req.body, "code")?.trim() ?? "";
  const setupStep = user.twoFactorSecret
    ? verifyTotpStep(decryptSecret(user.twoFactorSecret), code)
    : null;
  if (
    user.twoFactorEnabled ||
    !user.twoFactorSecret ||
    !/^\d{6}$/.test(code) ||
    setupStep === null
  ) {
    res.status(401).json({ error: "The confirmation code is invalid or expired." });
    return;
  }

  const recoveryCodes = generateRecoveryCodes();
  try {
    await db.transaction(async (tx) => {
      const [enabled] = await tx
        .update(usersTable)
        .set({
          twoFactorEnabled: true,
          twoFactorPendingNonce: null,
          twoFactorPendingExpiresAt: null,
          twoFactorEnabledAt: new Date(),
          twoFactorLastUsedStep: setupStep,
          updatedAt: new Date(),
        })
        .where(and(eq(usersTable.id, user.id), eq(usersTable.twoFactorEnabled, false)))
        .returning({ id: usersTable.id });
      if (!enabled) throw new TwoFactorChallengeConflict();
      await tx
        .delete(twoFactorRecoveryTable)
        .where(eq(twoFactorRecoveryTable.userId, user.id));
      await tx.insert(twoFactorRecoveryTable).values(
        recoveryCodes.map((recoveryCode) => ({
          userId: user.id,
          codeHash: hashRecoveryCode(recoveryCode),
        })),
      );
      // Sessions that were opened before the second factor was enabled are no
      // longer trustworthy — they are revoked in the same transaction. The
      // session of the current device stays alive.
      const currentToken = readSessionToken(req);
      await tx
        .update(sessionsTable)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessionsTable.userId, user.id),
            isNull(sessionsTable.revokedAt),
            ne(sessionsTable.tokenHash, hashSessionToken(currentToken ?? "")),
          ),
        );
    });
  } catch (requestError) {
    if (requestError instanceof TwoFactorChallengeConflict) {
      res.status(409).json({ error: "Two-factor setup has already been completed." });
      return;
    }
    throw requestError;
  }
  res.json({ enabled: true, recoveryCodes });
});

router.post("/auth/2fa/disable", requireAllowedOrigin, twoFactorCodeLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, ["code"])) {
    res.status(400).json({ error: "Unexpected two-factor disable fields." });
    return;
  }
  const user = await authenticatedUserForRequest(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (
    !(await applyUserRateLimit(
      user.id,
      "two-factor-code-user",
5,
      twoFactorRateWindowMs,
      res,
      "Try again shortly.",
    ))
  ) {
    return;
  }
  const code = getString(req.body, "code")?.trim() ?? "";
  if (!user.twoFactorEnabled || !user.twoFactorSecret) {
    res.status(409).json({ error: "Two-factor authentication is not enabled." });
    return;
  }

  const disableTotpStep = /^\d{6}$/.test(code)
    ? verifyTotpStep(decryptSecret(user.twoFactorSecret), code)
    : null;
  const isTotpCode = disableTotpStep !== null;
  const recoveryHash = /^[a-fA-F0-9]{4}(?:-[a-fA-F0-9]{4}){2}$/.test(code)
    ? hashRecoveryCode(code)
    : null;
  const [recovery] = recoveryHash
    ? await db
        .select({ id: twoFactorRecoveryTable.id })
        .from(twoFactorRecoveryTable)
        .where(
          and(
            eq(twoFactorRecoveryTable.userId, user.id),
            eq(twoFactorRecoveryTable.codeHash, recoveryHash),
            isNull(twoFactorRecoveryTable.usedAt),
          ),
        )
        .limit(1)
    : [];
  if (!isTotpCode && !recovery) {
    res.status(401).json({ error: "The Telegram or recovery code is invalid." });
    return;
  }

  try {
    await db.transaction(async (tx) => {
      if (recovery) {
        const [usedRecovery] = await tx
          .update(twoFactorRecoveryTable)
          .set({ usedAt: new Date() })
          .where(
            and(
              eq(twoFactorRecoveryTable.id, recovery.id),
              isNull(twoFactorRecoveryTable.usedAt),
            ),
          )
          .returning({ id: twoFactorRecoveryTable.id });
        if (!usedRecovery) throw new TwoFactorChallengeConflict();
      }

      const [disabled] = await tx
        .update(usersTable)
        .set({
          twoFactorEnabled: false,
          twoFactorSecret: null,
          twoFactorTelegramId: null,
          twoFactorPendingNonce: null,
          twoFactorPendingExpiresAt: null,
          twoFactorEnabledAt: null,
          twoFactorLastUsedStep: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(usersTable.id, user.id),
            eq(usersTable.twoFactorEnabled, true),
            ...(disableTotpStep === null
              ? []
              : [
                  or(
                    isNull(usersTable.twoFactorLastUsedStep),
                    lt(usersTable.twoFactorLastUsedStep, disableTotpStep),
                  ),
                ]),
          ),
        )
        .returning({ id: usersTable.id });
      if (!disabled) throw new TwoFactorChallengeConflict();

      await tx
        .delete(twoFactorChallengesTable)
        .where(eq(twoFactorChallengesTable.userId, user.id));
      await tx
        .delete(twoFactorRecoveryTable)
        .where(eq(twoFactorRecoveryTable.userId, user.id));
    });
  } catch (error) {
    if (error instanceof TwoFactorChallengeConflict) {
      res.status(409).json({ error: "The two-factor code was already used. Try a new code." });
      return;
    }
    throw error;
  }
  res.json({ enabled: false });
});

router.post("/auth/2fa/login/resend", requireAllowedOrigin, twoFactorSetupLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, ["challengeToken"])) {
    res.status(400).json({ error: "Unexpected two-factor challenge fields." });
    return;
  }
  const challengeToken = challengeTokenFrom(req.body);
  if (!challengeToken) {
    res.status(400).json({ error: "A valid challenge token is required." });
    return;
  }
  const [challenge] = await db
    .select({
      userId: twoFactorChallengesTable.userId,
      expiresAt: twoFactorChallengesTable.expiresAt,
      consumedAt: twoFactorChallengesTable.consumedAt,
      secret: usersTable.twoFactorSecret,
      telegramId: usersTable.twoFactorTelegramId,
    })
    .from(twoFactorChallengesTable)
    .innerJoin(usersTable, eq(usersTable.id, twoFactorChallengesTable.userId))
    .where(eq(twoFactorChallengesTable.tokenHash, hashChallengeToken(challengeToken)))
    .limit(1);
  if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() <= Date.now()) {
    res.status(410).json({ error: "This two-factor challenge has expired. Sign in again." });
    return;
  }
  if (!challenge.secret || !challenge.telegramId) {
    res.status(503).json({ error: "Two-factor authentication is not configured correctly." });
    return;
  }
  if (
    !(await applyUserRateLimit(
      challenge.userId,
      "two-factor-login-user",
      5,
      twoFactorRateWindowMs,
      res,
      "Try again shortly.",
    ))
  ) {
    return;
  }
  const code = totp(decryptSecret(challenge.secret));
  const queued = telegramBotConfigured();
  if (queued && challenge.telegramId) {
    await enqueueTelegramMessage({
      chatId: challenge.telegramId,
      text: `EDUVERSE sign-in code: <code>${code}</code>`,
      deduplicationKey: `login-resend:${hashChallengeToken(challengeToken)}:${randomBytes(12).toString("hex")}`,
      expiresAt: new Date(Date.now() + 60_000),
    });
  }
  res.json({ sent: queued && Boolean(challenge.telegramId), ...(devEchoCodes() ? { devCode: code } : {}) });
});

class TwoFactorChallengeConflict extends Error {}

router.post("/auth/2fa/login/verify", requireAllowedOrigin, twoFactorCodeLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, ["challengeToken", "code"])) {
    res.status(400).json({ error: "Unexpected two-factor verification fields." });
    return;
  }
  const challengeToken = challengeTokenFrom(req.body);
  const code = getString(req.body, "code")?.trim() ?? "";
  if (
    !challengeToken ||
    (!/^\d{6}$/.test(code) && !/^[a-fA-F0-9]{4}(?:-[a-fA-F0-9]{4}){2}$/.test(code))
  ) {
    res.status(400).json({ error: "Enter a valid six-digit or recovery code." });
    return;
  }
  const [challenge] = await db
    .select({
      id: twoFactorChallengesTable.id,
      userId: usersTable.id,
      secret: usersTable.twoFactorSecret,
      telegramId: usersTable.twoFactorTelegramId,
      enabled: usersTable.twoFactorEnabled,
      expiresAt: twoFactorChallengesTable.expiresAt,
      consumedAt: twoFactorChallengesTable.consumedAt,
    })
    .from(twoFactorChallengesTable)
    .innerJoin(usersTable, eq(usersTable.id, twoFactorChallengesTable.userId))
    .where(eq(twoFactorChallengesTable.tokenHash, hashChallengeToken(challengeToken)))
    .limit(1);
  if (
    !challenge ||
    challenge.consumedAt ||
    challenge.expiresAt.getTime() <= Date.now() ||
    !challenge.enabled ||
    !challenge.secret
  ) {
    res.status(410).json({ error: "This two-factor challenge has expired. Sign in again." });
    return;
  }
  if (
    !(await applyUserRateLimit(
      challenge.userId,
      "two-factor-code-user",
5,
      twoFactorRateWindowMs,
      res,
      "Try again shortly.",
    ))
  ) {
    return;
  }

  const totpStep = /^\d{6}$/.test(code)
    ? verifyTotpStep(decryptSecret(challenge.secret), code)
    : null;
  const isTotpCode = totpStep !== null;
  const recoveryHash = /^[a-fA-F0-9]{4}(?:-[a-fA-F0-9]{4}){2}$/.test(code)
    ? hashRecoveryCode(code)
    : null;
  const [recovery] = recoveryHash
    ? await db
        .select({ id: twoFactorRecoveryTable.id })
        .from(twoFactorRecoveryTable)
        .where(
          and(
            eq(twoFactorRecoveryTable.userId, challenge.userId),
            eq(twoFactorRecoveryTable.codeHash, recoveryHash),
            isNull(twoFactorRecoveryTable.usedAt),
          ),
        )
        .limit(1)
    : [];
  if (!isTotpCode && !recovery) {
    res.status(401).json({ error: "The Telegram or recovery code is invalid." });
    return;
  }

  const sessionToken = createSessionToken();
  try {
    const user = await db.transaction(async (tx) => {
      const [consumedChallenge] = await tx
        .update(twoFactorChallengesTable)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(twoFactorChallengesTable.id, challenge.id),
            isNull(twoFactorChallengesTable.consumedAt),
            gt(twoFactorChallengesTable.expiresAt, new Date()),
          ),
        )
        .returning({ id: twoFactorChallengesTable.id });
      if (!consumedChallenge) throw new TwoFactorChallengeConflict();

      if (recovery) {
        const [usedRecovery] = await tx
          .update(twoFactorRecoveryTable)
          .set({ usedAt: new Date() })
          .where(and(eq(twoFactorRecoveryTable.id, recovery.id), isNull(twoFactorRecoveryTable.usedAt)))
          .returning({ id: twoFactorRecoveryTable.id });
        if (!usedRecovery) throw new TwoFactorChallengeConflict();
      }

      if (totpStep !== null) {
        const [usedStep] = await tx
          .update(usersTable)
          .set({ twoFactorLastUsedStep: totpStep })
          .where(
            and(
              eq(usersTable.id, challenge.userId),
              or(
                isNull(usersTable.twoFactorLastUsedStep),
                lt(usersTable.twoFactorLastUsedStep, totpStep),
              ),
            ),
          )
          .returning({ id: usersTable.id });
        if (!usedStep) throw new TwoFactorChallengeConflict();
      }

      const [account] = await tx
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, challenge.userId))
        .limit(1);
      if (!account) throw new Error("Two-factor user no longer exists.");

      await tx.insert(sessionsTable).values({
        userId: account.id,
        tokenHash: hashSessionToken(sessionToken),
        ...sessionMeta(req),
        expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
      });
      return account;
    });
    setSessionCookie(res, sessionToken);
    res.json({ user: publicUser(user) });
  } catch (error) {
    if (error instanceof TwoFactorChallengeConflict) {
      res.status(409).json({ error: "This challenge or recovery code was already used. Sign in again." });
      return;
    }
    throw error;
  }
});

router.post("/auth/2fa/telegram/webhook", async (req, res) => {
  const expectedSecret = telegramWebhookSecret();
  const receivedSecret = req.get("x-telegram-bot-api-secret-token") ?? "";
  if (!matchesTelegramWebhookSecret(expectedSecret, receivedSecret)) {
    res.status(403).json({ error: "Invalid Telegram webhook secret." });
    return;
  }

  const message = isRecord(req.body) && isRecord(req.body.message) ? req.body.message : null;
  const chat = message && isRecord(message.chat) ? message.chat : null;
  const chatIdValue = chat?.id;
  const nonce = telegramBindNonceFromMessage(chat?.type, message?.text);
  const validChatId =
    (typeof chatIdValue === "number" &&
      Number.isSafeInteger(chatIdValue) &&
      chatIdValue > 0) ||
    (typeof chatIdValue === "string" &&
      /^[1-9]\d{0,19}$/.test(chatIdValue));
  if (
    !nonce ||
    !validChatId
  ) {
    res.status(200).json({ ok: true });
    return;
  }

  const chatId = String(chatIdValue);
  const [user] = await db
    .select({
      id: usersTable.id,
      secret: usersTable.twoFactorSecret,
      pendingNonce: usersTable.twoFactorPendingNonce,
      pendingExpiresAt: usersTable.twoFactorPendingExpiresAt,
      enabled: usersTable.twoFactorEnabled,
    })
    .from(usersTable)
    .where(eq(usersTable.twoFactorPendingNonce, nonce))
    .limit(1);
  if (
    !user?.secret ||
    !isActiveTelegramBindNonce({
      candidate: nonce,
      pendingNonce: user.pendingNonce,
      pendingExpiresAt: user.pendingExpiresAt,
      enabled: user.enabled,
    })
  ) {
    res.status(200).json({ ok: true });
    return;
  }
  const code = totp(decryptSecret(user.secret));
  let updated: { id: string } | undefined;
  try {
    const [bound] = await db.transaction(async (tx) => {
      const now = new Date();
      const [claimed] = await tx
        .update(usersTable)
        .set({
          twoFactorTelegramId: chatId,
          twoFactorPendingNonce: null,
          twoFactorPendingExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(usersTable.id, user.id),
            eq(usersTable.twoFactorPendingNonce, nonce),
            eq(usersTable.twoFactorEnabled, false),
            gt(usersTable.twoFactorPendingExpiresAt, now),
          ),
        )
        .returning({ id: usersTable.id });
      if (!claimed) return [];

      await tx
        .insert(telegramOutboxTable)
        .values({
          chatId,
          encryptedText: encryptSecret(`EDUVERSE Telegram connected. Setup code: <code>${code}</code>`),
          deduplicationKey: `bind:${user.id}:${hashSessionToken(nonce)}`,
          expiresAt: new Date(Date.now() + 60_000),
        })
        .onConflictDoNothing({
          target: telegramOutboxTable.deduplicationKey,
        });
      return [claimed];
    });
    updated = bound;
  } catch (error) {
    if (!isUniqueConstraintViolation(error)) throw error;
  }
  if (!updated) {
    res.status(200).json({ ok: true });
    return;
  }

  res.status(200).json({ ok: true });
});

/* -------------------------------------------------------------------------- */
/* QR device-confirmation sign-in (Steam-Guard style)                          */
/* -------------------------------------------------------------------------- */

const QR_TTL_MS = 3 * 60 * 1000;
const qrPollLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_QR_POLL_RATE_LIMIT ?? "120") || 120,
  60 * 1000,
  "Too many requests. Try again later.",
  "qr-poll",
);
const qrStartLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_QR_START_RATE_LIMIT ?? "10") || 10,
  15 * 60 * 1000,
  "Too many QR requests. Try again later.",
  "qr-start",
);
const qrApproveLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_QR_APPROVE_RATE_LIMIT ?? "20") || 20,
  15 * 60 * 1000,
  "Too many approval attempts. Try again later.",
  "qr-approve",
);
const qrConsumeLimiter = createRateLimiter(
  Number(process.env.EDUVERSE_QR_CONSUME_RATE_LIMIT ?? "20") || 20,
  15 * 60 * 1000,
  "Too many requests. Try again later.",
  "qr-consume",
);

function randomCode(): string {
  // 8-character human-friendly code; ambiguous characters removed.
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i += 1) {
    code += alphabet[bytes[i]! % alphabet.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

type QrStatus = "pending" | "scanned" | "approved" | "consumed" | "expired" | "denied";

function effectiveStatus(row: {
  status: QrStatus;
  expiresAt: Date;
}): QrStatus {
  // Every state expires, also an approved one — otherwise a request that was
  // approved once could be used months later.
  if (row.expiresAt.getTime() <= Date.now()) return "expired";
  return row.status;
}

/**
 * Step 1 вЂ” a device that is NOT signed in asks for a challenge. It receives a
 * device token (kept in memory only on that device) plus a code / QR payload to
 * display. Nothing that can be replayed is stored in plain text.
 */
router.post("/auth/qr/start", requireAllowedOrigin, qrStartLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, ["deviceLabel"])) {
    res.status(400).json({ error: "Unexpected QR request fields." });
    return;
  }
  const deviceLabel = getString(req.body, "deviceLabel")?.trim().slice(0, 80) ?? "";
  const deviceToken = createSessionToken();
  const approveToken = createSessionToken();
  const code = randomCode();
  const expiresAt = new Date(Date.now() + QR_TTL_MS);

  await db.insert(qrLoginSessionsTable).values({
    deviceTokenHash: hashSessionToken(deviceToken),
    approveTokenHash: hashSessionToken(approveToken),
    code: hashSessionToken(code).slice(0, 12),
    status: "pending",
    deviceLabel,
    expiresAt,
  });

  res.status(201).json({
    deviceToken,
    code,
    expiresAt: expiresAt.toISOString(),
    // The signed-in phone scans this URL; it deep-links to the approval screen.
    approveUrl: `/login?qr=${encodeURIComponent(code)}`,
  });
});

/**
 * Step 2 вЂ” the requesting device polls for its challenge status. Once approved
 * it calls /consume.
 */
router.get("/auth/qr/status", qrPollLimiter, async (req, res) => {
  const deviceToken = typeof req.query.deviceToken === "string" ? req.query.deviceToken : "";
  if (!deviceToken || deviceToken.length > 128) {
    res.status(400).json({ error: "A device token is required." });
    return;
  }
  const [row] = await db
    .select()
    .from(qrLoginSessionsTable)
    .where(eq(qrLoginSessionsTable.deviceTokenHash, hashSessionToken(deviceToken)))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "QR request not found." });
    return;
  }
  res.json({
    status: effectiveStatus({ status: row.status as QrStatus, expiresAt: row.expiresAt }),
    expiresAt: row.expiresAt.toISOString(),
  });
});

/**
 * Step 3 вЂ” an already signed-in device approves the challenge by code. This is
 * the "scan from my phone" action: the phone is authenticated, the new device
 * is not.
 */
router.post(
  "/auth/qr/approve",
  requireAllowedOrigin,
  qrApproveLimiter,
  async (req, res) => {
    const token = readSessionToken(req);
    if (!token) {
      res.status(401).json({ error: "Sign in on this device before approving a QR request." });
      return;
    }
    if (!hasOnlyFields(req.body, ["code"])) {
      res.status(400).json({ error: "Unexpected QR approval fields." });
      return;
    }
    const [approver] = await db
      .select({ id: usersTable.id, role: usersTable.role })
      .from(sessionsTable)
      .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
      .where(
        and(
          eq(sessionsTable.tokenHash, hashSessionToken(token)),
          isNull(sessionsTable.revokedAt),
          gt(sessionsTable.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!approver) {
      res.status(401).json({ error: "Sign in on this device before approving a QR request." });
      return;
    }
    const code = getString(req.body, "code")?.trim().toUpperCase();
    if (!code || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
      res.status(400).json({ error: "Enter the code shown on the other device." });
      return;
    }
    const [row] = await db
      .select()
      .from(qrLoginSessionsTable)
      .where(eq(qrLoginSessionsTable.code, hashSessionToken(code).slice(0, 12)))
      .limit(1);
    if (!row) {
      res.status(404).json({ error: "That code is not valid." });
      return;
    }
    const status = effectiveStatus({ status: row.status as QrStatus, expiresAt: row.expiresAt });
    if (status === "expired") {
      res.status(410).json({ error: "This QR request has expired. Ask for a new one." });
      return;
    }
    if (status === "consumed") {
      res.status(409).json({ error: "This QR request was already used." });
      return;
    }
    if (status === "approved") {
      res.status(409).json({ error: "This QR request was already approved." });
      return;
    }

    const sessionToken = createSessionToken();
    // The approval is single shot: only a request that is still pending can be
    // approved, so a second approval cannot replace the first one.
    const [approved] = await db
      .update(qrLoginSessionsTable)
      .set({
        status: "approved",
        userId: approver.id,
        approvedBy: approver.id,
        issuedSessionToken: hashSessionToken(sessionToken),
      })
      .where(
        and(
          eq(qrLoginSessionsTable.id, row.id),
          eq(qrLoginSessionsTable.status, "pending"),
        ),
      )
      .returning({ id: qrLoginSessionsTable.id });
    if (!approved) {
      res.status(409).json({ error: "This QR request was already handled." });
      return;
    }

    res.json({ approved: true, expiresAt: row.expiresAt.toISOString() });
  },
);

/**
 * Step 4 вЂ” the requesting device exchanges its device token for the session the
 * approving device minted. The intermediate token is stored only as a digest.
 */
router.post("/auth/qr/consume", requireAllowedOrigin, qrConsumeLimiter, async (req, res) => {
  if (!hasOnlyFields(req.body, ["deviceToken"])) {
    res.status(400).json({ error: "Unexpected QR consume fields." });
    return;
  }
  const deviceToken = getString(req.body, "deviceToken");
  if (!deviceToken || deviceToken.length > 128) {
    res.status(400).json({ error: "A device token is required." });
    return;
  }
  const [row] = await db
    .select()
    .from(qrLoginSessionsTable)
    .where(eq(qrLoginSessionsTable.deviceTokenHash, hashSessionToken(deviceToken)))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "QR request not found." });
    return;
  }
  const status = effectiveStatus({ status: row.status as QrStatus, expiresAt: row.expiresAt });
  if (status !== "approved" || !row.userId || !row.issuedSessionToken) {
    res.status(409).json({ error: status === "expired" ? "This QR request has expired." : "This QR request has not been approved yet." });
    return;
  }

  // Re-mint a fresh session so the intermediate digest is never the cookie.
  const freshToken = createSessionToken();
  const [account] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, row.userId))
    .limit(1);
  if (!account) {
    res.status(404).json({ error: "The approving account no longer exists." });
    return;
  }
  await db.transaction(async (tx) => {
    await tx.insert(sessionsTable).values({
      userId: account.id,
      tokenHash: hashSessionToken(freshToken),
      ...sessionMeta(req),
      expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
    });
    await tx
      .update(qrLoginSessionsTable)
      .set({ status: "consumed", consumedAt: new Date(), issuedSessionToken: null })
      .where(eq(qrLoginSessionsTable.id, row.id));
  });

  setSessionCookie(res, freshToken);
  res.json({ user: publicUser(account) });
});

/* -------------------------------------------------------------------------- */
/* Sign-in with Google                                                         */
/* -------------------------------------------------------------------------- */
/*
 * Accounts are still created only by the school (or EDUVERSE). A user who is
 * signed in links their Google account in the profile; after that the
 * "Sign in with Google" button works for them. Nobody can register through Google.
 *
 * Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the hosting settings, and the
 * redirect URI https://<site>/api/auth/google/callback added in Google Cloud.
 */
const GOOGLE_COOKIE = "eduverse.goauth";
const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const base64url = (buffer: Buffer) => buffer.toString("base64url");

function googleRedirectUri(req: Request): string {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const host = req.get("x-forwarded-host") || req.get("host") || "";
  const proto = req.get("x-forwarded-proto") || req.protocol;
  return `${proto}://${host}/api/auth/google/callback`;
}

router.get("/auth/google/status", async (req, res) => {
  const viewer = await authenticatedUserForRequest(req);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ enabled: googleConfigured(), linkedEmail: viewer?.googleEmail ?? null });
});

router.get("/auth/google/start", loginAddressLimiter, async (req, res) => {
  if (!googleConfigured()) { res.redirect(302, "/login?google=off"); return; }
  const mode = req.query.mode === "link" ? "link" : req.query.mode === "recover" ? "recover" : "login";
  if (mode === "link" && !(await authenticatedUserForRequest(req))) { res.redirect(302, "/login"); return; }
  const state = base64url(randomBytes(24));
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  res.cookie(GOOGLE_COOKIE, JSON.stringify({ state, verifier, mode }), { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/api/auth/google", maxAge: 10 * 60 * 1000 });
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(req),
    response_type: "code",
    scope: "openid email",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

router.get("/auth/google/callback", loginAddressLimiter, async (req, res) => {
  const fail = (reason: string) => { res.clearCookie(GOOGLE_COOKIE, { path: "/api/auth/google" }); res.redirect(302, `/login?google=${reason}`); };
  if (!googleConfigured()) { fail("off"); return; }
  let saved: { state?: string; verifier?: string; mode?: string } = {};
  try { saved = JSON.parse(String(req.cookies?.[GOOGLE_COOKIE] ?? "{}")); } catch { saved = {}; }
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!code || !state || !saved.state || !saved.verifier || state !== saved.state) { fail("error"); return; }

  // Exchange the code over TLS directly with Google; the ID token comes from Google itself.
  let claims: { sub?: string; email?: string; email_verified?: boolean; aud?: string; iss?: string; exp?: number } = {};
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: googleRedirectUri(req),
        grant_type: "authorization_code",
        code_verifier: saved.verifier,
      }).toString(),
    });
    if (!response.ok) { logger.warn({ status: response.status }, "google token exchange failed"); fail("error"); return; }
    const body = (await response.json()) as { id_token?: string };
    const payload = body.id_token?.split(".")[1];
    claims = payload ? JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) : {};
  } catch (error) {
    logger.warn({ err: error }, "google sign-in failed");
    fail("error");
    return;
  }
  const validIssuer = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
  if (!claims.sub || claims.aud !== process.env.GOOGLE_CLIENT_ID || !validIssuer || !claims.exp || claims.exp * 1000 < Date.now() || claims.email_verified !== true) {
    fail("error");
    return;
  }
  res.clearCookie(GOOGLE_COOKIE, { path: "/api/auth/google" });

  if (saved.mode === "link") {
    const viewer = await authenticatedUserForRequest(req);
    if (!viewer) { res.redirect(302, "/login"); return; }
    const [taken] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.googleSub, claims.sub)).limit(1);
    if (taken && taken.id !== viewer.id) { res.redirect(302, "/profile?google=taken"); return; }
    await db.update(usersTable).set({ googleSub: claims.sub, googleEmail: claims.email ?? null, updatedAt: new Date() }).where(eq(usersTable.id, viewer.id));
    // The profile e-mail is filled from Google when it is still empty.
    if (claims.email) await db.update(usersTable).set({ email: claims.email }).where(and(eq(usersTable.id, viewer.id), isNull(usersTable.email)));
    res.redirect(302, "/profile?google=linked");
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.googleSub, claims.sub)).limit(1);
  if (!user) { res.redirect(302, "/login?google=notlinked"); return; }
  if (ACCOUNT_BLOCKED.includes(user.status)) { res.redirect(302, "/login?google=blocked"); return; }
  if (await schoolIsOff(user.id, user.role)) { res.redirect(302, "/login?google=schooloff"); return; }
  // With two-factor protection on, Google alone is not enough: sign in with the password and the code.
  if (user.twoFactorEnabled) { res.redirect(302, "/login?google=twofactor"); return; }

  if (saved.mode === "recover") {
    // The account was stolen or the password forgotten: Google proved the owner.
    // Close every sign-in on every device, then let the owner set a new password.
    const closed = await db.delete(sessionsTable).where(eq(sessionsTable.userId, user.id)).returning({ id: sessionsTable.id });
    await db.update(usersTable).set({ mustChangePassword: true, recoveryUntil: new Date(Date.now() + 15 * 60 * 1000), updatedAt: new Date() }).where(eq(usersTable.id, user.id));
    await writeAudit(null, user.id, "recover-google", user.id, { sessionsClosed: closed.length });
    const recoveryToken = createSessionToken();
    await db.insert(sessionsTable).values({
      userId: user.id,
      tokenHash: hashSessionToken(recoveryToken),
      ...sessionMeta(req),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    setSessionCookie(res, recoveryToken, false);
    res.redirect(302, `/profile?google=recovered&closed=${closed.length}`);
    return;
  }
  const sessionToken = createSessionToken();
  await db.insert(sessionsTable).values({
    userId: user.id,
    tokenHash: hashSessionToken(sessionToken),
    ...sessionMeta(req),
    expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
  });
  setSessionCookie(res, sessionToken, true);
  res.redirect(302, "/dashboard");
});

router.post("/auth/google/unlink", requireAllowedOrigin, loginAddressLimiter, async (req, res) => {
  const viewer = await authenticatedUserForRequest(req);
  if (!viewer) { res.status(401).json({ error: "Authentication required." }); return; }
  // A thief with a stolen session must not remove the owner's way back.
  const password = getString(req.body, "password") ?? "";
  if (!(await verifyPassword(password, viewer.passwordHash))) { res.status(400).json({ error: "The current password is wrong." }); return; }
  await db.update(usersTable).set({ googleSub: null, googleEmail: null, updatedAt: new Date() }).where(eq(usersTable.id, viewer.id));
  res.json({ unlinked: true });
});

export default router;
