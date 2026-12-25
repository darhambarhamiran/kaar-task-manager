import { apiErrorMessage, startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/_core/hooks/useAuth";
import type { AppRouter } from "../../../server/routers";
import { inferRouterOutputs } from "@trpc/server";
import {
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Circle,
  CircleAlert,
  ClipboardList,
  LoaderCircle,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { FormEvent, useMemo, useState } from "react";
import { toast } from "sonner";

type RouterOutput = inferRouterOutputs<AppRouter>;
type Task = RouterOutput["tasks"]["list"][number];
type TaskStatus = Task["status"];
type TaskPriority = Task["priority"];
type TaskFields = {
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: TaskPriority;
  status: TaskStatus;
};
type Filter = "all" | TaskStatus;

const statusLabels: Record<TaskStatus, string> = {
  todo: "انجام‌نشده",
  in_progress: "در حال انجام",
  done: "انجام‌شده",
};
const priorityLabels: Record<TaskPriority, string> = {
  low: "کم",
  medium: "معمولی",
  high: "زیاد",
};
const filters: { id: Filter; label: string }[] = [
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
const todayDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return persianDate.format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function localIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function taskFields(task: Task): TaskFields {
  return {
    title: task.title,
    description: task.description,
    dueDate: task.dueDate,
    priority: task.priority,
    status: task.status,
  };
}

function LoadingPage() {
  return (
    <main className="loading-page" dir="rtl" aria-live="polite">
      <div className="loading-mark">
        <LoaderCircle size={24} />
      </div>
      <p>دفتر کارها در حال آماده‌شدن است…</p>
    </main>
  );
}

function LocalAuthForm() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const endpoint =
        mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const body =
        mode === "register"
          ? { email, password, name: name.trim() || undefined }
          : { email, password };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "انجام نشد. دوباره تلاش کن."
        );
        return;
      }
      // Session cookie is set; a full reload rebuilds the app around it.
      window.location.href = "/";
    } catch {
      setError("ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="local-auth-form" onSubmit={submit}>
      {mode === "register" && (
        <>
          <label className="field-label" htmlFor="local-name">
            نام <small>اختیاری</small>
          </label>
          <input
            id="local-name"
            className="form-control"
            autoComplete="name"
            maxLength={100}
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="مثلاً: رویا"
          />
        </>
      )}
      <label className="field-label" htmlFor="local-email">
        ایمیل
      </label>
      <input
        id="local-email"
        className="form-control"
        type="email"
        dir="ltr"
        required
        autoComplete="email"
        maxLength={320}
        value={email}
        onChange={event => setEmail(event.target.value)}
        placeholder="you@example.com"
      />
      <label className="field-label" htmlFor="local-password">
        گذرواژه
      </label>
      <input
        id="local-password"
        className="form-control"
        type="password"
        dir="ltr"
        required
        minLength={8}
        maxLength={200}
        autoComplete={mode === "register" ? "new-password" : "current-password"}
        value={password}
        onChange={event => setPassword(event.target.value)}
        placeholder="دست‌کم ۸ نویسه"
      />
      {error && (
        <div className="login-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
        </div>
      )}
      <button
        type="submit"
        className="primary-button local-auth-submit"
        disabled={busy || !email.trim() || password.length < 8}
      >
        {busy ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <Check size={16} />
        )}
        <span>{mode === "register" ? "ساخت حساب و ورود" : "ورود"}</span>
      </button>
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setMode(mode === "register" ? "login" : "register");
          setError(null);
        }}
      >
        {mode === "register"
          ? "حساب دارم؛ برگرد به ورود"
          : "حساب ندارم؛ ساخت حساب تازه"}
      </button>
    </form>
  );
}

