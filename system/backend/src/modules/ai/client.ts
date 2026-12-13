import { z } from "zod";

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

export interface AiClient {
  parse(input: ParseRequest): Promise<ParsedTask>;
  scorePriority(input: PriorityRequest): Promise<number>;
  recommend(input: RecommendRequest): Promise<Recommendation>;
  planReminders(input: ReminderPlanRequest): Promise<ReminderPlan>;
}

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
  ) {}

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
      throw new AiUnavailableError(`AI service unreachable: ${(error as Error).message}`);
    }
    if (!response.ok) {
      throw new AiUnavailableError(`AI service responded with ${response.status}`);
    }
    try {
      return (await response.json()) as T;
    } catch (error) {
      throw new AiUnavailableError(`AI service sent an unreadable response: ${(error as Error).message}`);
    }
  }
}
