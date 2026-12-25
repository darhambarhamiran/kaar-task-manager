import { z } from "zod";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ معتبر نیست.")
  .refine(value => {
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  }, "تاریخ معتبر نیست.");

export const taskFieldsSchema = z.object({
  title: z.string().trim().min(1, "عنوان کار را وارد کنید.").max(200),
  description: z.string().trim().max(10_000).nullable(),
  dueDate: isoDate.nullable(),
  priority: z.enum(["low", "medium", "high"]),
  status: z.enum(["todo", "in_progress", "done"]),
});

export const createTaskSchema = taskFieldsSchema;

// Partial update + optimistic locking: send only the fields that changed,
// plus the version that was read. A stale version is a CONFLICT, not a
// silent overwrite of someone else's (or another tab's) edit.
export const updateTaskSchema = taskFieldsSchema
  .partial()
  .extend({
    id: z.number().int().positive(),
    expectedVersion: z.number().int().positive(),
  })
  .refine(
    value =>
      Object.keys(value).some(key => key !== "id" && key !== "expectedVersion"),
    "دست‌کم یک فیلد برای ویرایش لازم است."
  );

export const deleteTaskSchema = z.object({
  id: z.number().int().positive(),
});

export const listTasksSchema = z
  .object({
    limit: z.number().int().min(1).max(500).optional(),
    offset: z.number().int().min(0).max(100_000).optional(),
  })
  .optional();

export type TaskFieldsInput = z.infer<typeof taskFieldsSchema>;
