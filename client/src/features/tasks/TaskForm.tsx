import { DialogFooter } from "@/components/ui/dialog";
import { Check, LoaderCircle } from "lucide-react";
import { FormEvent, useState } from "react";
import type { Task, TaskFields, TaskPriority, TaskStatus } from "./taskTypes";

export function TaskForm({
  initial,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: Task | null;
  busy: boolean;
  onSubmit: (fields: TaskFields) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? "");
  const [priority, setPriority] = useState<TaskPriority>(
    initial?.priority ?? "medium"
  );
  const [status, setStatus] = useState<TaskStatus>(initial?.status ?? "todo");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    onSubmit({
      title: cleanTitle,
      description: description.trim() || null,
      dueDate: dueDate || null,
      priority,
      status,
    });
  }

  return (
    <form className="task-form" onSubmit={submit}>
      <label className="field-label" htmlFor="task-title">
        عنوان کار <span aria-hidden="true">*</span>
      </label>
      <input
        id="task-title"
        className="form-control"
        autoFocus
        required
        maxLength={200}
        value={title}
        onChange={event => setTitle(event.target.value)}
        placeholder="مثلاً: تماس با پزشک"
      />
      <label className="field-label" htmlFor="task-description">
        توضیحات <small>اختیاری</small>
      </label>
      <textarea
        id="task-description"
        className="form-control form-textarea"
        maxLength={10000}
        rows={3}
        value={description}
        onChange={event => setDescription(event.target.value)}
        placeholder="جزئیاتی که دوست داری یادت بماند…"
      />
      <div className="form-row">
        <div className="form-field">
          <label className="field-label" htmlFor="task-due-date">
            مهلت انجام
          </label>
          <input
            id="task-due-date"
            className="form-control"
            type="date"
            value={dueDate}
            onChange={event => setDueDate(event.target.value)}
          />
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="task-priority">
            اولویت
          </label>
          <select
            id="task-priority"
            className="form-control"
            value={priority}
            onChange={event => setPriority(event.target.value as TaskPriority)}
          >
            <option value="low">کم</option>
            <option value="medium">معمولی</option>
            <option value="high">زیاد</option>
          </select>
        </div>
      </div>
      <div className="form-field">
        <label className="field-label" htmlFor="task-status">
          وضعیت
        </label>
        <select
          id="task-status"
          className="form-control"
          value={status}
          onChange={event => setStatus(event.target.value as TaskStatus)}
        >
          <option value="todo">انجام‌نشده</option>
          <option value="in_progress">در حال انجام</option>
          <option value="done">انجام‌شده</option>
        </select>
      </div>
      <DialogFooter className="form-actions">
        <button type="button" className="secondary-button" onClick={onCancel}>
          انصراف
        </button>
        <button
          type="submit"
          className="primary-button"
          disabled={busy || !title.trim()}
        >
          {busy ? (
            <LoaderCircle className="spin" size={17} />
          ) : (
            <Check size={17} />
          )}
          <span>{initial ? "ذخیرهٔ تغییرات" : "ثبت کار"}</span>
        </button>
      </DialogFooter>
    </form>
  );
}
