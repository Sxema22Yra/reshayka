"use strict";
let selectedMode = "school";
let selectedPhotos = [];
const $ = id => document.getElementById(id);
const photoInput = $("taskPhoto");
const photoPreview = $("photoPreview");
const solution = $("solution");
const solveButton = $("solveBtn");
const MAX_PHOTOS = 3;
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
      alert("Можно добавить не больше трёх фотографий.");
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
function openPhotoViewer(src, index) {
  let viewer = $("photoViewer");
  if (!viewer) {
    viewer = document.createElement("div");
    viewer.id = "photoViewer";
    viewer.className = "photo-viewer";
    viewer.setAttribute("role", "dialog");
    viewer.setAttribute("aria-modal", "true");
    viewer.setAttribute("aria-label", "Просмотр фотографии задания");
    viewer.innerHTML = '<button class="photo-viewer-close" type="button" aria-label="Закрыть просмотр">×</button><img class="photo-viewer-image" alt=""><div class="photo-viewer-caption"></div>';
    document.body.appendChild(viewer);
    viewer.addEventListener("click", event => {
      if (event.target === viewer || event.target.closest(".photo-viewer-close")) closePhotoViewer();
    });
  }
  const image = viewer.querySelector(".photo-viewer-image");
  image.src = src;
  image.alt = "Фотография задания " + (index + 1);
  viewer.querySelector(".photo-viewer-caption").textContent = "Фото " + (index + 1) + " · нажми вне фотографии, чтобы закрыть";
  viewer.classList.add("open");
  document.body.classList.add("photo-viewer-open");
  viewer.querySelector(".photo-viewer-close").focus();
}
function closePhotoViewer() {
  const viewer = $("photoViewer");
  if (!viewer) return;
  viewer.classList.remove("open");
  document.body.classList.remove("photo-viewer-open");
}
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closePhotoViewer();
});
function renderPhotos() {
  photoPreview.replaceChildren();
  selectedPhotos.forEach((photo, index) => {
    const card = document.createElement("div");
    card.className = "photo-card";
    const img = document.createElement("img");
    img.src = photo.dataUrl;
    img.alt = "Фотография задания " + (index + 1);
    img.title = "Нажми, чтобы увеличить";
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    img.setAttribute("aria-label", "Открыть фотографию задания " + (index + 1));
    img.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openPhotoViewer(photo.dataUrl, index);
      }
    });
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-label", "Открыть фото " + (index + 1) + " в полном размере");
    card.addEventListener("click", event => {
      if (event.target.closest(".remove-photo")) return;
      openPhotoViewer(photo.dataUrl, index);
    });
    card.addEventListener("keydown", event => {
      if (event.target.closest(".remove-photo")) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openPhotoViewer(photo.dataUrl, index);
      }
    });
    const label = document.createElement("span");
    label.textContent = "Фото " + (index + 1);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-photo";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Удалить фото " + (index + 1));
    remove.addEventListener("click", event => {
      event.stopPropagation();
      selectedPhotos.splice(index, 1);
      renderPhotos();
    });
    card.append(img, label, remove);
    photoPreview.appendChild(card);
  });
}
function showSolution(message, isError = false) {
  solution.classList.remove("hidden");
  solution.textContent = message;
  solution.classList.toggle("error", isError);
}
solveButton.addEventListener("click", async () => {
  const subject = $("solverSubject").value;
  const grade = $("solverGrade").value;
  const task = $("taskInput").value.trim();
  if (!subject) return alert("Сначала выбери предмет.");
  if (!grade) return alert("Сначала выбери класс.");
  if (!task && selectedPhotos.length === 0) return alert("Напиши задание или прикрепи фото.");
  solveButton.disabled = true;
  solveButton.querySelector("span").textContent = "Задание решает Решайка…";
  showSolution("Задание решает Решайка");
  try {
    const response = await fetch("/api/solve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, grade: Number(grade), subject, images: selectedPhotos.map(p => p.dataUrl) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Не удалось решить задание.");
    showSolution(data.answer);
  } catch (error) {
    showSolution(error.message || "Ошибка соединения. Попробуй ещё раз.", true);
  } finally {
    solveButton.disabled = false;
    solveButton.querySelector("span").textContent = "Решить задание";
  }
});

