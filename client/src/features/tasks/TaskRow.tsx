import { CalendarDays, Check, Circle, Pencil, Trash2 } from "lucide-react";
import {
  formatDate,
  localIsoDate,
  priorityLabels,
  statusLabels,
  type Task,
  type TaskStatus,
} from "./taskTypes";

export function TaskRow({
  task,
  onEdit,
  onDelete,
  onStatusChange,
  busy,
}: {
  task: Task;
  onEdit: () => void;
  onDelete: () => void;
  onStatusChange: (status: TaskStatus) => void;
  busy: boolean;
}) {
  const isOverdue =
    task.dueDate &&
    task.status !== "done" &&
    task.dueDate < localIsoDate(new Date());
  return (
    <article
      className={`task-row ${task.status === "done" ? "task-row-done" : ""}`}
    >
      <button
        type="button"
        className={`completion-toggle ${task.status === "done" ? "is-complete" : ""}`}
        aria-label={
          task.status === "done"
            ? `بازکردن دوبارهٔ ${task.title}`
            : `علامت‌زدن ${task.title} به‌عنوان انجام‌شده`
        }
        disabled={busy}
        onClick={() => onStatusChange(task.status === "done" ? "todo" : "done")}
      >
        {task.status === "done" ? <Check size={15} /> : <Circle size={19} />}
      </button>
      <div className="task-main">
        <div className="task-title-line">
          <h3 className="task-title">{task.title}</h3>
          <span className={`priority-tag priority-${task.priority}`}>
            <span className="priority-dot" />
            اولویت {priorityLabels[task.priority]}
          </span>
        </div>
        {task.description && (
          <p className="task-description">{task.description}</p>
        )}
        <div className="task-meta">
          {task.dueDate && (
            <span className={`due-date ${isOverdue ? "due-overdue" : ""}`}>
              <CalendarDays size={14} />
              {isOverdue ? "گذشته از مهلت · " : "مهلت · "}
              {formatDate(task.dueDate)}
            </span>
          )}
          <label className="status-select-label">
            <span className="sr-only">وضعیت {task.title}</span>
            <select
              className={`status-select status-${task.status}`}
              value={task.status}
              disabled={busy}
              onChange={event =>
                onStatusChange(event.target.value as TaskStatus)
              }
            >
              <option value="todo">{statusLabels.todo}</option>
              <option value="in_progress">{statusLabels.in_progress}</option>
              <option value="done">{statusLabels.done}</option>
            </select>
          </label>
        </div>
      </div>
      <div className="task-actions">
        <button
          type="button"
          className="icon-button"
          onClick={onEdit}
          aria-label={`ویرایش ${task.title}`}
          title="ویرایش"
        >
          <Pencil size={16} />
        </button>
        <button
          type="button"
          className="icon-button danger-icon"
          onClick={onDelete}
          aria-label={`حذف ${task.title}`}
          title="حذف"
        >
          <Trash2 size={16} />
        </button>
      </div>
    </article>
  );
}
