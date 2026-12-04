/**
 * Status Page Script (status.html)
 * Loads status.json via api.js and renders overall banner, components,
 * active incidents, upcoming maintenance, and past incidents.
 */

import { getStatus } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const STATE_PRIORITY = ["operational", "maintenance", "degraded", "outage"];

const STATE_META = {
  operational: {
    label: "Operational",
    bannerText: "Status: All listed components operational",
    bannerClass: "overall-banner--operational",
    badgeClass: "badge-success",
  },
  maintenance: {
    label: "Under maintenance",
    bannerText: "Status: Scheduled maintenance in progress",
    bannerClass: "overall-banner--maintenance",
    badgeClass: "badge-warning",
  },
  degraded: {
    label: "Degraded performance",
    bannerText: "Status: Some components experiencing degraded performance",
    bannerClass: "overall-banner--degraded",
    badgeClass: "badge-warning",
  },
  outage: {
    label: "Outage",
    bannerText: "Status: Service outage reported",
    bannerClass: "overall-banner--outage",
    badgeClass: "badge-danger",
  },
};

function getStateInfo(state) {
  return STATE_META[state] || STATE_META.operational;
}

function getWorstState(components) {
  let worstIndex = 0;
  components.forEach((comp) => {
    const idx = STATE_PRIORITY.indexOf(comp.state);
    if (idx > worstIndex) worstIndex = idx;
  });
  return STATE_PRIORITY[worstIndex] || "operational";
}

function renderOverallBanner(components) {
  const banner = document.getElementById("overallStatusBanner");
  const titleEl = document.getElementById("overallStatusTitle");
  const badgeEl = document.getElementById("overallStatusBadge");
  if (!banner || !titleEl || !badgeEl) return;

  const worst = getWorstState(components);
  const info = getStateInfo(worst);
  banner.className = `overall-banner ${info.bannerClass}`;
  titleEl.textContent = info.bannerText;
  badgeEl.className = `badge ${info.badgeClass}`;
  badgeEl.textContent = info.label;
}

function renderComponents(components) {
  const listEl = document.getElementById("componentsList");
  const emptyEl = document.getElementById("componentsEmpty");
  if (!listEl || !emptyEl) return;

  if (!Array.isArray(components) || components.length === 0) {
    listEl.hidden = true;
    emptyEl.hidden = false;
    return;
  }

  listEl.hidden = false;
  emptyEl.hidden = true;
  listEl.innerHTML = components
    .map((comp) => {
      const info = getStateInfo(comp.state);
      return `
        <div class="component-row">
          <span class="component-name">${escapeHtml(comp.name)}</span>
          <span class="badge ${info.badgeClass}">${escapeHtml(info.label)}</span>
        </div>
      `;
    })
    .join("");
}

function renderIncidentList(listEl, emptyEl, incidents) {
  if (!listEl || !emptyEl) return;

  if (!Array.isArray(incidents) || incidents.length === 0) {
    listEl.innerHTML = "";
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;
  listEl.innerHTML = incidents
    .map((inc) => {
      const info = getStateInfo(inc.state);
      const updates = Array.isArray(inc.updates) ? inc.updates : [];
      const timeline = updates
        .map((u) => `<li><span class="mono">${escapeHtml(u.at)}</span> — ${escapeHtml(u.text)}</li>`)
        .join("");

      return `
        <article class="card incident-card">
          <div class="incident-head">
            <h3>${escapeHtml(inc.title)}</h3>
            <span class="badge ${info.badgeClass}">${escapeHtml(info.label)}</span>
          </div>
          <p class="muted-note mono">Started: ${escapeHtml(inc.startedAt || "")}${inc.resolvedAt ? ` · Resolved: ${escapeHtml(inc.resolvedAt)}` : ""}</p>
          ${timeline ? `<ul class="incident-updates">${timeline}</ul>` : ""}
        </article>
      `;
    })
    .join("");
}

function renderMaintenance(items) {
  const listEl = document.getElementById("maintenanceList");
  const emptyEl = document.getElementById("maintenanceEmpty");
  if (!listEl || !emptyEl) return;

  if (!Array.isArray(items) || items.length === 0) {
    listEl.innerHTML = "";
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;
  listEl.innerHTML = items
    .map(
      (item) => `
        <article class="card incident-card">
          <div class="incident-head">
            <h3>${escapeHtml(item.title)}</h3>
            <span class="badge badge-warning">Maintenance</span>
          </div>
          <p class="muted-note mono">${escapeHtml(item.startsAt || "")} — ${escapeHtml(item.endsAt || "")}</p>
          <p>${escapeHtml(item.note || "")}</p>
        </article>
      `
    )
    .join("");
}

async function initStatusPage() {
  initScrollReveals();

  try {
    const status = await getStatus();
    const updatedEl = document.getElementById("statusLastUpdated");
    if (updatedEl && status.updated) updatedEl.textContent = status.updated;

    const components = Array.isArray(status.components) ? status.components : [];
    const incidents = Array.isArray(status.incidents) ? status.incidents : [];
    const maintenance = Array.isArray(status.maintenance) ? status.maintenance : [];

    renderOverallBanner(components);
    renderComponents(components);
    renderIncidentList(
      document.getElementById("activeIncidentsList"),
      document.getElementById("activeIncidentsEmpty"),
      incidents.filter((i) => !i.resolvedAt)
    );
    renderMaintenance(maintenance);
    renderIncidentList(
      document.getElementById("pastIncidentsList"),
      document.getElementById("pastIncidentsEmpty"),
      incidents.filter((i) => Boolean(i.resolvedAt))
    );
  } catch {
    renderComponents([]);
    renderIncidentList(document.getElementById("activeIncidentsList"), document.getElementById("activeIncidentsEmpty"), []);
    renderMaintenance([]);
    renderIncidentList(document.getElementById("pastIncidentsList"), document.getElementById("pastIncidentsEmpty"), []);
  }
}

initStatusPage();
