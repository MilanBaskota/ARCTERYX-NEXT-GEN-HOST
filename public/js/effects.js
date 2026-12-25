// Seasonal effects and easter eggs. Staff pick the effect in Admin > Settings.
import { getSettings } from "./api.js";

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const KEY = "arcteryx-fx-off";
const COLORS = {
  snow: ["#ffffff", "#cfe8ff"],
  confetti: ["#00d4aa", "#ff6b35", "#ffd23f", "#8b7bff"],
  lights: ["#ffd23f", "#ff9f1c", "#ff6b35"],
  creeper: ["#3fbf3f", "#1f7a1f", "#8fe28f"],
};

// Add dates here: [month, day] ranges. Tihar moves every year, so pick "Lights" by hand.
function autoEffect(now = new Date()) {
  const m = now.getMonth() + 1, d = now.getDate();
  if ((m === 12 && d === 31) || (m === 1 && d <= 2)) return "confetti";
  if ((m === 12 && d >= 10) || (m === 1 && d <= 7)) return "snow";
  return "off";
}

function run(kind, ms) {
  if (reduced || !COLORS[kind]) return null;
  const c = document.createElement("canvas");
  c.className = "fx-canvas";
  c.setAttribute("aria-hidden", "true");
  document.body.appendChild(c);
  const g = c.getContext("2d");
  const resize = () => { c.width = innerWidth; c.height = innerHeight; };
  resize();
  addEventListener("resize", resize);
  const up = kind === "lights";
  const bits = Array.from({ length: Math.min(90, innerWidth / 12) }, (_, i) => ({
    x: Math.random(), y: Math.random(), r: 1.5 + Math.random() * 2.5,
    v: 0.0006 + Math.random() * 0.0012, color: COLORS[kind][i % COLORS[kind].length],
  }));
  let frame;
  const draw = (t) => {
    g.clearRect(0, 0, c.width, c.height);
    for (const p of bits) {
      p.y = (p.y + (up ? -p.v : p.v) + 1) % 1;
      const x = p.x * c.width + Math.sin(t / 900 + p.r * 9) * 14;
      g.fillStyle = p.color;
      g.beginPath();
      if (kind === "snow" || up) g.arc(x, p.y * c.height, p.r, 0, 7);
      else g.rect(x, p.y * c.height, p.r * 2.4, p.r * 2.4);
      g.fill();
    }
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  const stop = () => { cancelAnimationFrame(frame); removeEventListener("resize", resize); c.remove(); };
  if (ms) setTimeout(stop, ms);
  return stop;
}

async function init() {
  let choice = "auto";
  try { choice = (await getSettings()).seasonalEffect || "auto"; } catch { /* keep auto */ }
  const kind = choice === "auto" ? autoEffect() : choice;
  const holiday = kind === "snow" || (choice === "auto" && kind === "confetti");
  if (holiday) document.documentElement.dataset.season = "xmas";
  let off = false;
  try { off = localStorage.getItem(KEY) === "1"; } catch { /* storage blocked */ }
  const stop = off ? null : run(kind);
  if (!stop) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-secondary btn-sm fx-off";
  btn.textContent = "Stop effects";
  btn.addEventListener("click", () => {
    stop(); btn.remove();
    try { localStorage.setItem(KEY, "1"); } catch { /* storage blocked */ }
  });
  document.body.appendChild(btn);
}

// Easter egg: type "creeper" anywhere outside a form field.
let typed = "";
addEventListener("keydown", (e) => {
  if (e.key.length !== 1 || e.target.closest("input, textarea, select")) return;
  typed = (typed + e.key.toLowerCase()).slice(-7);
  if (typed === "creeper") run("creeper", 5000);
});

init();
