let selectedMode = "school";

const $ = id => document.getElementById(id);

const photoInput = $("taskPhoto");
const photoPreview = $("photoPreview");
const solution = $("solution");
const solveButton = $("solveBtn");

let imageDataUrl = "";

photoInput.addEventListener("change", () => {
  const file = photoInput.files[0];

  imageDataUrl = "";
  photoPreview.innerHTML = "";

  if (!file) return;

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    alert("Выбери фотографию JPG, PNG или WEBP.");
    photoInput.value = "";
    return;
  }

  if (file.size > 6 * 1024 * 1024) {
    alert("Фото слишком большое. Максимум 6 МБ.");
    photoInput.value = "";
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    imageDataUrl = reader.result;

    const img = document.createElement("img");
    img.src = imageDataUrl;
    img.alt = "Фотография задания";

    img.style.maxWidth = "100%";
    img.style.maxHeight = "260px";
    img.style.borderRadius = "14px";

    photoPreview.appendChild(img);
  };

  reader.readAsDataURL(file);
});

document.querySelectorAll(".mode").forEach(button => {
  button.addEventListener("click", () => {
    selectedMode = button.dataset.mode;

    document.querySelectorAll(".mode").forEach(item => {
      item.classList.toggle("active", item === button);
    });
  });
});

solveButton.addEventListener("click", async () => {
  const subject = $("solverSubject").value;
  const grade = $("solverGrade").value;
  const task = $("taskInput").value.trim();

  if (!subject) {
    alert("Сначала выбери предмет.");
    return;
  }

  if (!grade) {
    alert("Сначала выбери класс.");
    return;
  }

  if (!task && !imageDataUrl) {
    alert("Напиши задание или загрузи фотографию.");
    return;
  }

  solveButton.disabled = true;
  solveButton.textContent = "Решаем задание…";

  solution.classList.remove("hidden");
  solution.textContent = "ИИ читает задание и готовит решение. Подожди немного…";

  try {
    const response = await fetch("/api/solve", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        task,
        grade,
        subject,
        mode: selectedMode,
        imageDataUrl
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Не удалось решить задание.");
    }

    solution.textContent =
      data.answer +
      "\n\nСтатус: требуется проверка.\n" +
      data.note;

  } catch (error) {
    solution.textContent = error.message;
  } finally {
    solveButton.disabled = false;
    solveButton.textContent = "Решить задание ✦";
  }
});

const subjectSelect = $("solverSubject");

function updateSubjectPattern() {
  document.body.dataset.subject = subjectSelect.value;
}

subjectSelect.addEventListener("change", updateSubjectPattern);

updateSubjectPattern();
