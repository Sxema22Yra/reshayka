let selectedGrade = 5;
let selectedSubject = "";
let selectedMode = "school";

const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

async function loadCatalog() {
  $("catalogTitle").textContent = `Учебники — ${selectedGrade} класс${selectedSubject ? ` · ${selectedSubject}` : ""}`;
  $("books").innerHTML = '<div class="loading">Загружаем каталог…</div>';
  try {
    const params = new URLSearchParams({grade: selectedGrade});
    if (selectedSubject) params.set("subject", selectedSubject);
    const response = await fetch(`/api/catalog?${params}`);
    const books = await response.json();
    $("catalogCount").textContent = `${books.length} записей`;
    $("books").innerHTML = books.map(book => `
      <article class="book-card">
        <div class="book-cover">📘</div>
        <div><h4>${escapeHtml(book.title)}</h4>
        <p>${escapeHtml(book.authors)}<br>${escapeHtml(book.publisher)} · ${book.year || "год не указан"}<br><b>Демонстрационная запись</b></p></div>
      </article>`).join("");
  } catch {
    $("books").innerHTML = '<div class="loading">Не удалось загрузить каталог. Проверьте, запущен ли сервер.</div>';
  }
}

document.querySelectorAll(".grade").forEach(button => button.addEventListener("click", () => {
  selectedGrade = Number(button.dataset.grade);
  document.querySelectorAll(".grade").forEach(b => b.classList.toggle("active", b === button));
  $("solverGrade").value = String(selectedGrade);
  loadCatalog();
}));
document.querySelectorAll(".subject").forEach(button => button.addEventListener("click", () => {
  selectedSubject = button.dataset.subject;
  document.querySelectorAll(".subject").forEach(b => b.classList.toggle("active", b === button));
  loadCatalog();
}));
document.querySelectorAll(".mode").forEach(button => button.addEventListener("click", () => {
  selectedMode = button.dataset.mode;
  document.querySelectorAll(".mode").forEach(b => b.classList.toggle("active", b === button));
}));
$("searchBtn").addEventListener("click", searchTasks);
$("search").addEventListener("keydown", e => { if (e.key === "Enter") searchTasks(); });

async function searchTasks() {
  const q = $("search").value.trim();
  if (!q) { $("searchResults").innerHTML = ""; return; }
  $("searchResults").innerHTML = '<p class="loading">Ищем задания в добавленной базе…</p>';
  const params = new URLSearchParams({q, grade: selectedGrade});
  if (selectedSubject) params.set("subject", selectedSubject);
  try {
    const response = await fetch(`/api/search?${params}`);
    const rows = await response.json();
    $("searchResults").innerHTML = rows.length ? `<h3>Найденные задания</h3>` + rows.map(row => `
      <article class="search-result"><strong>${escapeHtml(row.book_title)} · стр. ${escapeHtml(row.page ?? "—")} · № ${escapeHtml(row.task_number)}</strong>
      <p>${escapeHtml(row.task_text)}</p><small>Статус решения: ${escapeHtml(row.verification_status)}</small></article>`).join("")
      : '<p class="loading">Пока ничего не найдено. Возможно, это задание ещё не добавлено в базу.</p>';
  } catch { $("searchResults").textContent = "Ошибка поиска."; }
}

$("solveBtn").addEventListener("click", async () => {
  const task = $("taskInput").value.trim();
  if (!task) { $("taskInput").focus(); return; }
  const button = $("solveBtn");
  button.disabled = true; button.textContent = "Решаем…";
  $("solution").classList.remove("hidden");
  $("solution").textContent = "ИИ готовит решение. Это может занять несколько секунд.";
  try {
    const response = await fetch("/api/solve", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({task, grade: $("solverGrade").value, subject: $("solverSubject").value, mode: selectedMode})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось решить задание.");
    $("solution").textContent = `${data.answer}\n\nСтатус: требуется проверка.\n${data.note}`;
  } catch (error) {
    $("solution").textContent = error.message;
  } finally {
    button.disabled = false; button.innerHTML = 'Решить задание <span>✦</span>';
  }
});

loadCatalog();
