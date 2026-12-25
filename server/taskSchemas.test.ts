import { describe, expect, it } from "vitest";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";
import { createTaskSchema } from "./taskSchemas";

const validTask = {
  title: "  نوشتن گزارش  ",
  description: null,
  dueDate: "2026-12-25",
  priority: "high" as const,
  status: "todo" as const,
};

describe("task input validation", () => {
  it("trims a title and accepts a valid task", () => {
    expect(createTaskSchema.parse(validTask)).toEqual({
      ...validTask,
      title: "نوشتن گزارش",
    });
  });

  it.each(["2026-02-30", "2026-2-3", "not-a-date"])(
    "rejects an invalid date: %s",
    dueDate => {
      expect(
        createTaskSchema.safeParse({ ...validTask, dueDate }).success
      ).toBe(false);
    }
  );

  it("rejects an empty title and unsupported status", () => {
    expect(
      createTaskSchema.safeParse({ ...validTask, title: "   " }).success
    ).toBe(false);
    expect(
      createTaskSchema.safeParse({ ...validTask, status: "blocked" }).success
    ).toBe(false);
  });
});

describe("task API access", () => {
  it("rejects a signed-out caller before listing any tasks", async () => {
    const ctx: TrpcContext = {
      user: null,
      req: { protocol: "https", headers: {} } as TrpcContext["req"],
      res: {} as TrpcContext["res"],
    };
    const caller = appRouter.createCaller(ctx);
    await expect(caller.tasks.list()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});
