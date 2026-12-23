import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { auth, db } from "./firebase-config.js";
import {
  ACTIVE_STATUSES,
  WINDOW_IDS,
  WINDOW_NAMES,
  esc,
  formatManilaDate,
  formatManilaTime,
  formatQueueNumber,
  friendlyAuthError,
  generateToken,
  getTodayDateKey,
  playCallChime,
  renderQrSvg,
  statusClass
} from "./shared.js";

const $ = (id) => document.getElementById(id);

let currentUser = null;
let currentProfile = null;
let userTickets = [];
let windowsMap = {};
let queueConfig = {
  announcement: "",
  defaultEstimate: "15–25 minutes"
};
let unsubTickets = null;
let lastKnownStatusByTicket = {};

$("todayLabel").textContent = `Registrar Services · ${formatManilaDate(new Date())}`;

function showAlert(id, msg, type = "error") {
  const el = $(id);
  if (!el) return;
  el.textContent = msg;
  el.className = "alert " + type;
}

function clearAlert(id) {
  const el = $(id);
  if (!el) return;
  el.className = "alert";
  el.textContent = "";
}

function showPage(name) {
  document.querySelectorAll('[id^="page-"]').forEach((x) => x.classList.add("hidden"));
  $("page-" + name).classList.remove("hidden");
  document.querySelectorAll(".navbtn").forEach((b) => {
    b.classList.toggle("active", b.dataset.page === name);
  });
  if (name === "register") prepareRegister();
  if (name === "monitor") renderMonitor();
}

document.querySelectorAll(".navbtn").forEach((b) => {
  b.addEventListener("click", () => showPage(b.dataset.page));
});

function activeTicketForToday() {
  const today = getTodayDateKey();
  return userTickets.find(
    (t) => t.dateKey === today && ACTIVE_STATUSES.includes(t.status)
  ) || null;
}

function renderTicketCard(t) {
  const verifiedBadge =
    t.priority !== "Regular"
      ? t.priorityVerified
        ? '<span class="badge badge-verified">Priority Verified</span>'
        : '<span class="badge badge-priority">Priority Pending Verification</span>'
      : "";

  const notesHtml = t.notes
    ? `<div class="notice" style="margin-top:14px;margin-bottom:0"><b>Registrar note:</b> ${esc(t.notes)}</div>`
    : "";

  return `
    <div class="ticket">
      <div class="ticket-top">
        <div>
          <b>REGIQ DIGITAL QUEUE TICKET</b><br>
          <small>Marikina Polytechnic College · Registrar</small>
        </div>
        <div class="row">
          ${verifiedBadge}
          <span class="badge ${statusClass(t.status)}">${esc(t.status)}</span>
        </div>
      </div>
      <div class="ticket-body">
        <div>
          <small class="hint">YOUR QUEUE NUMBER</small>
          <div class="queue-no">${esc(t.number)}</div>
          <div class="hint">${esc(t.transaction)}</div>
          <div class="ticket-meta">
            <div><small>Assigned window</small><b>${esc(t.assignedWindow)}</b></div>
            <div><small>Estimated waiting time</small><b>${esc(t.estimate || queueConfig.defaultEstimate)}</b></div>
            <div><small>Priority category</small><b>${esc(t.priority)}</b></div>
            <div><small>Issued</small><b>${esc(t.dateKey)} · ${formatManilaTime(t.createdAt)}</b></div>
          </div>
          ${notesHtml}
        </div>
        <div class="qrbox">
          ${renderQrSvg(t.token, 138)}
          <small style="margin-top:6px;display:block;font-weight:700;color:var(--navy)">${esc(t.token)}</small>
        </div>
      </div>
    </div>
    <p class="hint" style="margin-top:10px">Present this QR ticket when called or scanned at the Registrar window.</p>
  `;
}

function renderWindowsStrip() {
  const strip = $("liveWindowsStrip");
  if (!strip) return;
  strip.innerHTML = WINDOW_IDS.map((wid) => {
    const w = windowsMap[wid] || { name: WINDOW_NAMES[wid], status: "open", currentNumber: null };
    const statusText = w.status === "closed" ? "Closed" : w.status === "paused" ? "Paused" : "Open";
    const num = w.currentNumber || "—";
    const sub = w.currentTransaction ? esc(w.currentTransaction) : statusText;
    return `
      <div class="stat">
        <small>${esc(w.name)} · ${esc(statusText)}</small>
        <strong>${esc(num)}</strong>
        <span class="hint">${sub}</span>
      </div>
    `;
  }).join("");
}

