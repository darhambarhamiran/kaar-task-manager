import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { InsertUser, passwordResetTokens, users } from "../drizzle/schema";
import { ENV } from "./_core/env";

// Neon closes an idle compute/socket after quiet periods. Keep this pool
// configuration when changing the file: it closes idle connections first, so a
// request after a quiet period does not pick up a connection the server
// already dropped. connectionTimeoutMillis also covers Neon cold starts.
const IDLE_TIMEOUT_MS = 240_000;
const CONNECTION_TIMEOUT_MS = 30_000;
const CONNECTION_LOST_CODES = new Set([
  "ECONNRESET",
  "EPIPE",
  "57P01",
  "57P03",
]);

function isConnectionLost(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_LOST_CODES.has(code);
}

function isReadStatement(query: unknown): boolean {
  const sql =
    typeof query === "string"
      ? query
      : (query as { sql?: unknown } | null)?.sql;
  return typeof sql === "string" && /^\s*(select|show)\b/i.test(sql);
}

function createDb(uri: string) {
  // sslmode comes from the Neon connection string itself; pg >= 8.11 applies it
  // the same way libpq does (encrypt, no certificate pinning).
  const pool = new pg.Pool({
    connectionString: uri,
    max: 10,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
  });
  _pool = pool;

  // Retry a read once on another connection when its connection was lost.
  // Writes are not retried: a lost connection cannot tell whether they applied.
  const run = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
  const runWithRetry = async (...args: unknown[]) => {
    try {
      return await run(...args);
    } catch (error) {
      if (!isReadStatement(args[0]) || !isConnectionLost(error)) throw error;
      return run(...args);
    }
  };
  Object.assign(pool, { query: runWithRetry });

  return drizzle(pool);
}

let _db: ReturnType<typeof createDb> | null = null;
// Raw pool handle, kept only for closeDb() on graceful shutdown.
let _pool: pg.Pool | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// Closes every pooled connection: used by the graceful shutdown path so a
// restart does not leave sockets half-open against the managed database.
export async function closeDb(): Promise<void> {
  const pool = _pool;
  _pool = null;
  _db = null;
  if (pool) await pool.end();
}

function getAffectedRows(result: unknown): number {
  // node-postgres reports UPDATE/DELETE matches on rowCount.
  const header = Array.isArray(result) ? result[0] : result;
  const rowCount = (header as { rowCount?: unknown } | null)?.rowCount;
  return typeof rowCount === "number" ? rowCount : 0;
}

function isDuplicateEntryError(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === "object";
    depth++
  ) {
    const candidate = current as { code?: unknown; cause?: unknown };
    if (candidate.code === "23505") return true;
    current = candidate.cause;
  }
  return false;
}

function safeDbErrorCode(error: unknown): string {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === "object";
    depth++
  ) {
    const candidate = current as {
      code?: unknown;
      errno?: unknown;
      cause?: unknown;
    };
    if (
      typeof candidate.code === "string" &&
      /^[A-Z0-9_]{1,40}$/.test(candidate.code)
    ) {
      return candidate.code;
    }
    if (
      typeof candidate.errno === "number" &&
      Number.isInteger(candidate.errno)
    ) {
      return `ERRNO_${candidate.errno}`;
    }
    current = candidate.cause;
  }
  return "UNKNOWN";
}

function buildUserWrite(user: InsertUser): {
  values: InsertUser;
  updateSet: Record<string, unknown>;
} {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const values: InsertUser = {
    openId: user.openId,
  };
  const updateSet: Record<string, unknown> = {};

  const textFields = ["name", "email", "loginMethod", "teamRole"] as const;
  type TextField = (typeof textFields)[number];

  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };

  textFields.forEach(assignNullable);

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  if (!values.lastSignedIn) {
    values.lastSignedIn = new Date();
  }

  if (Object.keys(updateSet).length === 0) {
    updateSet.lastSignedIn = new Date();
  }

  return { values, updateSet };
}

