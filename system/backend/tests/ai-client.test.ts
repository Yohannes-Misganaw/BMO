import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AiUnavailableError, HttpAiClient } from "../src/modules/ai/client.js";

let server: Server;
let reply = "";
let client: HttpAiClient;

beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(reply);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  client = new HttpAiClient(`http://127.0.0.1:${port}`, "token", 2000);
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const recommend = () =>
  client.recommend({
    now: new Date().toISOString(),
    timezone: "UTC",
    tasks: [{ id: "a", title: "A", dueAt: null, estimatedMinutes: null, importance: 3, priorityScore: 50, category: "Work" }],
  });

describe("HttpAiClient.recommend", () => {
  it("returns a well-formed recommendation", async () => {
    reply = JSON.stringify({ items: [{ id: "a", rationale: "Because." }], source: "rules" });
    expect(await recommend()).toEqual({ items: [{ id: "a", rationale: "Because." }], source: "rules" });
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
