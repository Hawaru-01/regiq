export const BOOTSTRAP_ADMIN_EMAIL = "colarjhon@gmail.com";

export const TRANSACTIONS = [
  "Transcript of Records (TOR)",
  "Certificate of Enrollment",
  "Certificate of Grades",
  "Good Moral Certificate",
  "Honorable Dismissal",
  "Correction of Student Records",
  "Other Registrar Inquiry"
];

export const WINDOW_IDS = ["window-1", "window-2", "window-3"];
export const WINDOW_NAMES = {
  "window-1": "Window 1",
  "window-2": "Window 2",
  "window-3": "Window 3"
};

export const PRIORITIES = [
  { value: "Regular", label: "Regular queue" },
  { value: "PWD", label: "Person with disability (subject to verification)" },
  { value: "Senior Citizen", label: "Senior citizen (subject to verification)" },
  { value: "Pregnant Client", label: "Pregnant client (subject to verification)" }
];

export const ACTIVE_STATUSES = ["Waiting", "Called", "Serving"];
export const FINISHED_STATUSES = ["Completed", "Skipped", "Cancelled"];

export function getTodayDateKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function formatManilaTime(ts) {
  if (!ts) return "—";
  const date = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatManilaDate(ts) {
  if (!ts) return getTodayDateKey();
  const date = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (Number.isNaN(date.getTime())) return getTodayDateKey();
  return date.toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function statusClass(status) {
  switch (status) {
    case "Waiting":
      return "badge-waiting";
    case "Called":
      return "badge-called";
    case "Serving":
      return "badge-serving";
    case "Completed":
      return "badge-completed";
    case "Skipped":
      return "badge-skipped";
    case "Cancelled":
      return "badge-cancelled";
    default:
      return "badge-waiting";
  }
}

export function isPriorityCategory(priority) {
  return priority && priority !== "Regular";
}

export function formatQueueNumber(seq) {
  return "R-" + String(seq).padStart(3, "0");
}

export function generateToken() {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const stamp = Date.now().toString(36).slice(-5).toUpperCase();
  return `RQ-${stamp}${rand}`;
}

export function renderQrSvg(payload, size = 145) {
  if (typeof window !== "undefined" && typeof window.qrcode === "function") {
    try {
      const qr = window.qrcode(0, "M");
      qr.addData(payload);
      qr.make();
      const count = qr.getModuleCount();
      const cell = size / (count + 4);
      let rects = "";
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            const x = ((c + 2) * cell).toFixed(2);
            const y = ((r + 2) * cell).toFixed(2);
            const w = (cell + 0.25).toFixed(2);
            rects += `<rect x="${x}" y="${y}" width="${w}" height="${w}" fill="#102a43"/>`;
          }
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR ticket code"><rect width="${size}" height="${size}" fill="#ffffff" rx="8"/>${rects}</svg>`;
    } catch {
      // Fall through to fallback
    }
  }
  return `<div class="qr-fallback"><span>▦</span><small>${esc(payload)}</small></div>`;
}

export function playCallChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [659.25, 880.0];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + idx * 0.18;
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  } catch {
    // Ignore autoplay blocks
  }
}

export function friendlyAuthError(err) {
  const code = err?.code || "";
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with that email address already exists.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Email or password is incorrect.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error. Please check your internet connection.";
    default:
      return err?.message || "Something went wrong. Please try again.";
  }
}

export function downloadCsv(filename, rows) {
  const escapeCell = (val) => {
    const s = String(val ?? "");
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const csv = rows.map((row) => row.map(escapeCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