function renderAnnouncement() {
  const el = $("announcementBanner");
  const msg = (queueConfig.announcement || "").trim();
  if (!msg) {
    el.classList.add("hidden");
    el.innerHTML = "";
  } else {
    el.classList.remove("hidden");
    el.innerHTML = `<strong>Registrar Notice:</strong> <span>${esc(msg)}</span>`;
  }
}

function prepareRegister() {
  clearAlert("ticketAlert");
  if (!currentUser) {
    showAlert("ticketAlert", "Please sign in first before requesting a queue ticket.");
    $("registerForm").classList.add("hidden");
    $("ticketResult").classList.add("hidden");
    return;
  }

  $("clientName").value = currentProfile?.name || currentUser.displayName || currentUser.email;
  $("clientStudentId").value = currentProfile?.studentId || "—";

  const active = activeTicketForToday();
  if (active) {
    $("registerForm").classList.add("hidden");
    $("ticketResult").innerHTML =
      `<div class="notice">You already have an active ticket for today. Live updates appear on <b>My queue</b>.</div>` +
      renderTicketCard(active) +
      `<div class="row" style="margin-top:14px"><button class="btn" id="jumpMonitorBtn">Open My queue</button></div>`;
    $("ticketResult").classList.remove("hidden");
    $("jumpMonitorBtn")?.addEventListener("click", () => showPage("monitor"));
  } else {
    $("registerForm").classList.remove("hidden");
    $("ticketResult").classList.add("hidden");
  }
}

