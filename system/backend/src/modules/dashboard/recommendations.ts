import type { Db } from "../../db/pool.js";
import { type AiClient, AiUnavailableError, type Recommendation } from "../ai/client.js";
import type { AiQuota } from "../ai/quota.js";
import type { TaskDto, TaskService } from "../tasks/service.js";
import { loadPreferences } from "./preferences.js";

export const MAX_FOCUS_TASKS = 5;
export const UNKNOWN_TASK_MINUTES = 30;
const CANDIDATE_LIMIT = 500;

type Source = "openai" | "rules" | "fallback";

type StoredContent = {
  items: { taskId: string; rationale: string | null }[];
  source: Source;
  notice: string | null;
  budgetMinutes: number;
  plannedMinutes: number;
};

export type DailyRecommendation = {
  id: string;
  generatedAt: string;
  source: Source;
  notice: string | null;
  budgetMinutes: number;
  plannedMinutes: number;
  overBudget: boolean;
  items: { task: TaskDto; rationale: string | null }[];
};

type Candidate = {
  task_id: string;
  title: string;
  due_at: Date;
  estimated_minutes: number | null;
  importance: number;
  priority_score: string;
  category_name: string;
};

export const NOTICES = {
  empty: "Nothing is due in the next seven days. Add a task or enjoy the breathing room.",
  unavailable: "AI rationales are temporarily unavailable, so today's focus is ranked by priority and due date.",
  quota: "You've used today's AI quota, so today's focus is ranked by priority and due date.",
} as const;

export function pickWithinBudget<T extends { estimated_minutes: number | null }>(ranked: T[], budget: number) {
  const picked: T[] = [];
  let minutes = 0;
  for (const task of ranked) {
    if (picked.length >= MAX_FOCUS_TASKS) break;
    const cost = task.estimated_minutes ?? UNKNOWN_TASK_MINUTES;
    if (!picked.length || minutes + cost <= budget) {
      picked.push(task);
      minutes += cost;
    }
  }
  return { picked, minutes };
}

export class RecommendationService {
  constructor(
    private readonly db: Db,
    private readonly ai: AiClient,
    private readonly quota: AiQuota,
    private readonly tasks: TaskService,
  ) {}

  async generate(userId: string, timezone: string): Promise<DailyRecommendation> {
    const prefs = await loadPreferences(this.db, userId);
    const candidates = await this.db.query<Candidate>(
      `SELECT t.task_id, t.title, t.due_at, t.estimated_minutes, t.importance, t.priority_score,
              c.name AS category_name
       FROM tasks t JOIN categories c ON c.category_id = t.category_id
       WHERE t.user_id = $1 AND NOT t.is_completed AND t.due_at < now() + interval '7 days'
       ORDER BY t.priority_score DESC, t.due_at ASC, t.task_id
       LIMIT ${CANDIDATE_LIMIT}`,
      [userId],
    );
    const { picked, minutes } = pickWithinBudget(candidates.rows, prefs.dailyFocusMinutes);

    let content: StoredContent;
    if (!picked.length) {
      content = { items: [], source: "rules", notice: NOTICES.empty, budgetMinutes: prefs.dailyFocusMinutes, plannedMinutes: 0 };
    } else {
      const { order, source, notice } = await this.rationales(userId, timezone, picked);
      content = { items: order, source, notice, budgetMinutes: prefs.dailyFocusMinutes, plannedMinutes: minutes };
    }

    const inserted = await this.db.query<{ recommendation_id: string; generated_at: Date }>(
      `INSERT INTO recommendations (user_id, type, content) VALUES ($1, 'daily', $2)
       RETURNING recommendation_id, generated_at`,
      [userId, JSON.stringify(content)],
    );
    const row = inserted.rows[0]!;
    return this.hydrate(userId, row.recommendation_id, row.generated_at, content);
  }

  async latest(userId: string): Promise<DailyRecommendation | null> {
    const result = await this.db.query<{ recommendation_id: string; generated_at: Date; content: StoredContent }>(
      `SELECT recommendation_id, generated_at, content FROM recommendations
       WHERE user_id = $1 AND type = 'daily' ORDER BY generated_at DESC LIMIT 1`,
      [userId],
    );
    const row = result.rows[0];
    return row ? this.hydrate(userId, row.recommendation_id, row.generated_at, row.content) : null;
  }

  async isDue(userId: string, timezone: string, latest: DailyRecommendation | null): Promise<boolean> {
    if (!latest) return true;
    const prefs = await loadPreferences(this.db, userId);
    const result = await this.db.query<{ due: boolean }>(
      `WITH local AS (SELECT now() AT TIME ZONE $1 AS now_local)
       SELECT $3::timestamptz < (CASE WHEN now_local::time >= $2::time
                                      THEN now_local::date + $2::time
                                      ELSE now_local::date - 1 + $2::time END) AT TIME ZONE $1
              OR ($4 AND EXISTS (SELECT 1 FROM tasks
                                 WHERE user_id = $5 AND NOT is_completed AND due_at < now() + interval '7 days')) AS due
       FROM local`,
      [timezone, prefs.dailyRecommendationTime, latest.generatedAt, latest.notice === NOTICES.empty, userId],
    );
    return result.rows[0]!.due;
  }

  private async rationales(
    userId: string,
    timezone: string,
    picked: Candidate[],
  ): Promise<{ order: StoredContent["items"]; source: Source; notice: string | null }> {
    const fallback = (notice: string) => ({
      order: picked.map((t) => ({ taskId: t.task_id, rationale: null })),
      source: "fallback" as const,
      notice,
    });

    const logId = await this.quota.consume(userId, timezone, "recommend");
    if (!logId) return fallback(NOTICES.quota);

    let result: Recommendation;
    try {
      result = await this.ai.recommend({
        now: new Date().toISOString(),
        timezone,
        tasks: picked.map((t) => ({
          id: t.task_id,
          title: t.title,
          dueAt: t.due_at.toISOString(),
          estimatedMinutes: t.estimated_minutes,
          importance: t.importance,
          priorityScore: Number(t.priority_score),
          category: t.category_name,
        })),
      });
    } catch (error) {
      if (!(error instanceof AiUnavailableError)) throw error;
      await this.quota.refund(logId);
      return fallback(NOTICES.unavailable);
    }

    const ids = new Set(picked.map((t) => t.task_id));
    const valid =
      result.items.length === ids.size && new Set(result.items.map((i) => i.id)).size === ids.size &&
      result.items.every((i) => ids.has(i.id));
    if (!valid) {
      await this.quota.refund(logId);
      return fallback(NOTICES.unavailable);
    }
    return {
      order: result.items.map((i) => ({ taskId: i.id, rationale: i.rationale })),
      source: result.source,
      notice: null,
    };
  }

  private async hydrate(
    userId: string,
    id: string,
    generatedAt: Date,
    content: StoredContent,
  ): Promise<DailyRecommendation> {
    const tasks = await this.tasks.getMany(
      userId,
      content.items.map((i) => i.taskId),
    );
    return {
      id,
      generatedAt: generatedAt.toISOString(),
      source: content.source,
      notice: content.notice,
      budgetMinutes: content.budgetMinutes,
      plannedMinutes: content.plannedMinutes,
      overBudget: content.plannedMinutes > content.budgetMinutes,
      items: content.items.flatMap((i) => {
        const task = tasks.get(i.taskId);
        return task ? [{ task, rationale: i.rationale }] : [];
      }),
    };
  }
}
