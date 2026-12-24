import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AiUnavailableError, HttpAiClient } from "../src/modules/ai/client.js";
import type { ProviderUsage } from "../src/modules/ai/usage.js";

let server: Server;
let reply = "";
let status = 200;
let received: { token: string | undefined; body: unknown } | null = null;
let client: HttpAiClient;
let usageHeader: string | null = null;
let usage: ProviderUsage[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    req.on("end", () => {
      received = { token: req.headers["x-internal-token"] as string | undefined, body: raw ? JSON.parse(raw) : null };
      res.writeHead(status, { "content-type": "application/json", ...(usageHeader && { "x-openai-usage": usageHeader }) });
      res.end(reply);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  client = new HttpAiClient(`http://127.0.0.1:${port}`, "token", 2000, async (call) => {
    usage.push(call);
  });
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const recommend = () =>
  client.recommend({
    now: new Date().toISOString(),
    timezone: "UTC",
    tasks: [
      {
        id: "a",
        title: "A",
        dueAt: "2026-12-14T09:00:00.000Z",
        estimatedMinutes: 45,
        importance: 3,
        priorityScore: 50,
        category: "Work",
      },
    ],
  });

beforeEach(() => {
  status = 200;
  received = null;
  usageHeader = null;
  usage = [];
});

describe("HttpAiClient.recommend", () => {
  it("returns a well-formed recommendation", async () => {
    reply = JSON.stringify({ items: [{ id: "a", rationale: "Because." }], source: "rules" });
    expect(await recommend()).toEqual({ items: [{ id: "a", rationale: "Because." }], source: "rules" });
    expect(received?.token).toBe("token");
    expect(received?.body).toMatchObject({
      timezone: "UTC",
      tasks: [
        {
          id: "a",
          title: "A",
          due_at: "2026-12-14T09:00:00.000Z",
          estimated_minutes: 45,
          importance: 3,
          priority_score: 50,
          category: "Work",
        },
      ],
    });
  });

  it("treats an error status as the AI being unavailable", async () => {
    status = 500;
    reply = JSON.stringify({ items: [{ id: "a", rationale: "Because." }], source: "rules" });
    await expect(recommend()).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it.each([
    ["an empty object", "{}"],
    ["null", "null"],
    ["items without rationales", JSON.stringify({ items: [{ id: "a" }], source: "openai" })],
    ["a body that is not JSON", "<html>oops</html>"],
  ])("treats %s as the AI being unavailable", async (_label, body) => {
    reply = body;
    await expect(recommend()).rejects.toBeInstanceOf(AiUnavailableError);
  });
});

describe("HttpAiClient usage and health", () => {
  it("passes on the tokens OpenAI used, and ignores a missing or malformed count", async () => {
    reply = JSON.stringify({ items: [{ id: "a", rationale: "Because." }], source: "openai" });
    usageHeader = "120,8";
    await recommend();
    usageHeader = "many";
    await recommend();
    usageHeader = null;
    await recommend();
    expect(usage).toEqual([{ operation: "recommend", promptTokens: 120, completionTokens: 8 }]);
  });

  it("reports health, and null when the service answers badly", async () => {
    reply = JSON.stringify({ status: "ok", llm: true });
    expect(await client.health()).toEqual({ llm: true });
    status = 500;
    expect(await client.health()).toBeNull();
    status = 200;
    reply = "nonsense";
    expect(await client.health()).toBeNull();
  });
});
