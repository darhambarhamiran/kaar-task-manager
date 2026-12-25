import type { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { getDb } from "./db";
import { appRouter } from "./routers";

// Characterization tests for the tRPC API surface: who may call what, which
// error codes reach the client, and which messages are shown today. They run
// database-free by faking the node-postgres pool behind the real drizzle
// instance.
vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, getDb: vi.fn() };
});

const mockedGetDb = vi.mocked(getDb);

// Same canned format as tasks.characterization.test.ts: node-postgres
// QueryResult objects — drizzle queries with `rowMode: "array"`, so SELECT/
// RETURNING rows are positional value arrays; UPDATE/DELETE carry `rowCount`.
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
  return { db: drizzle(pool), state };
}

function contextFor(user: TrpcContext["user"]): TrpcContext {
  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

const signedInUser: NonNullable<TrpcContext["user"]> = {
  id: 7,
  openId: "open-id-owner",
  name: "مالک",
  email: null,
  loginMethod: "manus",
  teamRole: null,
  role: "user",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  lastSignedIn: new Date("2026-01-01T00:00:00Z"),
};

const validTask = {
  title: "کار تازه",
  description: null,
  dueDate: null,
  priority: "medium" as const,
  status: "todo" as const,
};
const validUpdate = { id: 5, expectedVersion: 1, ...validTask };

beforeEach(() => {
  mockedGetDb.mockReset();
});

describe("signed-out access is rejected before any task operation", () => {
  it.each([
    [
      "list",
      (caller: ReturnType<typeof appRouter.createCaller>) =>
        caller.tasks.list(),
    ],
    [
      "create",
      (caller: ReturnType<typeof appRouter.createCaller>) =>
        caller.tasks.create(validTask),
    ],
    [
      "update",
      (caller: ReturnType<typeof appRouter.createCaller>) =>
        caller.tasks.update(validUpdate),
    ],
    [
      "delete",
      (caller: ReturnType<typeof appRouter.createCaller>) =>
        caller.tasks.delete({ id: 5 }),
    ],
  ])("blocks %s with UNAUTHORIZED", async (_name, call) => {
    const caller = appRouter.createCaller(contextFor(null));
    // Today's message is the platform's English constant; changing it to
    // Persian later is a conscious product decision, not a silent refactor.
    await expect(call(caller)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      message: "Please login (10001)",
    });
  });
});

describe("signed-in task calls through the API", () => {
  it("list returns the database rows to the owner", async () => {
    const { db } = makeFakeDb({
      rows: [
        [
          11,
          7,
          "کار اول",
          null,
          new Date("2026-12-25T00:00:00.000Z"),
          "high",
          "todo",
          new Date("2026-12-20T10:00:00.000Z"),
          new Date("2026-12-21T11:00:00.000Z"),
        ],
      ],
    });
    mockedGetDb.mockResolvedValue(db);

    const caller = appRouter.createCaller(contextFor(signedInUser));
    const rows = await caller.tasks.list();

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 11, title: "کار اول", status: "todo" });
  });

  it("create returns the new task id", async () => {
    const { db } = makeFakeDb({ rows: [[42]] });
    mockedGetDb.mockResolvedValue(db);

    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.create(validTask)).resolves.toEqual({ id: 42 });
  });

  it("update and delete answer success:true", async () => {
    const { db } = makeFakeDb({ rowCount: 1 });
    mockedGetDb.mockResolvedValue(db);

    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.update(validUpdate)).resolves.toEqual({
      success: true,
    });
    await expect(caller.tasks.delete({ id: 5 })).resolves.toEqual({
      success: true,
    });
  });

  it("surfaces the Persian storage message when the database is unavailable", async () => {
    mockedGetDb.mockResolvedValue(null);

    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.create(validTask)).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      message: "ذخیره‌سازی فعلاً در دسترس نیست. کمی بعد دوباره تلاش کنید.",
    });
  });
});

describe("invalid input is rejected by the API layer", () => {
  beforeEach(() => {
    // Validation must fail before any database call happens.
    const { db } = makeFakeDb({ rows: [[1]] });
    mockedGetDb.mockResolvedValue(db);
  });

  it("rejects a create with an empty title", async () => {
    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(
      caller.tasks.create({ ...validTask, title: "   " })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("rejects an update with a non-positive id", async () => {
    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(
      caller.tasks.update({ ...validUpdate, id: 0 })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("rejects a delete with a fractional id", async () => {
    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.delete({ id: 1.5 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("rejects an unsupported status value", async () => {
    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(
      caller.tasks.create({ ...validTask, status: "blocked" as never })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