function LoginPage({
  onRetry,
  authError,
}: {
  onRetry?: () => void;
  authError?: boolean;
}) {
  const [manusHint, setManusHint] = useState(false);
  return (
    <main className="login-page" dir="rtl">
      <header className="site-header login-header">
        <a className="brand-lockup" href="/" aria-label="Kaar، صفحهٔ اصلی">
          <img src="/kaar-mark.svg" alt="" width="38" height="38" />
          <span>Kaar</span>
        </a>
        <span className="header-note">دفتر سادهٔ کارهای روزانه</span>
      </header>
      <section className="login-content">
        <div className="login-copy">
          <span className="eyebrow">
            <Sparkles size={15} /> کمی نظم، کمی آرامش
          </span>
          <h1>
            کارها را از ذهنت بیرون بیاور؛
            <br />
            <em>جایشان اینجاست.</em>
          </h1>
          <p className="login-lede">
            یک جای خلوت برای نوشتن کارها، تعیین اولویت و دیدن قدم بعدی. کارهایت
            به حساب خودت وصل می‌مانند و از دستگاه‌های مختلف در دسترس‌اند.
          </p>
          {authError ? (
            <div className="login-error" role="alert">
              <CircleAlert size={18} />
              <span>اتصال به حساب برقرار نشد. دوباره تلاش کن.</span>
              <button className="text-button" onClick={onRetry}>
                تلاش دوباره
              </button>
            </div>
          ) : (
            <>
              <button
                className="primary-button login-button"
                onClick={() => {
                  // startLogin throws when Manus login is not configured here
                  // (standalone runs); the email form below always works.
                  try {
                    startLogin("manus");
                  } catch {
                    setManusHint(true);
                  }
                }}
              >
                <span>ورود با حساب Manus</span>
                <ChevronDown size={17} className="login-arrow" />
              </button>
              {manusHint && (
                <p className="login-footnote">
                  ورود با Manus در این محیط تنظیم نشده است؛ با ایمیل و گذرواژه
                  وارد شو.
                </p>
              )}
            </>
          )}
          <div className="local-auth">
            <div className="local-divider">
              <span>یا با ایمیل</span>
            </div>
            <LocalAuthForm />
          </div>
          <p className="login-footnote">
            با ورود ایمیلی، گذرواژه‌ات به‌شکل رمزنگاری‌شده ذخیره می‌شود و فقط
            برای همین ورود استفاده می‌شود.
          </p>
        </div>
        <div className="login-note" aria-hidden="true">
          <div className="note-tape" />
          <div className="note-topline">
            <span>Kaar / دفتر امروز</span>
            <span className="note-date">{todayDate.format(new Date())}</span>
          </div>
          <div className="note-rule">
            <span className="note-check">
              <Check size={14} />
            </span>
            <span className="note-line strong-line" />
          </div>
          <div className="note-rule">
            <span className="note-check empty-check" />
            <span className="note-line medium-line" />
          </div>
          <div className="note-rule">
            <span className="note-check empty-check" />
            <span className="note-line short-line" />
          </div>
          <div className="note-footer">
            <span className="note-dot" /> یک قدم در هر بار
          </div>
        </div>
      </section>
      <footer className="login-footer">
        ساخته شده برای کارهای روزمره؛ نه شلوغ‌کردن روز.
      </footer>
    </main>
  );
}

