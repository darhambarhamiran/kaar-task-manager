import type { AppRouter } from "../../../../server/routers";
import type { inferRouterOutputs } from "@trpc/server";

type RouterOutput = inferRouterOutputs<AppRouter>;
export type Task = RouterOutput["tasks"]["list"][number];
export type TaskStatus = Task["status"];
export type TaskPriority = Task["priority"];
export type TaskFields = {
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: TaskPriority;
  status: TaskStatus;
};
export type Filter = "all" | TaskStatus;

export const statusLabels: Record<TaskStatus, string> = {
  todo: "انجام‌نشده",
  in_progress: "در حال انجام",
  done: "انجام‌شده",
};
export const priorityLabels: Record<TaskPriority, string> = {
  low: "کم",
  medium: "معمولی",
  high: "زیاد",
};
export const filters: { id: Filter; label: string }[] = [
  { id: "all", label: "همهٔ کارها" },
  { id: "todo", label: "انجام‌نشده" },
  { id: "in_progress", label: "در حال انجام" },
  { id: "done", label: "انجام‌شده" },
];

const persianDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
export const todayDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

export function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return persianDate.format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function localIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
