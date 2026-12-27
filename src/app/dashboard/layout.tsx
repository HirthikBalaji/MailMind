import * as React from "react";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/");
  }

  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white text-sm text-[#6E6E73]">
          Loading MailMind...
        </div>
      }
    >
      <AppShell>{children}</AppShell>
    </React.Suspense>
  );
}