function TaskForm({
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

function TaskRow({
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

export default function Home() {
  const auth = useAuth();
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<Filter>("all");
  const [editingTask, setEditingTask] = useState<Task | null | undefined>(
    undefined
  );
  const [deletingTask, setDeletingTask] = useState<Task | null>(null);

  const tasksQuery = trpc.tasks.list.useQuery(undefined, {
    enabled: Boolean(auth.user),
    refetchOnWindowFocus: false,
  });
  const saveSuccess = async (message: string) => {
    await utils.tasks.list.invalidate();
    setEditingTask(undefined);
    toast.success(message);
  };
  const createMutation = trpc.tasks.create.useMutation({
    onSuccess: () => saveSuccess("کار تازه ثبت شد."),
    onError: error => toast.error(apiErrorMessage(error, "ثبت کار انجام نشد.")),
  });
  const updateMutation = trpc.tasks.update.useMutation({
    onSuccess: () => saveSuccess("تغییرات ذخیره شد."),
    onError: error =>
      toast.error(apiErrorMessage(error, "ذخیرهٔ تغییرات انجام نشد.")),
  });
  const deleteMutation = trpc.tasks.delete.useMutation({
    onSuccess: async () => {
      await utils.tasks.list.invalidate();
      setDeletingTask(null);
      toast.success("کار حذف شد.");
    },
    onError: error => toast.error(apiErrorMessage(error, "حذف کار انجام نشد.")),
  });

  const allTasks = tasksQuery.data ?? [];
  const counts = useMemo(
    () => ({
      todo: allTasks.filter(task => task.status === "todo").length,
      in_progress: allTasks.filter(task => task.status === "in_progress")
        .length,
      done: allTasks.filter(task => task.status === "done").length,
    }),
    [allTasks]
  );
  const visibleTasks = useMemo(() => {
    const selected =
      filter === "all"
        ? allTasks
        : allTasks.filter(task => task.status === filter);
    return [...selected].sort((a, b) => {
      if (a.status === "done" && b.status !== "done") return 1;
      if (b.status === "done" && a.status !== "done") return -1;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    });
  }, [allTasks, filter]);

  if (auth.loading) return <LoadingPage />;
  if (!auth.user)
    return (
      <LoginPage
        authError={Boolean(auth.error)}
        onRetry={() => void auth.refresh()}
      />
    );

  const mutationBusy = updateMutation.isPending || deleteMutation.isPending;
  const saving = createMutation.isPending || updateMutation.isPending;
  const greetingName = auth.user.name?.trim().split(/\s+/)[0] || "دوست من";

  function saveTask(fields: TaskFields) {
    if (editingTask) {
      updateMutation.mutate({ id: editingTask.id, ...fields });
    } else {
      createMutation.mutate(fields);
    }
  }

  function changeStatus(task: Task, status: TaskStatus) {
    updateMutation.mutate({ id: task.id, ...taskFields(task), status });
  }

  function requestDelete() {
    if (deletingTask) deleteMutation.mutate({ id: deletingTask.id });
  }

  return (
    <main className="app-shell" dir="rtl">
      <header className="site-header app-header">
        <a className="brand-lockup" href="/" aria-label="Kaar، صفحهٔ اصلی">
          <img src="/kaar-mark.svg" alt="" width="38" height="38" />
          <span>Kaar</span>
        </a>
        <div className="header-right">
          <span className="today-label">{todayDate.format(new Date())}</span>
          <span
            className="user-chip"
            title={auth.user.email ?? auth.user.name ?? "حساب کاربری"}
          >
            <span className="user-avatar">{greetingName.slice(0, 1)}</span>
            <span className="user-name">{greetingName}</span>
          </span>
          <button
            type="button"
            className="icon-button logout-button"
            onClick={() =>
              void auth
                .logout()
                .then(() => toast.success("از حساب خارج شدی."))
                .catch(() => toast.error("خروج انجام نشد. دوباره تلاش کن."))
            }
            aria-label="خروج از حساب"
            title="خروج"
          >
            <LogOut size={17} />
          </button>
        </div>
      </header>

      <div className="main-content">
        <section className="welcome-row">
          <div>
            <span className="eyebrow">
              <span className="eyebrow-rule" />
              دفتر کارهای تو
            </span>
            <h1>
              سلام {greetingName}، <em>از کجا شروع کنیم؟</em>
            </h1>
            <p className="welcome-subtitle">
              همه‌چیز را روی کاغذ بیاور؛ بعد یکی‌یکی جلو برو.
            </p>
          </div>
          <button
            type="button"
            className="primary-button add-task-button"
            onClick={() => setEditingTask(null)}
          >
            <Plus size={18} /> <span>کار تازه</span>
          </button>
        </section>

        <section className="overview-strip" aria-label="خلاصهٔ کارها">
          <div className="overview-intro">
            <ClipboardList size={18} />
            <span>خلاصهٔ دفتر</span>
          </div>
          <div className="overview-stat">
            <strong>{allTasks.length.toLocaleString("fa-IR")}</strong>
            <span>همهٔ کارها</span>
          </div>
          <div className="overview-stat">
            <strong>{counts.todo.toLocaleString("fa-IR")}</strong>
            <span>در انتظار</span>
          </div>
          <div className="overview-stat">
            <strong>{counts.in_progress.toLocaleString("fa-IR")}</strong>
            <span>در جریان</span>
          </div>
          <div className="overview-stat">
            <strong>{counts.done.toLocaleString("fa-IR")}</strong>
            <span>تمام‌شده</span>
          </div>
          <div className="overview-motif" aria-hidden="true">
            <CheckCheck size={23} />
          </div>
        </section>

        <section className="tasks-section" aria-labelledby="tasks-heading">
          <div className="section-heading">
            <div>
              <span className="eyebrow small-eyebrow">فهرست امروز و فردا</span>
              <h2 id="tasks-heading">
                کارها{" "}
                <span className="heading-count">
                  {allTasks.length.toLocaleString("fa-IR")}
                </span>
              </h2>
            </div>
            <button
              type="button"
              className="secondary-button compact-add"
              onClick={() => setEditingTask(null)}
            >
              <Plus size={16} /> افزودن
            </button>
          </div>

          <nav className="filter-tabs" aria-label="فیلتر کارها">
            {filters.map(item => (
              <button
                key={item.id}
                type="button"
                className={`filter-tab ${filter === item.id ? "active" : ""}`}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
                {item.id !== "all" && (
                  <span className="filter-count">
                    {counts[item.id].toLocaleString("fa-IR")}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {tasksQuery.isLoading ? (
            <div className="state-panel">
              <LoaderCircle className="spin" size={24} />
              <p>کارها در حال بارگیری‌اند…</p>
            </div>
          ) : tasksQuery.isError ? (
            <div className="state-panel error-panel" role="alert">
              <CircleAlert size={26} />
              <h3>بارگیری کارها انجام نشد</h3>
              <p>اتصال را بررسی کن و دوباره تلاش کن.</p>
              <button
                type="button"
                className="secondary-button"
                onClick={() => void tasksQuery.refetch()}
              >
                <RotateCcw size={16} /> تلاش دوباره
              </button>
            </div>
          ) : visibleTasks.length === 0 ? (
            <div className="state-panel empty-panel">
              <div className="empty-icon">
                <ClipboardList size={25} />
              </div>
              <h3>
                {allTasks.length === 0
                  ? "دفترت هنوز خالی است"
                  : "کاری در این بخش نیست"}
              </h3>
              <p>
                {allTasks.length === 0
                  ? "اولین کار را ثبت کن تا از ذهنت بیرون بیاید و جایی امن بماند."
                  : "می‌توانی فیلتر دیگری انتخاب کنی یا یک کار تازه بسازی."}
              </p>
              {allTasks.length === 0 && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => setEditingTask(null)}
                >
                  <Plus size={17} /> ثبت اولین کار
                </button>
              )}
            </div>
          ) : (
            <div className="task-list">
              {visibleTasks.map(task => (
                <TaskRow
                  key={task.id}
                  task={task}
                  busy={mutationBusy}
                  onEdit={() => setEditingTask(task)}
                  onDelete={() => setDeletingTask(task)}
                  onStatusChange={status => changeStatus(task, status)}
                />
              ))}
            </div>
          )}
          <div className="list-footer">
            <span className="footer-stamp">K</span>
            <span>قدم‌به‌قدم کافی است.</span>
            <span className="list-footer-count">
              {visibleTasks.length.toLocaleString("fa-IR")} مورد نمایش داده
              می‌شود
            </span>
          </div>
        </section>
        <footer className="app-footer">
          <span>کارها برای حساب تو خصوصی می‌مانند.</span>
          <span>
            دفتر Kaar <span className="footer-separator">·</span> نسخهٔ آغازین
          </span>
        </footer>
      </div>

      <Dialog
        open={editingTask !== undefined}
        onOpenChange={open => {
          if (!open) setEditingTask(undefined);
        }}
      >
        <DialogContent dir="rtl" className="task-dialog">
          <DialogHeader className="dialog-heading">
            <span className="dialog-kicker">
              {editingTask ? "ویرایش دفتر" : "یک برگهٔ تازه"}
            </span>
            <DialogTitle>
              {editingTask ? "تغییر جزئیات کار" : "کار تازه‌ات را بنویس"}
            </DialogTitle>
            <DialogDescription>
              عنوان را بنویس؛ بقیهٔ جزئیات را هر وقت خواستی می‌توانی اضافه کنی.
            </DialogDescription>
          </DialogHeader>
          {editingTask !== undefined && (
            <TaskForm
              key={editingTask?.id ?? "new"}
              initial={editingTask}
              busy={saving}
              onSubmit={saveTask}
              onCancel={() => setEditingTask(undefined)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deletingTask)}
        onOpenChange={open => {
          if (!open && !deleteMutation.isPending) setDeletingTask(null);
        }}
      >
        <DialogContent dir="rtl" className="delete-dialog">
          <DialogHeader className="dialog-heading">
            <div className="delete-icon">
              <Trash2 size={19} />
            </div>
            <DialogTitle>این کار حذف شود؟</DialogTitle>
            <DialogDescription>
              «{deletingTask?.title}» برای همیشه از فهرستت پاک می‌شود.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="form-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={() => setDeletingTask(null)}
              disabled={deleteMutation.isPending}
            >
              انصراف
            </button>
            <button
              type="button"
              className="danger-button"
              onClick={requestDelete}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? (
                <LoaderCircle className="spin" size={17} />
              ) : (
                <Trash2 size={16} />
              )}
              حذف کار
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
