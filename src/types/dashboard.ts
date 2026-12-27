export interface DashboardPriorityItem {
  threadId: string;
  emailId: string;
  gmailThreadId: string;
  gmailUrl: string;
  priority: "P0" | "P1" | "P2" | "P3" | "P4";
  priorityScore: number;
  senderName: string | null;
  senderEmail: string;
  subject: string;
  summary: string;
  whyItMatters: string;
  dueDate: string | null;
  deadlineLabel: string | null;
  isDeadlineInferred: boolean;
  isUnread: boolean;
  isGmailImportant: boolean;
  hasAttachments: boolean;
  category: string;
  suggestedAction: string;
  pendingResponseFrom: string;
  receivedAt: string;
  messageCount: number;
}

export interface DashboardTaskItem {
  id: string;
  sourceEmailId: string | null;
  sourceThreadId: string | null;
  title: string;
  description: string;
  suggestedNextAction: string | null;
  priority: "P0" | "P1" | "P2" | "P3" | "P4";
  dueDate: string | null;
  isDueDateInferred: boolean;
  deadlineConfirmed: boolean | null;
  reminderAt: string | null;
  snoozedUntil: string | null;
  status: "TODO" | "IN_PROGRESS" | "WAITING" | "COMPLETED" | "SNOOZED";
  confidence: number;
  notes: string | null;
  isUserEdited: boolean;
  isManual: boolean;
  gmailUrl: string | null;
  createdAt: string;
  updatedAt: string;
  sourceEmail?: {
    id: string;
    subject: string;
    senderName: string | null;
    senderEmail: string;
  } | null;
}

export interface DashboardDeadlineItem {
  id: string;
  title: string;
  source: "explicit" | "ai_inferred" | "user_created";
  dueDate: string;
  label: string | null;
  sender: string;
  threadId: string | null;
  emailId: string | null;
  gmailUrl: string | null;
  priority: string;
}

export interface DailyBriefingData {
  id: string;
  briefingDate: string;
  greeting: string;
  summary: string;
  topPriorities: string[];
  emailsRequiringResponse: string[];
  keyUpdates: string[];
  upcomingDeadlines: string[];
  pendingTasks: string[];
  reviewLater: string[];
  stats: {
    newDevelopmentsCount?: number;
    outstandingTasksCount?: number;
    unreadCount?: number;
    urgentCount?: number;
    updatesCount?: number;
  };
  modelId: string;
  generatedAt: string;
}

export interface SyncStateData {
  syncStatus:
    | "IDLE"
    | "DISCOVERING"
    | "FETCHING"
    | "ANALYZING"
    | "GENERATING_BRIEFING"
    | "COMPLETED"
    | "FAILED";
  discoveredCount: number;
  fetchedCount: number;
  analyzedCount: number;
  failedCount: number;
  tasksIdentifiedCount: number;
  lastSuccessfulSync: string | null;
  lastSyncStartedAt: string | null;
  errorMessage: string | null;
}
