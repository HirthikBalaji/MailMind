"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flag,
  Paperclip,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn, formatRelativeTime } from "@/lib/utils";
import {
  Badge,
  priorityBadgeVariant,
  priorityLabel,
} from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/input";

interface EmailDetailResponse {
  email: {
    id: string;
    threadId: string;
    gmailThreadId: string;
    gmailUrl: string;
    senderName: string | null;
    senderEmail: string;
    subject: string;
    snippet: string;
    bodyText: string;
    sanitizedHtml: string | null;
    receivedAt: string;
    category: string;
    isUnread: boolean;
    isGmailImportant: boolean;
    hasAttachments: boolean;
    attachments: Array<{
      filename: string;
      mimeType: string;
      size: number;
    }>;
    analysis: {
      id: string;
      summary: string;
      priority: string;
      priorityScore: number;
      scoreBreakdown: Record<string, number>;
      classification: string;
      requiresAction: boolean;
      requiresReply: boolean;
      keyPoints: string[];
      reasonForPriority: string;
      deadline: string | null;
      deadlineLabel: string | null;
      isDeadlineInferred: boolean;
      confidence: number;
      modelId: string;
    } | null;
  };
  thread: {
    id: string;
    gmailThreadId: string;
    gmailUrl: string;
    subject: string;
    threadSummary: string | null;
    latestStatus: string | null;
    pendingResponseFrom: string;
    decisionsMade: string[];
    unansweredQuestions: string[];
    emails: Array<{
      id: string;
      senderName: string | null;
      senderEmail: string;
      receivedAt: string;
      bodyText: string;
      snippet: string;
      isUnread: boolean;
      isSentByUser: boolean;
    }>;
    actionItems: Array<{
      id: string;
      title: string;
      description: string;
      priority: string;
      dueDate: string | null;
      isDueDateInferred: boolean;
      status: string;
    }>;
  };
}

interface EmailDetailPanelProps {
  emailOrThreadId: string | null;
  onClose: () => void;
}

