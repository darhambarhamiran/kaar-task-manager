import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TaskRow } from "./TaskRow";
import type { Task } from "./taskTypes";

const task: Task = {
  id: 7,
  userId: 1,
  title: "تماس با پزشک",
  description: "پرسیدن نتیجهٔ آزمایش",
  dueDate: null,
  priority: "high",
  status: "todo",
  version: 2,
  createdAt: new Date("2026-12-20T10:00:00Z"),
  updatedAt: new Date("2026-12-21T10:00:00Z"),
};

describe("TaskRow", () => {
  it("renders the task and reports status, edit and delete intents", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onStatusChange = vi.fn();
    render(
      <TaskRow
        task={task}
        busy={false}
        onEdit={onEdit}
        onDelete={onDelete}
        onStatusChange={onStatusChange}
      />
    );

    expect(screen.getByText("تماس با پزشک")).toBeTruthy();
    expect(screen.getByText("پرسیدن نتیجهٔ آزمایش")).toBeTruthy();
    expect(screen.getByText(/اولویت زیاد/)).toBeTruthy();

    fireEvent.click(
      screen.getByLabelText("علامت‌زدن تماس با پزشک به‌عنوان انجام‌شده")
    );
    expect(onStatusChange).toHaveBeenCalledWith("done");

    fireEvent.click(screen.getByLabelText("ویرایش تماس با پزشک"));
    expect(onEdit).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByLabelText("حذف تماس با پزشک"));
    expect(onDelete).toHaveBeenCalledOnce();
  });
});
