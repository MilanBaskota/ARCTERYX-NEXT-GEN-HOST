import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const lastExportText = document.getElementById("lastExportText");

async function loadStatus() {
  const data = await adminFetch("/api/admin/backup/status", { method: "GET" });
  lastExportText.textContent = data.lastExportAt
    ? `Last export: ${new Date(data.lastExportAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}`
    : "Last export: never";
}

async function init() {
  await initAdminShell("Backups");
  document.getElementById("downloadExportBtn").addEventListener("click", () => {
    window.location.href = "/api/admin/backup/export";
    setTimeout(() => {
      loadStatus().catch(() => {});
    }, 800);
  });
  await loadStatus();
}

init().catch((err) => showToast(err.message || "Failed to load backup status.", "error"));
