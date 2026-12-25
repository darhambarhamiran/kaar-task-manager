import { and, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "./db";
import { tasks, type InsertTask } from "../drizzle/schema";

export type TaskFields = Pick<
  InsertTask,
  "title" | "description" | "dueDate" | "priority" | "status"
>;

function affectedRows(result: unknown): number {
  // node-postgres reports UPDATE/DELETE matches on rowCount.
  const header = Array.isArray(result) ? result[0] : result;
  const count = (header as { rowCount?: unknown } | null)?.rowCount;
  return typeof count === "number" ? count : 0;
}

async function requireDb() {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "ذخیره‌سازی فعلاً در دسترس نیست. کمی بعد دوباره تلاش کنید.",
    });
  }
  return db;
}

export const MAX_TASKS_PER_PAGE = 500;

export async function listTasksForUser(
  userId: number,
  options: { limit?: number; offset?: number } = {}
) {
  const db = await requireDb();
  // Bounded response: one account must not be able to grow a single list
  // reply without limit. Callers page with limit/offset beyond the cap.
  const limit = Math.min(
    Math.max(1, Math.floor(options.limit ?? MAX_TASKS_PER_PAGE)),
    MAX_TASKS_PER_PAGE
  );
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  return db
    .select()
    .from(tasks)
    .where(eq(tasks.userId, userId))
    .orderBy(desc(tasks.updatedAt))
    .limit(limit)
    .offset(offset);
}

export async function createTaskForUser(userId: number, fields: TaskFields) {
  const db = await requireDb();
  const result = await db
    .insert(tasks)
    .values({ ...fields, userId })
    .returning({ id: tasks.id });
  const insertedId = Number(result[0]?.id ?? 0);
  if (!Number.isSafeInteger(insertedId) || insertedId <= 0) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "ذخیرهٔ کار انجام نشد. دوباره تلاش کنید.",
    });
  }
  return { id: insertedId };
}

export async function updateTaskForUser(
  userId: number,
  taskId: number,
  fields: TaskFields
): Promise<void> {
  const db = await requireDb();
  const result = await db
    .update(tasks)
    .set(fields)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)));
  if (affectedRows(result) === 0) {
    throw new TRPCError({ code: "NOT_FOUND", message: "این کار پیدا نشد." });
  }
}

export async function deleteTaskForUser(
  userId: number,
  taskId: number
): Promise<void> {
  const db = await requireDb();
  const result = await db
    .delete(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)));
  if (affectedRows(result) === 0) {
    throw new TRPCError({ code: "NOT_FOUND", message: "این کار پیدا نشد." });
  }
}