export function EmailDetailPanel({
  emailOrThreadId,
  onClose,
}: EmailDetailPanelProps) {
  const queryClient = useQueryClient();
  const [showOriginal, setShowOriginal] = React.useState(false);
  const [showBreakdown, setShowBreakdown] = React.useState(false);
  const [feedbackBanner, setFeedbackBanner] = React.useState<string | null>(null);

  React.useEffect(() => {
    setShowOriginal(false);
    setFeedbackBanner(null);
  }, [emailOrThreadId]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && emailOrThreadId) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [emailOrThreadId, onClose]);

  const detailQuery = useQuery({
    queryKey: ["email-detail", emailOrThreadId],
    enabled: Boolean(emailOrThreadId),
    queryFn: () =>
      apiFetch<EmailDetailResponse>(`/api/emails/${emailOrThreadId}`),
  });

  if (!emailOrThreadId) return null;

  const submitFeedback = async (
    feedbackType:
      | "MARK_IMPORTANT"
      | "PRIORITY_INCORRECT"
      | "DISMISS_SUGGESTION"
      | "CONFIRM_DEADLINE"
      | "REJECT_DEADLINE",
    correctedPriority?: "P0" | "P1" | "P2" | "P3" | "P4"
  ) => {
    if (!detailQuery.data) return;
    await apiFetch(`/api/emails/${detailQuery.data.email.id}/feedback`, {
      method: "POST",
      body: JSON.stringify({ feedbackType, correctedPriority }),
    });
    setFeedbackBanner("Feedback saved for future priority calibration.");
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["email-detail", emailOrThreadId] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["emails"] }),
    ]);
  };

  const toggleTaskComplete = async (taskId: string, currentStatus: string) => {
    const nextStatus = currentStatus === "COMPLETED" ? "TODO" : "COMPLETED";
    await apiFetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["email-detail", emailOrThreadId] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
    ]);
  };

  return (
    <aside
      aria-label="Email intelligence details"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-black/10 bg-white shadow-2xl lg:static lg:z-auto lg:w-[460px] lg:shrink-0 lg:rounded-xl lg:border lg:border-black/8 lg:shadow-xs"
    >
      <div className="flex items-center justify-between border-b border-black/8 px-5 py-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
          <Sparkles className="h-3.5 w-3.5 text-[#0071E3]" />
          <span>Source-grounded email detail</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close email detail panel"
          className="rounded-lg p-1.5 text-[#6E6E73] hover:bg-black/5 hover:text-[#1D1D1F]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {detailQuery.isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-36 w-full" />
          </div>
        ) : detailQuery.isError || !detailQuery.data ? (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Unable to load this email thread.</span>
          </div>
        ) : (
          (() => {
            const { email, thread } = detailQuery.data;
            const analysis = email.analysis;
            const keyPoints = Array.isArray(analysis?.keyPoints)
              ? analysis.keyPoints
              : [];
            const attachments = Array.isArray(email.attachments)
              ? email.attachments
              : [];

            return (
              <div className="space-y-5">
                {/* Header Metadata */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {analysis && (
                      <Badge variant={priorityBadgeVariant(analysis.priority)}>
                        {analysis.priority} · {priorityLabel(analysis.priority)} (
                        {analysis.priorityScore})
                      </Badge>
                    )}
                    <Badge variant="default">{email.category}</Badge>
                    {email.isUnread && <Badge variant="accent">Unread</Badge>}
                    {email.isGmailImportant && (
                      <Badge variant="default">Gmail Important</Badge>
                    )}
                  </div>

                  <h2 className="text-lg font-semibold leading-snug tracking-tight text-[#1D1D1F]">
                    {email.subject}
                  </h2>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73]">
                    <span>
                      From{" "}
                      <strong className="font-medium text-[#1D1D1F]">
                        {email.senderName || email.senderEmail}
                      </strong>{" "}
                      &lt;{email.senderEmail}&gt;
                    </span>
                    <span title={new Date(email.receivedAt).toLocaleString()}>
                      {formatRelativeTime(email.receivedAt)}
                    </span>
                  </div>

                  <div className="pt-1">
                    <a
                      href={thread.gmailUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/12 bg-white px-3 text-xs font-medium text-[#1D1D1F] transition-colors hover:bg-[#F5F5F7]"
                    >
                      Open original in Gmail
                      <ExternalLink className="h-3.5 w-3.5 text-[#0071E3]" />
                    </a>
                  </div>
                </div>

                {/* Visually Distinct AI Intelligence Block */}
                {analysis && (
                  <section
                    aria-label="AI email intelligence"
                    className="space-y-3 rounded-xl border border-[#0071E3]/15 bg-[#F8FAFF] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#0071E3]">
                        MailMind Intelligence
                      </span>
                      <span className="text-[11px] text-[#6E6E73]">
                        {Math.round(analysis.confidence * 100)}% confidence
                      </span>
                    </div>

                    <p className="text-sm leading-relaxed text-[#1D1D1F]">
                      {thread.threadSummary || analysis.summary}
                    </p>

                    <div className="rounded-lg bg-white/90 px-3 py-2 text-xs text-[#525866]">
                      <strong className="text-[#1D1D1F]">Why this matters: </strong>
                      {analysis.reasonForPriority}
                    </div>

                    {keyPoints.length > 0 && (
                      <ul className="space-y-1 text-xs text-[#525866]">
                        {keyPoints.map((pt, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#0071E3]" />
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {analysis.deadline && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                        <div className="flex items-center gap-2">
                          <CalendarClock className="h-4 w-4 shrink-0 text-amber-700" />
                          <span>
                            Deadline:{" "}
                            <strong>
                              {new Date(analysis.deadline).toLocaleDateString()}
                            </strong>
                            {analysis.isDeadlineInferred
                              ? ` (AI-inferred${
                                  analysis.deadlineLabel
                                    ? ` from "${analysis.deadlineLabel}"`
                                    : ""
                                })`
                              : " (Explicit)"}
                          </span>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => submitFeedback("CONFIRM_DEADLINE")}
                            className="rounded px-2 py-0.5 text-[11px] font-medium bg-white border border-amber-300 hover:bg-amber-100"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => submitFeedback("REJECT_DEADLINE")}
                            className="rounded px-2 py-0.5 text-[11px] font-medium bg-white border border-amber-300 hover:bg-amber-100"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowBreakdown((b) => !b)}
                      className="flex items-center gap-1 text-[11px] font-medium text-[#0071E3] hover:underline"
                    >
                      {showBreakdown ? "Hide" : "Show"} priority score breakdown
                      {showBreakdown ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>

                    {showBreakdown && analysis.scoreBreakdown && (
                      <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-black/8 bg-white p-2.5 text-[11px] text-[#525866]">
                        {Object.entries(analysis.scoreBreakdown).map(([k, v]) => (
                          <div key={k} className="flex justify-between">
                            <span className="capitalize">
                              {k.replace(/([A-Z])/g, " $1").trim()}
                            </span>
                            <span className="font-medium tabular-nums text-[#1D1D1F]">
                              {v}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Feedback Actions */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-black/8 pt-2.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => submitFeedback("MARK_IMPORTANT")}
                        className="h-7 text-xs"
                      >
                        <ThumbsUp className="h-3 w-3" />
                        Important
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => submitFeedback("PRIORITY_INCORRECT", "P3")}
                        className="h-7 text-xs"
                      >
                        <ThumbsDown className="h-3 w-3" />
                        Lower priority
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => submitFeedback("DISMISS_SUGGESTION")}
                        className="h-7 text-xs"
                      >
                        <Flag className="h-3 w-3" />
                        Dismiss
                      </Button>
                    </div>
                    {feedbackBanner && (
                      <p className="text-xs font-medium text-emerald-700">
                        {feedbackBanner}
                      </p>
                    )}
                  </section>
                )}

                {/* Extracted Action Items */}
                {thread.actionItems.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E73]">
                      Extracted Tasks ({thread.actionItems.length})
                    </h3>
                    <div className="space-y-2">
                      {thread.actionItems.map((task) => (
                        <div
                          key={task.id}
                          className="flex items-start gap-2.5 rounded-xl border border-black/8 bg-white p-3"
                        >
                          <button
                            type="button"
                            onClick={() => toggleTaskComplete(task.id, task.status)}
                            aria-label={`Toggle task ${task.title}`}
                            className={cn(
                              "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                              task.status === "COMPLETED"
                                ? "border-[#0071E3] bg-[#0071E3] text-white"
                                : "border-black/25 bg-white"
                            )}
                          >
                            {task.status === "COMPLETED" && (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                "text-sm font-medium",
                                task.status === "COMPLETED"
                                  ? "text-[#86868B] line-through"
                                  : "text-[#1D1D1F]"
                              )}
                            >
                              {task.title}
                            </p>
                            {task.description && (
                              <p className="mt-0.5 text-xs text-[#6E6E73]">
                                {task.description}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Attachments (Metadata Only - Safe) */}
                {attachments.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E73]">
                      Attachments ({attachments.length})
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {attachments.map((att, idx) => (
                        <div
                          key={`${att.filename}-${idx}`}
                          className="inline-flex items-center gap-2 rounded-lg border border-black/10 bg-[#FBFBFD] px-3 py-1.5 text-xs text-[#1D1D1F]"
                        >
                          <Paperclip className="h-3.5 w-3.5 text-[#6E6E73]" />
                          <span className="max-w-[180px] truncate font-medium">
                            {att.filename}
                          </span>
                          <span className="text-[11px] text-[#6E6E73]">
                            {Math.max(1, Math.round(att.size / 1024))} KB
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Thread History */}
                {thread.emails.length > 1 && (
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E73]">
                      Conversation History ({thread.emails.length} messages)
                    </h3>
                    <div className="space-y-2">
                      {thread.emails.map((msg) => (
                        <div
                          key={msg.id}
                          className="rounded-xl border border-black/8 bg-[#FBFBFD] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#1D1D1F]">
                              {msg.isSentByUser
                                ? "You"
                                : msg.senderName || msg.senderEmail}
                            </span>
                            <span className="text-[#6E6E73]">
                              {formatRelativeTime(msg.receivedAt)}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-3 text-[#525866]">
                            {msg.snippet || msg.bodyText}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Visually Separated Expandable Original Email Content */}
                <section className="border-t border-black/8 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowOriginal((s) => !s)}
                    className="flex w-full items-center justify-between rounded-xl border border-black/10 bg-[#F5F5F7] px-4 py-2.5 text-xs font-medium text-[#1D1D1F] hover:bg-[#EBEBF0]"
                  >
                    <span>Original email content (sanitized read-only)</span>
                    {showOriginal ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>

                  {showOriginal && (
                    <div className="mt-3 rounded-xl border border-black/8 bg-white p-4">
                      {email.sanitizedHtml ? (
                        <div
                          className="prose prose-sm max-w-none break-words text-xs leading-relaxed text-[#1D1D1F]"
                          dangerouslySetInnerHTML={{ __html: email.sanitizedHtml }}
                        />
                      ) : (
                        <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[#1D1D1F]">
                          {email.bodyText || email.snippet}
                        </pre>
                      )}
                    </div>
                  )}
                </section>
              </div>
            );
          })()
        )}
      </div>
    </aside>
  );
}
