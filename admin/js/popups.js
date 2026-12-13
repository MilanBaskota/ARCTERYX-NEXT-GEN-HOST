import { adminFetch } from "./adminFetch.js";
import { confirmModal } from "./confirm.js";
import { escapeHtml } from "./escape.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const FILTER_TABS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active now" },
  { key: "scheduled", label: "Scheduled" },
  { key: "expired", label: "Expired" },
  { key: "disabled", label: "Disabled" },
];

let popupsCache = [];
let announcementsCache = [];
let plansCache = [];
let activeFilter = "all";
let searchQuery = "";
let canWrite = false;
let editingId = null;
let selectedSource = "custom";

const summaryEl = document.getElementById("popupsSummaryText");
const filterTabsEl = document.getElementById("popupFilterTabs");
const searchInput = document.getElementById("popupSearchInput");
const tbodyEl = document.getElementById("popupsTableBody");
const addPopupBtn = document.getElementById("addPopupBtn");

const modalBackdrop = document.getElementById("popupModalBackdrop");
const modalTitle = document.getElementById("popupModalTitle");
const modalError = document.getElementById("popupModalError");
const internalNameInput = document.getElementById("popupInternalName");
const enabledCheck = document.getElementById("popupEnabledCheck");
const sourceCards = document.getElementById("popupSourceCards");
const annRow = document.getElementById("popupAnnRow");
const annSelect = document.getElementById("popupAnnSelect");
const planRow = document.getElementById("popupPlanRow");
const planSelect = document.getElementById("popupPlanSelect");
const tagInput = document.getElementById("popupTagInput");
const freqSelect = document.getElementById("popupFreqSelect");
const titleInput = document.getElementById("popupTitleInput");
const messageInput = document.getElementById("popupMessageInput");
const imageFileInput = document.getElementById("popupImageFile");
const uploadBtn = document.getElementById("popupUploadBtn");
const removeImgBtn = document.getElementById("popupRemoveImageBtn");
const imageUrlInput = document.getElementById("popupImageUrl");
const ctaLabelInput = document.getElementById("popupCtaLabel");
const ctaLinkInput = document.getElementById("popupCtaLink");
const startDateInput = document.getElementById("popupStartDate");
const endDateInput = document.getElementById("popupEndDate");
const startTimeInput = document.getElementById("popupStartTime");
const endTimeInput = document.getElementById("popupEndTime");
const weekdaysRow = document.getElementById("popupWeekdaysRow");
const livePreviewEl = document.getElementById("popupLivePreview");

function getKathmanduToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kathmandu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getPopupStatus(p) {
  if (!p.enabled) return "disabled";
  const today = getKathmanduToday();
  if (p.endDate && today > p.endDate) return "expired";
  if (p.startDate && today < p.startDate) return "scheduled";
  return "active";
}

function formatSchedule(p) {
  const parts = [];
  if (p.startDate || p.endDate) {
    parts.push(`${p.startDate || "Start"} -> ${p.endDate || "Open"}`);
  }
  if (p.startTime || p.endTime) {
    parts.push(`${p.startTime || "00:00"}-${p.endTime || "23:59"}`);
  }
  if (Array.isArray(p.weekdays) && p.weekdays.length > 0) {
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    parts.push(p.weekdays.map((d) => names[d] || "").filter(Boolean).join(", "));
  }
  return parts.length ? parts.join(" · ") : "Always active";
}

