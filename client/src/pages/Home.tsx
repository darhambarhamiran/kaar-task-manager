import { apiErrorMessage } from "@/const";
import { LoginPage } from "@/features/auth/LoginPage";
import { TaskForm } from "@/features/tasks/TaskForm";
import { TaskRow } from "@/features/tasks/TaskRow";
import {
  filters,
  todayDate,
  type Filter,
  type Task,
  type TaskFields,
  type TaskStatus,
} from "@/features/tasks/taskTypes";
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
import {
  CheckCheck,
  CircleAlert,
  ClipboardList,
  LoaderCircle,
  LogOut,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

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

  const allTasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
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
      updateMutation.mutate({
        id: editingTask.id,
        expectedVersion: editingTask.version,
        ...fields,
      });
    } else {
      createMutation.mutate(fields);
    }
  }

  function changeStatus(task: Task, status: TaskStatus) {
    // Partial update: only the status travels, guarded by the version read.
    updateMutation.mutate({
      id: task.id,
      expectedVersion: task.version,
      status,
    });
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
