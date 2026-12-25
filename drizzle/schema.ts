import { sql } from "drizzle-orm";
import {
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Core user table backing the platform OAuth flow and the standalone email
 * sign-in. Keep platform-owned identity details separate from application
 * roles. Standalone accounts are the rows with loginMethod = 'local'; their
 * passwordHash uses the scrypt format defined in server/_core/localAuth.ts.
 */
export const roleEnum = pgEnum("user_role", ["user", "admin"]);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    openId: varchar("openId", { length: 64 }).notNull().unique(),
    name: text("name"),
    email: varchar("email", { length: 320 }),
    // scrypt password hash, only for standalone (loginMethod='local') accounts.
    // Nullable on purpose: platform OAuth users never get one, and adding the
    // column must not change their inserts or syncs in any way.
    passwordHash: text("passwordHash"),
    // Bumped on logout; session JWTs carry the version they were minted with
    // and are rejected once it no longer matches, which makes logout revoke
    // every previously issued token instead of only clearing one cookie.
    sessionVersion: integer("sessionVersion").default(0).notNull(),
    loginMethod: varchar("loginMethod", { length: 64 }),
    teamRole: varchar("teamRole", { length: 64 }),
    role: roleEnum("role").default("user").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    // Auto-update on write lives in a database trigger (set_updated_at) added in
    // the initial Postgres migration — same behavior MySQL had via
    // ON UPDATE CURRENT_TIMESTAMP.
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
    lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  },
  table => [
    // One standalone account per email, scoped to local accounts only: the
    // platform OAuth flow keeps its original (unconstrained) email behavior,
    // and multiple NULL emails stay legal in Postgres unique indexes.
    uniqueIndex("users_email_local_unique")
      .on(table.email)
      .where(sql`${table.loginMethod} = 'local'`),
  ]
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const priorityEnum = pgEnum("task_priority", ["low", "medium", "high"]);
export const statusEnum = pgEnum("task_status", [
  "todo",
  "in_progress",
  "done",
]);

export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description"),
    // Calendar date, not a timestamp: deadlines should not shift across timezones.
    dueDate: date("dueDate", { mode: "string" }),
    priority: priorityEnum("priority").default("medium").notNull(),
    status: statusEnum("status").default("todo").notNull(),
    // Optimistic-locking counter: every update must present the version it
    // read and increments it, so concurrent edits conflict instead of
    // silently overwriting each other.
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    index("tasks_user_status_updated_idx").on(
      table.userId,
      table.status,
      table.updatedAt
    ),
    index("tasks_user_due_date_idx").on(table.userId, table.dueDate),
  ]
);

export type Task = typeof tasks.$inferSelect;
export type InsertTask = typeof tasks.$inferInsert;

// Password-reset tokens for standalone email accounts. Only the SHA-256 hash
// of the token is stored; the raw token exists solely in the emailed link.
export const passwordResetTokens = pgTable(
  "passwordResetTokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
    expiresAt: timestamp("expiresAt").notNull(),
    usedAt: timestamp("usedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("password_reset_user_idx").on(table.userId)]
);

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