let catalogTimer;
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}
async function loadCatalog() {
  const params = new URLSearchParams();
  const grade = $("catalogGrade").value;
  const subject = $("catalogSubject").value;
  const query = $("catalogSearch").value.trim();
  if (grade) params.set("grade", grade);
  if (subject) params.set("subject", subject);
  if (query) params.set("q", query);
  const target = $("catalogResults");
  target.innerHTML = '<div class="empty-state"><span>⌕</span><b>Ищем материалы…</b></div>';
  try {
    const requests = [fetch("/api/catalog?" + params.toString())];
    if (query.length >= 2) {
      const searchParams = new URLSearchParams({ q: query });
      if (grade) searchParams.set("grade", grade);
      requests.push(fetch("/api/search?" + searchParams.toString()));
    }
    const responses = await Promise.all(requests);
    const data = await responses[0].json();
    if (!responses[0].ok) throw new Error(data.error || "Каталог временно недоступен.");
    const booksHtml = (data.books || []).map(book =>
      '<article class="book-item"><b>' + escapeHtml(book.title) + '</b><p>' +
      escapeHtml(book.grade) + ' класс · ' + escapeHtml(book.subject) +
      (book.authors ? ' · ' + escapeHtml(book.authors) : '') + '</p><p>' +
      escapeHtml([book.publisher, book.year, book.edition].filter(Boolean).join(" · ")) +
      '</p><button class="book-open" type="button" data-book-id="' + Number(book.id) + '">Показать задания →</button></article>'
    ).join("");
    let tasksHtml = "";
    if (responses[1]) {
      const searchData = await responses[1].json();
      if (!responses[1].ok) throw new Error(searchData.error || "Ошибка поиска.");
      const tasks = (searchData.tasks || []).filter(item => !subject || item.subject === subject);
      if (tasks.length) {
        tasksHtml = '<h3 class="catalog-subheading">Найденные задания</h3>' + tasks.map(item =>
          '<article class="book-item"><b>' + escapeHtml(item.book_title) + ' · №' + escapeHtml(item.task_number) +
          '</b><p>' + escapeHtml(item.grade) + ' класс · ' + escapeHtml(item.subject) +
          (item.page ? ' · стр. ' + escapeHtml(item.page) : '') + '</p><p>' +
          escapeHtml(item.task_text) + '</p></article>'
        ).join("");
      }
    }
    if (!booksHtml && !tasksHtml) {
      target.innerHTML = '<div class="empty-state"><span>⌕</span><b>Пока ничего не найдено</b><p>Каталог пополняется проверенными изданиями. Попробуй изменить запрос.</p></div>';
      return;
    }
    target.innerHTML = booksHtml + tasksHtml;
  } catch (error) {
    target.innerHTML = '<div class="empty-state"><b>Не удалось загрузить каталог</b><p>' + escapeHtml(error.message) + '</p></div>';
  }
}
$("catalogResults").addEventListener("click", async event => {
  const button = event.target.closest("[data-book-id]");
  if (!button) return;
  const bookId = Number(button.dataset.bookId);
  button.disabled = true;
  button.textContent = "Загружаем…";
  try {
    const response = await fetch("/api/books/" + bookId + "/tasks");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось открыть учебник.");
    const existing = $("book-tasks-" + bookId);
    if (existing) {
      existing.remove();
      button.textContent = "Показать задания →";
      return;
    }
    const panel = document.createElement("div");
    panel.id = "book-tasks-" + bookId;
    panel.className = "book-task-list";
    if (!data.tasks.length) {
      panel.textContent = "Для этого учебника пока не добавлены задания.";
    } else {
      panel.innerHTML = data.tasks.map(item =>
        '<div class="task-entry"><b>№' + escapeHtml(item.task_number) +
        (item.page ? ' · стр. ' + escapeHtml(item.page) : '') + '</b><p>' +
        escapeHtml(item.task_text) + '</p>' +
        (item.verification_status === "verified" && item.solution_school
          ? '<div class="verified-answer"><b>Проверенное решение</b><p>' + escapeHtml(item.solution_school) + '</p>' +
            (item.solution_explained ? '<details><summary>Объяснение</summary><p>' + escapeHtml(item.solution_explained) + '</p></details>' : '') +
            '</div>'
          : '<small>Решение пока не прошло проверку.</small>') +
        '</div>'
      ).join("");
    }
    button.closest(".book-item").appendChild(panel);
    button.textContent = "Скрыть задания ↑";
  } catch (error) {
    button.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
["catalogGrade", "catalogSubject"].forEach(id => $(id).addEventListener("change", loadCatalog));
$("catalogSearch").addEventListener("input", () => {
  clearTimeout(catalogTimer);
  catalogTimer = setTimeout(loadCatalog, 250);
});
loadCatalog();
