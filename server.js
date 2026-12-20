"use strict";
require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SUBJECTS = ["Математика", "Алгебра", "Геометрия", "Русский язык", "Физика", "Биология"];
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "reshayka.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grade INTEGER NOT NULL CHECK (grade BETWEEN 5 AND 11),
  subject TEXT NOT NULL,
  title TEXT NOT NULL,
  authors TEXT DEFAULT '',
  publisher TEXT DEFAULT '',
  year INTEGER,
  edition TEXT DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  page INTEGER,
  task_number TEXT NOT NULL,
  task_text TEXT NOT NULL,
  solution_school TEXT,
  solution_explained TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_books_grade_subject ON books(grade, subject);
CREATE INDEX IF NOT EXISTS idx_tasks_book_number ON tasks(book_id, task_number);
CREATE TABLE IF NOT EXISTS usage_counters (
  day TEXT PRIMARY KEY,
  solve_count INTEGER NOT NULL DEFAULT 0
);
`);

app.disable("x-powered-by");
app.set("trust proxy", Number(process.env.TRUST_PROXY || 0));
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  next();
});
app.use(express.json({ limit: "42mb" }));
app.use(express.static(path.join(__dirname, "public"), { etag: true, maxAge: "1h" }));

// Простое ограничение частоты запросов на экземпляр сервера.
// Для нескольких экземпляров в production замените хранилище на Redis.
const rateBuckets = new Map();
function rateLimit({ windowMs = 60_000, max = 12 } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || "unknown";
    let bucket = rateBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({ error: "Слишком много запросов. Подожди немного и попробуй снова." });
    }
    if (rateBuckets.size > 5000) {
      for (const [ip, item] of rateBuckets) if (now >= item.resetAt) rateBuckets.delete(ip);
    }
    next();
  };
}
const solveLimiter = rateLimit({ windowMs: 60_000, max: 8 });

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "reshayka",
    aiConfigured: Boolean(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID),
    aiProvider: "Cloudflare Workers AI",
    aiModel: process.env.CLOUDFLARE_MODEL || "@cf/qwen/qwen3.8-27b",
    catalogBooks: db.prepare("SELECT COUNT(*) AS count FROM books WHERE is_demo = 0").get().count
  });
});

app.get("/api/catalog", (req, res) => {
  const grade = req.query.grade === undefined || req.query.grade === "" ? null : Number(req.query.grade);
  const subject = typeof req.query.subject === "string" ? req.query.subject.trim() : "";
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  if (grade !== null && (!Number.isInteger(grade) || grade < 5 || grade > 11)) {
    return res.status(400).json({ error: "Класс должен быть от 5 до 11." });
  }
  if (subject && !SUBJECTS.includes(subject)) return res.status(400).json({ error: "Неизвестный предмет." });
  const where = ["is_demo = 0"];
  const args = [];
  if (grade !== null) { where.push("grade = ?"); args.push(grade); }
  if (subject) { where.push("subject = ?"); args.push(subject); }
  if (q) { where.push("(title LIKE ? OR authors LIKE ? OR publisher LIKE ?)"); args.push("%" + q + "%", "%" + q + "%", "%" + q + "%"); }
  const books = db.prepare(
    "SELECT id, grade, subject, title, authors, publisher, year, edition FROM books WHERE " +
    where.join(" AND ") + " ORDER BY grade, subject, title LIMIT 100"
  ).all(...args);
  res.json({ books, total: books.length });
});

app.get("/api/search", (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
  const grade = req.query.grade === undefined || req.query.grade === "" ? null : Number(req.query.grade);
  if (q.length < 2) return res.status(400).json({ error: "Введи минимум два символа для поиска." });
  if (grade !== null && (!Number.isInteger(grade) || grade < 5 || grade > 11)) {
    return res.status(400).json({ error: "Класс должен быть от 5 до 11." });
  }
  const books = db.prepare(
    "SELECT id, grade, subject, title, authors FROM books WHERE is_demo = 0 AND (title LIKE ? OR authors LIKE ?) " +
    (grade === null ? "" : "AND grade = ? ") + "ORDER BY grade LIMIT 30"
  ).all(...(grade === null ? ["%" + q + "%", "%" + q + "%"] : ["%" + q + "%", "%" + q + "%", grade]));
  const tasks = db.prepare(
    "SELECT t.id, t.task_number, t.task_text, t.page, b.grade, b.subject, b.title AS book_title " +
    "FROM tasks t JOIN books b ON b.id = t.book_id WHERE b.is_demo = 0 AND (t.task_text LIKE ? OR t.task_number LIKE ?) " +
    (grade === null ? "" : "AND b.grade = ? ") + "ORDER BY b.grade LIMIT 50"
  ).all(...(grade === null ? ["%" + q + "%", "%" + q + "%"] : ["%" + q + "%", "%" + q + "%", grade]));
  res.json({ books, tasks });
});

const { buildGradeGuidance } = require("./grade-guidance");

app.post("/api/solve", solveLimiter, async (req, res) => {
  const body = req.body || {};
  const task = typeof body.task === "string" ? body.task.trim() : "";
  const grade = Number(body.grade);
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const mode = body.mode === "explain" ? "explain" : "school";
  const images = Array.isArray(body.images) ? body.images : (body.imageDataUrl ? [body.imageDataUrl] : []);

  if (!Number.isInteger(grade) || grade < 5 || grade > 11) return res.status(400).json({ error: "Выбери класс от 5 до 11." });
  if (!SUBJECTS.includes(subject)) return res.status(400).json({ error: "Выбери предмет из списка." });
  if (task.length > 12_000) return res.status(413).json({ error: "Текст задания слишком длинный." });
  if (images.length > 3) return res.status(400).json({ error: "Модель ИИ поддерживает не больше трёх фотографий за раз." });
  if (!task && images.length === 0) return res.status(400).json({ error: "Напиши задание или загрузи фотографию." });
  if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
    return res.status(503).json({ error: "ИИ пока не подключён. Владелец проекта должен добавить CLOUDFLARE_ACCOUNT_ID и CLOUDFLARE_API_TOKEN в переменные хостинга." });
  }

  const imagePattern = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
  const content = [];
  let totalBytes = 0;
  for (const image of images) {
    if (typeof image !== "string") return res.status(400).json({ error: "Некорректный формат фотографии." });
    const match = image.match(imagePattern);
    if (!match) return res.status(400).json({ error: "Поддерживаются только JPG, PNG и WEBP." });
    const bytes = Buffer.from(match[2], "base64").length;
    if (bytes > 6 * 1024 * 1024) return res.status(413).json({ error: "Одна фотография превышает 6 МБ." });
    totalBytes += bytes;
    if (totalBytes > 30 * 1024 * 1024) return res.status(413).json({ error: "Общий размер фотографий превышает 30 МБ." });
    content.push({ type: "image_url", image_url: { url: image } });
  }

  const configuredDailyLimit = Number(process.env.DAILY_SOLVE_LIMIT || 100);
  const dailyLimit = Number.isFinite(configuredDailyLimit) && configuredDailyLimit > 0
    ? Math.min(configuredDailyLimit, 10_000)
    : 100;
  const dayKey = new Date().toISOString().slice(0, 10);
  const reserveDailySolve = db.transaction(() => {
    db.prepare("INSERT INTO usage_counters (day, solve_count) VALUES (?, 0) ON CONFLICT(day) DO NOTHING").run(dayKey);
    const current = db.prepare("SELECT solve_count FROM usage_counters WHERE day = ?").get(dayKey).solve_count;
    if (current >= dailyLimit) return false;
    db.prepare("UPDATE usage_counters SET solve_count = solve_count + 1 WHERE day = ?").run(dayKey);
    return true;
  });
  if (!reserveDailySolve()) {
    return res.status(429).json({ error: "Дневной лимит решений на сегодня исчерпан. Попробуй завтра." });
  }

  const prompt = [
    "Ты — школьный помощник сайта «Решайка». Отвечай на русском языке.",
    "Предмет: " + subject + ". Класс: " + grade + ".",
    "УРОВЕНЬ ПРОГРАММЫ И ПРЕДМЕТА:\n" + buildGradeGuidance(grade, subject),
    "Не выдумывай данные и не скрывай неопределённость. Если фото неразборчиво, попроси более чёткое изображение. Если не хватает условия, задай уточнение.",
    "ОБЯЗАТЕЛЬНЫЙ ПОРЯДОК ОТВЕТА — НЕ МЕНЯЙ ЕГО НИ ПРИ КАКИХ ОБСТОЯТЕЛЬСТВАХ. В начале всегда выведи раздел «1. Решение на уровне [указанный класс]». Только после полного решения выведи раздел «2. Объяснение простыми словами». Никогда не начинай с приветствия, рассуждений, теории или объяснения.",
    "В разделе 1 решай именно школьным способом, который уже изучают в указанном классе. Не используй формулы, термины, сокращённые приёмы и методы старших классов, если их можно избежать. Покажи все необходимые действия так, как ученик записал бы их в тетради. Сначала решение, затем отдельный итоговый ответ.",
    "В разделе 2 объясни простыми словами, что и почему было сделано в разделе 1. Не заменяй этим разделом решение и не переноси сюда важные вычисления, которые должны быть в разделе 1.",
    "Для физики внутри раздела 1 используй «Дано», «Найти», «Решение», «Ответ». Для геометрии — «Дано», «Найти/Доказать», «Решение», «Ответ». Для остальных предметов используй подходящее школьное оформление.",
    "Оформляй ответ обычным читаемым русским текстом. Используй стандартные символы +, -, =, ×, ÷, / и обычные обозначения вроде x². Не используй LaTeX, HTML, XML, программный код, таблицы из символов, эмодзи, декоративные знаки, китайские/иероглифические символы или служебные токены. Не вставляй нечитаемые последовательности символов.",
    "Дай проверяемое решение по шагам: формула или правило, подстановка/преобразование, вычисления и итог. Не раскрывай внутренние рассуждения; показывай только необходимые учебные шаги. Проверяй арифметику и согласованность ответа с условием.",
    "Не придумывай номера параграфов, требования конкретного учебника или школьные правила, если они не указаны пользователем.",
    mode === "explain" ? "В режиме «Объяснить» сделай раздел 2 особенно подробным, но раздел 1 всё равно обязательно поставь первым и выполни на уровне выбранного класса." : "В режиме «В тетрадь» сделай оба раздела компактными; раздел 1 должен содержать все необходимые школьные действия, а раздел 2 — короткое пояснение.",
    task ? "ТЕКСТ ЗАДАНИЯ:\n" + task : "Прочитай задание с приложенных фотографий."
  ].join("\n\n");
  const messageContent = [{ type: "text", text: prompt }, ...content];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000);
  try {
    const model = process.env.CLOUDFLARE_MODEL || "@cf/qwen/qwen3.8-27b";
    const endpoint = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(process.env.CLOUDFLARE_ACCOUNT_ID) + "/ai/v1/chat/completions";
    const response = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: { "Authorization": "Bearer " + process.env.CLOUDFLARE_API_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: messageContent }],
        temperature: 0.2,
        reasoning_effort: "low",
        max_completion_tokens: 4096
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("Cloudflare Workers AI error:", response.status, data.error?.code || data.error?.message || "unknown");
      if (response.status === 429) {
        return res.status(503).json({ error: "Лимит Cloudflare Workers AI сейчас исчерпан или сервис временно недоступен. Попробуй позже." });
      }
      if (response.status === 401 || response.status === 403) {
        return res.status(503).json({ error: "Cloudflare не принял API-токен. Проверь CLOUDFLARE_API_TOKEN и права Workers AI Read." });
      }
      return res.status(502).json({ error: "Cloudflare Workers AI не смог обработать задание. Попробуй ещё раз." });
    }
    const choice = data.choices?.[0] || data.result?.choices?.[0];
    const message = choice?.message || {};
    const rawContent = message.content ?? choice?.text ?? data.result?.response ?? data.response ?? "";
    const answer = typeof rawContent === "string"
      ? rawContent.trim()
      : Array.isArray(rawContent)
        ? rawContent.map(part => typeof part === "string" ? part : (part?.text || "")).join("\\n").trim()
        : "";
    if (!answer) {
      console.error("Cloudflare returned no answer text:", JSON.stringify({
        finishReason: choice?.finish_reason || null,
        completionTokens: data.usage?.completion_tokens ?? data.result?.usage?.completion_tokens ?? null,
        promptTokens: data.usage?.prompt_tokens ?? data.result?.usage?.prompt_tokens ?? null,
        messageKeys: Object.keys(message),
        reasoningLength: typeof message.reasoning === "string" ? message.reasoning.length : (typeof message.reasoning_content === "string" ? message.reasoning_content.length : 0)
      }));
      return res.status(502).json({ error: "ИИ не успел сформировать готовое решение. Попробуй ещё раз: мы увеличили лимит ответа, чтобы он успевал завершить решение." });
    }
    return res.json({
      answer,
      verification_status: "needs_review",
      note: "Решение создано ИИ и не прошло независимую проверку учителем."
    });
  } catch (error) {
    console.error("Cloudflare Workers AI request failed:", error.name || "unknown");
    return res.status(502).json({
      error: error.name === "AbortError" ? "Cloudflare Workers AI не ответил за 120 секунд. Попробуй ещё раз." : "Не удалось связаться с сервисом ИИ."
    });
  } finally {
    clearTimeout(timeout);
  }
});


function requireAdmin(req, res, next) {
  const configured = process.env.ADMIN_TOKEN;
  const supplied = req.get("authorization") || "";
  if (!configured || supplied !== "Bearer " + configured) {
    return res.status(401).json({ error: "Недостаточно прав." });
  }
  next();
}

app.get("/api/books/:id/tasks", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Некорректный идентификатор учебника." });
  const book = db.prepare("SELECT id, grade, subject, title, authors FROM books WHERE id = ? AND is_demo = 0").get(id);
  if (!book) return res.status(404).json({ error: "Учебник не найден." });
  const tasks = db.prepare(
    "SELECT id, page, task_number, task_text, CASE WHEN verification_status = 'verified' THEN solution_school ELSE NULL END AS solution_school, CASE WHEN verification_status = 'verified' THEN solution_explained ELSE NULL END AS solution_explained, verification_status FROM tasks WHERE book_id = ? ORDER BY page, task_number LIMIT 500"
  ).all(id);
  res.json({ book, tasks });
});

// Закрытые маршруты для наполнения каталога владельцем проекта.
// Не публикуйте ADMIN_TOKEN и не передавайте его в браузер.
app.post("/api/admin/books", requireAdmin, (req, res) => {
  const body = req.body || {};
  const grade = Number(body.grade);
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 250) : "";
  const authors = typeof body.authors === "string" ? body.authors.trim().slice(0, 250) : "";
  const publisher = typeof body.publisher === "string" ? body.publisher.trim().slice(0, 150) : "";
  const year = body.year == null || body.year === "" ? null : Number(body.year);
  const edition = typeof body.edition === "string" ? body.edition.trim().slice(0, 100) : "";
  if (!Number.isInteger(grade) || grade < 5 || grade > 11 || !SUBJECTS.includes(subject) || title.length < 3) {
    return res.status(400).json({ error: "Проверь класс, предмет и название учебника." });
  }
  if (year !== null && (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1)) {
    return res.status(400).json({ error: "Некорректный год издания." });
  }
  const result = db.prepare(
    "INSERT INTO books (grade, subject, title, authors, publisher, year, edition, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 0)"
  ).run(grade, subject, title, authors, publisher, year, edition);
  res.status(201).json({ id: Number(result.lastInsertRowid), message: "Учебник добавлен в каталог." });
});

app.post("/api/admin/books/:id/tasks", requireAdmin, (req, res) => {
  const bookId = Number(req.params.id);
  const body = req.body || {};
  const taskNumber = typeof body.task_number === "string" ? body.task_number.trim().slice(0, 40) : "";
  const taskText = typeof body.task_text === "string" ? body.task_text.trim().slice(0, 6000) : "";
  const page = body.page == null || body.page === "" ? null : Number(body.page);
  const school = typeof body.solution_school === "string" ? body.solution_school.trim().slice(0, 12000) : null;
  const explained = typeof body.solution_explained === "string" ? body.solution_explained.trim().slice(0, 12000) : null;
  if (!Number.isInteger(bookId) || bookId < 1 || !db.prepare("SELECT id FROM books WHERE id = ? AND is_demo = 0").get(bookId)) {
    return res.status(404).json({ error: "Учебник не найден." });
  }
  if (!taskNumber || taskText.length < 3 || (page !== null && (!Number.isInteger(page) || page < 1 || page > 5000))) {
    return res.status(400).json({ error: "Проверь номер, условие и страницу задания." });
  }
  const result = db.prepare(
    "INSERT INTO tasks (book_id, page, task_number, task_text, solution_school, solution_explained, verification_status) VALUES (?, ?, ?, ?, ?, ?, 'pending')"
  ).run(bookId, page, taskNumber, taskText, school, explained);
  res.status(201).json({ id: Number(result.lastInsertRowid), verification_status: "pending" });
});


app.post("/api/admin/tasks/:id/review", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const body = req.body || {};
  const school = typeof body.solution_school === "string" ? body.solution_school.trim().slice(0, 12000) : "";
  const explained = typeof body.solution_explained === "string" ? body.solution_explained.trim().slice(0, 12000) : "";
  const status = body.verification_status === "verified" ? "verified" : "pending";
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Некорректный идентификатор задания." });
  if (status === "verified" && (!school || !explained)) {
    return res.status(400).json({ error: "Для подтверждения добавь школьное решение и объяснение." });
  }
  const result = db.prepare(
    "UPDATE tasks SET solution_school = ?, solution_explained = ?, verification_status = ? WHERE id = ?"
  ).run(school || null, explained || null, status, id);
  if (!result.changes) return res.status(404).json({ error: "Задание не найдено." });
  res.json({ id, verification_status: status });
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
const server = app.listen(PORT, () => console.log("Решайка запущена на порту " + PORT));
function shutdown() {
  server.close(() => {
    try { db.close(); } finally { process.exit(0); }
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
