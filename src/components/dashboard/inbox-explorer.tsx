"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Inbox, Paperclip, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn, formatRelativeTime } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Badge,
  priorityBadgeVariant,
  priorityLabel,
} from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Skeleton } from "@/components/ui/input";
import { EmailDetailPanel } from "@/components/dashboard/email-detail-panel";

interface EmailListItem {
  id: string;
  threadId: string;
  gmailUrl: string;
  senderName: string | null;
  senderEmail: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  category: string;
  isUnread: boolean;
  isGmailImportant: boolean;
  hasAttachments: boolean;
  processingStatus: string;
  analysis: {
    summary: string;
    priority: string;
    priorityScore: number;
    reasonForPriority: string;
    requiresReply: boolean;
    deadline: string | null;
  } | null;
  thread: {
    id: string;
    threadSummary: string | null;
    pendingResponseFrom: string;
    messageCount: number;
  };
}

interface EmailsResponse {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  emails: EmailListItem[];
}

const VIEW_TITLES: Record<string, string> = {
  priority: "Priority Inbox",
  unread: "Unread Catch-Up",
  all: "All Indexed Mail",
  updates: "Updates Category",
  promotions: "Promotions Category",
  social: "Social Category",
  forums: "Forums Category",
  spam: "Spam / Junk",
  followups: "Follow-ups Awaiting Your Reply",
  attachments: "Emails with Attachments",
};

export function InboxExplorer() {
  const searchParams = useSearchParams();
  const view = searchParams.get("view") ?? "all";

  const [page, setPage] = React.useState(1);
  const [searchTerm, setSearchTerm] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [priorityFilter, setPriorityFilter] = React.useState("ALL");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setPage(1);
  }, [view, priorityFilter, debouncedQuery]);

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchTerm.trim()), 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const emailsQuery = useQuery({
    queryKey: ["emails", view, page, priorityFilter, debouncedQuery],
    queryFn: () => {
      const qs = new URLSearchParams({
        view,
        page: String(page),
        limit: "25",
      });
      if (priorityFilter !== "ALL") qs.set("priority", priorityFilter);
      if (debouncedQuery) qs.set("q", debouncedQuery);
      return apiFetch<EmailsResponse>(`/api/emails?${qs.toString()}`);
    },
  });

  const title = VIEW_TITLES[view] ?? "Inbox";

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-4">
        <Card>
          <CardHeader className="flex-col items-start gap-3 border-b border-black/8 pb-4 sm:flex-row sm:items-center">
            <div>
              <CardTitle>{title}</CardTitle>
              <p className="text-xs text-[#6E6E73]">
                {emailsQuery.data
                  ? `${emailsQuery.data.total} indexed message(s)`
                  : "Loading messages..."}
              </p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <div className="relative flex-1 sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter by sender or subject..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <select
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="h-8 rounded-lg border border-black/10 bg-white px-2.5 text-xs text-[#1D1D1F]"
              >
                <option value="ALL">All priorities</option>
                <option value="P0">P0 · Critical</option>
                <option value="P1">P1 · High</option>
                <option value="P2">P2 · Medium</option>
                <option value="P3">P3 · Low</option>
                <option value="P4">P4 · Info</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="divide-y divide-black/6 p-0">
            {emailsQuery.isLoading ? (
              <div className="space-y-2 p-5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Skeleton key={n} className="h-20 w-full" />
                ))}
              </div>
            ) : !emailsQuery.data || emailsQuery.data.emails.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <Inbox className="h-8 w-8 text-[#86868B]" />
                <p className="mt-3 text-sm font-medium text-[#1D1D1F]">
                  No emails match this view
                </p>
                <p className="mt-1 max-w-sm text-xs text-[#6E6E73]">
                  Try synchronizing your Gmail account or enabling this category in Settings.
                </p>
              </div>
            ) : (
              emailsQuery.data.emails.map((email) => (
                <button
                  key={email.id}
                  type="button"
                  onClick={() => setSelectedId(email.id)}
                  className={cn(
                    "flex w-full flex-col gap-1.5 px-5 py-4 text-left transition-colors hover:bg-[#FBFBFD]",
                    selectedId === email.id && "bg-[#F5F9FF]"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {email.analysis ? (
                        <Badge variant={priorityBadgeVariant(email.analysis.priority)}>
                          {email.analysis.priority} · {priorityLabel(email.analysis.priority)}
                        </Badge>
                      ) : (
                        <Badge variant="default">{email.processingStatus}</Badge>
                      )}
                      {email.isUnread && (
                        <span
                          className="h-2 w-2 rounded-full bg-[#0071E3]"
                          title="Unread"
                        />
                      )}
                      <span className="text-xs font-medium text-[#1D1D1F]">
                        {email.senderName || email.senderEmail}
                      </span>
                      <Badge variant="default" className="text-[11px]">
                        {email.category}
                      </Badge>
                      {email.hasAttachments && (
                        <Paperclip className="h-3.5 w-3.5 text-[#6E6E73]" />
                      )}
                    </div>
                    <span className="text-xs tabular-nums text-[#6E6E73]">
                      {formatRelativeTime(email.receivedAt)}
                    </span>
                  </div>

                  <p className="truncate text-sm font-semibold text-[#1D1D1F]">
                    {email.subject}
                  </p>
                  <p className="line-clamp-2 text-xs leading-relaxed text-[#525866]">
                    {email.analysis?.summary || email.snippet}
                  </p>
                </button>
              ))
            )}
          </CardContent>

          {emailsQuery.data && emailsQuery.data.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-black/8 px-5 py-3 text-xs text-[#6E6E73]">
              <span>
                Page {emailsQuery.data.page} of {emailsQuery.data.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= emailsQuery.data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <EmailDetailPanel
        emailOrThreadId={selectedId}
        onClose={() => setSelectedId(null)}
      />
    </div>
  );
}
