const $ = (selector) => document.querySelector(selector);

const loginView = $("#login-view");
const profileView = $("#profile-view");
const loginForm = $("#login-form");
const profileForm = $("#profile-form");
const loginStatus = $("#login-status");
const statusMessage = $("#status-message");
const photoInput = $("#photo");
const photoPreview = $("#photo-preview");
const photoPlaceholder = $("#photo-placeholder");
const photoFilename = $("#photo-filename");
const saveButton = $("#save-button");
const loginButton = $("#login-submit");

let accessToken = null;
let pendingUser = null;
let validPhoto = null;
let previewUrl = null;
let selectionNumber = 0;

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const errorMessages = {
  invalid_credentials: "Невірна пошта або пароль.",
  user_exists: "Користувач із таким корпоративним ID уже існує.",
  insufficient_role: "Для завантаження фото потрібна роль адміністратора безпеки.",
  invalid_photo: "Файл не пройшов перевірку. Потрібне справжнє фото JPEG або PNG, щонайменше 240 × 240 пікселів.",
  photo_too_large: "Фото завелике. Максимальний розмір — 5 МіБ.",
  unsupported_photo: "Підтримуються лише JPEG і PNG.",
  backend_unavailable: "Бекенд недоступний. Перевірте, чи він запущений.",
};

function messageFor(error) {
  if (error instanceof ApiError) {
    return errorMessages[error.code] || error.message || "Запит не виконано.";
  }
  return "Не вдалося зв’язатися із сервером. Спробуйте ще раз.";
}

function showMessage(element, text, tone = "error") {
  element.textContent = text;
  element.dataset.tone = tone;
  element.hidden = !text;
}

async function apiRequest(path, options = {}, token = accessToken) {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, { ...options, headers, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.code || "request_failed", body.detail || "Запит не виконано.");
  }
  return response.status === 204 ? null : response.json();
}

function showLogin(text = "") {
  accessToken = null;
  loginView.hidden = false;
  profileView.hidden = true;
  $("#session-role").hidden = true;
  $("#logout-button").hidden = true;
  showMessage(loginStatus, text);
}

function showForm() {
  loginView.hidden = true;
  profileView.hidden = false;
  $("#session-role").hidden = false;
  $("#session-role").textContent = "Адміністратор безпеки";
  $("#logout-button").hidden = false;
  $("#form-view").hidden = false;
  $("#success-view").hidden = true;
}

function setPendingState() {
  const locked = Boolean(pendingUser);
  $("#display-name").disabled = locked;
  $("#external-id").disabled = locked;
  saveButton.innerHTML = locked
    ? "Повторити завантаження фото <span aria-hidden=\"true\">→</span>"
    : "Створити профіль <span aria-hidden=\"true\">→</span>";
}

function clearPhoto() {
  selectionNumber++;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  validPhoto = null;
  photoInput.value = "";
  photoPreview.removeAttribute("src");
  photoPreview.hidden = true;
  photoPlaceholder.hidden = false;
  photoFilename.textContent = "Фото ще не обрано";
}

function resetForm() {
  pendingUser = null;
  profileForm.reset();
  clearPhoto();
  setPendingState();
  showMessage(statusMessage, "");
  $("#form-view").hidden = false;
  $("#success-view").hidden = true;
  $("#display-name").focus();
}

async function validatePhoto(file) {
  if (!file || !["image/jpeg", "image/png"].includes(file.type)) {
    throw new Error("Оберіть фото у форматі JPEG або PNG.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Фото завелике. Максимальний розмір — 5 МіБ.");
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Не вдалося прочитати фото. Оберіть інший файл JPEG або PNG.");
  });
  const { width, height } = bitmap;
  bitmap.close();
  if (width < 240 || height < 240 || width * height > 20_000_000) {
    throw new Error("Потрібне фото розміром від 240 × 240 пікселів і не більше 20 млн пікселів.");
  }
  return file;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage(loginStatus, "");
  loginButton.disabled = true;
  loginButton.textContent = "Входимо…";
  try {
    const session = await apiRequest("/v1/admin/sessions", {
      method: "POST",
      body: JSON.stringify({
        email: $("#email").value.trim(),
        password: $("#password").value,
      }),
    }, null);
    $("#password").value = "";
    if (session.role !== "security_admin") {
      await apiRequest("/v1/admin/sessions/current", { method: "DELETE" }, session.access_token).catch(() => {});
      showMessage(loginStatus, "Для створення профілю з фото потрібна роль адміністратора безпеки.");
      return;
    }
    accessToken = session.access_token;
    showForm();
  } catch (error) {
    showMessage(loginStatus, messageFor(error));
  } finally {
    loginButton.disabled = false;
    loginButton.innerHTML = "Увійти <span aria-hidden=\"true\">→</span>";
  }
});

photoInput.addEventListener("change", async () => {
  const selection = ++selectionNumber;
  validPhoto = null;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  photoPreview.hidden = true;
  photoPlaceholder.hidden = false;
  const file = photoInput.files?.[0];
  if (!file) {
    photoFilename.textContent = "Фото ще не обрано";
    return;
  }
  try {
    await validatePhoto(file);
    if (selection !== selectionNumber) return;
    validPhoto = file;
    previewUrl = URL.createObjectURL(file);
    photoPreview.src = previewUrl;
    photoPreview.hidden = false;
    photoPlaceholder.hidden = true;
    photoFilename.textContent = file.name;
    showMessage(statusMessage, "");
  } catch (error) {
    if (selection !== selectionNumber) return;
    photoInput.value = "";
    photoFilename.textContent = "Фото ще не обрано";
    showMessage(statusMessage, error.message);
  }
});

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage(statusMessage, "");
  const displayName = $("#display-name").value.trim();
  const externalId = $("#external-id").value.trim();
  const consentRef = $("#consent-ref").value.trim();
  if (!displayName || !externalId || !consentRef || !validPhoto) {
    showMessage(statusMessage, "Заповніть усі поля та оберіть придатне фото.");
    return;
  }
  saveButton.disabled = true;
  saveButton.textContent = pendingUser ? "Завантажуємо фото…" : "Створюємо профіль…";
  try {
    if (!pendingUser) {
      pendingUser = await apiRequest("/v1/admin/users", {
        method: "POST",
        body: JSON.stringify({ external_user_id: externalId, display_name: displayName }),
      });
      setPendingState();
    }
    const form = new FormData();
    form.set("photo", validPhoto);
    form.set("consent_record_ref", consentRef);
    await apiRequest(`/v1/admin/users/${encodeURIComponent(pendingUser.user_id)}/face-reference`, {
      method: "PUT",
      body: form,
    });
    $("#success-name").textContent = displayName;
    $("#success-id").textContent = externalId;
    pendingUser = null;
    $("#form-view").hidden = true;
    $("#success-view").hidden = false;
    $("#add-another").focus();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      showLogin("Сеанс завершився. Увійдіть ще раз, щоб продовжити.");
    } else if (pendingUser) {
      showMessage(statusMessage, `Профіль створено, але фото не збережено. ${messageFor(error)} Натисніть «Повторити завантаження фото».`);
    } else {
      showMessage(statusMessage, messageFor(error));
    }
  } finally {
    saveButton.disabled = false;
    setPendingState();
  }
});

$("#add-another").addEventListener("click", resetForm);
$("#logout-button").addEventListener("click", async () => {
  const token = accessToken;
  showLogin();
  if (token) await apiRequest("/v1/admin/sessions/current", { method: "DELETE" }, token).catch(() => {});
  loginForm.reset();
  resetForm();
});

showLogin();
