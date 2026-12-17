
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
  grade INTEGER NOT NULL,
  subject TEXT NOT NULL,
  title TEXT NOT NULL,
  authors TEXT DEFAULT '',
  publisher TEXT DEFAULT '',
  year INTEGER,
  edition TEXT DEFAULT '',
  is_demo INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id),
  page INTEGER,
  task_number TEXT NOT NULL,
  task_text TEXT NOT NULL,
  solution_school TEXT,
  solution_explained TEXT,
  verification_status TEXT DEFAULT 'pending'
);
`);

app.use(express.json({ limit: "12mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "reshayka" });
});

app.post("/api/solve", async (req, res) => {
  const { task, grade, subject, mode, imageDataUrl } = req.body || {};

  const classNumber = Number(grade);
  const validGrade = Number.isInteger(classNumber) && classNumber >= 5 && classNumber <= 11;

  if (!validGrade) {
    return res.status(400).json({ error: "Выберите класс от 5 до 11." });
  }

  if (typeof subject !== "string" || !subject.trim()) {
    return res.status(400).json({ error: "Выберите предмет." });
  }

  const hasTask = typeof task === "string" && task.trim().length >= 3;
  const hasImage = typeof imageDataUrl === "string" && imageDataUrl.length > 0;

  if (!hasTask && !hasImage) {
    return res.status(400).json({ error: "Напишите задание или загрузите фотографию." });
  }

  if (hasImage) {
    const validImage = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(imageDataUrl);

    if (!validImage) {
      return res.status(400).json({ error: "Поддерживаются фотографии JPG, PNG и WEBP." });
    }

    if (imageDataUrl.length > 9 * 1024 * 1024) {
      return res.status(413).json({ error: "Фотография слишком большая. Выберите фото поменьше." });
    }
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "ИИ пока не подключён. Добавьте OPENAI_API_KEY в Variables на Railway."
    });
  }

  const prompt = `Ты — школьный помощник сайта «Решайка».

Предмет: ${subject}.
Класс ученика: ${classNumber}.

Решай задание на уровне именно этого класса.
Не используй способы решения, формулы и темы из старших классов, если их ещё не изучают в указанном классе.

Режим ответа: ${
    mode === "explain"
      ? "подробно и простыми словами объясни каждый шаг"
      : "оформи решение так, как ученик должен записать его в школьную тетрадь"
  }.

Если приложена фотография:
1. Внимательно прочитай условие на изображении.
2. Определи, что именно требуется найти или сделать.
3. Если текст неразборчив или условие обрезано, попроси прислать более чёткое фото.
4. Не придумывай отсутствующие числа и условия.

Правила:
- Показывай решение последовательно, по шагам.
- Используй школьные обозначения и математические знаки.
- Для физики, когда уместно, используй «Дано», «Найти», «Решение», «Ответ».
- Для геометрии используй «Дано», «Доказать» или «Найти», «Решение», «Ответ».
- Для остальных предметов используй подходящее школьное оформление.
- В конце дай ответ и короткую проверку, если она возможна.
- Не утверждай, что решение проверено учителем.
- Если в задании есть несколько пунктов, реши их по порядку.

${hasTask ? `Текст задания:\n${task.trim().slice(0, 12000)}` : "Задание нужно прочитать с приложенной фотографии."}`;

  const content = [{ type: "input_text", text: prompt }];

  if (hasImage) {
    content.push({
      type: "input_image",
      image_url: imageDataUrl
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        input: [{ role: "user", content }]
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(502).json({
        error: data.error?.message || "Не удалось получить ответ ИИ."
      });
    }

    const answer = data.output_text || (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n");

    if (!answer) {
      return res.status(502).json({ error: "ИИ вернул пустой ответ. Попробуйте ещё раз." });
    }

    res.json({
      answer,
      verification_status: "needs_review",
      note: "Решение создано ИИ и пока не прошло независимую проверку."
    });
  } catch (error) {
    const message = error.name === "AbortError"
      ? "Превышено время ожидания. Попробуйте ещё раз."
      : "Ошибка соединения с сервисом ИИ.";

    res.status(502).json({ error: message });
  } finally {
    clearTimeout(timeout);
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Решайка запущена на порту ${PORT}`);
});