export async function upsertUser(user: InsertUser): Promise<void> {
  const { values, updateSet } = buildUserWrite(user);
  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  try {
    await db.insert(users).values(values).onConflictDoUpdate({
      target: users.openId,
      set: updateSet,
    });
  } catch (error) {
    console.error(
      `[Database] Failed to upsert user (${safeDbErrorCode(error)})`
    );
    throw error;
  }
}

// First-time JWT/Preview sync: insert only when absent so a concurrent OAuth or
// first sync on another instance is never overwritten.
export async function createUserIfAbsent(
  user: InsertUser
): Promise<{ inserted: boolean }> {
  const { values } = buildUserWrite(user);
  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }
  try {
    await db.insert(users).values(values);
    return { inserted: true };
  } catch (error) {
    if (isDuplicateEntryError(error)) {
      return { inserted: false };
    }
    console.error(
      `[Database] Failed to create user (${safeDbErrorCode(error)})`
    );
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// Conditional role update: called only when teamRole changes or 401 clears it,
// so unchanged refreshes never write DB or invalidate other instances' TTL.
// The existing unique openId bounds this update to at most one row.
export async function updateUserTeamRole(
  openId: string,
  expectedRole: string | null,
  teamRole: string | null,
  lastSignedIn: Date
): Promise<{ updated: boolean }> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db
    .update(users)
    .set({ teamRole, lastSignedIn })
    .where(
      and(
        eq(users.openId, openId),
        expectedRole === null
          ? isNull(users.teamRole)
          : eq(users.teamRole, expectedRole)
      )
    );
  return { updated: getAffectedRows(result) === 1 };
}

// Standalone email sign-in (loginMethod='local'). Reads only local rows so an
// OAuth user sharing the same address can never be matched or overwritten.
export async function getUserByEmailForLocalLogin(email: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }
  const result = await db
    .select()
    .from(users)
    .where(and(eq(users.email, email), eq(users.loginMethod, "local")))
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// Inserts a standalone account. Never touches other login methods; the partial
// unique index users_email_local_unique bounds one account per email. The
// caller owns hashing — this layer stores the hash as given, without logging it.
export async function createLocalUser(
  user: InsertUser
): Promise<{ created: boolean }> {
  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }
  try {
    await db.insert(users).values(user);
    return { created: true };
  } catch (error) {
    if (isDuplicateEntryError(error)) {
      return { created: false };
    }
    console.error(
      `[Database] Failed to create local user (${safeDbErrorCode(error)})`
    );
    throw error;
  }
}

// Logout revocation: atomically bump the counter every outstanding session
// token is checked against (see sdk.authenticateRequest).
export async function revokeUserSessions(openId: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.openId, openId));
}

// --- Password recovery (standalone email accounts) ------------------------
// Only token hashes reach this layer; the raw token lives in the email link.

export async function createPasswordResetToken(
  userId: number,
  tokenHash: string,
  expiresAt: Date
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  // One live token per account: a new request kills earlier links.
  await db
    .delete(passwordResetTokens)
    .where(eq(passwordResetTokens.userId, userId));
  await db.insert(passwordResetTokens).values({ userId, tokenHash, expiresAt });
}

export async function getPasswordResetToken(tokenHash: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, tokenHash))
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// Marks the token used (only if still unused), sets the new password hash
// and revokes every existing session in the same step. Returns false when
// the token was already consumed by a concurrent request.
export async function completePasswordReset(
  tokenId: number,
  userId: number,
  passwordHash: string
): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const claimed = await db
    .update(passwordResetTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(passwordResetTokens.id, tokenId),
        isNull(passwordResetTokens.usedAt)
      )
    );
  if (getAffectedRows(claimed) !== 1) return false;
  await db
    .update(users)
    .set({
      passwordHash,
      sessionVersion: sql`${users.sessionVersion} + 1`,
    })
    .where(eq(users.id, userId));
  await db
    .delete(passwordResetTokens)
    .where(eq(passwordResetTokens.userId, userId));
  return true;
}

// TODO: add feature queries here as your schema grows.
