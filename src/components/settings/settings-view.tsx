"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  RefreshCw,
  Shield,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Skeleton } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SettingsResponse {
  user: {
    id: string;
    email: string;
    displayName: string | null;
    timezone: string;
  } | null;
  preferences: {
    recentWindowDays: number;
    includeOlderUnread: boolean;
    includePromotions: boolean;
    includeUpdates: boolean;
    includeSocial: boolean;
    includeForums: boolean;
    includeSpam: boolean;
    excludeTrash: boolean;
    analysisDetailLevel: "concise" | "standard" | "detailed";
    prioritySensitivity: "conservative" | "balanced" | "proactive";
    briefingEnabled: boolean;
    briefingTime: string;
    notifyDailyBriefing: boolean;
    notifyDeadlines: boolean;
    notifyHighPriority: boolean;
    notifyFollowUps: boolean;
    browserNotifications: boolean;
  };
  googleAccount: {
    email: string;
    status: string;
    grantedScopes: string[];
    connectedAt: string;
  } | null;
  syncState: {
    lastSuccessfulSync: string | null;
    syncStatus: string;
  } | null;
  aiConfig: {
    provider: string;
    modelId: string;
    configured: boolean;
    analysisVersion: string;
  };
}

export function SettingsView() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [statusBanner, setStatusBanner] = React.useState<string | null>(null);
  const [aiHealthStatus, setAiHealthStatus] = React.useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiFetch<SettingsResponse>("/api/settings"),
  });

  const updateSettings = async (patch: Record<string, unknown>) => {
    await apiFetch("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    setStatusBanner("Preferences saved.");
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["settings"] }),
      queryClient.invalidateQueries({ queryKey: ["session"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const handleToggleBrowserNotifications = async (checked: boolean) => {
    if (checked && typeof Notification !== "undefined") {
      const perm = await Notification.requestPermission();
      await updateSettings({ browserNotifications: perm === "granted" });
      return;
    }
    await updateSettings({ browserNotifications: false });
  };

  const handleTestAiHealth = async () => {
    setAiHealthStatus("Checking NVIDIA NIM connectivity...");
    try {
      const res = await fetch("/api/ai/health", { credentials: "same-origin" });
      const data = (await res.json()) as {
        ok: boolean;
        modelId: string;
        latencyMs: number;
        error?: string;
      };
      setAiHealthStatus(
        data.ok
          ? `Connected to ${data.modelId} (${data.latencyMs}ms)`
          : `Unavailable: ${data.error || "Check NVIDIA_NIM_API_KEY"}`
      );
    } catch {
      setAiHealthStatus("Failed to reach AI health endpoint.");
    }
  };

  const handleReanalyze = async () => {
    await apiFetch("/api/sync/reanalyze", { method: "POST" });
    setStatusBanner("Queued full inbox reanalysis in background worker.");
    await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
  };

  const handleDisconnect = async () => {
    await apiFetch("/api/auth/disconnect", { method: "POST" });
    router.replace("/");
  };

  const handlePurgeEmails = async () => {
    const res = await apiFetch<{ message: string }>("/api/privacy/purge-emails", {
      method: "POST",
    });
    setStatusBanner(res.message);
    await queryClient.invalidateQueries();
  };

  const handlePurgeAi = async () => {
    const res = await apiFetch<{ message: string }>("/api/privacy/purge-ai", {
      method: "POST",
    });
    setStatusBanner(res.message);
    await queryClient.invalidateQueries();
  };

  const handleDeleteAccount = async () => {
    await apiFetch("/api/privacy/delete-account", { method: "POST" });
    router.replace("/");
  };

  if (settingsQuery.isLoading || !settingsQuery.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const { user, preferences, googleAccount, syncState, aiConfig } = settingsQuery.data;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {statusBanner && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusBanner}</span>
        </div>
      )}

      {/* Account Section */}
      <Card>
        <CardHeader className="border-b border-black/8 pb-3">
          <CardTitle>Google Account & Synchronization</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-medium text-[#1D1D1F]">
                {googleAccount?.email ?? user?.email}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73]">
                <Badge
                  variant={
                    googleAccount?.status === "CONNECTED" ? "success" : "warning"
                  }
                >
                  {googleAccount?.status ?? "CONNECTED"}
                </Badge>
                <span>
                  Last sync:{" "}
                  {syncState?.lastSuccessfulSync
                    ? formatRelativeTime(syncState.lastSuccessfulSync)
                    : "Pending"}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/api/auth/google"
                className="inline-flex h-8 items-center rounded-lg border border-black/12 px-3 text-xs font-medium hover:bg-[#F5F5F7]"
              >
                Reauthenticate
              </a>
              <Button variant="outline" size="sm" onClick={handleDisconnect}>
                Disconnect Gmail
              </Button>
            </div>
          </div>

          <div className="grid gap-3 pt-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                User Timezone (for relative deadlines & briefings)
              </label>
              <Input
                defaultValue={user?.timezone ?? "UTC"}
                onBlur={(e) => {
                  const val = e.target.value.trim();
                  if (val && val !== user?.timezone) {
                    updateSettings({ timezone: val });
                  }
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Email Ingestion Section */}
      <Card>
        <CardHeader className="border-b border-black/8 pb-3">
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#0071E3]" />
            Email Ingestion Scope
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-medium text-[#1D1D1F]">Recent email window (days)</p>
              <p className="text-xs text-[#6E6E73]">
                Default window for initial synchronization across enabled categories
              </p>
            </div>
            <select
              aria-label="Recent email window days"
              value={preferences.recentWindowDays}
              onChange={(e) =>
                updateSettings({ recentWindowDays: Number(e.target.value) })
              }
              className="h-9 rounded-lg border border-black/12 bg-white px-3 text-sm"
            >
              <option value={7}>7 days</option>
              <option value={14}>14 days</option>
              <option value={30}>30 days (recommended)</option>
              <option value={60}>60 days</option>
              <option value={90}>90 days</option>
            </select>
          </div>

          {[
            {
              key: "includeOlderUnread",
              label: "Include older unread emails",
              desc: "Always retrieve unread messages even when older than the recent window",
              val: preferences.includeOlderUnread,
            },
            {
              key: "includeUpdates",
              label: "Include Updates category",
              desc: "Receipts, account notices, travel confirmations, and service alerts",
              val: preferences.includeUpdates,
            },
            {
              key: "includePromotions",
              label: "Include Promotions category",
              desc: "Retail offers and newsletters (filtered safely from inflating priorities)",
              val: preferences.includePromotions,
            },
            {
              key: "includeSocial",
              label: "Include Social category",
              desc: "Social network alerts and notifications",
              val: preferences.includeSocial,
            },
            {
              key: "includeForums",
              label: "Include Forums category",
              desc: "Mailing lists and discussion groups",
              val: preferences.includeForums,
            },
            {
              key: "includeSpam",
              label: "Include Spam / Junk",
              desc: "Explicitly include Gmail Spam when searching for false-positive urgent mail",
              val: preferences.includeSpam,
            },
            {
              key: "excludeTrash",
              label: "Exclude Trash",
              desc: "Skip deleted messages in Gmail Trash",
              val: preferences.excludeTrash,
            },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 border-t border-black/6 pt-3"
            >
              <div>
                <p className="text-sm font-medium text-[#1D1D1F]">{item.label}</p>
                <p className="text-xs text-[#6E6E73]">{item.desc}</p>
              </div>
              <Switch
                checked={item.val}
                aria-label={item.label}
                onCheckedChange={(checked) =>
                  updateSettings({ [item.key]: checked })
                }
              />
            </div>
          ))}
        </CardContent>
      </Card>

      {/* AI Settings */}
      <Card>
        <CardHeader className="border-b border-black/8 pb-3">
          <CardTitle className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#0071E3]" />
            AI Intelligence Engine
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/8 bg-[#FBFBFD] p-3.5">
            <div>
              <p className="font-medium text-[#1D1D1F]">
                {aiConfig.provider} · <code className="text-xs">{aiConfig.modelId}</code>
              </p>
              <p className="text-xs text-[#6E6E73]">
                API key managed securely server-side via environment variables (never exposed to browser).
              </p>
              {aiHealthStatus && (
                <p className="mt-1 text-xs font-medium text-[#0071E3]">
                  {aiHealthStatus}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={aiConfig.configured ? "success" : "warning"}>
                {aiConfig.configured ? "Configured" : "API Key Unset"}
              </Badge>
              <Button variant="outline" size="sm" onClick={handleTestAiHealth}>
                Test model
              </Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Analysis detail level
              </label>
              <select
                value={preferences.analysisDetailLevel}
                onChange={(e) =>
                  updateSettings({ analysisDetailLevel: e.target.value })
                }
                className="h-9 w-full rounded-lg border border-black/12 bg-white px-3 text-sm"
              >
                <option value="concise">Concise</option>
                <option value="standard">Standard</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525866]">
                Priority sensitivity
              </label>
              <select
                value={preferences.prioritySensitivity}
                onChange={(e) =>
                  updateSettings({ prioritySensitivity: e.target.value })
                }
                className="h-9 w-full rounded-lg border border-black/12 bg-white px-3 text-sm"
              >
                <option value="conservative">Conservative</option>
                <option value="balanced">Balanced</option>
                <option value="proactive">Proactive</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/6 pt-3">
            <div>
              <p className="text-sm font-medium text-[#1D1D1F]">
                Reanalyze indexed mailbox
              </p>
              <p className="text-xs text-[#6E6E73]">
                Re-score existing emails using updated weights, detail level, and feedback
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={handleReanalyze}>
              <RefreshCw className="h-3.5 w-3.5" />
              Reanalyze emails
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Notifications */}
      <Card>
        <CardHeader className="border-b border-black/8 pb-3">
          <CardTitle>Notification Preferences</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-4 text-sm">
          {[
            {
              key: "notifyDailyBriefing",
              label: "Daily briefing digest",
              val: preferences.notifyDailyBriefing,
            },
            {
              key: "notifyDeadlines",
              label: "Deadline reminders",
              val: preferences.notifyDeadlines,
            },
            {
              key: "notifyHighPriority",
              label: "High-priority email alerts",
              val: preferences.notifyHighPriority,
            },
            {
              key: "notifyFollowUps",
              label: "Follow-up reminders",
              val: preferences.notifyFollowUps,
            },
          ].map((n) => (
            <div key={n.key} className="flex items-center justify-between py-1">
              <span className="text-sm text-[#1D1D1F]">{n.label}</span>
              <Switch
                checked={n.val}
                aria-label={n.label}
                onCheckedChange={(checked) => updateSettings({ [n.key]: checked })}
              />
            </div>
          ))}

          <div className="flex items-center justify-between border-t border-black/6 pt-3">
            <div>
              <p className="text-sm font-medium text-[#1D1D1F]">
                Browser notifications
              </p>
              <p className="text-xs text-[#6E6E73]">
                Permission is only requested when you turn this toggle on.
              </p>
            </div>
            <Switch
              checked={preferences.browserNotifications}
              aria-label="Browser notifications"
              onCheckedChange={handleToggleBrowserNotifications}
            />
          </div>
        </CardContent>
      </Card>

      {/* Privacy & Data Retention */}
      <Card className="border-red-200/70">
        <CardHeader className="border-b border-black/8 pb-3">
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#0071E3]" />
            Privacy & Data Controls
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-4 text-sm">
          <div className="rounded-xl border border-black/8 bg-[#FBFBFD] p-3.5 text-xs leading-relaxed text-[#525866]">
            <strong className="text-[#1D1D1F]">Stored data categories:</strong>{" "}
            User profile & preferences, encrypted Google OAuth tokens, indexed email
            metadata & normalized text needed for analysis, AI summaries, extracted
            tasks/deadlines, and AI chat history.{" "}
            <strong>
              Deleting data inside MailMind never deletes or alters messages in your
              Gmail account.
            </strong>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button variant="outline" size="sm" onClick={handlePurgeEmails}>
              Delete indexed email content
            </Button>
            <Button variant="outline" size="sm" onClick={handlePurgeAi}>
              Delete AI-generated summaries
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setDeleteDialogOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete account & all data
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-5 w-5" />
              Delete MailMind Account
            </DialogTitle>
            <DialogDescription>
              This permanently deletes your profile, encrypted OAuth tokens, indexed emails, AI analyses, tasks, and chat history from MailMind. Your Gmail mailbox will not be affected.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteAccount}>
              Permanently delete account
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
