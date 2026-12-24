import type { Db } from "../../db/pool.js";

export type ProviderUsage = { operation: string; promptTokens: number; completionTokens: number };

export function readProviderUsage(path: string, headers: Headers): ProviderUsage | null {
  const match = /^(\d{1,9}),(\d{1,9})$/.exec(headers.get("x-openai-usage") ?? "");
  if (!match) return null;
  return {
    operation: path.replace(/^\/v1\//, "").slice(0, 32),
    promptTokens: Number(match[1]),
    completionTokens: Number(match[2]),
  };
}

export async function recordProviderCall(db: Db, usage: ProviderUsage): Promise<void> {
  await db.query("INSERT INTO ai_provider_calls (operation, prompt_tokens, completion_tokens) VALUES ($1, $2, $3)", [
    usage.operation,
    usage.promptTokens,
    usage.completionTokens,
  ]);
}
