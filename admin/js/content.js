import { adminFetch } from "./adminFetch.js";
import { confirmModal } from "./confirm.js";
import { escapeHtml } from "./escape.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const LABELS = {
  faq: "FAQ",
  articles: "Articles",
  posts: "Posts",
  announcements: "Announcements",
  status: "Status page",
};

let activeSection = "faq";
let faqItems = [];
let faqDirty = false;
let faqSearch = "";
let editingFaqIdx = -1;

const tabsEl = document.getElementById("contentTabs");
const errorBox = document.getElementById("contentErrorBox");
const heading = document.getElementById("sectionHeading");
const editor = document.getElementById("contentJsonEditor");
const faqManagerPanel = document.getElementById("faqManagerPanel");
const jsonEditorPanel = document.getElementById("jsonEditorPanel");
const faqGroupsContainer = document.getElementById("faqGroupsContainer");
const faqSearchInput = document.getElementById("faqSearchInput");
const faqUnsavedText = document.getElementById("faqUnsavedText");

const faqModalBackdrop = document.getElementById("faqModalBackdrop");
const faqModalTitle = document.getElementById("faqModalTitle");
const faqModalError = document.getElementById("faqModalError");
const faqCatInput = document.getElementById("faqCatInput");
const faqPublishedCheck = document.getElementById("faqPublishedCheck");
const faqQuestionInput = document.getElementById("faqQuestionInput");
const faqAnswerInput = document.getElementById("faqAnswerInput");
const faqPreviewQ = document.getElementById("faqPreviewQ");
const faqPreviewA = document.getElementById("faqPreviewA");

function setFaqDirty(dirty) {
  faqDirty = dirty;
  if (faqUnsavedText) faqUnsavedText.hidden = !dirty;
}

function makeSlug(text, fallback = "faq-item") {
  const slug = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return slug || fallback;
}

