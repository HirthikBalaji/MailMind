"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CheckCircle2,
  Clock,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquareReply,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Tag,
  Users,
  X,
  ListTodo,
  Newspaper,
  MessagesSquare,
} from "lucide-react";
import { apiFetch, setCsrfToken } from "@/lib/api-client";
import { cn, formatRelativeTime } from "@/lib/utils";
import { MailMindLogo, Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SyncStateData } from "@/types/dashboard";

interface SessionResponse {
  authenticated: boolean;
  csrfToken?: string;
  user?: {
    id: string;
    email: string;
    displayName: string | null;
    avatarUrl: string | null;
    timezone: string;
  };
  googleAccount?: {
    email: string;
    status: string;
    connectedAt: string;
  } | null;
  preferences?: {
    includeSpam?: boolean;
    browserNotifications?: boolean;
  } | null;
}

interface SyncStatusResponse {
  syncState: SyncStateData | null;
  isStale: boolean;
}

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [searchInput, setSearchInput] = React.useState("");
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);

  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: () => apiFetch<SessionResponse>("/api/auth/session"),
  });

  React.useEffect(() => {
    if (sessionQuery.data?.csrfToken) {
      setCsrfToken(sessionQuery.data.csrfToken);
    }
    if (sessionQuery.data && !sessionQuery.data.authenticated) {
      router.replace("/");
    }
  }, [sessionQuery.data, router]);

  const syncQuery = useQuery({
    queryKey: ["sync-status"],
    queryFn: () => apiFetch<SyncStatusResponse>("/api/sync"),
    refetchInterval: (query) => {
      const st = query.state.data?.syncState?.syncStatus;
      return st &&
        ["DISCOVERING", "FETCHING", "ANALYZING", "GENERATING_BRIEFING"].includes(st)
        ? 3000
        : 30000;
    },
  });

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await apiFetch("/api/sync", { method: "POST", body: JSON.stringify({}) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sync-status"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["emails"] }),
      ]);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleLogout = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.replace("/");
  };

  const handleDisconnect = async () => {
    await apiFetch("/api/auth/disconnect", { method: "POST" });
    router.replace("/");
  };

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      router.push("/dashboard/search");
      return;
    }
    router.push(`/dashboard/search?q=${encodeURIComponent(q)}`);
  };

  const user = sessionQuery.data?.user;
  const googleAccount = sessionQuery.data?.googleAccount;
  const includeSpam = sessionQuery.data?.preferences?.includeSpam ?? false;
  const currentView = searchParams.get("view") ?? "";
  const currentTaskStatus = searchParams.get("status") ?? "";

  const hour = new Date().getHours();
  const timeGreeting =
    hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const displayName = user?.displayName || user?.email?.split("@")[0] || "there";
  const formattedDate = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  const navItems = [
    {
      label: "Overview",
      href: "/dashboard",
      icon: LayoutDashboard,
      active: pathname === "/dashboard",
    },
    {
      label: "Priority Inbox",
      href: "/dashboard/inbox?view=priority",
      icon: Sparkles,
      active: pathname === "/dashboard/inbox" && currentView === "priority",
    },
    {
      label: "Action Items",
      href: "/dashboard/tasks",
      icon: ListTodo,
      active: pathname === "/dashboard/tasks" && currentTaskStatus !== "COMPLETED",
    },
    {
      label: "Unread",
      href: "/dashboard/inbox?view=unread",
      icon: Mail,
      active: pathname === "/dashboard/inbox" && currentView === "unread",
    },
    {
      label: "All Mail",
      href: "/dashboard/inbox?view=all",
      icon: Inbox,
      active:
        pathname === "/dashboard/inbox" &&
        (currentView === "all" || currentView === ""),
    },
    {
      label: "Updates",
      href: "/dashboard/inbox?view=updates",
      icon: Newspaper,
      active: pathname === "/dashboard/inbox" && currentView === "updates",
    },
    {
      label: "Promotions",
      href: "/dashboard/inbox?view=promotions",
      icon: Tag,
      active: pathname === "/dashboard/inbox" && currentView === "promotions",
    },
    {
      label: "Social",
      href: "/dashboard/inbox?view=social",
      icon: Users,
      active: pathname === "/dashboard/inbox" && currentView === "social",
    },
    {
      label: "Forums",
      href: "/dashboard/inbox?view=forums",
      icon: MessagesSquare,
      active: pathname === "/dashboard/inbox" && currentView === "forums",
    },
    ...(includeSpam
      ? [
          {
            label: "Spam / Junk",
            href: "/dashboard/inbox?view=spam",
            icon: ShieldAlert,
            active: pathname === "/dashboard/inbox" && currentView === "spam",
          },
        ]
      : []),
    {
      label: "Follow-ups",
      href: "/dashboard/inbox?view=followups",
      icon: MessageSquareReply,
      active: pathname === "/dashboard/inbox" && currentView === "followups",
    },
    {
      label: "Completed",
      href: "/dashboard/tasks?status=COMPLETED",
      icon: CheckCircle2,
      active: pathname === "/dashboard/tasks" && currentTaskStatus === "COMPLETED",
    },
    {
      label: "AI Search",
      href: "/dashboard/search",
      icon: Search,
      active: pathname === "/dashboard/search",
    },
    {
      label: "Settings",
      href: "/dashboard/settings",
      icon: Settings,
      active: pathname === "/dashboard/settings",
    },
  ];

  const syncState = syncQuery.data?.syncState ?? null;
  const isStale = syncQuery.data?.isStale ?? false;

  const sidebarBody = (isCompact: boolean) => (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center justify-between px-3 py-4">
          {!isCompact && <MailMindLogo />}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={isCompact ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden rounded-lg p-1.5 text-[#6E6E73] hover:bg-black/5 hover:text-[#1D1D1F] lg:inline-flex"
          >
            {isCompact ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav aria-label="Primary navigation" className="space-y-0.5 px-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                title={isCompact ? item.label : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  item.active
                    ? "bg-white text-[#1D1D1F] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[#525866] hover:bg-black/5 hover:text-[#1D1D1F]",
                  isCompact && "justify-center px-2"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    item.active ? "text-[#0071E3]" : "text-[#6E6E73]"
                  )}
                />
                {!isCompact && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-black/8 p-3">
        {!isCompact ? (
          <div className="space-y-2.5">
            <div className="rounded-xl bg-white p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium text-[#1D1D1F]">
                  {googleAccount?.email ?? user?.email ?? "Gmail account"}
                </span>
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    googleAccount?.status === "CONNECTED"
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                  )}
                  title={`Connection: ${googleAccount?.status ?? "UNKNOWN"}`}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-[#6E6E73]">
                <span>
                  {syncState?.lastSuccessfulSync
                    ? `Synced ${formatRelativeTime(syncState.lastSuccessfulSync)}`
                    : "Initial sync"}
                </span>
                <span className="uppercase">{syncState?.syncStatus ?? "IDLE"}</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                className="flex-1 justify-start text-xs text-[#525866]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-[#525866] hover:bg-black/5"
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-white text-[#1D1D1F]">
      {/* Desktop / Tablet Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 border-r border-black/8 bg-[#F5F5F7] md:block transition-[width] duration-200",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">
          {sidebarBody(collapsed)}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/30"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 bg-[#F5F5F7] shadow-xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-3 rounded-lg p-1.5 text-[#525866]"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarBody(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-30 border-b border-black/8 bg-white/95 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-lg p-2 text-[#525866] hover:bg-black/5 md:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div>
                <h1 className="text-base font-semibold tracking-tight text-[#1D1D1F] sm:text-lg">
                  {timeGreeting}, {displayName}
                </h1>
                <p className="text-xs text-[#6E6E73]">{formattedDate}</p>
              </div>
            </div>

            <form
              onSubmit={handleQuickSearch}
              className="order-3 w-full sm:order-2 sm:max-w-xs md:max-w-sm"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Ask MailMind about your inbox..."
                  aria-label="Ask MailMind about your inbox"
                  className="h-8.5 bg-[#F5F5F7] pl-8 text-xs border-transparent focus-visible:bg-white"
                />
              </div>
            </form>

            <div className="order-2 flex items-center gap-2 sm:order-3">
              <div className="hidden items-center gap-1.5 text-xs text-[#6E6E73] lg:flex">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {syncState?.lastSuccessfulSync
                    ? `Synced ${formatRelativeTime(syncState.lastSuccessfulSync)}`
                    : "Not yet synced"}
                </span>
                {isStale && (
                  <Badge variant="warning" className="px-2 py-0 text-[10px]">
                    May be stale
                  </Badge>
                )}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={handleManualSync}
                disabled={isSyncing}
                aria-label="Synchronize Gmail now"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", isSyncing && "animate-spin")}
                />
                <span className="hidden sm:inline">Sync</span>
              </Button>

              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label="Notification controls"
                className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-black/10 bg-white text-[#525866] hover:bg-[#F5F5F7]"
              >
                <Bell className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                aria-label="Account menu"
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-black/10 bg-[#1D1D1F] text-xs font-medium text-white"
              >
                {displayName.slice(0, 1).toUpperCase()}
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-black/10 bg-white/95 py-1.5 backdrop-blur-sm md:hidden"
      >
        {[
          { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
          { label: "Priority", href: "/dashboard/inbox?view=priority", icon: Sparkles },
          { label: "Tasks", href: "/dashboard/tasks", icon: ListTodo },
          { label: "Search", href: "/dashboard/search", icon: Search },
          { label: "Settings", href: "/dashboard/settings", icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className="flex flex-col items-center gap-0.5 py-1 text-[11px] text-[#525866]"
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Notification Dialog */}
      <Dialog open={notifOpen} onOpenChange={setNotifOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reminders & Notifications</DialogTitle>
            <DialogDescription>
              Configure how MailMind alerts you about deadlines and high-priority mail.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <p className="text-xs leading-relaxed text-[#525866]">
              Browser notifications are requested only when you explicitly enable them.
              In-app deadline and follow-up reminders appear automatically on your dashboard.
            </p>
            <div className="flex items-center justify-between rounded-xl border border-black/8 bg-[#FBFBFD] p-3">
              <div>
                <p className="font-medium text-[#1D1D1F]">Browser notifications</p>
                <p className="text-xs text-[#6E6E73]">
                  Permission:{" "}
                  {typeof Notification !== "undefined"
                    ? Notification.permission
                    : "unsupported"}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  if (typeof Notification !== "undefined") {
                    const res = await Notification.requestPermission();
                    await apiFetch("/api/settings", {
                      method: "PATCH",
                      body: JSON.stringify({
                        browserNotifications: res === "granted",
                      }),
                    });
                    queryClient.invalidateQueries({ queryKey: ["session"] });
                  }
                }}
              >
                Enable alerts
              </Button>
            </div>
            <div className="flex justify-end">
              <Link href="/dashboard/settings" onClick={() => setNotifOpen(false)}>
                <Button size="sm">Manage all preferences</Button>
              </Link>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Account Profile Dialog */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Connected Google Account</DialogTitle>
            <DialogDescription>
              Read-only Gmail connection managed by MailMind.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-black/8 bg-[#FBFBFD] p-3.5">
              <p className="font-medium text-[#1D1D1F]">{user?.displayName}</p>
              <p className="text-xs text-[#6E6E73]">
                {googleAccount?.email ?? user?.email}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Badge variant="accent">gmail.readonly</Badge>
                <Badge
                  variant={
                    googleAccount?.status === "CONNECTED" ? "success" : "warning"
                  }
                >
                  {googleAccount?.status ?? "CONNECTED"}
                </Badge>
              </div>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="outline" size="sm" onClick={handleLogout}>
                Sign out
              </Button>
              <Button variant="destructive" size="sm" onClick={handleDisconnect}>
                Disconnect Google account
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
