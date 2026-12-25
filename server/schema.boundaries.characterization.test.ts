import { describe, expect, it } from "vitest";
import {
  createTaskSchema,
  deleteTaskSchema,
  updateTaskSchema,
} from "./taskSchemas";

// Characterization tests for the input contract: what the API accepts and
// rejects at the exact boundaries, and the calendar-date guarantee (a deadline
// is a plain YYYY-MM-DD string, never shifted by a timezone).
const validTask = {
  title: "کار آزمایشی",
  description: null,
  dueDate: null as string | null,
  priority: "medium" as const,
  status: "todo" as const,
};

describe("title boundary", () => {
  it("accepts exactly 200 characters after trimming", () => {
    const title = "ع".repeat(200);
    const parsed = createTaskSchema.parse({
      ...validTask,
      title: `  ${title}  `,
    });
    expect(parsed.title).toBe(title);
  });

  it("rejects 201 characters", () => {
    expect(
      createTaskSchema.safeParse({ ...validTask, title: "ع".repeat(201) })
        .success
    ).toBe(false);
  });
});

describe("description boundary", () => {
  it("accepts null and exactly 10,000 characters", () => {
    expect(
      createTaskSchema.safeParse({ ...validTask, description: null }).success
    ).toBe(true);
    expect(
      createTaskSchema.safeParse({
        ...validTask,
        description: "ت".repeat(10_000),
      }).success
    ).toBe(true);
  });

  it("rejects 10,001 characters", () => {
    expect(
      createTaskSchema.safeParse({
        ...validTask,
        description: "ت".repeat(10_001),
      }).success
    ).toBe(false);
  });
});

describe("calendar date contract (no timezone drift)", () => {
  it("passes a valid date through as the exact same string", () => {
    const parsed = createTaskSchema.parse({
      ...validTask,
      dueDate: "2026-12-25",
    });
    expect(parsed.dueDate).toBe("2026-12-25");
  });

  it("accepts a leap day and rejects an impossible one", () => {
    expect(
      createTaskSchema.safeParse({ ...validTask, dueDate: "2028-02-29" })
        .success
    ).toBe(true);
    expect(
      createTaskSchema.safeParse({ ...validTask, dueDate: "2027-02-29" })
        .success
    ).toBe(false);
  });

  it.each([
    "2026-00-10",
    "2026-13-01",
    "2026-12-00",
    " 2026-12-25",
    "2026/12/25",
  ])("rejects the malformed date %s", dueDate => {
    expect(createTaskSchema.safeParse({ ...validTask, dueDate }).success).toBe(
      false
    );
  });

  it("accepts a null deadline", () => {
    expect(
      createTaskSchema.safeParse({ ...validTask, dueDate: null }).success
    ).toBe(true);
  });
});

describe("enum boundaries", () => {
  it.each(["low", "medium", "high"])("accepts the priority %s", priority => {
    expect(createTaskSchema.safeParse({ ...validTask, priority }).success).toBe(
      true
    );
  });

  it("rejects an unknown priority", () => {
    expect(
      createTaskSchema.safeParse({ ...validTask, priority: "urgent" as never })
        .success
    ).toBe(false);
  });

  it.each(["todo", "in_progress", "done"])("accepts the status %s", status => {
    expect(createTaskSchema.safeParse({ ...validTask, status }).success).toBe(
      true
    );
  });
});

describe("required fields", () => {
  it("rejects a task missing any required field", () => {
    const { description, dueDate, priority, status, ...titleOnly } = validTask;
    expect(createTaskSchema.safeParse(titleOnly).success).toBe(false);
    expect(
      createTaskSchema.safeParse({ ...validTask, status: undefined }).success
    ).toBe(false);
  });

  it("silently drops unknown extra keys", () => {
    const parsed = createTaskSchema.parse({
      ...validTask,
      isAdmin: true,
    } as never);
    expect("isAdmin" in parsed).toBe(false);
  });
});

describe("id boundaries for update and delete", () => {
  it.each([0, -5, 2.5, Number.NaN])("rejects the id %s", id => {
    expect(
      updateTaskSchema.safeParse({ ...validTask, id, expectedVersion: 1 })
        .success
    ).toBe(false);
    expect(deleteTaskSchema.safeParse({ id }).success).toBe(false);
  });

  it.each([1, Number.MAX_SAFE_INTEGER])(
    "accepts the positive integer id %s",
    id => {
      expect(
        updateTaskSchema.safeParse({ ...validTask, id, expectedVersion: 1 })
          .success
      ).toBe(true);
      expect(deleteTaskSchema.safeParse({ id }).success).toBe(true);
    }
  );
});
