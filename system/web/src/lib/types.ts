export type User = {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  timezone: string;
  role: "user" | "admin";
  workStart: string | null;
  workEnd: string | null;
  avatarUpdatedAt: string | null;
  createdAt: string;
};

export type Task = {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  priorityScore: number;
  priorityOverridden: boolean;
  categoryId: string;
  categoryName: string;
  categoryOverridden: boolean;
  isCompleted: boolean;
  completedAt: string | null;
  tags: string[];
  recurrence: Recurrence | null;
  seriesId: string | null;
  occurrenceIndex: number;
  subtasks: Subtask[];
  aiPending: boolean;
  fieldTimes: Record<string, string>;
  createdAt: string;
  updatedAt: string;
};

export type RecurrenceUnit = "day" | "week" | "month";
export type Recurrence = { unit: RecurrenceUnit; interval: number };

export type Subtask = { id: string; title: string; isCompleted: boolean; completedAt: string | null; sortOrder: number };

export type Category = { id: string; name: string; isDefault: boolean; taskCount: number };

export type Suggestion = {
  title: string;
  description: string | null;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  tags: string[];
  categoryId: string;
  categoryName: string;
  priorityScore: number;
  source: "openai" | "rules";
};

export type AuthResponse = { user: User; accessToken: string; refreshToken: string; expiresIn: number };

export type Proposal = Pick<Suggestion, "categoryId" | "categoryName" | "importance" | "priorityScore" | "source">;

export type TaskView = "today" | "upcoming" | "overdue" | "all" | "completed";

export type DailyRecommendation = {
  id: string;
  generatedAt: string;
  source: "openai" | "rules" | "fallback";
  notice: string | null;
  budgetMinutes: number;
  plannedMinutes: number;
  overBudget: boolean;
  items: { task: Task; rationale: string | null }[];
};

export type DashboardData = {
  counts: { pending: number; completedToday: number; overdue: number; upcoming: number; total: number };
  upcoming: Task[];
  recommendation: DailyRecommendation | null;
  recommendationDue: boolean;
  weeklyReview: WeeklyReview | null;
};

export type Channels = { inApp: boolean; push: boolean; browser: boolean };

export type Preferences = {
  dailyRecommendationTime: string;
  dailyFocusMinutes: number;
  weeklyReviewDay: number;
  weeklyReviewTime: string;
  windowStart: string;
  windowEnd: string;
  maxRemindersPerTask: number;
  maxDailyReminders: number;
  channels: Channels;
};

export type CategoryOverride = {
  categoryId: string;
  windowStart: string | null;
  windowEnd: string | null;
  maxRemindersPerTask: number | null;
  channels: Channels | null;
};

export type AppNotification = {
  id: string;
  task: { id: string; title: string; dueAt: string | null; isCompleted: boolean };
  message: string;
  source: "openai" | "rules";
  deliveredAt: string;
  readAt: string | null;
  channels: Channels;
};

export type ScheduledReminder = {
  id: string;
  scheduledAt: string;
  status: "scheduled" | "snoozed";
  message: string | null;
};

export type Session = {
  id: string;
  deviceInfo: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
};

export type SkippedRecord = { record: number; title: string | null; reason: string };

export type ImportPreview = {
  total: number;
  tasks: { title: string; dueAt: string | null; category: string; isCompleted: boolean; steps: number }[];
  newCategories: string[];
  skipped: SkippedRecord[];
};

export type ReviewedTask = { id: string; title: string; at: string };

export type WeeklyReview = {
  id: string;
  generatedAt: string;
  readAt: string | null;
  periodStart: string;
  periodEnd: string;
  counts: { completed: number; deferred: number; overdue: number };
  completed: ReviewedTask[];
  deferred: ReviewedTask[];
  overdue: ReviewedTask[];
  summary: string | null;
  suggestions: string[];
  source: "openai" | "rules" | "fallback";
  notice: string | null;
};

export type StatsPeriod = "week" | "month";

export type Stats = {
  period: StatsPeriod;
  from: string;
  to: string;
  totals: { completed: number; previousCompleted: number; deferred: number; averageLeadHours: number | null };
  days: { date: string; completed: number }[];
  categories: { id: string; name: string; completed: number; total: number; rate: number }[];
  enoughHistory: boolean;
};
