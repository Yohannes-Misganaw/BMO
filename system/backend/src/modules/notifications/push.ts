export type PushMessage = { title: string; body: string; data: Record<string, string> };

export interface PushSender {
  readonly configured: boolean;
  send(tokens: string[], message: PushMessage): Promise<void>;
}

export class UnconfiguredPushSender implements PushSender {
  readonly configured = false;

  async send(): Promise<void> {}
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
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleep(baseDelayMs * 2 ** (attempt - 1));
    try {
      await sender.send(tokens, message);
      return { ok: true };
    } catch (error) {
      lastError = (error as Error).message;
    }
  }
  return { ok: false, error: lastError };
}
