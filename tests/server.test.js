"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

test("HTTP smoke tests for health, catalog and solver validation", async t => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, PORT: String(port), CLOUDFLARE_ACCOUNT_ID: "", CLOUDFLARE_API_TOKEN: "", ADMIN_TOKEN: "ci-test-token" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let logs = "";
  child.stdout.on("data", chunk => { logs += chunk.toString(); });
  child.stderr.on("data", chunk => { logs += chunk.toString(); });
  t.after(() => { if (!child.killed) child.kill("SIGTERM"); });

  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/api/health");
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.equal(ready, true, "server should start; logs: " + logs);

  const healthResponse = await fetch("http://127.0.0.1:" + port + "/api/health");
  assert.equal(healthResponse.headers.get("x-frame-options"), "DENY");
  assert.match(healthResponse.headers.get("content-security-policy") || "", /frame-ancestors/);
  const health = await healthResponse.json();
  assert.equal(health.ok, true);
  assert.equal(health.service, "reshayka");
  assert.equal(health.aiConfigured, false);
  assert.equal(health.aiProvider, "Cloudflare Workers AI");

  const catalogResponse = await fetch("http://127.0.0.1:" + port + "/api/catalog?grade=7&subject=" + encodeURIComponent("Алгебра"));
  assert.equal(catalogResponse.status, 200);
  const catalog = await catalogResponse.json();
  assert.ok(Array.isArray(catalog.books));

  const invalidGrade = await fetch("http://127.0.0.1:" + port + "/api/catalog?grade=15");
  assert.equal(invalidGrade.status, 400);

  const invalidSolve = await fetch("http://127.0.0.1:" + port + "/api/solve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task: "2+2", grade: 15, subject: "Математика" })
  });
  assert.equal(invalidSolve.status, 400);
  const invalidBody = await invalidSolve.json();
  assert.match(invalidBody.error, /класс/i);

  const denied = await fetch("http://127.0.0.1:" + port + "/api/admin/books", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grade: 7, subject: "Алгебра", title: "Тестовый учебник" })
  });
  assert.equal(denied.status, 401);

  const addedBookResponse = await fetch("http://127.0.0.1:" + port + "/api/admin/books", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer ci-test-token" },
    body: JSON.stringify({ grade: 7, subject: "Алгебра", title: "Тестовый учебник", authors: "Автор теста", publisher: "Издательство теста", year: 2025 })
  });
  assert.equal(addedBookResponse.status, 201);
  const addedBook = await addedBookResponse.json();
  assert.ok(addedBook.id > 0);

  const addedTaskResponse = await fetch("http://127.0.0.1:" + port + "/api/admin/books/" + addedBook.id + "/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer ci-test-token" },
    body: JSON.stringify({ task_number: "12", task_text: "Решите уравнение x + 4 = 9", page: 14 })
  });
  assert.equal(addedTaskResponse.status, 201);
  const addedTask = await addedTaskResponse.json();

  const pendingTasksResponse = await fetch("http://127.0.0.1:" + port + "/api/books/" + addedBook.id + "/tasks");
  const pendingTasks = await pendingTasksResponse.json();
  assert.equal(pendingTasks.tasks[0].solution_school, null);

  const reviewResponse = await fetch("http://127.0.0.1:" + port + "/api/admin/tasks/" + addedTask.id + "/review", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer ci-test-token" },
    body: JSON.stringify({ solution_school: "x = 9 - 4 = 5", solution_explained: "Вычитаем 4 из обеих частей.", verification_status: "verified" })
  });
  assert.equal(reviewResponse.status, 200);

  const tasksResponse = await fetch("http://127.0.0.1:" + port + "/api/books/" + addedBook.id + "/tasks");
  assert.equal(tasksResponse.status, 200);
  const tasksData = await tasksResponse.json();
  assert.equal(tasksData.tasks.length, 1);
  assert.equal(tasksData.tasks[0].task_number, "12");
  assert.equal(tasksData.tasks[0].verification_status, "verified");
  assert.equal(tasksData.tasks[0].solution_school, "x = 9 - 4 = 5");

  const missingKey = await fetch("http://127.0.0.1:" + port + "/api/solve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task: "2+2", grade: 5, subject: "Математика" })
  });
  assert.equal(missingKey.status, 503);
});

test("frontend selectors exist in the page markup", async () => {
  const fs = require("node:fs");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
  const ids = [...app.matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
  const missing = [...new Set(ids)].filter(id => !html.includes('id="' + id + '"'));
  assert.deepEqual(missing, [], "missing DOM ids: " + missing.join(", "));
});
