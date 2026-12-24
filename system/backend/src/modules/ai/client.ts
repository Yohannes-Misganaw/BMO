import { z } from "zod";
import { reportError } from "../../lib/report-error.js";
import { type ProviderUsage, readProviderUsage } from "./usage.js";

export type ParseRequest = { text: string; now: string; timezone: string; categories: string[] };

export type ParsedTask = {
  title: string;
  description: string | null;
  dueAt: string | null;
  estimatedMinutes: number | null;
  category: string;
  importance: number;
  tags: string[];
  source: "openai" | "rules";
};

export type PriorityRequest = {
  importance: number;
  dueAt: string | null;
  estimatedMinutes: number | null;
  category: string;
  now: string;
  categoryCompletionRate: number | null;
};

export type RecommendCandidate = {
  id: string;
  title: string;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  priorityScore: number;
  category: string;
};

export type RecommendRequest = { now: string; timezone: string; tasks: RecommendCandidate[] };

const recommendationSchema = z.object({
  items: z.array(z.object({ id: z.string(), rationale: z.string() })),
  source: z.enum(["openai", "rules"]),
});

export type Recommendation = z.infer<typeof recommendationSchema>;

export type ReminderPlanRequest = {
  now: string;
  timezone: string;
  task: {
    title: string;
    dueAt: string;
    estimatedMinutes: number | null;
    importance: number;
    priorityScore: number;
    category: string;
  };
  windowStart: string;
  windowEnd: string;
  maxReminders: number;
};

const reminderPlanSchema = z.object({
  reminders: z.array(z.object({ at: z.string().datetime({ offset: true }), guidance: z.string().min(1).nullable() })),
  source: z.enum(["openai", "rules"]),
});

export type ReminderPlan = z.infer<typeof reminderPlanSchema>;

export type EvaluateRequest = {
  title: string;
  description: string | null;
  dueAt: string | null;
  now: string;
  timezone: string;
  categories: string[];
};

const evaluationSchema = z.object({
  category: z.string(),
  importance: z.number().int().min(1).max(5),
  source: z.enum(["openai", "rules"]),
});

export type Evaluation = z.infer<typeof evaluationSchema>;

export type PriorityBatchRequest = {
  now: string;
  items: {
    id: string;
    importance: number;
    dueAt: string | null;
    estimatedMinutes: number | null;
    categoryCompletionRate: number | null;
  }[];
};

const priorityBatchSchema = z.object({ scores: z.array(z.object({ id: z.string(), score: z.number() })) });

export type ReviewTask = { title: string; dueAt: string; estimatedMinutes: number | null; importance: number };

export type WeeklyReviewRequest = {
  now: string;
  timezone: string;
  counts: { completed: number; deferred: number; overdue: number };
  completed: string[];
  deferred: string[];
  overdue: ReviewTask[];
  upcoming: ReviewTask[];
};

const weeklyAdviceSchema = z.object({
  summary: z.string().min(1),
  suggestions: z.array(z.string().min(1)).min(1),
  source: z.enum(["openai", "rules"]),
});

export type WeeklyAdvice = z.infer<typeof weeklyAdviceSchema>;

export interface AiClient {
  parse(input: ParseRequest): Promise<ParsedTask>;
  scorePriority(input: PriorityRequest): Promise<number>;
  recommend(input: RecommendRequest): Promise<Recommendation>;
  planReminders(input: ReminderPlanRequest): Promise<ReminderPlan>;
  evaluate(input: EvaluateRequest): Promise<Evaluation>;
  scorePriorities(input: PriorityBatchRequest): Promise<Map<string, number>>;
  weeklyReview(input: WeeklyReviewRequest): Promise<WeeklyAdvice>;
  health(): Promise<{ llm: boolean } | null>;
}

const HEALTH_TIMEOUT_MS = 2000;
const healthSchema = z.object({ llm: z.boolean() });

export class AiUnavailableError extends Error {}

type WireParsed = {
  title: string;
  description: string | null;
  due_at: string | null;
  estimated_minutes: number | null;
  category: string;
  importance: number;
  tags: string[];
  source: "openai" | "rules";
};

