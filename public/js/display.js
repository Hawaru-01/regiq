import {
  collection,
  doc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase-config.js";
import {
  WINDOW_IDS,
  WINDOW_NAMES,
  esc,
  playCallChime
} from "./shared.js";

const $ = (id) => document.getElementById(id);

let soundEnabled = false;
let windowsMap = {};
let prevNumbers = {};

function updateClock() {
  const now = new Date();
  $("clockText").textContent = now.toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  $("dateText").textContent = now.toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila",
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}
updateClock();
setInterval(updateClock, 1000);

$("soundToggleBtn").addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  $("soundToggleBtn").textContent = soundEnabled ? "Sound: On" : "Sound: Off (Click to enable)";
  if (soundEnabled) playCallChime();
});

function renderDisplay() {
  $("displayGrid").innerHTML = WINDOW_IDS.map((wid) => {
    const w = windowsMap[wid] || { name: WINDOW_NAMES[wid], status: "open", currentNumber: null };
    const isServing = Boolean(w.currentNumber);
    const statusLabel =
      w.status === "closed"
        ? '<span class="badge badge-cancelled">Closed</span>'
        : w.status === "paused"
          ? '<span class="badge badge-waiting">Paused</span>'
          : '<span class="badge badge-completed">Open</span>';

    return `
      <div class="disp-card ${isServing ? "active" : ""}">
        <div class="row-between">
          <div class="disp-win">${esc(w.name)}</div>
          ${statusLabel}
        </div>
        <div>
          <div class="disp-num ${isServing ? "" : "idle"}">${esc(w.currentNumber || "—")}</div>
        </div>
        <div class="disp-tx">${isServing ? esc(w.currentTransaction || "Please proceed to counter") : w.status === "open" ? "Ready for next client" : "Counter unavailable"}</div>
      </div>
    `;
  }).join("");
}

onSnapshot(collection(db, "windows"), (snap) => {
  let changed = false;
  windowsMap = {};
  snap.forEach((d) => {
    const data = d.data();
    windowsMap[d.id] = { id: d.id, ...data };
    if (data.currentNumber && prevNumbers[d.id] !== data.currentNumber) {
      changed = true;
    }
    prevNumbers[d.id] = data.currentNumber || null;
  });
  renderDisplay();
  if (changed && soundEnabled) playCallChime();
  $("connPill").textContent = "● Live";
  $("connPill").className = "pill";
}, () => {
  $("connPill").textContent = "● Sync Error";
  $("connPill").className = "pill offline";
});

onSnapshot(doc(db, "queue_settings", "config"), (snap) => {
  if (!snap.exists()) return;
  const cfg = snap.data();
  if (cfg.officeHours) $("hoursText").textContent = cfg.officeHours;
  const msg = (cfg.announcement || "").trim();
  if (!msg) {
    $("dispAnnounce").classList.add("hidden");
  } else {
    $("dispAnnounce").classList.remove("hidden");
    $("dispAnnounce").innerHTML = `<strong>Registrar Announcement:</strong> <span>${esc(msg)}</span>`;
  }
});

renderDisplay();
