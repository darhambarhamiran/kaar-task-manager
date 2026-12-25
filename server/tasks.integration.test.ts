import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { users } from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";
import { getDb, getUserByOpenId, upsertUser } from "./db";
import { appRouter } from "./routers";

const isolated = process.env.MANUS_WEBDEV_TEST_ACTIVE === "1";
const suite = isolated ? describe : describe.skip;

type User = NonNullable<TrpcContext["user"]>;
function callerFor(user: User) {
  const ctx: TrpcContext = {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
  return appRouter.createCaller(ctx);
}

suite("task ownership integration (isolated database only)", () => {
  const suffix = randomUUID();
  const ownerOpenId = `task-owner-${suffix}`;
  const otherOpenId = `task-other-${suffix}`;
  let owner: User;
  let other: User;

  beforeAll(async () => {
    await upsertUser({
      openId: ownerOpenId,
      name: "Test Owner",
      loginMethod: "test",
    });
    await upsertUser({
      openId: otherOpenId,
      name: "Other User",
      loginMethod: "test",
    });
    const ownerRecord = await getUserByOpenId(ownerOpenId);
    const otherRecord = await getUserByOpenId(otherOpenId);
    if (!ownerRecord || !otherRecord)
      throw new Error("Isolated test users were not created");
    owner = ownerRecord;
    other = otherRecord;
  });

  afterAll(async () => {
    const db = await getDb();
    if (!db) return;
    await db.delete(users).where(and(eq(users.openId, ownerOpenId)));
    await db.delete(users).where(eq(users.openId, otherOpenId));
  });

  it("keeps list, edit and delete scoped to the authenticated owner", async () => {
    const ownerCaller = callerFor(owner);
    const otherCaller = callerFor(other);
    const created = await ownerCaller.tasks.create({
      title: "Private task",
      description: null,
      dueDate: null,
      priority: "medium",
      status: "todo",
    });

    const ownerList = await ownerCaller.tasks.list();
    const task = ownerList.find(item => item.id === created.id);
    expect(task?.title).toBe("Private task");

    await ownerCaller.tasks.update({
      id: created.id,
      expectedVersion: task!.version,
      title: "Private task revised",
      description: "Owner-only edit",
      dueDate: null,
      priority: "low",
      status: "in_progress",
    });
    expect(
      (await ownerCaller.tasks.list()).find(item => item.id === created.id)
        ?.status
    ).toBe("in_progress");

    const otherList = await otherCaller.tasks.list();
    expect(otherList.some(item => item.id === created.id)).toBe(false);

    await expect(
      otherCaller.tasks.update({
        id: created.id,
        expectedVersion: task!.version,
        title: "Hijacked",
        description: null,
        dueDate: null,
        priority: "high",
        status: "done",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      otherCaller.tasks.delete({ id: created.id })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      (await ownerCaller.tasks.list()).find(item => item.id === created.id)
        ?.title
    ).toBe("Private task revised");

    await ownerCaller.tasks.delete({ id: created.id });
  });
});
