import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Agent, request } from "node:https";
import { gunzipSync } from "node:zlib";

const { BASE_URL = "https://localhost", JWT_SECRET, SECONDS = "30", POLL_SECONDS = "8" } = process.env;
if (!JWT_SECRET) throw new Error("Set JWT_SECRET to the secret of the server under test");

const LIMITS = { interactiveMs: 200, searchMs: 1000, syncMs: 10_000 };
const LARGE_ACCOUNT_TASKS = 10_000;
const REQUEST_TIMEOUT_MS = 30_000;
const OPEN_CONNECTIONS = 256;
const WARM_UP_SECONDS = 15;
const failures = [];
let compressed = 0;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function tokenFor(userId, sessionId) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, sid: sessionId, role: "user", iat: now, exp: now + 3600 })}`;
  return `${body}.${createHmac("sha256", JWT_SECRET).update(body).digest("base64url")}`;
}

const clients = readFileSync(0, "utf8").trim().split("\n").map((line) => {
  const [userId, sessionId] = line.split(",");
  return { token: tokenFor(userId, sessionId), clientId: randomUUID(), cursor: null };
});

const agent = new Agent({ keepAlive: true, maxSockets: OPEN_CONNECTIONS, scheduling: "fifo" });

function send(client, path, body) {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      BASE_URL + path,
      {
        agent,
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${client.token}`, "content-type": "application/json", "accept-encoding": "gzip" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const raw = Buffer.concat(chunks);
          const isCompressed = response.headers["content-encoding"] === "gzip";
          compressed += isCompressed ? 1 : 0;
          resolve({ status: response.statusCode, text: (isCompressed ? gunzipSync(raw) : raw).toString() });
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end(body && JSON.stringify(body));
  });
}

async function call(client, path, body) {
  const started = performance.now();
  const { status, text } = await send(client, path, body);
  if (status < 200 || status > 299) throw new Error(`${path} answered ${status}: ${text.slice(0, 200)}`);
  return { ms: performance.now() - started, answer: JSON.parse(text) };
}

async function sync(client, changes = []) {
  const { ms, answer } = await call(client, "/api/sync", {
    clientId: client.clientId,
    sentAt: new Date().toISOString(),
    cursor: client.cursor,
    changes,
  });
  client.cursor = answer.cursor;
  return { ms, answer };
}

const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * q) - 1];

function report(name, values, limitMs) {
  const p95 = quantile(values, 0.95);
  const ok = p95 !== undefined && p95 < limitMs;
  if (!ok) failures.push(name);
  console.log(
    `${ok ? "ok  " : "FAIL"} ${name}: median ${quantile(values, 0.5)?.toFixed(0)} ms, p95 ${p95?.toFixed(0)} ms (limit ${limitMs} ms, ${values.length} requests)`,
  );
}

async function measure(name, limitMs, work) {
  const times = [];
  for (let i = 0; i < 20; i += 1) times.push((await work()).ms);
  report(name, times, limitMs);
}

async function measureLargeAccount(client) {
  for (const words of ["thesis", "submit budget sam", "exam", "chapter 12"]) {
    await measure(`search 10,000 tasks for "${words}"`, LIMITS.searchMs, () =>
      call(client, `/api/tasks?view=all&q=${encodeURIComponent(words)}`),
    );
  }
  const ids = [];
  let started = performance.now();
  let more = true;
  while (more) {
    const { answer } = await sync(client);
    ids.push(...answer.tasks.map((t) => t.id));
    more = answer.hasMore;
  }
  report(`first synchronization of ${ids.length} tasks`, [performance.now() - started], LIMITS.syncMs);
  if (!compressed) failures.push("no answer was compressed");
  if (ids.length !== LARGE_ACCOUNT_TASKS) failures.push(`${ids.length} of ${LARGE_ACCOUNT_TASKS} tasks were synchronized`);
  started = performance.now();
  for (const batch of [ids.slice(0, 50), ids.slice(50, 100)]) {
    const at = new Date().toISOString();
    const changes = batch.map((taskId) => ({ id: randomUUID(), at, type: "task.update", taskId, fields: { title: `Changed ${taskId}` } }));
    const { answer } = await sync(client, changes);
    if (answer.results.some((r) => r.status !== "applied")) failures.push("changes were not applied");
  }
  report("synchronize 100 changed tasks", [performance.now() - started], LIMITS.syncMs);
}

async function runAtRate(perSecond, seconds, work) {
  const times = [];
  const errors = [];
  const running = [];
  const started = performance.now();
  for (let sent = 0; sent < perSecond * seconds; ) {
    const due = Math.min(perSecond * seconds, ((performance.now() - started) / 1000) * perSecond);
    for (; sent < due; sent += 1) {
      running.push(work(sent).then(({ ms }) => times.push(ms), (error) => errors.push(error.message)));
    }
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  await Promise.all(running);
  if (errors.length) {
    failures.push(`${errors.length} requests failed`);
    console.log(`FAIL ${errors.length} requests failed, first: ${errors[0]}`);
  }
  return times;
}

await measureLargeAccount(clients[0]);

console.log(`     opening ${clients.length} clients`);
const opened = await runAtRate(200, clients.length / 200, (i) => sync(clients[i % clients.length]));
report("open a client", opened, LIMITS.syncMs);

const rate = Math.round(clients.length / Number(POLL_SECONDS));
async function useApp(seconds) {
  const times = { poll: [], create: [], today: [] };
  const bySecond = [];
  const started = performance.now();
  await runAtRate(rate, seconds, async (i) => {
    const client = clients[(i * 7) % clients.length];
    const kind = i % 50 === 0 ? "create" : i % 50 === 1 ? "today" : "poll";
    const second = Math.floor((performance.now() - started) / 1000);
    const done =
      kind === "create"
        ? await call(client, "/api/tasks", { title: "Load task", dueAt: new Date(Date.now() + 86_400_000).toISOString() })
        : kind === "today"
          ? await call(client, "/api/tasks?view=today")
          : await sync(client);
    times[kind].push(done.ms);
    (bySecond[second] ??= []).push(done.ms);
    return done;
  });
  return { times, slowest: bySecond.map((values) => quantile(values, 0.95).toFixed(0)).join(" ") };
}

const warmUp = await useApp(WARM_UP_SECONDS);
const { times, slowest } = await useApp(Number(SECONDS));
console.log(`     ${clients.length} open clients, ${rate} requests a second for ${SECONDS} s`);
console.log(`     p95 by second: ${slowest} (warm-up, not counted: ${warmUp.slowest})`);
report("check for changes", times.poll, LIMITS.interactiveMs);
report("create a task", times.create, LIMITS.interactiveMs);
report("open Today", times.today, LIMITS.interactiveMs);

if (failures.length) {
  console.error(`Not met: ${failures.join("; ")}`);
  process.exit(1);
}
