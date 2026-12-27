import * as React from "react";
import { InboxExplorer } from "@/components/dashboard/inbox-explorer";

export default function InboxPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-[#6E6E73]">Loading inbox...</div>}>
      <InboxExplorer />
    </React.Suspense>
  );
}
