import { getSettings, getStatus, getUptime } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const STATE_LABELS = {
  operational: { label: "Operational", cls: "state-pill--ok" },
  degraded: { label: "Degraded", cls: "state-pill--warn" },
  partial_outage: { label: "Partial outage", cls: "state-pill--warn" },
  major_outage: { label: "Major outage", cls: "state-pill--bad" },
  outage: { label: "Outage", cls: "state-pill--bad" },
  maintenance: { label: "Maintenance", cls: "state-pill--warn" },
};

function renderOverallBanner(components) {
  const banner = document.getElementById("statusOverallBanner");
  const title = document.getElementById("statusOverallTitle");
  if (!banner || !title) return;

  const states = (components || []).map((c) => c.state);
  const hasMajor = states.some((s) => s === "major_outage" || s === "outage");
  const hasWarn = states.some((s) => s === "degraded" || s === "partial_outage" || s === "maintenance");

  banner.classList.remove("status-banner--ok", "status-banner--warn", "status-banner--bad");
  if (hasMajor) {
    banner.classList.add("status-banner--bad");
    title.textContent = "Service disruption detected";
  } else if (hasWarn) {
    banner.classList.add("status-banner--warn");
    title.textContent = "Partial degradation or maintenance";
  } else {
    banner.classList.add("status-banner--ok");
    title.textContent = "All systems operational";
  }
}

function renderComponents(components) {
  const el = document.getElementById("statusComponents");
  if (!el) return;
  const list = Array.isArray(components) ? components : [];
  if (!list.length) {
    el.innerHTML = '<p class="muted-note">No components configured.</p>';
    return;
  }
  el.innerHTML = list
    .map((c) => {
      const meta = STATE_LABELS[c.state] || { label: c.state || "Unknown", cls: "" };
      return `
        <div class="status-component-row">
          <span>${escapeHtml(c.name)}</span>
          <span class="state-pill ${meta.cls}">${escapeHtml(meta.label)}</span>
        </div>
      `;
    })
    .join("");
}

function renderIncidents(incidents) {
  const activeEl = document.getElementById("activeIncidentsList");
  const pastEl = document.getElementById("pastIncidentsList");
  const list = Array.isArray(incidents) ? incidents : [];
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

  const active = list.filter((i) => i && i.status !== "resolved" && !i.resolvedAt);
  const past = list.filter((i) => {
    if (!i || (i.status !== "resolved" && !i.resolvedAt)) return false;
    const ts = Date.parse(i.resolvedAt || i.createdAt || "");
    return !Number.isFinite(ts) || ts >= thirtyDaysAgo;
  });

  if (activeEl) {
    activeEl.innerHTML = active.length
      ? active
          .map(
            (inc) => `
          <div class="incident-card">
            <div class="incident-head">
              <strong>${escapeHtml(inc.title)}</strong>
              <span class="badge">${escapeHtml(inc.status || "investigating")}</span>
            </div>
            <div class="incident-updates">
              ${(inc.updates || [])
                .map((u) => `<p class="muted-note">${escapeHtml(u.at || "")} &middot; ${escapeHtml(u.message || u.text || "")}</p>`)
                .join("")}
            </div>
          </div>
        `
          )
          .join("")
      : '<p class="muted-note">No active incidents.</p>';
  }

  if (pastEl) {
    pastEl.innerHTML = past.length
      ? past
          .map(
            (inc) => `
          <div class="incident-card">
            <div class="incident-head">
              <strong>${escapeHtml(inc.title)}</strong>
              <span class="state-pill state-pill--ok">Resolved</span>
            </div>
            <p class="muted-note">${escapeHtml(inc.resolvedAt || inc.createdAt || "")}</p>
          </div>
        `
          )
          .join("")
      : '<p class="muted-note">No incidents in the last 30 days.</p>';
  }
}

function renderMaintenance(items) {
  const el = document.getElementById("maintenanceList");
  if (!el) return;
  const list = Array.isArray(items) ? items : [];
  el.innerHTML = list.length
    ? list
        .map(
          (m) => `
        <div class="incident-card">
          <strong>${escapeHtml(m.title)}</strong>
          <p class="muted-note">${escapeHtml(m.scheduledFor || m.startsAt || "")} &middot; ${escapeHtml(m.message || m.note || "")}</p>
        </div>
      `
        )
        .join("")
    : '<p class="muted-note">No upcoming maintenance scheduled.</p>';
}

function renderUptime(uptime) {
  const badge = document.getElementById("uptimeOverallBadge");
  const note = document.getElementById("uptimeSummaryNote");
  const grid = document.getElementById("uptimeBarsGrid");
  if (!badge || !note || !grid) return;

  if (!uptime || uptime.collecting) {
    const days = uptime?.daysRecorded || 0;
    badge.textContent = "Collecting data";
    note.textContent = `Collecting data (${days} of 7 days recorded). Uptime percentages appear once 7 days of real checks are recorded.`;
    grid.hidden = true;
    return;
  }

  badge.textContent = `${uptime.overallPct}% (${uptime.daysRecorded}d)`;
  note.textContent = `Computed from real recorded self-checks over ${uptime.daysRecorded} day(s).`;
  grid.hidden = false;
  grid.innerHTML = (uptime.days || [])
    .slice(-90)
    .map((d) => {
      const cls = d.pct >= 99 ? "uptime-bar--ok" : d.pct >= 95 ? "uptime-bar--warn" : "uptime-bar--bad";
      return `<span class="uptime-bar ${cls}" title="${escapeHtml(d.date)}: ${escapeHtml(String(d.pct))}%"></span>`;
    })
    .join("");
}

async function init() {
  initScrollReveals();
  const [statusRes, uptimeRes, settingsRes] = await Promise.allSettled([getStatus(), getUptime(), getSettings()]);

  if (statusRes.status === "fulfilled" && statusRes.value) {
    const st = statusRes.value;
    const updEl = document.getElementById("statusLastUpdated");
    if (updEl) updEl.textContent = st.updated ? new Date(st.updated).toLocaleString("en-GB") : "—";
    renderOverallBanner(st.components);
    renderComponents(st.components);
    renderIncidents(st.incidents);
    renderMaintenance(st.maintenance);
  }

  renderUptime(uptimeRes.status === "fulfilled" ? uptimeRes.value : null);

  const discordBtn = document.getElementById("statusDiscordBtn");
  const discordUrl = settingsRes.status === "fulfilled" ? String(settingsRes.value?.discordUrl || "").trim() : "";
  if (discordBtn && /^https?:\/\//i.test(discordUrl)) {
    discordBtn.href = discordUrl;
    discordBtn.hidden = false;
  }
}

init();
