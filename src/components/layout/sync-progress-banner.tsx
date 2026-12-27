"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SyncStateData } from "@/types/dashboard";

interface SyncProgressBannerProps {
  syncState: SyncStateData | null;
  onRetrySync?: () => void;
  isSyncingAction?: boolean;
}

export function SyncProgressBanner({
  syncState,
  onRetrySync,
  isSyncingAction,
}: SyncProgressBannerProps) {
  if (!syncState) return null;

  const isActive =
    syncState.syncStatus === "DISCOVERING" ||
    syncState.syncStatus === "FETCHING" ||
    syncState.syncStatus === "ANALYZING" ||
    syncState.syncStatus === "GENERATING_BRIEFING";

  if (syncState.syncStatus === "FAILED") {
    return (
      <div
        role="alert"
        className="mb-5 flex flex-col justify-between gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-sm text-red-900 sm:flex-row sm:items-center"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <div>
            <p className="font-medium">Synchronization encountered an issue</p>
            <p className="text-xs text-red-800">
              {syncState.errorMessage ||
                "Please check your Gmail connection or server configuration and retry."}
            </p>
          </div>
        </div>
        {onRetrySync && (
          <Button
            size="sm"
            variant="outline"
            onClick={onRetrySync}
            disabled={isSyncingAction}
            className="shrink-0 border-red-300 bg-white text-red-800 hover:bg-red-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry sync
          </Button>
        )}
      </div>
    );
  }

  if (!isActive) return null;

  const discovered = syncState.discoveredCount;
  const fetched = syncState.fetchedCount;
  const analyzed = syncState.analyzedCount;
  const remaining = Math.max(0, discovered - analyzed);
  const progressPct =
    discovered > 0
      ? Math.min(100, Math.round(((fetched * 0.4 + analyzed * 0.6) / discovered) * 100))
      : 10;

  const stageLabel: Record<string, string> = {
    DISCOVERING: "Discovering recent and unread emails across Gmail categories...",
    FETCHING: "Retrieving and normalizing email threads...",
    ANALYZING: "Analyzing conversations with NVIDIA Nemotron...",
    GENERATING_BRIEFING: "Preparing your personalized daily briefing...",
  };

  return (
    <section
      aria-live="polite"
      className="mb-5 rounded-xl border border-[#0071E3]/20 bg-[#F5F9FF] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-[#1D1D1F]">
          <Loader2 className="h-4 w-4 animate-spin text-[#0071E3]" />
          <span>{stageLabel[syncState.syncStatus] ?? "Synchronizing mailbox..."}</span>
        </div>
        <span className="text-xs font-medium tabular-nums text-[#0071E3]">
          {progressPct}%
        </span>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-black/8">
        <div
          className="h-full rounded-full bg-[#0071E3] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#525866] sm:grid-cols-5">
        <div>
          <span className="text-[#6E6E73]">Discovered:</span>{" "}
          <strong className="tabular-nums text-[#1D1D1F]">{discovered}</strong>
        </div>
        <div>
          <span className="text-[#6E6E73]">Fetched:</span>{" "}
          <strong className="tabular-nums text-[#1D1D1F]">{fetched}</strong>
        </div>
        <div>
          <span className="text-[#6E6E73]">Analyzed:</span>{" "}
          <strong className="tabular-nums text-[#1D1D1F]">{analyzed}</strong>
        </div>
        <div>
          <span className="text-[#6E6E73]">Tasks found:</span>{" "}
          <strong className="tabular-nums text-[#1D1D1F]">
            {syncState.tasksIdentifiedCount}
          </strong>
        </div>
        <div className="flex items-center gap-1">
          <CheckCircle2 className="h-3.5 w-3.5 text-[#0071E3]" />
          <span className="text-[#6E6E73]">Remaining:</span>{" "}
          <strong className="tabular-nums text-[#1D1D1F]">{remaining}</strong>
        </div>
      </div>
    </section>
  );
}
