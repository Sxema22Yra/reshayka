require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "reshayka.db"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grade INTEGER NOT NULL CHECK(grade BETWEEN 5 AND 11),
  subject TEXT NOT NULL,
  title TEXT NOT NULL,
  authors TEXT DEFAULT '',
  publisher TEXT DEFAULT '',
  year INTEGER,
  edition TEXT DEFAULT '',
  is_demo INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id),
  page INTEGER,
  task_number TEXT NOT NULL,
  task_text TEXT NOT NULL,
  solution_school TEXT,
  solution_explained TEXT,
  verification_status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(book_id, page, task_number)
);
CREATE INDEX IF NOT EXISTS idx_books_grade_subject ON books(grade, subject);
CREATE INDEX IF NOT EXISTS idx_tasks_book_page ON tasks(book_id, page);
`);

const subjects = ["Физика", "Русский язык", "Математика", "Алгебра", "Геометрия", "Биология"];
const count = db.prepare("SELECT COUNT(*) AS n FROM books").get().n;
if (count === 0) {
  const insert = db.prepare(`INSERT INTO books (grade, subject, title, authors, publisher, year, edition, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)`);
  const seed = db.transaction(() => {
    for (const grade of [5, 6, 7, 8, 9, 10, 11]) {
      for (const subject of subjects) {
        insert.run(grade, subject, `Демонстрационный учебник: ${subject}, ${grade} класс`,
          "Пример записи — автор не указан", "Демонстрационные данные", 2026, "Не является реальным учебником");
      }
    }
  });
  seed();
}

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "reshayka" }));

app.get("/api/catalog", (req, res) => {
  const grade = Number(req.query.grade);
  const subject = String(req.query.subject || "");
  let sql = "SELECT id, grade, subject, title, authors, publisher, year, edition, is_demo FROM books WHERE 1=1";
  const params = [];
  if (grade >= 5 && grade <= 11) { sql += " AND grade = ?"; params.push(grade); }
  if (subjects.includes(subject)) { sql += " AND subject = ?"; params.push(subject); }
  sql += " ORDER BY grade, subject, title";
  res.json(db.prepare(sql).all(...params));
});

app.get("/api/search", (req, res) => {
  const q = String(req.query.q || "").trim();
  const grade = Number(req.query.grade);
  const subject = String(req.query.subject || "");
  if (!q) return res.json([]);
  const like = `%${q}%`;
  const rows = db.prepare(`
    SELECT t.id, t.page, t.task_number, t.task_text, t.solution_school,
           t.solution_explained, t.verification_status,
           b.grade, b.subject, b.title AS book_title, b.authors
    FROM tasks t JOIN books b ON b.id = t.book_id
    WHERE (t.task_text LIKE ? OR t.task_number LIKE ? OR b.title LIKE ? OR b.authors LIKE ?)
      AND (? = 0 OR b.grade = ?)
      AND (? = '' OR b.subject = ?)
    ORDER BY b.grade, b.subject, t.page LIMIT 50
  `).all(like, like, like, like, grade || 0, grade || 0, subject, subject);
  res.json(rows);
});

app.post("/api/solve", async (req, res) => {
  const { task, grade, subject, mode } = req.body || {};
  if (!task || String(task).trim().length < 3) {
    return res.status(400).json({ error: "Добавьте текст задания." });
  }
  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "ИИ пока не подключён. Добавьте OPENAI_API_KEY в файл .env. Демонстрационные решения доступны в каталоге."
    });
  }
  const prompt = `Ты — аккуратный школьный помощник. Реши задание для ${grade || "не указан"} класса, предмет: ${subject || "не указан"}.
Режим: ${mode === "explain" ? "понятное подробное объяснение" : "оформление для школьной тетради"}.
Требования:
- Не выдумывай недостающие условия. Если данных не хватает, задай уточняющий вопрос.
- Используй школьные обозначения, формулы и последовательность действий.
- Для задач по физике используй разделы «Дано», «Найти», «Решение», «Ответ», если уместно.
- Для геометрии используй «Дано», «Доказать»/«Найти», «Решение», «Ответ», если уместно.
- Для математики показывай преобразования по шагам.
- В конце добавь короткую самопроверку и укажи возможные допущения.
- Не утверждай, что решение проверено учителем или гарантированно безошибочно.
Задание:
${String(task).slice(0, 12000)}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        input: prompt
      })
    });
    clearTimeout(timeout);
    const data = await response.json();
    if (!response.ok) {
      return res.status(502).json({ error: data.error?.message || "Не удалось получить ответ ИИ." });
    }
    const answer = data.output_text || (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text).join("\n");
    if (!answer) return res.status(502).json({ error: "ИИ вернул пустой ответ. Попробуйте ещё раз." });
    res.json({ answer, verification_status: "needs_review", note: "Решение создано ИИ и пока не прошло независимую проверку." });
  } catch (error) {
    const message = error.name === "AbortError" ? "Превышено время ожидания ответа." : "Ошибка соединения с сервисом ИИ.";
    res.status(502).json({ error: message });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`Решайка запущена: http://localhost:${PORT}`));