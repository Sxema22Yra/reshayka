"use strict";
let selectedMode = "school";
let selectedPhotos = [];
const $ = id => document.getElementById(id);
const photoInput = $("taskPhoto");
const photoPreview = $("photoPreview");
const solution = $("solution");
const solveButton = $("solveBtn");
const MAX_PHOTOS = 5;
const MAX_SIZE = 6 * 1024 * 1024;
const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

$("year").textContent = new Date().getFullYear();
$("choosePhoto").addEventListener("click", () => photoInput.click());
$("dropArea").addEventListener("click", event => {
  if (event.target.closest("button")) return;
  photoInput.click();
});
photoInput.addEventListener("change", async () => {
  await addPhotos(photoInput.files);
  photoInput.value = "";
});
["dragenter", "dragover"].forEach(type => $("dropArea").addEventListener(type, event => {
  event.preventDefault();
  $("dropArea").classList.add("dragging");
}));
["dragleave", "drop"].forEach(type => $("dropArea").addEventListener(type, event => {
  event.preventDefault();
  $("dropArea").classList.remove("dragging");
}));
$("dropArea").addEventListener("drop", event => addPhotos(event.dataTransfer.files));

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Не удалось прочитать фотографию."));
    reader.readAsDataURL(file);
  });
}
async function addPhotos(files) {
  for (const file of Array.from(files || [])) {
    if (selectedPhotos.length >= MAX_PHOTOS) {
      alert("Можно добавить не больше пяти фотографий.");
      break;
    }
    if (!allowedTypes.includes(file.type)) {
      alert("Поддерживаются только JPG, PNG и WEBP.");
      continue;
    }
    if (file.size > MAX_SIZE) {
      alert("Фотография «" + file.name + "» больше 6 МБ.");
      continue;
    }
    try {
      selectedPhotos.push({ name: file.name, dataUrl: await readPhoto(file) });
      renderPhotos();
    } catch (error) {
      alert(error.message);
    }
  }
}
function renderPhotos() {
  photoPreview.replaceChildren();
  selectedPhotos.forEach((photo, index) => {
    const card = document.createElement("div");
    card.className = "photo-card";
    const img = document.createElement("img");
    img.src = photo.dataUrl;
    img.alt = "Фотография задания " + (index + 1);
    const label = document.createElement("span");
    label.textContent = "Фото " + (index + 1);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-photo";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Удалить фото " + (index + 1));
    remove.addEventListener("click", () => {
      selectedPhotos.splice(index, 1);
      renderPhotos();
    });
    card.append(img, label, remove);
    photoPreview.appendChild(card);
  });
}
document.querySelectorAll(".mode").forEach(button => {
  button.addEventListener("click", () => {
    selectedMode = button.dataset.mode;
    document.querySelectorAll(".mode").forEach(item => item.classList.toggle("active", item === button));
  });
});
function showSolution(message, isError = false) {
  solution.classList.remove("hidden");
  solution.textContent = message;
  solution.style.borderColor = isError ? "#d95b7080" : "";
}
solveButton.addEventListener("click", async () => {
  const subject = $("solverSubject").value;
  const grade = $("solverGrade").value;
  const task = $("taskInput").value.trim();
  if (!subject) return alert("Сначала выбери предмет.");
  if (!grade) return alert("Сначала выбери класс.");
  if (!task && selectedPhotos.length === 0) return alert("Напиши задание или прикрепи фото.");
  solveButton.disabled = true;
  solveButton.querySelector("span").textContent = "Готовим решение…";
  showSolution("Проверяем запрос и отправляем задание ИИ. Это может занять несколько секунд.");
  try {
    const response = await fetch("/api/solve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, grade: Number(grade), subject, mode: selectedMode, images: selectedPhotos.map(p => p.dataUrl) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Не удалось решить задание.");
    showSolution(data.answer + "\n\nСтатус: требуется независимая проверка.\n" + (data.note || ""));
  } catch (error) {
    showSolution(error.message || "Ошибка соединения. Попробуй ещё раз.", true);
  } finally {
    solveButton.disabled = false;
    solveButton.querySelector("span").textContent = "Разобрать задание";
  }
});

let catalogTimer;
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}
async function loadCatalog() {
  const params = new URLSearchParams();
  if ($("catalogGrade").value) params.set("grade", $("catalogGrade").value);
  if ($("catalogSubject").value) params.set("subject", $("catalogSubject").value);
  if ($("catalogSearch").value.trim()) params.set("q", $("catalogSearch").value.trim());
  const target = $("catalogResults");
  target.innerHTML = '<div class="empty-state"><span>⌕</span><b>Ищем материалы…</b></div>';
  try {
    const response = await fetch("/api/catalog?" + params.toString());
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Каталог временно недоступен.");
    if (!data.books || data.books.length === 0) {
      target.innerHTML = '<div class="empty-state"><span>⌕</span><b>Пока нет проверенных учебников</b><p>Мы не показываем выдуманные записи. Каталог появится здесь по мере добавления проверенных изданий.</p></div>';
      return;
    }
    target.innerHTML = data.books.map(book => '<article class="book-item"><b>' + escapeHtml(book.title) + '</b><p>' + escapeHtml(book.grade) + ' класс · ' + escapeHtml(book.subject) + (book.authors ? ' · ' + escapeHtml(book.authors) : '') + '</p><p>' + escapeHtml([book.publisher, book.year, book.edition].filter(Boolean).join(" · ")) + '</p></article>').join("");
  } catch (error) {
    target.innerHTML = '<div class="empty-state"><b>Не удалось загрузить каталог</b><p>' + escapeHtml(error.message) + '</p></div>';
  }
}
["catalogGrade", "catalogSubject"].forEach(id => $(id).addEventListener("change", loadCatalog));
$("catalogSearch").addEventListener("input", () => {
  clearTimeout(catalogTimer);
  catalogTimer = setTimeout(loadCatalog, 250);
});
loadCatalog();