function renderFaqList() {
  const q = faqSearch.toLowerCase();
  const indexed = faqItems.map((item, idx) => ({ item, idx })).filter(({ item }) => {
    if (!q) return true;
    return `${item.category || "General"} ${item.question || ""} ${item.answer || ""}`.toLowerCase().includes(q);
  });

  if (!indexed.length) {
    faqGroupsContainer.innerHTML = '<p class="muted-text">No FAQ items match.</p>';
    return;
  }

  const byCat = new Map();
  for (const entry of indexed) {
    const cat = entry.item.category || "General";
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(entry);
  }

  faqGroupsContainer.innerHTML = "";
  for (const [cat, entries] of byCat.entries()) {
    const group = document.createElement("div");
    group.className = "faq-cat-group";
    const h3 = document.createElement("h3");
    h3.className = "faq-cat-title";
    h3.textContent = `${cat} (${entries.length})`;
    group.appendChild(h3);

    entries.forEach(({ item, idx }) => {
      const row = document.createElement("div");
      row.className = "faq-item-row";

      const info = document.createElement("div");
      const pubBadge = item.published !== false
        ? '<span class="status-pill status-pill--answered">Published</span>'
        : '<span class="status-pill status-pill--closed">Draft</span>';
      info.innerHTML = `
        <strong>${escapeHtml(item.question)}</strong> ${pubBadge}
        <p class="muted-text">${escapeHtml(String(item.answer || "").slice(0, 140))}${String(item.answer || "").length > 140 ? "..." : ""}</p>
      `;
      row.appendChild(info);

      const actions = document.createElement("div");
      actions.className = "action-row";

      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "btn btn-secondary btn-sm";
      upBtn.textContent = "▲";
      upBtn.disabled = idx <= 0;
      upBtn.addEventListener("click", () => {
        const [moved] = faqItems.splice(idx, 1);
        faqItems.splice(idx - 1, 0, moved);
        setFaqDirty(true);
        renderFaqList();
      });

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "btn btn-secondary btn-sm";
      downBtn.textContent = "▼";
      downBtn.disabled = idx >= faqItems.length - 1;
      downBtn.addEventListener("click", () => {
        const [moved] = faqItems.splice(idx, 1);
        faqItems.splice(idx + 1, 0, moved);
        setFaqDirty(true);
        renderFaqList();
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-sm";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => openFaqModal(idx));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", async () => {
        const ok = await confirmModal({
          title: "Delete FAQ item",
          message: `Delete "${item.question}"?`,
          confirmLabel: "Delete",
          danger: true,
        });
        if (!ok) return;
        faqItems.splice(idx, 1);
        setFaqDirty(true);
        renderFaqList();
      });

      actions.append(upBtn, downBtn, editBtn, delBtn);
      row.appendChild(actions);
      group.appendChild(row);
    });

    faqGroupsContainer.appendChild(group);
  }
}

function updateFaqPreview() {
  faqPreviewQ.textContent = faqQuestionInput.value.trim() || "Question preview";
  faqPreviewA.textContent = faqAnswerInput.value.trim() || "Answer preview";
}

function openFaqModal(idx = -1) {
  editingFaqIdx = idx;
  faqModalError.hidden = true;
  const item = idx >= 0 ? faqItems[idx] : null;
  faqModalTitle.textContent = item ? "Edit FAQ item" : "Add FAQ item";
  faqCatInput.value = item?.category || "General";
  faqPublishedCheck.checked = item ? item.published !== false : true;
  faqQuestionInput.value = item?.question || "";
  faqAnswerInput.value = item?.answer || "";
  updateFaqPreview();
  faqModalBackdrop.hidden = false;
}

function closeFaqModal() {
  faqModalBackdrop.hidden = true;
  editingFaqIdx = -1;
}

async function loadSection() {
  errorBox.hidden = true;
  const isFaq = activeSection === "faq";
  faqManagerPanel.hidden = !isFaq;
  jsonEditorPanel.hidden = isFaq;
  heading.textContent = LABELS[activeSection] || activeSection;

  const res = await adminFetch(`/api/admin/content/${encodeURIComponent(activeSection)}`, { method: "GET" });
  if (isFaq) {
    faqItems = Array.isArray(res.data)
      ? res.data.map((it, idx) => ({
          ...it,
          category: it.category || "General",
          order: Number.isInteger(it.order) ? it.order : idx,
          published: it.published !== false,
        }))
      : [];
    setFaqDirty(false);
    renderFaqList();
  } else {
    editor.value = JSON.stringify(res.data, null, 2);
  }
}

function bindEvents() {
  window.addEventListener("beforeunload", (e) => {
    if (faqDirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  tabsEl.querySelectorAll("[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeSection = btn.getAttribute("data-section");
      tabsEl.querySelectorAll("[data-section]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      loadSection().catch((err) => {
        errorBox.textContent = err.message || "Failed to load section.";
        errorBox.hidden = false;
      });
    });
  });

  faqSearchInput?.addEventListener("input", () => {
    faqSearch = faqSearchInput.value.trim();
    renderFaqList();
  });

  document.getElementById("addFaqBtn")?.addEventListener("click", () => openFaqModal(-1));
  document.getElementById("faqModalCloseBtn")?.addEventListener("click", closeFaqModal);
  document.getElementById("faqModalCancelBtn")?.addEventListener("click", closeFaqModal);
  [faqQuestionInput, faqAnswerInput].forEach((el) => el?.addEventListener("input", updateFaqPreview));

  document.getElementById("faqModalSaveBtn")?.addEventListener("click", () => {
    faqModalError.hidden = true;
    const category = faqCatInput.value.trim() || "General";
    const question = faqQuestionInput.value.trim();
    const answer = faqAnswerInput.value.trim();
    const published = faqPublishedCheck.checked;
    if (!question || !answer) {
      faqModalError.textContent = "Question and answer are required.";
      faqModalError.hidden = false;
      return;
    }

    if (editingFaqIdx >= 0) {
      faqItems[editingFaqIdx] = { ...faqItems[editingFaqIdx], category, question, answer, published };
    } else {
      let baseId = makeSlug(question);
      let id = baseId;
      let n = 2;
      const existing = new Set(faqItems.map((x) => x.id));
      while (existing.has(id)) {
        id = `${baseId.slice(0, 50)}-${n}`;
        n += 1;
      }
      faqItems.push({ id, category, question, answer, published, order: faqItems.length });
    }
    setFaqDirty(true);
    closeFaqModal();
    renderFaqList();
  });

  document.getElementById("saveFaqBtn")?.addEventListener("click", async () => {
    errorBox.hidden = true;
    const payload = faqItems.map((item, idx) => ({ ...item, order: idx }));
    try {
      const res = await adminFetch("/api/admin/content/faq", {
        method: "PUT",
        body: JSON.stringify({ data: payload }),
      });
      faqItems = Array.isArray(res.data) ? res.data : payload;
      setFaqDirty(false);
      renderFaqList();
      showToast("FAQ saved.");
    } catch (err) {
      errorBox.textContent = err.message || "Could not save FAQ.";
      errorBox.hidden = false;
    }
  });

  document.getElementById("reloadContentBtn")?.addEventListener("click", () => {
    loadSection().catch((err) => {
      errorBox.textContent = err.message || "Failed to reload.";
      errorBox.hidden = false;
    });
  });

  document.getElementById("saveContentBtn")?.addEventListener("click", async () => {
    errorBox.hidden = true;
    let parsed;
    try {
      parsed = JSON.parse(editor.value);
    } catch {
      errorBox.textContent = "Invalid JSON syntax.";
      errorBox.hidden = false;
      return;
    }
    try {
      const res = await adminFetch(`/api/admin/content/${encodeURIComponent(activeSection)}`, {
        method: "PUT",
        body: JSON.stringify({ data: parsed }),
      });
      editor.value = JSON.stringify(res.data, null, 2);
      showToast(`${LABELS[activeSection]} saved.`);
    } catch (err) {
      errorBox.textContent = err.message || "Could not save content.";
      errorBox.hidden = false;
    }
  });
}

async function init() {
  const user = await initAdminShell("Content", { subtitle: "FAQ, articles, posts & status" });
  if (user?.forbidden) return;
  bindEvents();
  await loadSection();
}

init().catch((err) => showToast(err.message || "Failed to load content.", "error"));
