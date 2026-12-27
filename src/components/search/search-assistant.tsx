"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  Loader2,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { apiFetch, ensureCsrfToken } from "@/lib/api-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, priorityBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmailDetailPanel } from "@/components/dashboard/email-detail-panel";

interface SearchCitation {
  threadId: string;
  emailId: string;
  gmailThreadId: string;
  subject: string;
  sender: string;
  receivedAt: string;
  priority: string;
}

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: SearchCitation[];
  createdAt: string;
}

const SUGGESTED_QUESTIONS = [
  "What important emails did I receive this week?",
  "Who is waiting for my response?",
  "Find emails containing deadlines",
  "What happened in the Updates category?",
  "What are my pending commitments?",
  "Did anyone ask me to submit a document?",
];

export function SearchAssistant() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const queryClient = useQueryClient();

  const [question, setQuestion] = React.useState(initialQuery);
  const [streamingText, setStreamingText] = React.useState("");
  const [isStreaming, setIsStreaming] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const autoTriggeredRef = React.useRef(false);

  const historyQuery = useQuery({
    queryKey: ["ai-search-history"],
    queryFn: () =>
      apiFetch<{ messages: ChatMessageItem[] }>(
        "/api/search?conversationId=default"
      ),
  });

  const askQuestion = React.useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || isStreaming) return;

      setErrorMsg(null);
      setIsStreaming(true);
      setStreamingText("");

      try {
        const csrf = await ensureCsrfToken();
        const res = await fetch("/api/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(csrf ? { "x-mailmind-csrf": csrf } : {}),
          },
          credentials: "same-origin",
          body: JSON.stringify({
            question: clean,
            conversationId: "default",
            stream: true,
          }),
        });

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || "Search failed");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          buffer = events.pop() ?? "";

          for (const event of events) {
            if (!event.startsWith("data: ")) continue;
            const parsed = JSON.parse(event.slice(6)) as {
              type: string;
              delta?: string;
              error?: string;
            };
            if (parsed.type === "delta" && parsed.delta) {
              setStreamingText((prev) => prev + parsed.delta);
            } else if (parsed.type === "error") {
              setErrorMsg(parsed.error || "Search error");
            }
          }
        }

        await queryClient.invalidateQueries({ queryKey: ["ai-search-history"] });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "AI search failed");
      } finally {
        setIsStreaming(false);
        setStreamingText("");
      }
    },
    [isStreaming, queryClient]
  );

  React.useEffect(() => {
    if (initialQuery && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      askQuestion(initialQuery);
    }
  }, [initialQuery, askQuestion]);

  const clearConversation = async () => {
    await apiFetch("/api/search?conversationId=default", { method: "DELETE" });
    await queryClient.invalidateQueries({ queryKey: ["ai-search-history"] });
  };

  const messages = historyQuery.data?.messages ?? [];

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-4">
        <Card>
          <CardHeader className="border-b border-black/8 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#0071E3]" />
                AI Inbox Assistant
              </CardTitle>
              <p className="text-xs text-[#6E6E73]">
                Grounded answers with citations over your indexed MailMind mailbox
              </p>
            </div>
            {messages.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clearConversation}>
                <Trash2 className="h-3.5 w-3.5" />
                Clear history
              </Button>
            )}
          </CardHeader>

          <CardContent className="space-y-4 pt-4">
            {/* Suggested Questions */}
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQuestion(q);
                    askQuestion(q);
                  }}
                  className="rounded-full border border-black/10 bg-[#FBFBFD] px-3 py-1.5 text-xs text-[#525866] transition-colors hover:border-[#0071E3]/40 hover:text-[#1D1D1F]"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Chat History */}
            <div className="min-h-[300px] space-y-4 rounded-xl border border-black/8 bg-[#FBFBFD] p-4">
              {messages.length === 0 && !isStreaming ? (
                <div className="flex h-56 flex-col items-center justify-center text-center">
                  <Sparkles className="h-7 w-7 text-[#0071E3]" />
                  <p className="mt-2 text-sm font-medium text-[#1D1D1F]">
                    Ask anything about your recent or unread emails
                  </p>
                  <p className="mt-1 max-w-md text-xs text-[#6E6E73]">
                    MailMind retrieves only relevant indexed threads first and cites every source email in its answer.
                  </p>
                </div>
              ) : (
                <>
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={
                        m.role === "user"
                          ? "ml-auto max-w-xl rounded-2xl bg-[#1D1D1F] px-4 py-2.5 text-sm text-white"
                          : "max-w-2xl space-y-3 rounded-2xl border border-black/8 bg-white px-4 py-3 text-sm text-[#1D1D1F]"
                      }
                    >
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {m.content}
                      </p>

                      {m.role === "assistant" &&
                        Array.isArray(m.citations) &&
                        m.citations.length > 0 && (
                          <div className="space-y-1.5 border-t border-black/8 pt-2.5">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
                              Source Citations
                            </span>
                            <div className="flex flex-wrap gap-2">
                              {m.citations.map((c) => (
                                <div
                                  key={c.emailId}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-[#FBFBFD] px-2.5 py-1 text-xs"
                                >
                                  <Badge
                                    variant={priorityBadgeVariant(c.priority)}
                                    className="px-1.5 py-0 text-[10px]"
                                  >
                                    {c.priority}
                                  </Badge>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedId(c.emailId)}
                                    className="max-w-[200px] truncate font-medium text-[#0071E3] hover:underline"
                                  >
                                    {c.subject}
                                  </button>
                                  <a
                                    href={`https://mail.google.com/mail/u/0/#all/${encodeURIComponent(c.gmailThreadId)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open ${c.subject} in Gmail`}
                                    className="text-[#6E6E73] hover:text-[#1D1D1F]"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  ))}

                  {isStreaming && (
                    <div className="max-w-2xl rounded-2xl border border-black/8 bg-white px-4 py-3 text-sm text-[#1D1D1F]">
                      {streamingText ? (
                        <p className="whitespace-pre-wrap leading-relaxed">
                          {streamingText}
                        </p>
                      ) : (
                        <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071E3]" />
                          Searching indexed emails and synthesizing answer...
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-red-600">{errorMsg}</p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                askQuestion(question);
                setQuestion("");
              }}
              className="flex gap-2"
            >
              <Input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question about your emails, deadlines, or pending replies..."
                disabled={isStreaming}
                className="h-10"
              />
              <Button type="submit" disabled={isStreaming || !question.trim()} className="h-10">
                <Send className="h-4 w-4" />
                Ask
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <EmailDetailPanel
        emailOrThreadId={selectedId}
        onClose={() => setSelectedId(null)}
      />
    </div>
  );
}
