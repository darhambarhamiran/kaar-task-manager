import { drizzle } from "drizzle-orm/mysql2";
import type { Pool } from "mysql2/promise";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "./db";
import {
  createTaskForUser,
  deleteTaskForUser,
  listTasksForUser,
  updateTaskForUser,
} from "./tasks";

// Characterization tests: they pin the CURRENT behavior of the task service so
// later refactors (dead-code removal, CLIENT_FOUND_ROWS fix) cannot silently
// change it. They run database-free: the pool is faked at the mysql2 boundary
// (drizzle receives exactly what a real managed MySQL would hand back).
vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, getDb: vi.fn() };
});

const mockedGetDb = vi.mocked(getDb);

// Canned results mimic mysql2's promise tuple `[result, fields]`:
// - SELECT: rows are value arrays in selected-column order
//   (id, userId, title, description, dueDate, priority, status, createdAt, updatedAt)
//   because drizzle queries with `rowsAsArray: true`.
// - INSERT/UPDATE/DELETE: a ResultSetHeader-like object.
function makeFakeDb(initialCanned: unknown) {
  const state: { canned: unknown; sql: string; params: unknown[] } = {
    canned: initialCanned,
    sql: "",
    params: [],
  };
  const record = vi.fn(async (opts: { sql: string }, params?: unknown[]) => {
    state.sql = opts.sql;
    state.params = params ?? [];
    return [state.canned, []];
  });
  const pool = { query: record, execute: record } as unknown as Pool;
  return { db: drizzle(pool), state, record };
}

const owner = 7;
const fullTaskRow = [
  11,
  owner,
  "کار اول",
  null,
  "2026-12-25",
  "high",
  "todo",
  "2026-12-20 10:00:00",
  "2026-12-21 11:00:00",
];
const editableFields = {
  title: "عنوان تازه",
  description: null,
  dueDate: null,
  priority: "medium" as const,
  status: "in_progress" as const,
};

beforeEach(() => {
  mockedGetDb.mockReset();
});

describe("task service behavior (current contract)", () => {
  it("listTasksForUser returns exactly the rows the database produced", async () => {
    const { db, state, record } = makeFakeDb([fullTaskRow]);
    mockedGetDb.mockResolvedValue(db);

    const rows = await listTasksForUser(owner);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 11,
      userId: owner,
      title: "کار اول",
      dueDate: "2026-12-25",
      priority: "high",
      status: "todo",
    });
    // The calendar deadline survives the round trip as a plain string.
    expect(typeof rows[0].dueDate).toBe("string");
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("createTaskForUser stores the task for the signed-in owner and returns its id", async () => {
    const { db, state } = makeFakeDb({ insertId: 42, affectedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    const result = await createTaskForUser(owner, editableFields);

    expect(result).toEqual({ id: 42 });
    // Insert parameters start with the owner id, then the task fields.
    expect(state.params[0]).toBe(owner);
    expect(state.params[1]).toBe("عنوان تازه");
    expect(state.params[5]).toBe("in_progress");
  });

  it("createTaskForUser fails in Persian when the database gives no insert id", async () => {
    const { db } = makeFakeDb({ insertId: 0, affectedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    await expect(createTaskForUser(owner, editableFields)).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "ذخیرهٔ کار انجام نشد. دوباره تلاش کنید.",
    });
  });

  it("updateTaskForUser succeeds when the database reports the row", async () => {
    const { db } = makeFakeDb({ affectedRows: 1, changedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    await expect(updateTaskForUser(owner, 5, editableFields)).resolves.toBeUndefined();
  });

  // KNOWN BUG kept on purpose: mysql2 without CLIENT_FOUND_ROWS counts an
  // unchanged UPDATE as 0 affected rows, so saving the edit form without any
  // change answers "این کار پیدا نشد." The deliberate fix is P1-7; this test
  // must be flipped together with that fix, not silently.
  it("updateTaskForUser answers NOT_FOUND for zero affected rows (today's contract)", async () => {
    const { db } = makeFakeDb({ affectedRows: 0, changedRows: 0 });
    mockedGetDb.mockResolvedValue(db);

    await expect(updateTaskForUser(owner, 5, editableFields)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "این کار پیدا نشد.",
    });
  });

  it("deleteTaskForUser answers NOT_FOUND when nothing was deleted", async () => {
    const { db } = makeFakeDb({ affectedRows: 0 });
    mockedGetDb.mockResolvedValue(db);

    await expect(deleteTaskForUser(owner, 5)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "این کار پیدا نشد.",
    });
  });

  describe("when the database is unavailable", () => {
    beforeEach(() => {
      mockedGetDb.mockResolvedValue(null);
    });

    it.each([
      ["list", () => listTasksForUser(owner)],
      ["create", () => createTaskForUser(owner, editableFields)],
      ["update", () => updateTaskForUser(owner, 5, editableFields)],
      ["delete", () => deleteTaskForUser(owner, 5)],
    ])("answers SERVICE_UNAVAILABLE in Persian on %s", async (_name, call) => {
      await expect(call()).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
        message: "ذخیره‌سازی فعلاً در دسترس نیست. کمی بعد دوباره تلاش کنید.",
      });
    });
  });
});

describe("the SQL the task service really sends (ownership contract)", () => {
  it("list reads only the owner's rows, newest change first", async () => {
    const { db, state } = makeFakeDb([fullTaskRow]);
    mockedGetDb.mockResolvedValue(db);

    await listTasksForUser(owner);

    expect(state.sql).toBe(
      "select `id`, `userId`, `title`, `description`, `dueDate`, `priority`, `status`, `createdAt`, `updatedAt` " +
        "from `tasks` where `tasks`.`userId` = ? order by `tasks`.`updatedAt` desc",
    );
    expect(state.params).toEqual([owner]);
  });

  it("insert writes the task with the owner id as its first parameter", async () => {
    const { db, state } = makeFakeDb({ insertId: 42, affectedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    await createTaskForUser(owner, editableFields);

    expect(state.sql).toBe(
      "insert into `tasks` (`id`, `userId`, `title`, `description`, `dueDate`, `priority`, `status`, `createdAt`, `updatedAt`) " +
        "values (default, ?, ?, ?, ?, ?, ?, default, default)",
    );
    expect(state.params[0]).toBe(owner);
  });

  it("update is scoped to id AND owner, with the owner check last", async () => {
    const { db, state } = makeFakeDb({ affectedRows: 1, changedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    await updateTaskForUser(owner, 5, editableFields);

    expect(state.sql).toContain("update `tasks` set");
    expect(state.sql).toMatch(/where \(`tasks`\.`id` = \? and `tasks`\.`userId` = \?\)$/);
    expect(state.params.at(-2)).toBe(5);
    expect(state.params.at(-1)).toBe(owner);
  });

  it("delete is scoped to id AND owner, with the owner check last", async () => {
    const { db, state } = makeFakeDb({ affectedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    await deleteTaskForUser(owner, 5);

    expect(state.sql).toBe("delete from `tasks` where (`tasks`.`id` = ? and `tasks`.`userId` = ?)");
    expect(state.params).toEqual([5, owner]);
  });
});