function renderFilterTabs() {
  const counts = { all: popupsCache.length, active: 0, scheduled: 0, expired: 0, disabled: 0 };
  popupsCache.forEach((p) => {
    counts[getPopupStatus(p)] += 1;
  });

  if (summaryEl) {
    summaryEl.textContent = `${counts.all} popup${counts.all === 1 ? "" : "s"} · ${counts.active} active now`;
  }

  filterTabsEl.innerHTML = "";
  FILTER_TABS.forEach((t) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tab-btn${activeFilter === t.key ? " is-active" : ""}`;
    btn.textContent = `${t.label} (${counts[t.key] || 0})`;
    btn.addEventListener("click", () => {
      activeFilter = t.key;
      renderFilterTabs();
      renderTable();
    });
    filterTabsEl.appendChild(btn);
  });
}

function renderTable() {
  const q = searchQuery.toLowerCase();
  const filtered = popupsCache.filter((p) => {
    const st = getPopupStatus(p);
    if (activeFilter !== "all" && st !== activeFilter) return false;
    if (q) {
      const hay = `${p.internalName || ""} ${p.title || ""} ${p.message || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  tbodyEl.textContent = "";
  if (!filtered.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "No popups match this filter.";
    tr.appendChild(td);
    tbodyEl.appendChild(tr);
    return;
  }

  filtered.forEach((p) => {
    const tr = document.createElement("tr");
    const st = getPopupStatus(p);
    const fullIdx = popupsCache.findIndex((x) => x.id === p.id);

    const mainTd = document.createElement("td");
    const thumbHtml = p.image ? `<img src="${escapeHtml(p.image)}" alt="" class="popup-thumb">` : "";
    mainTd.innerHTML = `
      <div class="popup-cell-wrap">
        ${thumbHtml}
        <div>
          <strong>${escapeHtml(p.internalName)}</strong>
          <div class="muted-text">${escapeHtml(p.title || p.source || "")}</div>
        </div>
      </div>
    `;
    tr.appendChild(mainTd);

    const srcTd = document.createElement("td");
    srcTd.innerHTML = `<span class="role-chip">${escapeHtml(p.source || "custom")}</span>`;
    tr.appendChild(srcTd);

    const schTd = document.createElement("td");
    schTd.textContent = formatSchedule(p);
    tr.appendChild(schTd);

    const stTd = document.createElement("td");
    const pillClass = st === "active" ? "status-pill--answered" : st === "scheduled" ? "status-pill--contacted" : st === "expired" ? "status-pill--rejected" : "status-pill--closed";
    stTd.innerHTML = `<span class="status-pill ${pillClass}">${escapeHtml(st)}</span>`;
    tr.appendChild(stTd);

    const actTd = document.createElement("td");
    const row = document.createElement("div");
    row.className = "action-row";

    if (canWrite) {
      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "btn btn-secondary btn-sm";
      upBtn.textContent = "▲";
      upBtn.disabled = fullIdx <= 0;
      upBtn.setAttribute("aria-label", "Move up");
      upBtn.addEventListener("click", () => movePopup(fullIdx, -1));
      row.appendChild(upBtn);

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "btn btn-secondary btn-sm";
      downBtn.textContent = "▼";
      downBtn.disabled = fullIdx === -1 || fullIdx >= popupsCache.length - 1;
      downBtn.setAttribute("aria-label", "Move down");
      downBtn.addEventListener("click", () => movePopup(fullIdx, 1));
      row.appendChild(downBtn);

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-sm";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => openModal(p));
      row.appendChild(editBtn);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => deletePopup(p));
      row.appendChild(delBtn);
    }

    actTd.appendChild(row);
    tr.appendChild(actTd);
    tbodyEl.appendChild(tr);
  });
}

async function movePopup(idx, delta) {
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= popupsCache.length) return;
  const ids = popupsCache.map((p) => p.id);
  const [moved] = ids.splice(idx, 1);
  ids.splice(nextIdx, 0, moved);
  try {
    const res = await adminFetch("/api/admin/popups/reorder", {
      method: "PATCH",
      body: JSON.stringify({ ids }),
    });
    popupsCache = res.items || popupsCache;
    renderFilterTabs();
    renderTable();
  } catch (err) {
    showToast(err.message || "Could not reorder popups.", "error");
  }
}

async function deletePopup(p) {
  const ok = await confirmModal({
    title: "Delete popup",
    message: `Delete "${p.internalName}"? Any uploaded popup image will also be removed.`,
    confirmLabel: "Delete",
    danger: true,
  });
  if (!ok) return;
  try {
    await adminFetch(`/api/admin/popups/${encodeURIComponent(p.id)}`, {
      method: "DELETE",
      body: "{}",
    });
    showToast("Popup deleted.");
    await loadPopups();
  } catch (err) {
    showToast(err.message || "Could not delete popup.", "error");
  }
}

function updateSourceUi() {
  sourceCards.querySelectorAll("[data-source]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-source") === selectedSource);
  });
  annRow.hidden = selectedSource !== "announcement";
  planRow.hidden = selectedSource !== "plan";
  updatePreview();
}

function updatePreview() {
  const imgUrl = imageUrlInput.value.trim();
  const tag = tagInput.value.trim();
  const title = titleInput.value.trim() || "Popup title";
  const msg = messageInput.value.trim() || "Popup message preview.";
  const cta = ctaLabelInput.value.trim();
  removeImgBtn.hidden = !imgUrl;

  livePreviewEl.innerHTML = `
    ${imgUrl ? `<img src="${escapeHtml(imgUrl)}" alt="" class="popup-preview-img">` : ""}
    ${tag ? `<span class="role-chip">${escapeHtml(tag)}</span>` : ""}
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(msg)}</p>
    ${cta ? `<span class="btn btn-primary btn-sm">${escapeHtml(cta)}</span>` : ""}
  `;
}

function openModal(popup = null) {
  editingId = popup ? popup.id : null;
  modalError.hidden = true;
  modalTitle.textContent = popup ? `Edit popup — ${popup.internalName}` : "Add popup";

  internalNameInput.value = popup?.internalName || "";
  enabledCheck.checked = popup ? Boolean(popup.enabled) : true;
  selectedSource = popup?.source || "custom";
  annSelect.value = popup?.announcementId || "";
  planSelect.value = popup?.planId || "";
  tagInput.value = popup?.tag || "";
  freqSelect.value = popup?.frequency || "oncePerDay";
  titleInput.value = popup?.title || "";
  messageInput.value = popup?.message || "";
  imageUrlInput.value = popup?.image || "";
  imageFileInput.value = "";
  ctaLabelInput.value = popup?.ctaLabel || "";
  ctaLinkInput.value = popup?.ctaLink || "";
  startDateInput.value = popup?.startDate || "";
  endDateInput.value = popup?.endDate || "";
  startTimeInput.value = popup?.startTime || "";
  endTimeInput.value = popup?.endTime || "";

  const days = new Set(Array.isArray(popup?.weekdays) ? popup.weekdays : []);
  weekdaysRow.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.checked = days.has(Number(cb.value));
  });

  updateSourceUi();
  modalBackdrop.hidden = false;
}

