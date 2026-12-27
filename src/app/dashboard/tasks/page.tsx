import * as React from "react";
import { TasksManager } from "@/components/dashboard/tasks-manager";

export default function TasksPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-[#6E6E73]">Loading tasks...</div>}>
      <TasksManager />
    </React.Suspense>
  );
}
