"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Inbox,
  ListTodo,
  Mail,
  Paperclip,
  RefreshCw,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn, formatRelativeTime } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Badge,
  priorityBadgeVariant,
  priorityLabel,
} from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SyncProgressBanner } from "@/components/layout/sync-progress-banner";
import { EmailDetailPanel } from "@/components/dashboard/email-detail-panel";
import type {
  DailyBriefingData,
  DashboardDeadlineItem,
  DashboardPriorityItem,
  DashboardTaskItem,
  SyncStateData,
} from "@/types/dashboard";

interface DashboardResponse {
  todayKey: string;
  user: {
    id: string;
    email: string;
    displayName: string | null;
    timezone: string;
  };
  googleAccount: {
    email: string;
    status: string;
  } | null;
  syncState: SyncStateData | null;
  isStale: boolean;
  metrics: {
    emailsAnalyzed: number;
    unreadEmails: number;
    pendingActions: number;
    upcomingDeadlines: number;
    followUpsCount: number;
  };
  categoryBreakdown: Record<string, number>;
  briefing: DailyBriefingData | null;
  topPriorities: DashboardPriorityItem[];
  tasks: DashboardTaskItem[];
  deadlines: DashboardDeadlineItem[];
}

export function DashboardOverview() {
  const queryClient = useQueryClient();
  const prefersReducedMotion = useReducedMotion();

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [briefingModalOpen, setBriefingModalOpen] = React.useState(false);
  const [priorityFilter, setPriorityFilter] = React.useState<string>("ALL");
  const [sortBy, setSortBy] = React.useState<"score" | "recent">("score");
  const [isTriggeringSync, setIsTriggeringSync] = React.useState(false);
  const [isRegeneratingBriefing, setIsRegeneratingBriefing] = React.useState(false);

  const dashboardQuery = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => apiFetch<DashboardResponse>("/api/dashboard"),
    refetchInterval: (query) => {
      const st = query.state.data?.syncState?.syncStatus;
      return st &&
        ["DISCOVERING", "FETCHING", "ANALYZING", "GENERATING_BRIEFING"].includes(st)
        ? 4000
        : 60000;
    },
  });

  const handleTriggerSync = async () => {
    setIsTriggeringSync(true);
    try {
      await apiFetch("/api/sync", { method: "POST", body: JSON.stringify({}) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["sync-status"] }),
      ]);
    } finally {
      setIsTriggeringSync(false);
    }
  };

  const handleRegenerateBriefing = async () => {
    setIsRegeneratingBriefing(true);
    try {
      await apiFetch("/api/dashboard/briefing", { method: "POST" });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    } finally {
      setIsRegeneratingBriefing(false);
    }
  };

  const handleToggleTask = async (task: DashboardTaskItem) => {
    const nextStatus = task.status === "COMPLETED" ? "TODO" : "COMPLETED";
    await apiFetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const handleSnoozeTask = async (taskId: string) => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await apiFetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ snoozedUntil: tomorrow }),
    });
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  if (dashboardQuery.isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm font-medium text-[#1D1D1F]">
          Unable to load dashboard intelligence.
        </p>
        <p className="mt-1 text-xs text-[#6E6E73]">
          Verify PostgreSQL and Redis are running, then retry.
        </p>
        <Button className="mt-4" size="sm" onClick={() => dashboardQuery.refetch()}>
          Retry
        </Button>
      </Card>
    );
  }

  const data = dashboardQuery.data;

  const filteredPriorities = data.topPriorities
    .filter((item) =>
      priorityFilter === "ALL" ? true : item.priority === priorityFilter
    )
    .sort((a, b) =>
      sortBy === "recent"
        ? new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
        : b.priorityScore - a.priorityScore
    );

  const activeTasks = data.tasks
    .filter((t) => t.status !== "COMPLETED")
    .slice(0, 8);

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-6">
        <SyncProgressBanner
          syncState={data.syncState}
          onRetrySync={handleTriggerSync}
          isSyncingAction={isTriggeringSync}
        />

        {/* 4 Compact Metric Cards */}
        <section
          aria-label="Inbox overview metrics"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {[
            {
              label: "Emails analyzed",
              value: data.metrics.emailsAnalyzed,
              icon: Sparkles,
              href: "/dashboard/inbox?view=all",
            },
            {
              label: "Unread emails",
              value: data.metrics.unreadEmails,
              icon: Mail,
              href: "/dashboard/inbox?view=unread",
            },
            {
              label: "Pending actions",
              value: data.metrics.pendingActions,
              icon: ListTodo,
              href: "/dashboard/tasks",
            },
            {
              label: "Upcoming deadlines",
              value: data.metrics.upcomingDeadlines,
              icon: CalendarClock,
              href: "#deadlines-section",
            },
          ].map((metric) => {
            const Icon = metric.icon;
            return (
              <Link key={metric.label} href={metric.href}>
                <Card className="p-4 transition-colors hover:border-black/15">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#6E6E73]">
                      {metric.label}
                    </span>
                    <Icon className="h-4 w-4 text-[#0071E3]" />
                  </div>
                  <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-[#1D1D1F]">
                    {metric.value}
                  </p>
                </Card>
              </Link>
            );
          })}
        </section>

        {/* Daily Briefing Card */}
        <Card className="border-black/10 bg-[#FBFBFD]">
          <CardHeader className="pb-2">
            <div className="space-y-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0071E3]">
                Daily Briefing
              </span>
              <CardTitle>
                {data.briefing?.greeting || "Your inbox briefing"}
              </CardTitle>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleRegenerateBriefing}
                disabled={isRegeneratingBriefing}
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    isRegeneratingBriefing && "animate-spin"
                  )}
                />
                Refresh
              </Button>
              {data.briefing && (
                <Button size="sm" onClick={() => setBriefingModalOpen(true)}>
                  View full briefing
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.briefing ? (
              <>
                <p className="text-sm leading-relaxed text-[#525866]">
                  {data.briefing.summary}
                </p>
                <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-black/8 bg-white px-3 py-2">
                    <span className="font-semibold tabular-nums text-[#1D1D1F]">
                      {data.briefing.stats?.urgentCount ?? 0}
                    </span>{" "}
                    <span className="text-[#6E6E73]">urgent threads</span>
                  </div>
                  <div className="rounded-lg border border-black/8 bg-white px-3 py-2">
                    <span className="font-semibold tabular-nums text-[#1D1D1F]">
                      {data.metrics.followUpsCount}
                    </span>{" "}
                    <span className="text-[#6E6E73]">awaiting your reply</span>
                  </div>
                  <div className="rounded-lg border border-black/8 bg-white px-3 py-2">
                    <span className="font-semibold tabular-nums text-[#1D1D1F]">
                      {data.metrics.upcomingDeadlines}
                    </span>{" "}
                    <span className="text-[#6E6E73]">upcoming deadlines</span>
                  </div>
                  <div className="rounded-lg border border-black/8 bg-white px-3 py-2">
                    <span className="font-semibold tabular-nums text-[#1D1D1F]">
                      {data.briefing.stats?.updatesCount ?? 0}
                    </span>{" "}
                    <span className="text-[#6E6E73]">recent updates</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-sm text-[#6E6E73]">
                  Synchronize your Gmail inbox to generate your first AI executive briefing.
                </p>
                <Button size="sm" onClick={handleTriggerSync} disabled={isTriggeringSync}>
                  Start initial sync
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top 10 Priorities */}
        <Card>
          <CardHeader className="border-b border-black/8 pb-3">
            <div>
              <CardTitle>Top 10 Priorities</CardTitle>
              <p className="text-xs text-[#6E6E73]">
                Highest-impact email threads ranked deterministically from AI signals
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg bg-[#F5F5F7] p-0.5 text-xs">
                {["ALL", "P0", "P1", "P2"].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setPriorityFilter(lvl)}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-medium transition-colors",
                      priorityFilter === lvl
                        ? "bg-white text-[#1D1D1F] shadow-xs"
                        : "text-[#6E6E73] hover:text-[#1D1D1F]"
                    )}
                  >
                    {lvl === "ALL" ? "All" : lvl}
                  </button>
                ))}
              </div>
              <select
                aria-label="Sort priority threads"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "score" | "recent")}
                className="h-8 rounded-lg border border-black/10 bg-white px-2.5 text-xs text-[#1D1D1F]"
              >
                <option value="score">Sort: Priority score</option>
                <option value="recent">Sort: Most recent</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="divide-y divide-black/6 p-0">
            {filteredPriorities.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <Inbox className="h-8 w-8 text-[#86868B]" />
                <p className="mt-3 text-sm font-medium text-[#1D1D1F]">
                  No priority threads found yet
                </p>
                <p className="mt-1 max-w-sm text-xs text-[#6E6E73]">
                  MailMind never fabricates placeholder priorities. Run a Gmail sync or adjust filters to inspect eligible emails.
                </p>
              </div>
            ) : (
              filteredPriorities.map((item, idx) => (
                <motion.div
                  key={item.threadId}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(idx * 0.02, 0.15) }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.emailId)}
                    className={cn(
                      "flex w-full flex-col gap-2 px-5 py-4 text-left transition-colors hover:bg-[#FBFBFD]",
                      selectedId === item.emailId && "bg-[#F5F9FF]"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={priorityBadgeVariant(item.priority)}>
                          {item.priority} · {priorityLabel(item.priority)}
                        </Badge>
                        {item.isUnread && (
                          <span
                            className="h-2 w-2 rounded-full bg-[#0071E3]"
                            title="Unread"
                          />
                        )}
                        <span className="text-xs font-medium text-[#1D1D1F]">
                          {item.senderName || item.senderEmail}
                        </span>
                        <Badge variant="default" className="text-[11px]">
                          {item.category}
                        </Badge>
                        {item.hasAttachments && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] text-[#6E6E73]"
                            title="Has attachments"
                          >
                            <Paperclip className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <span className="text-xs tabular-nums text-[#6E6E73]">
                        {formatRelativeTime(item.receivedAt)}
                      </span>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <p className="truncate text-sm font-semibold text-[#1D1D1F]">
                          {item.subject}
                        </p>
                        <p className="line-clamp-2 text-xs leading-relaxed text-[#525866]">
                          {item.summary}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                      <span className="text-[#6E6E73]">
                        <strong className="font-medium text-[#525866]">Why:</strong>{" "}
                        {item.whyItMatters}
                      </span>
                      <div className="flex items-center gap-2">
                        {item.dueDate && (
                          <Badge variant="warning" className="text-[10px]">
                            Due {new Date(item.dueDate).toLocaleDateString()}
                            {item.isDeadlineInferred ? " (inferred)" : ""}
                          </Badge>
                        )}
                        <span className="inline-flex items-center gap-1 font-medium text-[#0071E3]">
                          {item.suggestedAction}
                          <ArrowUpRight className="h-3 w-3" />
                        </span>
                      </div>
                    </div>
                  </button>
                </motion.div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Action Checklist + Upcoming Deadlines Grid */}
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader className="border-b border-black/8 pb-3">
              <CardTitle>Action Checklist</CardTitle>
              <Link
                href="/dashboard/tasks"
                className="text-xs font-medium text-[#0071E3] hover:underline"
              >
                Manage all tasks
              </Link>
            </CardHeader>
            <CardContent className="divide-y divide-black/6 p-0">
              {activeTasks.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-[#6E6E73]">
                  No pending action items. You are caught up.
                </p>
              ) : (
                activeTasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex items-start justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleToggleTask(task)}
                        aria-label={`Mark "${task.title}" completed`}
                        className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-black/25 bg-white hover:border-[#0071E3]"
                      />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={priorityBadgeVariant(task.priority)}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {task.priority}
                          </Badge>
                          <span className="text-xs font-medium text-[#1D1D1F]">
                            {task.title}
                          </span>
                        </div>
                        {task.dueDate && (
                          <p className="text-[11px] text-[#6E6E73]">
                            Due {new Date(task.dueDate).toLocaleDateString()}
                            {task.isDueDateInferred ? " (AI-inferred)" : ""}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleSnoozeTask(task.id)}
                        title="Snooze 24h"
                        className="rounded-md px-2 py-1 text-[11px] text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
                      >
                        <Clock className="h-3.5 w-3.5" />
                      </button>
                      {task.sourceEmailId && (
                        <button
                          type="button"
                          onClick={() => setSelectedId(task.sourceEmailId)}
                          className="rounded-md px-2 py-1 text-[11px] font-medium text-[#0071E3] hover:bg-[#F5F9FF]"
                        >
                          Source
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card id="deadlines-section">
            <CardHeader className="border-b border-black/8 pb-3">
              <CardTitle>Upcoming Deadlines</CardTitle>
              <span className="text-xs text-[#6E6E73]">
                Chronological view
              </span>
            </CardHeader>
            <CardContent className="divide-y divide-black/6 p-0">
              {data.deadlines.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-[#6E6E73]">
                  No deadlines detected in analyzed emails yet.
                </p>
              ) : (
                data.deadlines.slice(0, 8).map((dl) => (
                  <div
                    key={dl.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => dl.emailId && setSelectedId(dl.emailId)}
                        className="truncate text-left text-xs font-medium text-[#1D1D1F] hover:text-[#0071E3]"
                      >
                        {dl.title}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E6E73]">
                        <span>{dl.sender}</span>
                        <span>·</span>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-medium",
                            dl.source === "explicit"
                              ? "bg-emerald-50 text-emerald-700"
                              : dl.source === "ai_inferred"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-blue-50 text-blue-700"
                          )}
                        >
                          {dl.source === "explicit"
                            ? "Explicit deadline"
                            : dl.source === "ai_inferred"
                            ? "AI-inferred"
                            : "User reminder"}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-xs font-medium tabular-nums text-[#1D1D1F]">
                        {new Date(dl.dueDate).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                      {dl.gmailUrl && (
                        <a
                          href={dl.gmailUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open in Gmail"
                          className="text-[#6E6E73] hover:text-[#0071E3]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Category Breakdown */}
        {Object.keys(data.categoryBreakdown).length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Category Breakdown</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {Object.entries(data.categoryBreakdown).map(([cat, count]) => (
                <Link
                  key={cat}
                  href={`/dashboard/inbox?view=${cat.toLowerCase()}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-black/8 bg-[#FBFBFD] px-3 py-1.5 text-xs hover:bg-[#F5F5F7]"
                >
                  <span className="font-medium text-[#1D1D1F]">{cat}</span>
                  <span className="tabular-nums text-[#6E6E73]">{count}</span>
                </Link>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Contextual Email Detail Panel */}
      <EmailDetailPanel
        emailOrThreadId={selectedId}
        onClose={() => setSelectedId(null)}
      />

      {/* Full Daily Briefing Modal */}
      <Dialog open={briefingModalOpen} onOpenChange={setBriefingModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {data.briefing?.greeting || "Daily Executive Briefing"}
            </DialogTitle>
            <DialogDescription>
              {data.briefing?.briefingDate} · Generated by {data.briefing?.modelId}
            </DialogDescription>
          </DialogHeader>

          {data.briefing && (
            <div className="space-y-5 text-sm">
              <p className="leading-relaxed text-[#1D1D1F]">
                {data.briefing.summary}
              </p>

              {[
                { title: "Your Top Priorities", items: data.briefing.topPriorities },
                {
                  title: "Emails Requiring Responses",
                  items: data.briefing.emailsRequiringResponse,
                },
                { title: "Important Updates", items: data.briefing.keyUpdates },
                {
                  title: "Upcoming Deadlines",
                  items: data.briefing.upcomingDeadlines,
                },
                { title: "Pending Tasks", items: data.briefing.pendingTasks },
                { title: "Safely Review Later", items: data.briefing.reviewLater },
              ].map(
                (section) =>
                  Array.isArray(section.items) &&
                  section.items.length > 0 && (
                    <div key={section.title} className="space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E73]">
                        {section.title}
                      </h3>
                      <ul className="space-y-1.5 rounded-xl border border-black/8 bg-[#FBFBFD] p-3.5 text-xs text-[#1D1D1F]">
                        {section.items.map((line, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0071E3]" />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
