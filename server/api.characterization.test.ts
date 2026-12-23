import type { Pool } from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { getDb } from "./db";
import { appRouter } from "./routers";

// Characterization tests for the tRPC API surface: who may call what, which
// error codes reach the client, and which messages are shown today. They run
// database-free by faking the mysql2 pool behind the real drizzle instance.
vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, getDb: vi.fn() };
});

const mockedGetDb = vi.mocked(getDb);

// Same canned format as tasks.characterization.test.ts: mysql2 promise tuple
// `[result, fields]` with rows as value arrays for SELECT.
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
const validUpdate = { id: 5, ...validTask };

beforeEach(() => {
  mockedGetDb.mockReset();
});

describe("signed-out access is rejected before any task operation", () => {
  it.each([
    ["list", (caller: ReturnType<typeof appRouter.createCaller>) => caller.tasks.list()],
    ["create", (caller: ReturnType<typeof appRouter.createCaller>) => caller.tasks.create(validTask)],
    ["update", (caller: ReturnType<typeof appRouter.createCaller>) => caller.tasks.update(validUpdate)],
    ["delete", (caller: ReturnType<typeof appRouter.createCaller>) => caller.tasks.delete({ id: 5 })],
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
    const { db } = makeFakeDb([
      [11, 7, "کار اول", null, "2026-12-25", "high", "todo", "2026-12-20 10:00:00", "2026-12-21 11:00:00"],
    ]);
    mockedGetDb.mockResolvedValue(db);

    const caller = appRouter.createCaller(contextFor(signedInUser));
    const rows = await caller.tasks.list();

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 11, title: "کار اول", status: "todo" });
  });

  it("create returns the new task id", async () => {
    const { db } = makeFakeDb({ insertId: 42, affectedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.create(validTask)).resolves.toEqual({ id: 42 });
  });

  it("update and delete answer success:true", async () => {
    const { db } = makeFakeDb({ affectedRows: 1, changedRows: 1 });
    mockedGetDb.mockResolvedValue(db);

    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.update(validUpdate)).resolves.toEqual({ success: true });
    await expect(caller.tasks.delete({ id: 5 })).resolves.toEqual({ success: true });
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
    const { db } = makeFakeDb({ insertId: 1, affectedRows: 1 });
    mockedGetDb.mockResolvedValue(db);
  });

  it("rejects a create with an empty title", async () => {
    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.create({ ...validTask, title: "   " })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("rejects an update with a non-positive id", async () => {
    const caller = appRouter.createCaller(contextFor(signedInUser));
    await expect(caller.tasks.update({ ...validUpdate, id: 0 })).rejects.toMatchObject({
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
      caller.tasks.create({ ...validTask, status: "blocked" as never }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
