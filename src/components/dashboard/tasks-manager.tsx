"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  ListTodo,
  Plus,
  Trash2,
  Pencil,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Badge,
  priorityBadgeVariant,
  priorityLabel,
} from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Skeleton } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmailDetailPanel } from "@/components/dashboard/email-detail-panel";
import type { DashboardTaskItem } from "@/types/dashboard";

const createTaskFormSchema = z.object({
  title: z.string().trim().min(1, "Task title is required").max(200),
  description: z.string().max(1000).optional(),
  priority: z.enum(["P0", "P1", "P2", "P3", "P4"]).default("P2"),
  dueDateLocal: z.string().optional(),
  reminderLocal: z.string().optional(),
  notes: z.string().max(2000).optional(),
});

type CreateTaskFormValues = z.input<typeof createTaskFormSchema>;

const STATUS_TABS = [
  { id: "ALL", label: "All" },
  { id: "TODO", label: "To do" },
  { id: "IN_PROGRESS", label: "In progress" },
  { id: "WAITING", label: "Waiting" },
  { id: "SNOOZED", label: "Snoozed" },
  { id: "COMPLETED", label: "Completed" },
];

export function TasksManager() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get("status") ?? "ALL";
  const queryClient = useQueryClient();

  const [statusTab, setStatusTab] = React.useState(initialStatus);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [editingTask, setEditingTask] = React.useState<DashboardTaskItem | null>(null);
  const [editTitle, setEditTitle] = React.useState("");
  const [editNotes, setEditNotes] = React.useState("");
  const [editPriority, setEditPriority] = React.useState("P2");
  const [editDueLocal, setEditDueLocal] = React.useState("");
  const [editReminderLocal, setEditReminderLocal] = React.useState("");
  const [selectedSourceId, setSelectedSourceId] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setStatusTab(searchParams.get("status") ?? "ALL");
  }, [searchParams]);

  const tasksQuery = useQuery({
    queryKey: ["tasks", statusTab],
    queryFn: () =>
      apiFetch<{ tasks: DashboardTaskItem[] }>(
        statusTab === "ALL" ? "/api/tasks" : `/api/tasks?status=${statusTab}`
      ),
  });

  // In-app + browser notification trigger for due reminders (only fires if granted)
  const notifiedIdsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    const tasks = tasksQuery.data?.tasks ?? [];
    const interval = setInterval(() => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") {
        return;
      }
      const now = Date.now();
      for (const t of tasks) {
        if (
          t.reminderAt &&
          t.status !== "COMPLETED" &&
          !notifiedIdsRef.current.has(t.id)
        ) {
          const at = new Date(t.reminderAt).getTime();
          if (at <= now && now - at < 5 * 60 * 1000) {
            notifiedIdsRef.current.add(t.id);
            new Notification("MailMind Reminder", {
              body: t.title,
              icon: "/icons/icon-192.svg",
            });
          }
        }
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [tasksQuery.data]);

  const form = useForm<CreateTaskFormValues>({
    resolver: zodResolver(createTaskFormSchema),
    defaultValues: {
      title: "",
      description: "",
      priority: "P2",
      dueDateLocal: "",
      reminderLocal: "",
      notes: "",
    },
  });

  const handleCreateTask = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await apiFetch("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: values.title,
          description: values.description || "",
          priority: values.priority,
          dueDate: values.dueDateLocal
            ? new Date(values.dueDateLocal).toISOString()
            : null,
          reminderAt: values.reminderLocal
            ? new Date(values.reminderLocal).toISOString()
            : null,
          notes: values.notes || undefined,
        }),
      });
      form.reset();
      setCreateOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create task");
    }
  });

  const openEditor = (task: DashboardTaskItem) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditNotes(task.notes ?? "");
    setEditPriority(task.priority);
    setEditDueLocal(
      task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 16) : ""
    );
    setEditReminderLocal(
      task.reminderAt ? new Date(task.reminderAt).toISOString().slice(0, 16) : ""
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    await apiFetch(`/api/tasks/${editingTask.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: editTitle.trim(),
        notes: editNotes,
        priority: editPriority,
        dueDate: editDueLocal ? new Date(editDueLocal).toISOString() : null,
        reminderAt: editReminderLocal
          ? new Date(editReminderLocal).toISOString()
          : null,
      }),
    });
    setEditingTask(null);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const updateTaskStatus = async (taskId: string, status: string) => {
    await apiFetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const snoozeTask = async (taskId: string, hours: number) => {
    const snoozedUntil = new Date(Date.now() + hours * 3600 * 1000).toISOString();
    await apiFetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ snoozedUntil }),
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const deleteTask = async (taskId: string) => {
    await apiFetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const tasks = tasksQuery.data?.tasks ?? [];

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-4">
        <Card>
          <CardHeader className="flex-col items-start gap-3 border-b border-black/8 pb-4 sm:flex-row sm:items-center">
            <div>
              <CardTitle>Action Items & Reminders</CardTitle>
              <p className="text-xs text-[#6E6E73]">
                AI-extracted commitments and personal reminders linked to Gmail threads
              </p>
            </div>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New task
            </Button>
          </CardHeader>

          <div className="flex flex-wrap gap-1 border-b border-black/8 bg-[#FBFBFD] px-5 py-2.5">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTab(tab.id)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  statusTab === tab.id
                    ? "bg-white text-[#1D1D1F] shadow-xs"
                    : "text-[#6E6E73] hover:text-[#1D1D1F]"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <CardContent className="divide-y divide-black/6 p-0">
            {tasksQuery.isLoading ? (
              <div className="space-y-2 p-5">
                {[1, 2, 3].map((n) => (
                  <Skeleton key={n} className="h-20 w-full" />
                ))}
              </div>
            ) : tasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <ListTodo className="h-8 w-8 text-[#86868B]" />
                <p className="mt-3 text-sm font-medium text-[#1D1D1F]">
                  No tasks in this view
                </p>
                <p className="mt-1 text-xs text-[#6E6E73]">
                  Create a personal reminder or sync your inbox to extract tasks from emails.
                </p>
              </div>
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-start"
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        updateTaskStatus(
                          task.id,
                          task.status === "COMPLETED" ? "TODO" : "COMPLETED"
                        )
                      }
                      aria-label={`Toggle completion for ${task.title}`}
                      className={cn(
                        "mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors",
                        task.status === "COMPLETED"
                          ? "border-[#0071E3] bg-[#0071E3] text-white"
                          : "border-black/25 bg-white hover:border-[#0071E3]"
                      )}
                    >
                      {task.status === "COMPLETED" && (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={priorityBadgeVariant(task.priority)}>
                          {task.priority} · {priorityLabel(task.priority)}
                        </Badge>
                        <span
                          className={cn(
                            "text-sm font-medium",
                            task.status === "COMPLETED"
                              ? "text-[#86868B] line-through"
                              : "text-[#1D1D1F]"
                          )}
                        >
                          {task.title}
                        </span>
                        <Badge variant="default" className="text-[10px]">
                          {task.status.replace("_", " ")}
                        </Badge>
                      </div>

                      {task.description && (
                        <p className="text-xs leading-relaxed text-[#525866]">
                          {task.description}
                        </p>
                      )}

                      {task.notes && (
                        <p className="rounded-lg bg-[#F5F5F7] px-2.5 py-1.5 text-xs text-[#525866]">
                          Note: {task.notes}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#6E6E73]">
                        {task.dueDate && (
                          <span>
                            Due: {new Date(task.dueDate).toLocaleString()}
                            {task.isDueDateInferred ? " (AI-inferred)" : ""}
                          </span>
                        )}
                        {task.reminderAt && (
                          <span className="inline-flex items-center gap-1 text-[#0071E3]">
                            <BellRing className="h-3 w-3" />
                            Reminder: {new Date(task.reminderAt).toLocaleString()}
                          </span>
                        )}
                        {task.sourceEmail && (
                          <button
                            type="button"
                            onClick={() => setSelectedSourceId(task.sourceEmail!.id)}
                            className="font-medium text-[#0071E3] hover:underline"
                          >
                            Source: {task.sourceEmail.subject}
                          </button>
                        )}
                        {task.gmailUrl && (
                          <a
                            href={task.gmailUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 hover:text-[#1D1D1F]"
                          >
                            Gmail
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 pl-7 sm:pl-0">
                    <select
                      aria-label={`Status for ${task.title}`}
                      value={task.status}
                      onChange={(e) => updateTaskStatus(task.id, e.target.value)}
                      className="h-7 rounded-md border border-black/10 bg-white px-2 text-[11px] text-[#1D1D1F]"
                    >
                      <option value="TODO">To do</option>
                      <option value="IN_PROGRESS">In progress</option>
                      <option value="WAITING">Waiting</option>
                      <option value="SNOOZED">Snoozed</option>
                      <option value="COMPLETED">Completed</option>
                    </select>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => snoozeTask(task.id, 24)}
                      title="Snooze 24h"
                      className="h-7 px-2"
                    >
                      <Clock className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEditor(task)}
                      aria-label={`Edit ${task.title}`}
                      className="h-7 px-2"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => deleteTask(task.id)}
                      aria-label={`Delete ${task.title}`}
                      className="h-7 px-2 text-red-600 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <EmailDetailPanel
        emailOrThreadId={selectedSourceId}
        onClose={() => setSelectedSourceId(null)}
      />

      {/* Create Task Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Task or Reminder</DialogTitle>
            <DialogDescription>
              Add a personal follow-up or deadline reminder.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTask} className="space-y-3 text-sm">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Title
              </label>
              <Input {...form.register("title")} placeholder="e.g. Reply to vendor quote" />
              {form.formState.errors.title && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.title.message}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Description
              </label>
              <Input {...form.register("description")} placeholder="Optional context" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#525866]">
                  Priority
                </label>
                <select
                  {...form.register("priority")}
                  className="h-9 w-full rounded-lg border border-black/12 bg-white px-3 text-sm"
                >
                  <option value="P0">P0 · Critical</option>
                  <option value="P1">P1 · High</option>
                  <option value="P2">P2 · Medium</option>
                  <option value="P3">P3 · Low</option>
                  <option value="P4">P4 · Info</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#525866]">
                  Due date
                </label>
                <Input type="datetime-local" {...form.register("dueDateLocal")} />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Reminder time
              </label>
              <Input type="datetime-local" {...form.register("reminderLocal")} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Personal notes
              </label>
              <Input {...form.register("notes")} placeholder="Notes..." />
            </div>
            {formError && (
              <p className="text-xs font-medium text-red-600">{formError}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit">Create task</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Task Dialog */}
      <Dialog
        open={Boolean(editingTask)}
        onOpenChange={(open) => !open && setEditingTask(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Task</DialogTitle>
            <DialogDescription>
              Update task details, priority, deadline, or reminder.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3 text-sm">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Title
              </label>
              <Input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#525866]">
                  Priority
                </label>
                <select
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value)}
                  className="h-9 w-full rounded-lg border border-black/12 bg-white px-3 text-sm"
                >
                  <option value="P0">P0 · Critical</option>
                  <option value="P1">P1 · High</option>
                  <option value="P2">P2 · Medium</option>
                  <option value="P3">P3 · Low</option>
                  <option value="P4">P4 · Info</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#525866]">
                  Due date
                </label>
                <Input
                  type="datetime-local"
                  value={editDueLocal}
                  onChange={(e) => setEditDueLocal(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Reminder time
              </label>
              <Input
                type="datetime-local"
                value={editReminderLocal}
                onChange={(e) => setEditReminderLocal(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Personal notes
              </label>
              <Input
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingTask(null)}
              >
                Cancel
              </Button>
              <Button type="submit">Save changes</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