function closeModal() {
  modalBackdrop.hidden = true;
  editingId = null;
}

async function loadPopups() {
  const data = await adminFetch("/api/admin/popups", { method: "GET" });
  popupsCache = data.items || [];
  announcementsCache = data.announcements || [];
  plansCache = data.plans || [];

  annSelect.innerHTML = '<option value="">-- Choose announcement --</option>' +
    announcementsCache.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.title)}</option>`).join("");
  planSelect.innerHTML = '<option value="">-- Choose plan --</option>' +
    plansCache.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");

  renderFilterTabs();
  renderTable();
}

function bindEvents() {
  addPopupBtn?.addEventListener("click", () => openModal(null));
  document.getElementById("popupModalCloseBtn")?.addEventListener("click", closeModal);
  document.getElementById("popupModalCancelBtn")?.addEventListener("click", closeModal);

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value.trim();
    renderTable();
  });

  sourceCards.querySelectorAll("[data-source]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedSource = btn.getAttribute("data-source");
      updateSourceUi();
    });
  });

  annSelect.addEventListener("change", () => {
    const ann = announcementsCache.find((a) => a.id === annSelect.value);
    if (ann) {
      if (!titleInput.value.trim()) titleInput.value = ann.title || "";
      if (!messageInput.value.trim()) messageInput.value = ann.body || "";
      updatePreview();
    }
  });

  planSelect.addEventListener("change", () => {
    const pl = plansCache.find((p) => p.id === planSelect.value);
    if (pl) {
      if (!titleInput.value.trim()) titleInput.value = `${pl.name} Plan`;
      if (!messageInput.value.trim()) messageInput.value = `${pl.ramGb} GB RAM · ${pl.storageGb} GB NVMe`;
      if (!ctaLinkInput.value.trim()) ctaLinkInput.value = "/plans.html";
      updatePreview();
    }
  });

  [tagInput, titleInput, messageInput, imageUrlInput, ctaLabelInput].forEach((el) => {
    el.addEventListener("input", updatePreview);
  });

  removeImgBtn.addEventListener("click", () => {
    imageUrlInput.value = "";
    imageFileInput.value = "";
    updatePreview();
  });

  uploadBtn.addEventListener("click", async () => {
    modalError.hidden = true;
    const file = imageFileInput.files?.[0];
    if (!file) {
      modalError.textContent = "Please choose a JPG, PNG, or WebP file first.";
      modalError.hidden = false;
      return;
    }
    const fd = new FormData();
    fd.append("image", file);
    uploadBtn.disabled = true;
    uploadBtn.textContent = "Uploading...";
    try {
      const res = await fetch("/api/admin/popups/upload", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error?.message || "Upload failed.");
      }
      imageUrlInput.value = json.url;
      updatePreview();
      showToast("Image uploaded.");
    } catch (err) {
      modalError.textContent = err.message || "Image upload failed.";
      modalError.hidden = false;
    } finally {
      uploadBtn.disabled = false;
      uploadBtn.textContent = "Upload";
    }
  });

  document.getElementById("popupModalSaveBtn")?.addEventListener("click", async () => {
    modalError.hidden = true;
    const weekdays = Array.from(weekdaysRow.querySelectorAll("input[type='checkbox']:checked")).map((cb) => Number(cb.value));
    const payload = {
      internalName: internalNameInput.value.trim(),
      enabled: enabledCheck.checked,
      source: selectedSource,
      announcementId: annSelect.value,
      planId: planSelect.value,
      tag: tagInput.value.trim(),
      frequency: freqSelect.value,
      title: titleInput.value.trim(),
      message: messageInput.value.trim(),
      image: imageUrlInput.value.trim(),
      ctaLabel: ctaLabelInput.value.trim(),
      ctaLink: ctaLinkInput.value.trim(),
      startDate: startDateInput.value,
      endDate: endDateInput.value,
      startTime: startTimeInput.value,
      endTime: endTimeInput.value,
      weekdays,
    };

    try {
      if (editingId) {
        await adminFetch(`/api/admin/popups/${encodeURIComponent(editingId)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        showToast("Popup updated.");
      } else {
        await adminFetch("/api/admin/popups", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        showToast("Popup created.");
      }
      closeModal();
      await loadPopups();
    } catch (err) {
      modalError.textContent = err.message || "Could not save popup.";
      modalError.hidden = false;
    }
  });
}

async function init() {
  const user = await initAdminShell("Site Popups", { subtitle: "Promotional & notice overlays" });
  if (user?.forbidden) return;
  canWrite = Array.isArray(user?.permissions) && user.permissions.includes("popups.write");
  if (addPopupBtn) addPopupBtn.hidden = !canWrite;
  bindEvents();
  await loadPopups();
}

init().catch((err) => showToast(err.message || "Failed to load popups.", "error"));
