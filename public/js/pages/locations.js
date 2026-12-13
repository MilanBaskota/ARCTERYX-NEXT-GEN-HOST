import { getLocations, pingEdge } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function rateLatency(avgMs) {
  if (avgMs <= 50) return { label: "Excellent", cls: "badge-brand" };
  if (avgMs <= 100) return { label: "Good", cls: "badge-brand" };
  if (avgMs <= 180) return { label: "Moderate", cls: "" };
  return { label: "High", cls: "" };
}

function renderLocations(items) {
  const listEl = document.getElementById("locationsList");
  const emptyEl = document.getElementById("locationsEmpty");
  if (!listEl || !emptyEl) return;

  const arr = Array.isArray(items) ? items : [];
  emptyEl.hidden = arr.length > 0;
  listEl.innerHTML = arr
    .map(
      (loc) => `
      <article class="card location-card">
        <div class="location-card-head">
          <h2>${escapeHtml(loc.cityCountry || "Node")}</h2>
          <span class="badge badge-brand">Active</span>
        </div>
        <p>${escapeHtml(loc.note || "")}</p>
        <p class="muted-note">Hosts: Minecraft Java &amp; Bedrock servers</p>
      </article>
    `
    )
    .join("");
}

async function runPingTest() {
  const btn = document.getElementById("pingTestBtn");
  const box = document.getElementById("pingResultsBox");
  const badge = document.getElementById("pingRatingBadge");
  const note = document.getElementById("pingStatusNote");
  const bestEl = document.getElementById("pingBest");
  const avgEl = document.getElementById("pingAvg");
  const jitterEl = document.getElementById("pingJitter");

  btn.disabled = true;
  btn.textContent = "Testing (0/10)...";
  badge.hidden = true;

  const samples = [];
  try {
    for (let i = 0; i < 10; i += 1) {
      btn.textContent = `Testing (${i + 1}/10)...`;
      const ms = await pingEdge();
      if (i > 0) samples.push(ms); // discard first sample (connection setup)
    }

    const best = Math.min(...samples);
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
    let diffSum = 0;
    for (let i = 1; i < samples.length; i += 1) {
      diffSum += Math.abs(samples[i] - samples[i - 1]);
    }
    const jitter = samples.length > 1 ? diffSum / (samples.length - 1) : 0;

    bestEl.textContent = `${best.toFixed(1)} ms`;
    avgEl.textContent = `${avg.toFixed(1)} ms`;
    jitterEl.textContent = `${jitter.toFixed(1)} ms`;
    box.hidden = false;

    const rating = rateLatency(avg);
    badge.textContent = rating.label;
    badge.className = `badge ${rating.cls}`.trim();
    badge.hidden = false;
    note.textContent = "Measured latency to the ARCTERYX network edge; in-game ping depends on your ISP.";
  } catch {
    note.textContent = "Could not complete ping test right now. Please try again in a moment.";
  } finally {
    btn.disabled = false;
    btn.textContent = "Test your ping";
  }
}

async function init() {
  initScrollReveals();
  try {
    renderLocations(await getLocations());
  } catch {
    renderLocations([]);
  }
  document.getElementById("pingTestBtn")?.addEventListener("click", runPingTest);
}

init();
