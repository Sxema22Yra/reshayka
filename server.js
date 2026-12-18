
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

app.use(express.json({ limit: "30mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "reshayka" });
});

app.post("/api/solve", async (req, res) => {
  const {
    task,
    grade,
    subject,
    mode,
    images,
    imageDataUrl
  } = req.body || {};

  const classNumber = Number(grade);

  if (
    !Number.isInteger(classNumber) ||
    classNumber < 5 ||
    classNumber > 11
  ) {
    return res.status(400).json({
      error: "Выберите класс от 5 до 11."
    });
  }

  if (typeof subject !== "string" || !subject.trim()) {
    return res.status(400).json({
      error: "Выберите предмет."
    });
  }

  const hasTask =
    typeof task === "string" &&
    task.trim().length >= 3;

  // Поддерживаем и новый список фотографий,
  // и старый формат с одной фотографией.
  const photoList = Array.isArray(images)
    ? images
    : imageDataUrl
      ? [imageDataUrl]
      : [];

  if (photoList.length > 5) {
    return res.status(400).json({
      error: "Можно отправить не больше 5 фотографий за раз."
    });
  }

  if (!hasTask && photoList.length === 0) {
    return res.status(400).json({
      error: "Напишите задание или загрузите фотографию."
    });
  }

  const imagePattern =
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

  let totalImageSize = 0;

  for (const photo of photoList) {
    if (
      typeof photo !== "string" ||
      !imagePattern.test(photo)
    ) {
      return res.status(400).json({
        error: "Поддерживаются фотографии JPG, PNG и WEBP."
      });
    }

    if (photo.length > 8 * 1024 * 1024) {
      return res.status(413).json({
        error: "Одна из фотографий слишком большая."
      });
    }

    totalImageSize += photo.length;
  }

  if (totalImageSize > 24 * 1024 * 1024) {
    return res.status(413).json({
      error: "Общий размер фотографий слишком большой."
    });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(503).json({
      error: "ИИ пока не подключён. Добавьте OPENAI_API_KEY в Variables на Railway."
    });
  }

  const gradeRules = {
    5: `
5 КЛАСС:
Используй арифметику, натуральные числа,
обыкновенные и десятичные дроби, проценты,
простые уравнения и базовую геометрию.
Не используй алгебраические методы старших классов.
`,
    6: `
6 КЛАСС:
Используй дроби, отношения, пропорции,
проценты, отрицательные числа, простые уравнения.
Не используй методы старшей алгебры.
`,
    7: `
7 КЛАСС:
Используй выражения, линейные уравнения,
базовые функции и изученные геометрические теоремы.
Не используй методы 8–11 классов.
`,
    8: `
8 КЛАСС:
Используй квадратные корни, квадратные уравнения,
преобразования выражений и геометрические теоремы
в пределах программы 8 класса.
Не используй методы старших классов.
`,
    9: `
9 КЛАСС:
Используй системы уравнений, квадратные уравнения,
неравенства, функции, прогрессии и геометрические
методы программы 9 класса.
Не используй производные и интегралы.
`,
    10: `
10 КЛАСС:
Используй тригонометрию, степени, логарифмы
и начала математического анализа только в пределах
программы 10 класса.
Не используй ещё не изученные методы 11 класса.
`,
    11: `
11 КЛАСС:
Используй методы старшей школы:
производные, интегралы, логарифмы,
тригонометрию и другие изученные темы.
`
  };

  const prompt = `Ты — школьный помощник сайта «Решайка».

ПРЕДМЕТ: ${subject}.
КЛАСС УЧЕНИКА: ${classNumber}.

ГЛАВНОЕ ПРАВИЛО:
Решай строго на уровне выбранного класса.
Не используй методы, формулы и темы,
которые ученик ещё не должен изучать.

ПРАВИЛА ВЫБРАННОГО КЛАССА:
${gradeRules[classNumber]}

ВАЖНО:
- Учитывай типичную школьную программу.
- Если тема могла ещё не изучаться,
  выбери более простой школьный способ.
- Не используй университетские методы.
- Не усложняй решение без необходимости.
- Не выдумывай правила конкретного учебника.
- Не придумывай отсутствующие числа и условия.
- Если условие неразборчиво, сообщи об этом.

ФОТОГРАФИИ:
Ученик может приложить несколько фотографий.
Рассматривай их как страницы одного задания.
Сопоставляй информацию между фотографиями.
Если на фотографиях несколько упражнений,
решай их по порядку.
Не пропускай видимые части задания.

ОБЯЗАТЕЛЬНЫЙ ПОРЯДОК ОТВЕТА:

СНАЧАЛА — ПОЛНОЕ ШКОЛЬНОЕ РЕШЕНИЕ.

Оформи его так, как ученик должен записать
в школьную тетрадь:
- Показывай все необходимые действия.
- Не пропускай важные вычисления.
- Используй школьные обозначения и знаки.
- Для физики используй «Дано», «Найти»,
  «Решение», «Ответ».
- Для геометрии используй «Дано»,
  «Доказать» или «Найти», «Решение», «Ответ».
- Для остальных предметов используй
  подходящее школьное оформление.
- Если есть несколько пунктов, реши их по порядку.

ПОСЛЕ ПОЛНОГО РЕШЕНИЯ — ОТДЕЛЬНЫЙ РАЗДЕЛ:

ОБЪЯСНЕНИЕ ПРОСТЫМИ СЛОВАМИ

В нём объясни ученику, что и почему
делалось в решении.
Пиши понятно, без сложных терминов.
Не повторяй всё решение целиком.

В конце школьного решения обязательно укажи ответ
и проверку, если она возможна.

Отвечай на русском языке.
Не утверждай, что решение проверено учителем.

${hasTask
  ? `ТЕКСТ ЗАДАНИЯ:\n${task.trim().slice(0, 12000)}`
  : "ЗАДАНИЕ НУЖНО ПРОЧИТАТЬ С ПРИЛОЖЕННЫХ ФОТОГРАФИЙ."}

Режим «Объяснить» выбран: ${mode === "explain" ? "да, сделай заключительное объяснение подробнее" : "нет, обычное объяснение"}.
При любом режиме школьное решение должно идти первым.`;

  const content = [
    {
      type: "input_text",
      text: prompt
    }
  ];

  for (const photo of photoList) {
    content.push({
      type: "input_image",
      image_url: photo
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
          input: [
            {
              role: "user",
              content
            }
          ]
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(502).json({
        error: data.error?.message || "Не удалось получить ответ ИИ."
      });
    }

    const answer =
      data.output_text ||
      (data.output || [])
        .flatMap(item => item.content || [])
        .filter(item => item.type === "output_text")
        .map(item => item.text)
        .join("\n");

    if (!answer) {
      return res.status(502).json({
        error: "ИИ вернул пустой ответ. Попробуйте ещё раз."
      });
    }

    return res.json({
      answer,
      verification_status: "needs_review",
      note: "Решение создано ИИ и пока не прошло независимую проверку."
    });

  } catch (error) {
    const message =
      error.name === "AbortError"
        ? "Превышено время ожидания. Попробуйте ещё раз."
        : "Ошибка соединения с сервисом ИИ.";

    return res.status(502).json({ error: message });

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