export class HttpAiClient implements AiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutMs: number,
    private readonly onProviderCall: (usage: ProviderUsage) => Promise<void> = async () => {},
  ) {}

  async health(): Promise<{ llm: boolean } | null> {
    try {
      const response = await fetch(new URL("/health", this.baseUrl), { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
      const parsed = healthSchema.safeParse(await response.json());
      return response.ok && parsed.success ? { llm: parsed.data.llm } : null;
    } catch {
      return null;
    }
  }

  async parse(input: ParseRequest): Promise<ParsedTask> {
    const body = await this.post<WireParsed>("/v1/parse", input);
    return {
      title: body.title,
      description: body.description,
      dueAt: body.due_at,
      estimatedMinutes: body.estimated_minutes,
      category: body.category,
      importance: body.importance,
      tags: body.tags,
      source: body.source,
    };
  }

  async scorePriority(input: PriorityRequest): Promise<number> {
    const body = await this.post<{ score: number }>("/v1/priority", {
      importance: input.importance,
      due_at: input.dueAt,
      estimated_minutes: input.estimatedMinutes,
      category: input.category,
      now: input.now,
      category_completion_rate: input.categoryCompletionRate,
    });
    return body.score;
  }

  async recommend(input: RecommendRequest): Promise<Recommendation> {
    const body = await this.post<unknown>("/v1/recommend", {
      now: input.now,
      timezone: input.timezone,
      tasks: input.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        due_at: t.dueAt,
        estimated_minutes: t.estimatedMinutes,
        importance: t.importance,
        priority_score: t.priorityScore,
        category: t.category,
      })),
    });
    const parsed = recommendationSchema.safeParse(body);
    if (!parsed.success) throw new AiUnavailableError("AI service sent a malformed recommendation");
    return parsed.data;
  }

  async planReminders(input: ReminderPlanRequest): Promise<ReminderPlan> {
    const body = await this.post<unknown>("/v1/reminders", {
      now: input.now,
      timezone: input.timezone,
      task: {
        title: input.task.title,
        due_at: input.task.dueAt,
        estimated_minutes: input.task.estimatedMinutes,
        importance: input.task.importance,
        priority_score: input.task.priorityScore,
        category: input.task.category,
      },
      window_start: input.windowStart,
      window_end: input.windowEnd,
      max_reminders: input.maxReminders,
    });
    const parsed = reminderPlanSchema.safeParse(body);
    if (!parsed.success) throw new AiUnavailableError("AI service sent a malformed reminder plan");
    return parsed.data;
  }

  async evaluate(input: EvaluateRequest): Promise<Evaluation> {
    const body = await this.post<unknown>("/v1/evaluate", {
      title: input.title,
      description: input.description,
      due_at: input.dueAt,
      now: input.now,
      timezone: input.timezone,
      categories: input.categories,
    });
    const parsed = evaluationSchema.safeParse(body);
    if (!parsed.success || !input.categories.includes(parsed.data.category)) {
      throw new AiUnavailableError("AI service sent a malformed evaluation");
    }
    return parsed.data;
  }

  async scorePriorities(input: PriorityBatchRequest): Promise<Map<string, number>> {
    const body = await this.post<unknown>("/v1/priority/batch", {
      now: input.now,
      items: input.items.map((item) => ({
        id: item.id,
        importance: item.importance,
        due_at: item.dueAt,
        estimated_minutes: item.estimatedMinutes,
        category_completion_rate: item.categoryCompletionRate,
      })),
    });
    const parsed = priorityBatchSchema.safeParse(body);
    const scores = new Map(parsed.data?.scores.map((s) => [s.id, s.score]));
    if (input.items.some((item) => !scores.has(item.id))) {
      throw new AiUnavailableError("AI service did not score every task");
    }
    return scores;
  }

  async weeklyReview(input: WeeklyReviewRequest): Promise<WeeklyAdvice> {
    const toWire = (task: ReviewTask) => ({
      title: task.title,
      due_at: task.dueAt,
      estimated_minutes: task.estimatedMinutes,
      importance: task.importance,
    });
    const body = await this.post<unknown>("/v1/weekly-review", {
      now: input.now,
      timezone: input.timezone,
      completed_count: input.counts.completed,
      deferred_count: input.counts.deferred,
      overdue_count: input.counts.overdue,
      completed: input.completed,
      deferred: input.deferred,
      overdue: input.overdue.map(toWire),
      upcoming: input.upcoming.map(toWire),
    });
    const parsed = weeklyAdviceSchema.safeParse(body);
    if (!parsed.success) throw new AiUnavailableError("AI service sent a malformed weekly review");
    return parsed.data;
  }

  private async post<T>(path: string, payload: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(new URL(path, this.baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.token },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw this.unavailable(path, `AI service unreachable: ${(error as Error).message}`);
    }
    const usage = readProviderUsage(path, response.headers);
    if (usage) {
      await this.onProviderCall(usage).catch((error: unknown) => reportError("Recording AI usage failed", error));
    }
    if (!response.ok) {
      throw this.unavailable(path, `AI service responded with ${response.status}`);
    }
    try {
      return (await response.json()) as T;
    } catch (error) {
      throw this.unavailable(path, `AI service sent an unreadable response: ${(error as Error).message}`);
    }
  }

  private unavailable(path: string, message: string): AiUnavailableError {
    const error = new AiUnavailableError(message);
    reportError(`AI service ${path}`, error);
    return error;
  }
}
