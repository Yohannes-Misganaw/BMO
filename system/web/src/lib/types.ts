export type User = {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  timezone: string;
  role: "user" | "admin";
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
  createdAt: string;
  updatedAt: string;
};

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

export type TaskView = "today" | "upcoming" | "all" | "completed";
