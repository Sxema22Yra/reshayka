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
    env: { ...process.env, PORT: String(port), OPENAI_API_KEY: "" },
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

  const health = await (await fetch("http://127.0.0.1:" + port + "/api/health")).json();
  assert.equal(health.ok, true);
  assert.equal(health.service, "reshayka");
  assert.equal(health.aiConfigured, false);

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

  const missingKey = await fetch("http://127.0.0.1:" + port + "/api/solve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task: "2+2", grade: 5, subject: "Математика" })
  });
  assert.equal(missingKey.status, 503);
});
