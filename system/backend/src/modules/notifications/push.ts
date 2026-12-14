export type PushMessage = { title: string; body: string; data: Record<string, string> };

export interface PushSender {
  readonly configured: boolean;
  send(tokens: string[], message: PushMessage): Promise<{ failedTokens: string[] }>;
}

export class UnconfiguredPushSender implements PushSender {
  readonly configured = false;

  async send(): Promise<{ failedTokens: string[] }> {
    return { failedTokens: [] };
  }
}

export type RetryOptions = { attempts: number; baseDelayMs: number };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendWithRetry(
  sender: PushSender,
  tokens: string[],
  message: PushMessage,
  { attempts, baseDelayMs }: RetryOptions,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let lastError = "unknown error";
  let remaining = tokens;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleep(baseDelayMs * 2 ** (attempt - 1));
    try {
      const { failedTokens } = await sender.send(remaining, message);
      if (!failedTokens.length) return { ok: true };
      remaining = remaining.filter((token) => failedTokens.includes(token));
      lastError = `delivery failed for ${failedTokens.length} device(s)`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  return { ok: false, error: lastError };
}