function renderMonitor() {
  renderWindowsStrip();
  clearAlert("monitorAlert");

  if (!currentUser) {
    $("monitorContent").innerHTML = `
      <div class="empty">
        <div class="symbol">▤</div>
        <b>Sign in required</b>
        <p class="hint">Sign in to your account to request and track your live Registrar ticket.</p>
        <button class="btn" id="monitorSignInBtn">Go to Account</button>
      </div>`;
    $("monitorSignInBtn")?.addEventListener("click", () => showPage("account"));
    $("historySection").classList.add("hidden");
    return;
  }

  const active = activeTicketForToday();
  if (!active) {
    $("monitorContent").innerHTML = `
      <div class="empty">
        <div class="symbol">▤</div>
        <b>No active ticket for today</b>
        <p class="hint">Request a Registrar queue ticket to monitor live calls in real time.</p>
        <button class="btn" id="monitorGetTicketBtn">Get a ticket</button>
      </div>`;
    $("monitorGetTicketBtn")?.addEventListener("click", () => showPage("register"));
  } else {
    const canCancel = active.status === "Waiting" || active.status === "Called";
    const callCallout =
      active.status === "Called"
        ? `<div class="alert info" style="display:block"><b>Your number ${esc(active.number)} is being called!</b> Please proceed to <b>${esc(active.assignedWindow)}</b> now.</div>`
        : active.status === "Serving"
          ? `<div class="alert success" style="display:block"><b>Now serving at ${esc(active.assignedWindow)}.</b></div>`
          : "";

    $("monitorContent").innerHTML = `
      ${callCallout}
      <div class="stats">
        <div class="stat"><small>QUEUE STATUS</small><strong style="font-size:18px">${esc(active.status)}</strong></div>
        <div class="stat"><small>ESTIMATED WAIT</small><strong style="font-size:18px">${esc(active.estimate || queueConfig.defaultEstimate)}</strong></div>
        <div class="stat"><small>SERVICE WINDOW</small><strong style="font-size:18px">${esc(active.assignedWindow)}</strong></div>
      </div>
      ${renderTicketCard(active)}
      <div class="row" style="margin-top:14px">
        ${canCancel ? `<button class="btn danger" id="cancelTicketBtn">Cancel ticket</button>` : ""}
      </div>`;

    $("cancelTicketBtn")?.addEventListener("click", () => cancelTicket(active.id));
  }

  const past = userTickets.filter((t) => !active || t.id !== active.id).slice(0, 10);
  if (past.length > 0) {
    $("historySection").classList.remove("hidden");
    $("historyList").innerHTML = `
      <table>
        <thead>
          <tr><th>Queue #</th><th>Transaction</th><th>Window</th><th>Date</th><th>Status</th></tr>
        </thead>
        <tbody>
          ${past
            .map(
              (t) => `
            <tr>
              <td><b>${esc(t.number)}</b></td>
              <td>${esc(t.transaction)}</td>
              <td>${esc(t.assignedWindow)}</td>
              <td>${esc(t.dateKey)}</td>
              <td><span class="badge ${statusClass(t.status)}">${esc(t.status)}</span></td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>`;
  } else {
    $("historySection").classList.add("hidden");
  }
}

async function cancelTicket(ticketId) {
  clearAlert("monitorAlert");
  const btn = $("cancelTicketBtn");
  if (btn) btn.disabled = true;
  try {
    await updateDoc(doc(db, "tickets", ticketId), {
      status: "Cancelled",
      updatedAt: serverTimestamp()
    });
    showAlert("monitorAlert", "Your ticket has been cancelled.", "success");
  } catch (err) {
    showAlert("monitorAlert", err?.message || "Could not cancel ticket.");
    if (btn) btn.disabled = false;
  }
}

function pickAssignedWindow(pref) {
  if (pref && pref !== "Auto-assigned") return pref;
  const openWindows = WINDOW_IDS.filter(
    (id) => !windowsMap[id] || windowsMap[id].status === "open"
  );
  if (openWindows.length === 0) return "Window 1";
  const idle = openWindows.find((id) => !windowsMap[id]?.currentNumber);
  const chosen = idle || openWindows[Math.floor(Math.random() * openWindows.length)];
  return WINDOW_NAMES[chosen] || "Window 1";
}

$("registerBtn").addEventListener("click", async () => {
  clearAlert("authAlert");
  const name = $("regName").value.trim();
  const studentId = $("regId").value.trim();
  const email = $("regEmail").value.trim().toLowerCase();
  const mobile = $("regMobile").value.trim();
  const pass = $("regPass").value;

  if (!name || !studentId || !email || mobile.length < 7 || pass.length < 6) {
    showAlert("authAlert", "Complete all fields. Mobile must be valid and password at least 6 characters.");
    return;
  }

  const btn = $("registerBtn");
  btn.disabled = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: name });
    await setDoc(doc(db, "users", cred.user.uid), {
      uid: cred.user.uid,
      name,
      studentId,
      email,
      mobile,
      role: "student",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    showAlert("authAlert", "Account created and signed in.", "success");
  } catch (err) {
    showAlert("authAlert", friendlyAuthError(err));
  } finally {
    btn.disabled = false;
  }
});

$("loginBtn").addEventListener("click", async () => {
  clearAlert("authAlert");
  const email = $("loginEmail").value.trim().toLowerCase();
  const pass = $("loginPass").value;
  if (!email || !pass) {
    showAlert("authAlert", "Enter your email and password.");
    return;
  }
  const btn = $("loginBtn");
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (err) {
    showAlert("authAlert", friendlyAuthError(err));
  } finally {
    btn.disabled = false;
  }
});

async function handleSignOut() {
  await signOut(auth);
}
$("signOutBtn").addEventListener("click", handleSignOut);
$("headerSignOutBtn").addEventListener("click", handleSignOut);
$("goTicketBtn").addEventListener("click", () => showPage("register"));
$("goMonitorBtn").addEventListener("click", () => showPage("monitor"));

$("saveProfileBtn").addEventListener("click", async () => {
  if (!currentUser) return;
  clearAlert("profileAlert");
  const name = $("profName").value.trim();
  const studentId = $("profId").value.trim();
  const mobile = $("profMobile").value.trim();
  if (!name || !studentId || mobile.length < 7) {
    showAlert("profileAlert", "Name, Student ID, and valid mobile number are required.");
    return;
  }
  const btn = $("saveProfileBtn");
  btn.disabled = true;
  try {
    const ref = doc(db, "users", currentUser.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name,
        studentId,
        mobile,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(ref, {
        uid: currentUser.uid,
        name,
        studentId,
        email: currentUser.email,
        mobile,
        role: "student",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    currentProfile = { ...(currentProfile || {}), name, studentId, mobile };
    $("userLabel").textContent = name;
    showAlert("profileAlert", "Profile updated.", "success");
  } catch (err) {
    showAlert("profileAlert", err?.message || "Failed to update profile.");
  } finally {
    btn.disabled = false;
  }
});

$("createTicketBtn").addEventListener("click", async () => {
  clearAlert("ticketAlert");
  if (!currentUser) {
    prepareRegister();
    return;
  }
  if (activeTicketForToday()) {
    prepareRegister();
    return;
  }
  const transaction = $("transaction").value;
  if (!transaction) {
    showAlert("ticketAlert", "Please select a Registrar transaction.");
    return;
  }

  const btn = $("createTicketBtn");
  btn.disabled = true;
  const dateKey = getTodayDateKey();
  const counterRef = doc(db, "counters", dateKey);
  const ticketRef = doc(collection(db, "tickets"));
  const windowPreference = $("windowPref").value;
  const assignedWindow = pickAssignedWindow(windowPreference);
  const priority = $("priority").value;
  const token = generateToken();

  try {
    let issuedSeq = 1;
    await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      if (counterSnap.exists()) {
        issuedSeq = (counterSnap.data().lastSeq || 0) + 1;
        tx.update(counterRef, {
          lastSeq: issuedSeq,
          updatedAt: serverTimestamp()
        });
      } else {
        issuedSeq = 1;
        tx.set(counterRef, {
          lastSeq: 1,
          updatedAt: serverTimestamp()
        });
      }

      tx.set(ticketRef, {
        number: formatQueueNumber(issuedSeq),
        seq: issuedSeq,
        dateKey,
        userId: currentUser.uid,
        clientName: currentProfile?.name || currentUser.displayName || currentUser.email,
        studentId: currentProfile?.studentId || "",
        clientEmail: currentUser.email || "",
        clientMobile: currentProfile?.mobile || "",
        transaction,
        windowPreference,
        assignedWindow,
        priority,
        priorityVerified: false,
        status: "Waiting",
        token,
        estimate: queueConfig.defaultEstimate || "15–25 minutes",
        notes: "",
        source: "online",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        calledAt: null,
        completedAt: null,
        handledByUid: null,
        handledByName: null
      });
    });

    showAlert("ticketAlert", `Ticket ${formatQueueNumber(issuedSeq)} issued!`, "success");
    showPage("monitor");
  } catch (err) {
    showAlert("ticketAlert", err?.message || "Could not create ticket. Please try again.");
  } finally {
    btn.disabled = false;
  }
});

// Public live listeners (windows + settings)
onSnapshot(collection(db, "windows"), (snap) => {
  windowsMap = {};
  snap.forEach((d) => {
    windowsMap[d.id] = { id: d.id, ...d.data() };
  });
  renderWindowsStrip();
  $("connPill").textContent = "● Live Firebase";
  $("connPill").className = "pill";
}, () => {
  $("connPill").textContent = "● Offline / Sync Error";
  $("connPill").className = "pill offline";
});

onSnapshot(doc(db, "queue_settings", "config"), (snap) => {
  if (snap.exists()) {
    queueConfig = { ...queueConfig, ...snap.data() };
    renderAnnouncement();
  }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (unsubTickets) {
    unsubTickets();
    unsubTickets = null;
  }
  userTickets = [];
  lastKnownStatusByTicket = {};

  if (!user) {
    currentProfile = null;
    $("userLabel").textContent = "Guest";
    $("headerSignOutBtn").classList.add("hidden");
    $("authView").classList.remove("hidden");
    $("profileView").classList.add("hidden");
    prepareRegister();
    renderMonitor();
    return;
  }

  $("headerSignOutBtn").classList.remove("hidden");
  $("authView").classList.add("hidden");
  $("profileView").classList.remove("hidden");

  try {
    const profileSnap = await getDoc(doc(db, "users", user.uid));
    currentProfile = profileSnap.exists() ? profileSnap.data() : null;
  } catch {
    currentProfile = null;
  }

  const displayName = currentProfile?.name || user.displayName || user.email;
  $("userLabel").textContent = displayName;
  $("profName").value = currentProfile?.name || user.displayName || "";
  $("profId").value = currentProfile?.studentId || "";
  $("profEmail").value = user.email || "";
  $("profMobile").value = currentProfile?.mobile || "";

  const q = query(
    collection(db, "tickets"),
    where("userId", "==", user.uid),
    orderBy("createdAt", "desc")
  );

  unsubTickets = onSnapshot(q, (snap) => {
    const nextTickets = [];
    snap.forEach((d) => nextTickets.push({ id: d.id, ...d.data() }));

    nextTickets.forEach((t) => {
      const prev = lastKnownStatusByTicket[t.id];
      if (prev && prev !== "Called" && t.status === "Called") {
        playCallChime();
      }
      lastKnownStatusByTicket[t.id] = t.status;
    });

    userTickets = nextTickets;
    if (!$("page-register").classList.contains("hidden")) prepareRegister();
    if (!$("page-monitor").classList.contains("hidden")) renderMonitor();
  });

  prepareRegister();
  renderMonitor();
});
