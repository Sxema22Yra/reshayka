
let selectedMode = "school";

const $ = id => document.getElementById(id);

const cameraInput = $("cameraPhoto");
const galleryInput = $("galleryPhoto");
const photoPreview = $("photoPreview");
const solution = $("solution");
const solveButton = $("solveBtn");

let selectedPhotos = [];

const MAX_PHOTOS = 5;
const MAX_SIZE = 6 * 1024 * 1024;

function renderPhotos() {
  photoPreview.innerHTML = "";

  if (selectedPhotos.length === 0) return;

  const heading = document.createElement("div");
  heading.className = "preview-heading";
  heading.textContent = `Добавлено фотографий: ${selectedPhotos.length} из ${MAX_PHOTOS}`;
  photoPreview.appendChild(heading);

  const grid = document.createElement("div");
  grid.className = "photo-grid";

  selectedPhotos.forEach((photo, index) => {
    const card = document.createElement("div");
    card.className = "photo-card";

    const img = document.createElement("img");
    img.src = photo.dataUrl;
    img.alt = `Фотография задания ${index + 1}`;

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-photo";
    removeButton.textContent = "✕";
    removeButton.setAttribute("aria-label", "Удалить фотографию");

    removeButton.addEventListener("click", () => {
      selectedPhotos.splice(index, 1);
      renderPhotos();
    });

    const number = document.createElement("span");
    number.className = "photo-number";
    number.textContent = `Фото ${index + 1}`;

    card.appendChild(img);
    card.appendChild(number);
    card.appendChild(removeButton);
    grid.appendChild(card);
  });

  photoPreview.appendChild(grid);
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Не удалось прочитать фотографию."));

    reader.readAsDataURL(file);
  });
}

async function addPhotos(files) {
  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  for (const file of Array.from(files)) {
    if (selectedPhotos.length >= MAX_PHOTOS) {
      alert("Можно добавить не больше 5 фотографий.");
      break;
    }

    if (!allowedTypes.includes(file.type)) {
      alert("Поддерживаются фотографии JPG, PNG и WEBP.");
      continue;
    }

    if (file.size > MAX_SIZE) {
      alert(`Фотография «${file.name}» слишком большая. Максимум 6 МБ.`);
      continue;
    }

    try {
      const dataUrl = await readPhoto(file);

      selectedPhotos.push({
        dataUrl,
        name: file.name
      });

      renderPhotos();
    } catch (error) {
      alert(error.message);
    }
  }
}

cameraInput.addEventListener("change", async () => {
  await addPhotos(cameraInput.files);
  cameraInput.value = "";
});

galleryInput.addEventListener("change", async () => {
  await addPhotos(galleryInput.files);
  galleryInput.value = "";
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

  if (!task && selectedPhotos.length === 0) {
    alert("Напиши задание или добавь фотографию.");
    return;
  }

  solveButton.disabled = true;
  solveButton.textContent = "Решаем задание…";

  solution.classList.remove("hidden");
  solution.textContent = "ИИ читает фотографии и готовит школьное решение. Подожди немного…";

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
        images: selectedPhotos.map(photo => photo.dataUrl)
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
