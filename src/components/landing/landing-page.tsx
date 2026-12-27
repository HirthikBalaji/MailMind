"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  Sparkles,
  EyeOff,
  ArrowRight,
} from "lucide-react";
import { MailMindLogo } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface LandingPageProps {
  googleOAuthConfigured: boolean;
}

const PREVIEW_TABS = [
  {
    id: "briefing",
    label: "Daily Briefing",
    heading: "Good morning. Here is what needs your attention.",
    items: [
      {
        priority: "P0",
        title: "Board deck financials sign-off",
        detail: "CFO requested final approval before 4:00 PM today.",
        tag: "Deadline today",
      },
      {
        priority: "P1",
        title: "Cloud renewal contract terms",
        detail: "Vendor waiting on your reply to lock annual discount.",
        tag: "Reply needed",
      },
      {
        priority: "P2",
        title: "Tax filing confirmation receipt",
        detail: "Detected in Gmail Updates; no further action needed.",
        tag: "Updates tab",
      },
    ],
  },
  {
    id: "tasks",
    label: "Action Checklist",
    heading: "Concrete tasks extracted from your conversations.",
    items: [
      {
        priority: "P0",
        title: "Review attached Q4 reconciliation sheet",
        detail: "Attachment: Q4-Reconciliation-Final.pdf",
        tag: "Due 4:00 PM",
      },
      {
        priority: "P1",
        title: "Confirm Wednesday architecture review slot",
        detail: "Thread with Engineering Lead (3 messages)",
        tag: "Inferred deadline",
      },
      {
        priority: "P2",
        title: "Archive completed travel itinerary",
        detail: "Flight confirmation synced from Updates",
        tag: "Low effort",
      },
    ],
  },
];

export function LandingPage({ googleOAuthConfigured }: LandingPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activePreview, setActivePreview] = React.useState(0);

  React.useEffect(() => {
    if (prefersReducedMotion) return;
    const timer = setInterval(() => {
      setActivePreview((prev) => (prev + 1) % PREVIEW_TABS.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [prefersReducedMotion]);

  const currentPreview = PREVIEW_TABS[activePreview] ?? PREVIEW_TABS[0]!;

  return (
    <div className="min-h-screen bg-white text-[#1D1D1F]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <MailMindLogo />
        <div className="flex items-center gap-3">
          <Badge variant="default" className="hidden sm:inline-flex">
            <Lock className="h-3 w-3 text-[#0071E3]" />
            Strictly read-only Gmail access
          </Badge>
          <a
            href="/api/auth/google"
            className="inline-flex h-9 items-center justify-center rounded-lg border border-black/12 bg-white px-4 text-sm font-medium text-[#1D1D1F] transition-colors hover:bg-[#F5F5F7]"
          >
            Sign in
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-20 pt-10 md:pt-16">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6 lg:col-span-6"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-black/8 bg-[#F5F5F7] px-3 py-1 text-xs font-medium text-[#525866]">
              <Sparkles className="h-3.5 w-3.5 text-[#0071E3]" />
              Powered by NVIDIA Nemotron 3 Ultra
            </div>

            <h1 className="text-4xl font-semibold tracking-tight text-[#1D1D1F] sm:text-5xl">
              Your inbox, understood.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[#525866] sm:text-lg">
              MailMind reads across Primary, Updates, Promotions, and unread
              conversations to surface your 10 highest-priority emails, extract
              actionable tasks and deadlines, and prepare a calm daily briefing.
            </p>

            <div className="flex flex-col items-start gap-3 pt-1 sm:flex-row sm:items-center">
              <a
                href="/api/auth/google"
                className="inline-flex h-12 items-center justify-center gap-3 rounded-xl bg-[#1D1D1F] px-6 text-sm font-medium text-white shadow-sm transition-colors hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3] focus-visible:ring-offset-2"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                Sign in with Google
                <ArrowRight className="h-4 w-4 opacity-75" />
              </a>
              <span className="text-xs text-[#6E6E73]">
                Uses <code className="font-mono">gmail.readonly</code> only. Never sends or deletes mail.
              </span>
            </div>

            {!googleOAuthConfigured && (
              <div
                role="status"
                className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-900"
              >
                <strong>Setup note:</strong> Set{" "}
                <code className="font-mono">GOOGLE_CLIENT_ID</code> and{" "}
                <code className="font-mono">GOOGLE_CLIENT_SECRET</code> in{" "}
                <code className="font-mono">.env</code> to enable live Google sign-in.
              </div>
            )}

            <div className="grid gap-4 border-t border-black/8 pt-6 sm:grid-cols-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
                  <ShieldCheck className="h-4 w-4 text-[#0071E3]" />
                  AES-256-GCM Tokens
                </div>
                <p className="text-xs leading-relaxed text-[#6E6E73]">
                  OAuth credentials stay encrypted server-side in HttpOnly sessions.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
                  <EyeOff className="h-4 w-4 text-[#0071E3]" />
                  Zero Model Training
                </div>
                <p className="text-xs leading-relaxed text-[#6E6E73]">
                  Private emails are never used to train models or shared across accounts.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
                  <CheckCircle2 className="h-4 w-4 text-[#0071E3]" />
                  Source Traceable
                </div>
                <p className="text-xs leading-relaxed text-[#6E6E73]">
                  Every summary and task links directly back to its source Gmail thread.
                </p>
              </div>
            </div>
          </motion.section>

          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            aria-label="MailMind Dashboard Preview"
            className="lg:col-span-6"
          >
            <div className="overflow-hidden rounded-2xl border border-black/10 bg-[#FBFBFD] shadow-[0_12px_36px_rgba(0,0,0,0.06)]">
              <div className="flex items-center justify-between border-b border-black/8 bg-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
                  <span className="ml-2 text-xs font-medium text-[#6E6E73]">
                    Interactive Product Preview
                  </span>
                </div>
                <div className="flex gap-1 rounded-lg bg-[#F5F5F7] p-0.5">
                  {PREVIEW_TABS.map((tab, idx) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActivePreview(idx)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        activePreview === idx
                          ? "bg-white text-[#1D1D1F] shadow-xs"
                          : "text-[#6E6E73] hover:text-[#1D1D1F]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4 p-5">
                <div className="rounded-xl border border-black/8 bg-white p-4">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0071E3]">
                      {currentPreview.label}
                    </span>
                    <span className="text-[11px] text-[#6E6E73]">
                      Illustrative example
                    </span>
                  </div>
                  <p className="text-sm font-medium text-[#1D1D1F]">
                    {currentPreview.heading}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {currentPreview.items.map((item) => (
                    <motion.div
                      key={item.title}
                      layout={!prefersReducedMotion}
                      className="flex items-start justify-between gap-3 rounded-xl border border-black/8 bg-white p-3.5"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              item.priority === "P0"
                                ? "bg-red-50 text-red-700"
                                : item.priority === "P1"
                                ? "bg-orange-50 text-orange-700"
                                : "bg-blue-50 text-blue-700"
                            }`}
                          >
                            {item.priority}
                          </span>
                          <span className="text-sm font-medium text-[#1D1D1F]">
                            {item.title}
                          </span>
                        </div>
                        <p className="text-xs text-[#6E6E73]">{item.detail}</p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#F5F5F7] px-2 py-1 text-[11px] font-medium text-[#525866]">
                        <Clock className="h-3 w-3" />
                        {item.tag}
                      </span>
                    </motion.div>
                  ))}
                </div>
              </div>
            </div>
          </motion.section>
        </div>
      </main>
    </div>
  );
}
