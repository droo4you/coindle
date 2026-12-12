import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

const report = { ticker: "TEST", category: "color", message: "fictional correction", userId: "fake-player-42" };
const date = new Date().toISOString();
const events = [
  { result: "win", mode: "daily", user_id: report.userId, created_at: date, guesses: 3 },
  { result: "loss", mode: "freeplay", user_id: "fake-player-17", created_at: date, guesses: 6 },
];
const reads = [];
const inserts = [];
const db = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET") reads.push(url);
  res.setHeader("Content-Type", "application/json");
  if (url.pathname === "/rest/v1/game_events" && req.method === "GET") {
    return res.end(JSON.stringify(events));
  }
  if (url.pathname === "/rest/v1/reports" && req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    inserts.push(JSON.parse(body));
    res.statusCode = 201;
    return res.end();
  }
  res.statusCode = 404;
  res.end(JSON.stringify({ message: "No fixture for this request" }));
});
db.listen(0, "127.0.0.1");
await once(db, "listening");
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const port = portProbe.address().port;
await new Promise(resolve => portProbe.close(resolve));

const child = spawn(process.execPath, [
  "node_modules/next/dist/bin/next", process.argv.includes("--production") ? "start" : "dev",
  "--hostname", "127.0.0.1", "--port", String(port),
], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NEXT_TELEMETRY_DISABLED: "1",
    SUPABASE_URL: `http://127.0.0.1:${db.address().port}`,
    SUPABASE_SERVICE_KEY: "unused-fixture-key",
    PYTH_API_KEY: "",
    CRON_SECRET: "",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => logs += chunk);
const base = `http://127.0.0.1:${port}`;
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) break;
    try {
      await fetch(base + "/dashboard", { signal: AbortSignal.timeout(1000) });
      ready = true;
      break;
    } catch { await delay(250); }
  }
  assert.ok(ready, "Local Next.js server must start");
  const home = await fetch(base);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Coindle|COINDLE|Pyth Community Hackathon/);
  const dashboard = await fetch(base + "/dashboard");
  assert.equal(dashboard.status, 200);
  const raw = await fetch(base + "/api/reports");
  assert.equal(raw.status, 405);
  const submit = await fetch(base + "/api/reports", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report),
  });
  assert.equal(submit.status, 200);
  assert.deepEqual(await submit.json(), { ok: true });
  assert.deepEqual(inserts, [{ ticker: report.ticker, category: report.category, message: report.message, user_id: report.userId }]);
  const res = await fetch(base + "/api/analytics/stats");
  assert.equal(res.status, 200);
  const stats = await res.json();
  assert.deepEqual(Object.keys(stats).sort(), [
    "total_games", "wins", "losses", "win_rate", "daily_games", "freeplay_games",
    "unique_users", "unique_days", "avg_guesses", "today", "last7",
  ].sort());
  assert.equal(stats.total_games, 2);
  assert.equal(stats.win_rate, "50.0%");
  assert.equal(stats.unique_users, 2);
  assert.deepEqual(stats.today, { games: 2, wins: 1, users: 2 });
  assert.equal(stats.last7.length, 7);
  assert.doesNotMatch(JSON.stringify(stats), /fake-player|fictional correction/);
  assert.equal(reads.length, 1, "No additional database reads");
  assert.equal(reads[0].pathname, "/rest/v1/game_events");
  assert.equal(reads[0].searchParams.get("select"), "result,mode,user_id,created_at,guesses");
  console.log("Passed: guest pages, signed-out privacy, aggregate stats, and guest report submission (fake records only).");
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  child.kill("SIGTERM");
  db.close();
}
