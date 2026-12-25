import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "./db";
import {
  createTaskForUser,
  deleteTaskForUser,
  listTasksForUser,
  updateTaskForUser,
} from "./tasks";

// Characterization tests: they pin the CURRENT behavior of the task service so
// later refactors cannot silently change it. They run database-free: the pool
// is faked at the node-postgres boundary (drizzle receives exactly what a real
// Neon Postgres would hand back).
vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, getDb: vi.fn() };
});

const mockedGetDb = vi.mocked(getDb);

// Canned results mimic node-postgres QueryResult objects exactly as drizzle
// consumes them: the pool query is called with `{ rowMode: "array", text,
// values }`, so SELECT/RETURNING rows are positional value arrays (column order
// of the query) and drizzle maps them to fields; UPDATE/DELETE carry `rowCount`.
type Canned = { rows?: unknown[][]; rowCount?: number };

function makeFakeDb(initialCanned: Canned) {
  const state: { canned: Canned; sql: string; params: unknown[] } = {
    canned: initialCanned,
    sql: "",
    params: [],
  };
  const record = vi.fn(
    async (
      opts: string | { text?: string; sql?: string; values?: unknown[] },
      params?: unknown[]
    ) => {
      state.sql =
        typeof opts === "string" ? opts : (opts?.text ?? opts?.sql ?? "");
      state.params = params ?? opts?.values ?? [];
      return { rows: [], rowCount: 0, ...state.canned };
    }
  );
  const pool = { query: record } as unknown as Pool;
  return { db: drizzle(pool), state, record };
}

const owner = 7;
// Positional row for: id, userId, title, description, dueDate, priority, status,
// createdAt, updatedAt — node-postgres hands `date` columns over as Date.
const fullTaskRow = [
  11,
  owner,
  "کار اول",
  null,
  new Date("2026-12-25T00:00:00.000Z"),
  "high",
  "todo",
  3,
  new Date("2026-12-20T10:00:00.000Z"),
  new Date("2026-12-21T11:00:00.000Z"),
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
    const { db, record } = makeFakeDb({ rows: [fullTaskRow] });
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
    const { db, state } = makeFakeDb({ rows: [[42]] });
    mockedGetDb.mockResolvedValue(db);

    const result = await createTaskForUser(owner, editableFields);

    expect(result).toEqual({ id: 42 });
    // Insert parameters start with the owner id, then the task fields.
    expect(state.params[0]).toBe(owner);
    expect(state.params[1]).toBe("عنوان تازه");
    expect(state.params[5]).toBe("in_progress");
  });

  it("createTaskForUser fails in Persian when the database gives no insert id", async () => {
    const { db } = makeFakeDb({ rows: [] });
    mockedGetDb.mockResolvedValue(db);

    await expect(
      createTaskForUser(owner, editableFields)
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "ذخیرهٔ کار انجام نشد. دوباره تلاش کنید.",
    });
  });

  it("updateTaskForUser succeeds when the database reports the row", async () => {
    const { db } = makeFakeDb({ rowCount: 1 });
    mockedGetDb.mockResolvedValue(db);

    await expect(
      updateTaskForUser(owner, 5, 3, editableFields)
    ).resolves.toBeUndefined();
  });

  // Postgres counts every matched row on UPDATE — unchanged saves included —
  // so the old MySQL quirk (unchanged edits reporting 0 and answering
  // "این کار پیدا نشد.") is gone for real data. Zero here now genuinely means
  // "row with this id AND owner did not match".
  it("updateTaskForUser answers NOT_FOUND for zero matched rows", async () => {
    const { db } = makeFakeDb({ rowCount: 0 });
    mockedGetDb.mockResolvedValue(db);

    await expect(
      updateTaskForUser(owner, 5, 3, editableFields)
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "این کار پیدا نشد.",
    });
  });

  it("updateTaskForUser answers CONFLICT when the version moved on", async () => {
    const { db } = makeFakeDb({ rows: [[5]], rowCount: 0 });
    mockedGetDb.mockResolvedValue(db);

    await expect(
      updateTaskForUser(owner, 5, 3, { status: "done" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("deleteTaskForUser answers NOT_FOUND when nothing was deleted", async () => {
    const { db } = makeFakeDb({ rowCount: 0 });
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
      ["update", () => updateTaskForUser(owner, 5, 3, editableFields)],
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
    const { db, state } = makeFakeDb({ rows: [fullTaskRow] });
    mockedGetDb.mockResolvedValue(db);

    await listTasksForUser(owner);

    expect(state.sql).toBe(
      'select "id", "userId", "title", "description", "dueDate", "priority", "status", "version", "createdAt", "updatedAt" ' +
        'from "tasks" where "tasks"."userId" = $1 order by "tasks"."updatedAt" desc limit $2'
    );
    expect(state.params).toEqual([owner, 500]);
  });

  it("insert writes the task with the owner id as its first parameter", async () => {
    const { db, state } = makeFakeDb({ rows: [[42]] });
    mockedGetDb.mockResolvedValue(db);

    await createTaskForUser(owner, editableFields);

    expect(state.sql).toBe(
      'insert into "tasks" ("id", "userId", "title", "description", "dueDate", "priority", "status", "version", "createdAt", "updatedAt") ' +
        'values (default, $1, $2, $3, $4, $5, $6, default, default, default) returning "id"'
    );
    expect(state.params[0]).toBe(owner);
  });

  it("update is scoped to id, owner AND expected version", async () => {
    const { db, state } = makeFakeDb({ rowCount: 1 });
    mockedGetDb.mockResolvedValue(db);

    await updateTaskForUser(owner, 5, 3, editableFields);

    expect(state.sql).toContain('update "tasks" set');
    expect(state.sql).toMatch(
      /where \("tasks"\."id" = \$\d+ and "tasks"\."userId" = \$\d+ and "tasks"\."version" = \$\d+\)$/
    );
    expect(state.params.at(-3)).toBe(5);
    expect(state.params.at(-2)).toBe(owner);
    expect(state.params.at(-1)).toBe(3);
  });

  it("delete is scoped to id AND owner, with the owner check last", async () => {
    const { db, state } = makeFakeDb({ rowCount: 1 });
    mockedGetDb.mockResolvedValue(db);

    await deleteTaskForUser(owner, 5);

    expect(state.sql).toBe(
      'delete from "tasks" where ("tasks"."id" = $1 and "tasks"."userId" = $2)'
    );
    expect(state.params).toEqual([5, owner]);
  });
});
