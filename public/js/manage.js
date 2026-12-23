import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection,
  deleteDoc,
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
  BOOTSTRAP_ADMIN_EMAIL,
  WINDOW_IDS,
  WINDOW_NAMES,
  downloadCsv,
  esc,
  formatManilaDate,
  formatManilaTime,
  formatQueueNumber,
  friendlyAuthError,
  generateToken,
  getTodayDateKey,
  isPriorityCategory,
  playCallChime,
  renderQrSvg,
  statusClass
} from "./shared.js";

const $ = (id) => document.getElementById(id);

let currentUser = null;
let currentStaff = null;
let dailyTickets = [];
let windowsMap = {};
let queueConfig = {
  announcement: "",
  defaultEstimate: "15–25 minutes",
  officeHours: "Mon–Fri · 8:00 AM – 5:00 PM"
};
let pendingRequests = [];
let staffMembers = [];
let selectedDateKey = getTodayDateKey();
let unsubTickets = null;
let unsubWindows = null;
let unsubSettings = null;
let unsubRequests = null;
let unsubStaffList = null;
let camStream = null;
let camTimer = null;

$("todayLabel").textContent = `Live Console · ${formatManilaDate(new Date())}`;
$("dateFilter").value = selectedDateKey;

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

function switchTab(tab) {
  document.querySelectorAll('[id^="tab-"]').forEach((p) => p.classList.add("hidden"));
  $("tab-" + tab).classList.remove("hidden");
  document.querySelectorAll(".side .navbtn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
}

document.querySelectorAll(".side .navbtn").forEach((b) => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});

function detachWorkspaceListeners() {
  [unsubTickets, unsubWindows, unsubSettings, unsubRequests, unsubStaffList].forEach((u) => {
    if (typeof u === "function") u();
  });
  unsubTickets = null;
  unsubWindows = null;
  unsubSettings = null;
  unsubRequests = null;
  unsubStaffList = null;
}

// Auth Handlers
$("staffLoginBtn").addEventListener("click", async () => {
  clearAlert("manageAuthAlert");
  const email = $("staffLoginEmail").value.trim().toLowerCase();
  const pass = $("staffLoginPass").value;
  if (!email || !pass) {
    showAlert("manageAuthAlert", "Enter your email and password.");
    return;
  }
  const btn = $("staffLoginBtn");
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (err) {
    showAlert("manageAuthAlert", friendlyAuthError(err));
  } finally {
    btn.disabled = false;
  }
});

$("staffRegBtn").addEventListener("click", async () => {
  clearAlert("manageAuthAlert");
  const name = $("staffRegName").value.trim();
  const email = $("staffRegEmail").value.trim().toLowerCase();
  const pass = $("staffRegPass").value;
  if (!name || !email || pass.length < 6) {
    showAlert("manageAuthAlert", "Provide name, valid email, and password (6+ characters).");
    return;
  }
  const btn = $("staffRegBtn");
  btn.disabled = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: name });
    showAlert("manageAuthAlert", "Account created. Proceeding to access verification...", "success");
  } catch (err) {
    showAlert("manageAuthAlert", friendlyAuthError(err));
  } finally {
    btn.disabled = false;
  }
});

$("headerSignOutBtn").addEventListener("click", () => signOut(auth));

async function renderOnboarding(user) {
  $("authGatePanel").classList.remove("hidden");
  $("consoleWorkspace").classList.add("hidden");
  $("staffLoginSection").classList.add("hidden");
  $("onboardingSection").classList.remove("hidden");
  clearAlert("onboardingAlert");

  const email = (user.email || "").toLowerCase();
  const body = $("onboardingBody");

  if (email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    $("onboardingSub").textContent = "Primary Admin Bootstrap";
    body.innerHTML = `
      <div class="notice">
        Signed in as primary administrator <b>${esc(user.email)}</b>. Click below to initialize your Admin profile and default service windows (Window 1–3).
      </div>
      <button class="btn" id="activateBootstrapBtn">Activate Admin Access</button>`;

    $("activateBootstrapBtn").addEventListener("click", async () => {
      const btn = $("activateBootstrapBtn");
      btn.disabled = true;
      try {
        await setDoc(doc(db, "staff", user.uid), {
          uid: user.uid,
          name: user.displayName || "Registrar Admin",
          email: user.email,
          role: "admin",
          assignedWindow: "All Windows",
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        await ensureDefaultWindows();
        await loadStaffAndEnter(user);
      } catch (err) {
        showAlert("onboardingAlert", err?.message || "Failed to activate admin.");
        btn.disabled = false;
      }
    });
    return;
  }

  // Non-bootstrap user -> Staff access request flow
  $("onboardingSub").textContent = "Request Registrar Staff Access";
  let reqSnap = null;
  try {
    reqSnap = await getDoc(doc(db, "staff_requests", user.uid));
  } catch {
    reqSnap = null;
  }

  if (reqSnap && reqSnap.exists()) {
    const req = reqSnap.data();
    body.innerHTML = `
      <div class="notice">
        <b>Account:</b> ${esc(user.email)}<br>
        <b>User ID:</b> <code>${esc(user.uid)}</code><br>
        <b>Request status:</b> <span class="badge ${req.status === "rejected" ? "badge-cancelled" : "badge-waiting"}">${esc(req.status)}</span>
      </div>
      <p class="hint">Ask a Registrar Administrator to approve your request inside <b>Staff &amp; Access</b>, then refresh this page.</p>
      <button class="btn secondary" id="refreshAccessBtn">Check Approval Status</button>`;
    $("refreshAccessBtn").addEventListener("click", () => loadStaffAndEnter(user));
    return;
  }

  body.innerHTML = `
    <div class="notice">Signed in as <b>${esc(user.email)}</b>. This account is not yet authorized as Registrar staff. Submit an access request below for Admin approval.</div>
    <div class="grid2">
      <div class="field"><label>Your full name</label><input id="reqStaffName" value="${esc(user.displayName || "")}" placeholder="Enter full name"></div>
      <div class="field">
        <label>Preferred window</label>
        <select id="reqStaffWindow">
          <option value="Window 1">Window 1</option>
          <option value="Window 2">Window 2</option>
          <option value="Window 3">Window 3</option>
          <option value="Any">Any available window</option>
        </select>
      </div>
    </div>
    <button class="btn" id="submitStaffReqBtn">Submit Staff Access Request</button>`;

  $("submitStaffReqBtn").addEventListener("click", async () => {
    const name = $("reqStaffName").value.trim();
    const requestedWindow = $("reqStaffWindow").value;
    if (!name) {
      showAlert("onboardingAlert", "Please enter your full name.");
      return;
    }
    try {
      await setDoc(doc(db, "staff_requests", user.uid), {
        uid: user.uid,
        name,
        email: user.email,
        requestedWindow,
        status: "pending",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      await renderOnboarding(user);
    } catch (err) {
      showAlert("onboardingAlert", err?.message || "Failed to submit request.");
    }
  });
}

async function ensureDefaultWindows() {
  const defaults = [
    { id: "window-1", name: "Window 1" },
    { id: "window-2", name: "Window 2" },
    { id: "window-3", name: "Window 3" }
  ];
  for (const w of defaults) {
    const ref = doc(db, "windows", w.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        name: w.name,
        status: "open",
        staffUid: null,
        staffName: null,
        currentTicketId: null,
        currentNumber: null,
        currentTransaction: null,
        updatedAt: serverTimestamp()
      });
    }
  }
  const cfgRef = doc(db, "queue_settings", "config");
  const cfgSnap = await getDoc(cfgRef);
  if (!cfgSnap.exists()) {
    await setDoc(cfgRef, {
      announcement: "",
      defaultEstimate: "15–25 minutes",
      campusName: "Marikina Polytechnic College",
      officeHours: "Mon–Fri · 8:00 AM – 5:00 PM",
      updatedAt: serverTimestamp(),
      updatedBy: currentUser?.email || "system"
    });
  }
}

async function loadStaffAndEnter(user) {
  try {
    const staffSnap = await getDoc(doc(db, "staff", user.uid));
    if (staffSnap.exists() && staffSnap.data().active === true) {
      currentStaff = staffSnap.data();
      $("staffLabel").textContent = `${currentStaff.name} (${currentStaff.role})`;
      $("authGatePanel").classList.add("hidden");
      $("consoleWorkspace").classList.remove("hidden");
      $("navStaffBtn").classList.toggle("hidden", currentStaff.role !== "admin");
      startWorkspaceListeners();
      return;
    }
  } catch {
    // Fall through to onboarding
  }
  currentStaff = null;
  await renderOnboarding(user);
}

function subscribeDailyTickets(dateKey) {
  if (unsubTickets) unsubTickets();
  const q = query(
    collection(db, "tickets"),
    where("dateKey", "==", dateKey),
    orderBy("seq", "asc")
  );
  unsubTickets = onSnapshot(q, (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    dailyTickets = list;
    renderDesk();
    $("connPill").textContent = "● Live Firebase";
    $("connPill").className = "pill";
  }, (err) => {
    showAlert("deskAlert", err?.message || "Failed to load queue tickets.");
    $("connPill").textContent = "● Sync Error";
    $("connPill").className = "pill offline";
  });
}

function startWorkspaceListeners() {
  detachWorkspaceListeners();
  subscribeDailyTickets(selectedDateKey);

  unsubWindows = onSnapshot(collection(db, "windows"), (snap) => {
    windowsMap = {};
    snap.forEach((d) => {
      windowsMap[d.id] = { id: d.id, ...d.data() };
    });
    renderWindowsGrid();
  });

  unsubSettings = onSnapshot(doc(db, "queue_settings", "config"), (snap) => {
    if (snap.exists()) {
      queueConfig = { ...queueConfig, ...snap.data() };
      $("cfgAnnouncement").value = queueConfig.announcement || "";
      $("cfgEstimate").value = queueConfig.defaultEstimate || "15–25 minutes";
      $("cfgHours").value = queueConfig.officeHours || "";
    }
  });

  if (currentStaff?.role === "admin") {
    const reqQ = query(
      collection(db, "staff_requests"),
      where("status", "==", "pending"),
      orderBy("createdAt", "desc")
    );
    unsubRequests = onSnapshot(reqQ, (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
      pendingRequests = list;
      renderStaffAdmin();
    });

    unsubStaffList = onSnapshot(collection(db, "staff"), (snap) => {
      const list = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
      staffMembers = list;
      renderStaffAdmin();
    });
  }
}

$("dateFilter").addEventListener("change", (e) => {
  selectedDateKey = e.target.value || getTodayDateKey();
  subscribeDailyTickets(selectedDateKey);
});

function renderKpis() {
  const waiting = dailyTickets.filter((t) => t.status === "Waiting");
  const prioWaiting = waiting.filter((t) => isPriorityCategory(t.priority));
  const inProgress = dailyTickets.filter((t) => t.status === "Called" || t.status === "Serving");
  const completed = dailyTickets.filter((t) => t.status === "Completed");
  const other = dailyTickets.filter((t) => t.status === "Skipped" || t.status === "Cancelled");

  $("kpiStats").innerHTML = `
    <div class="stat"><small>Waiting</small><strong>${waiting.length}</strong></div>
    <div class="stat"><small>Priority Waiting</small><strong>${prioWaiting.length}</strong></div>
    <div class="stat"><small>Called / Serving</small><strong>${inProgress.length}</strong></div>
    <div class="stat"><small>Completed</small><strong>${completed.length}</strong></div>
    <div class="stat"><small>Skipped / Cancelled</small><strong>${other.length}</strong></div>
  `;
}

function findNextWaitingForWindow(windowName) {
  const waiting = dailyTickets.filter((t) => t.status === "Waiting");
  if (waiting.length === 0) return null;

  const scoreTicket = (t) => {
    const verifiedPrio = isPriorityCategory(t.priority) && t.priorityVerified ? 2 : isPriorityCategory(t.priority) ? 1 : 0;
    const matchesWindow = t.assignedWindow === windowName ? 1 : 0;
    return verifiedPrio * 10 + matchesWindow * 5;
  };

  return [...waiting].sort((a, b) => {
    const diff = scoreTicket(b) - scoreTicket(a);
    if (diff !== 0) return diff;
    return (a.seq || 0) - (b.seq || 0);
  })[0];
}

function renderWindowsGrid() {
  const grid = $("windowsGrid");
  if (!grid) return;
  grid.innerHTML = WINDOW_IDS.map((wid) => {
    const wName = WINDOW_NAMES[wid];
    const w = windowsMap[wid] || { name: wName, status: "open", currentNumber: null, currentTicketId: null };
    const currentTicket = w.currentTicketId ? dailyTickets.find((t) => t.id === w.currentTicketId) : null;
    const activeTicket = currentTicket && (currentTicket.status === "Called" || currentTicket.status === "Serving")
      ? currentTicket
      : dailyTickets.find((t) => t.assignedWindow === wName && (t.status === "Called" || t.status === "Serving"));

    const nextCandidate = findNextWaitingForWindow(wName);
    const statusBadge =
      w.status === "closed"
        ? '<span class="badge badge-cancelled">Closed</span>'
        : w.status === "paused"
          ? '<span class="badge badge-waiting">Paused</span>'
          : '<span class="badge badge-completed">Open</span>';

    return `
      <div class="window-card ${activeTicket ? "serving" : ""}">
        <div class="row-between">
          <b style="color:var(--navy)">${esc(wName)}</b>
          <div class="row">
            ${statusBadge}
            <select class="win-status-sel" data-wid="${esc(wid)}" style="border:1px solid #cbd5e1;border-radius:7px;padding:3px 6px;font-size:11.5px">
              <option value="open" ${w.status === "open" ? "selected" : ""}>Open</option>
              <option value="paused" ${w.status === "paused" ? "selected" : ""}>Paused</option>
              <option value="closed" ${w.status === "closed" ? "selected" : ""}>Closed</option>
            </select>
          </div>
        </div>

        <div>
          <small class="hint">${activeTicket ? `CURRENT (${esc(activeTicket.status).toUpperCase()})` : "IDLE"}</small>
          <div class="window-num">${activeTicket ? esc(activeTicket.number) : "—"}</div>
          <div class="hint">${activeTicket ? `${esc(activeTicket.clientName)} · ${esc(activeTicket.transaction)}` : nextCandidate ? `Next up: ${esc(nextCandidate.number)} (${esc(nextCandidate.priority)})` : "No waiting tickets"}</div>
        </div>

        <div class="row">
          ${
            !activeTicket
              ? `<button class="btn sm win-call-next" data-wid="${esc(wid)}" ${!nextCandidate || w.status !== "open" ? "disabled" : ""}>Call Next</button>`
              : `
                ${activeTicket.status === "Called" ? `<button class="btn sm win-serve" data-wid="${esc(wid)}" data-tid="${esc(activeTicket.id)}">Start Serving</button>` : ""}
                <button class="btn sm success win-complete" data-wid="${esc(wid)}" data-tid="${esc(activeTicket.id)}">Complete</button>
                <button class="btn sm secondary win-recall" data-wid="${esc(wid)}" data-tid="${esc(activeTicket.id)}">Recall</button>
                <button class="btn sm warn win-skip" data-wid="${esc(wid)}" data-tid="${esc(activeTicket.id)}">Skip</button>
              `
          }
        </div>
      </div>
    `;
  }).join("");

  grid.querySelectorAll(".win-status-sel").forEach((sel) => {
    sel.addEventListener("change", () => setWindowStatus(sel.dataset.wid, sel.value));
  });
  grid.querySelectorAll(".win-call-next").forEach((btn) => {
    btn.addEventListener("click", () => callNextAtWindow(btn.dataset.wid));
  });
  grid.querySelectorAll(".win-serve").forEach((btn) => {
    btn.addEventListener("click", () => transitionTicket(btn.dataset.tid, "Serving", btn.dataset.wid));
  });
  grid.querySelectorAll(".win-complete").forEach((btn) => {
    btn.addEventListener("click", () => transitionTicket(btn.dataset.tid, "Completed", btn.dataset.wid));
  });
  grid.querySelectorAll(".win-recall").forEach((btn) => {
    btn.addEventListener("click", () => recallTicket(btn.dataset.tid, btn.dataset.wid));
  });
  grid.querySelectorAll(".win-skip").forEach((btn) => {
    btn.addEventListener("click", () => transitionTicket(btn.dataset.tid, "Skipped", btn.dataset.wid));
  });
}

async function setWindowStatus(wid, status) {
  clearAlert("deskAlert");
  try {
    await setDoc(
      doc(db, "windows", wid),
      {
        name: WINDOW_NAMES[wid],
        status,
        staffUid: currentUser.uid,
        staffName: currentStaff.name,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    showAlert("deskAlert", err?.message || "Could not update window status.");
  }
}

async function callNextAtWindow(wid) {
  const wName = WINDOW_NAMES[wid];
  const candidate = findNextWaitingForWindow(wName);
  if (!candidate) return;
  await transitionTicket(candidate.id, "Called", wid);
}

async function recallTicket(ticketId, wid) {
  clearAlert("deskAlert");
  const ticket = dailyTickets.find((t) => t.id === ticketId);
  if (!ticket) return;
  try {
    await updateDoc(doc(db, "tickets", ticketId), {
      calledAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await setDoc(
      doc(db, "windows", wid),
      {
        name: WINDOW_NAMES[wid],
        status: "open",
        staffUid: currentUser.uid,
        staffName: currentStaff.name,
        currentTicketId: ticketId,
        currentNumber: ticket.number,
        currentTransaction: ticket.transaction,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    playCallChime();
    showAlert("deskAlert", `Recalled ${ticket.number} at ${WINDOW_NAMES[wid]}.`, "info");
  } catch (err) {
    showAlert("deskAlert", err?.message || "Recall failed.");
  }
}

async function transitionTicket(ticketId, newStatus, widOverride = null) {
  clearAlert("deskAlert");
  const ticket = dailyTickets.find((t) => t.id === ticketId);
  if (!ticket) return;

  const targetWindowName = widOverride ? WINDOW_NAMES[widOverride] : ticket.assignedWindow;
  const targetWid = widOverride || WINDOW_IDS.find((id) => WINDOW_NAMES[id] === targetWindowName) || "window-1";

  const patch = {
    status: newStatus,
    assignedWindow: targetWindowName,
    handledByUid: currentUser.uid,
    handledByName: currentStaff.name,
    updatedAt: serverTimestamp()
  };

  if (newStatus === "Called") {
    patch.calledAt = serverTimestamp();
    patch.estimate = "Proceed to window now";
  } else if (newStatus === "Serving") {
    patch.estimate = "Now being served";
  } else if (newStatus === "Completed") {
    patch.completedAt = serverTimestamp();
    patch.estimate = "Completed";
  } else if (newStatus === "Skipped" || newStatus === "Cancelled") {
    patch.estimate = newStatus;
  }

  try {
    await updateDoc(doc(db, "tickets", ticketId), patch);

    if (newStatus === "Called" || newStatus === "Serving") {
      await setDoc(
        doc(db, "windows", targetWid),
        {
          name: targetWindowName,
          status: "open",
          staffUid: currentUser.uid,
          staffName: currentStaff.name,
          currentTicketId: ticketId,
          currentNumber: ticket.number,
          currentTransaction: ticket.transaction,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      if (newStatus === "Called") playCallChime();
    } else if (newStatus === "Completed" || newStatus === "Skipped" || newStatus === "Cancelled") {
      const winData = windowsMap[targetWid];
      if (!winData || winData.currentTicketId === ticketId) {
        await setDoc(
          doc(db, "windows", targetWid),
          {
            name: targetWindowName,
            status: winData?.status || "open",
            currentTicketId: null,
            currentNumber: null,
            currentTransaction: null,
            updatedAt: serverTimestamp()
          },
          { merge: true }
        );
      }
    }
  } catch (err) {
    showAlert("deskAlert", err?.message || "Failed to update ticket status.");
  }
}

async function togglePriorityVerified(ticketId, nextVal) {
  try {
    await updateDoc(doc(db, "tickets", ticketId), {
      priorityVerified: nextVal,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    showAlert("deskAlert", err?.message || "Failed to update priority flag.");
  }
}

async function reassignWindow(ticketId, newWindow) {
  try {
    await updateDoc(doc(db, "tickets", ticketId), {
      assignedWindow: newWindow,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    showAlert("deskAlert", err?.message || "Failed to reassign window.");
  }
}

async function promptNote(ticket) {
  const note = window.prompt(`Remarks for ${ticket.number} (${ticket.clientName}):`, ticket.notes || "");
  if (note === null) return;
  try {
    await updateDoc(doc(db, "tickets", ticket.id), {
      notes: note.slice(0, 500),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    showAlert("deskAlert", err?.message || "Failed to save note.");
  }
}

function getFilteredTickets() {
  const q = $("searchInput").value.trim().toLowerCase();
  const st = $("statusFilter").value;
  const wf = $("windowFilter").value;

  return dailyTickets.filter((t) => {
    if (st === "ACTIVE" && !ACTIVE_STATUSES.includes(t.status)) return false;
    if (st !== "ALL" && st !== "ACTIVE" && t.status !== st) return false;
    if (wf !== "ALL" && t.assignedWindow !== wf) return false;
    if (q) {
      const hay = `${t.number} ${t.clientName} ${t.studentId} ${t.transaction} ${t.token}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderQueueTable() {
  const rows = getFilteredTickets();
  const wrap = $("queueTableWrap");
  if (rows.length === 0) {
    wrap.innerHTML = `<div class="empty"><b>No matching tickets</b><p class="hint">Try switching the status filter or date.</p></div>`;
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Queue #</th>
          <th>Client</th>
          <th>Transaction</th>
          <th>Window</th>
          <th>Priority</th>
          <th>Status</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((t) => {
            const isPrio = isPriorityCategory(t.priority);
            const prioControl = isPrio
              ? `<button class="btn sm ${t.priorityVerified ? "success" : "warn"} tbl-verify" data-tid="${esc(t.id)}" data-val="${!t.priorityVerified}">${esc(t.priority)} · ${t.priorityVerified ? "Verified ✓" : "Verify?"}</button>`
              : `<span class="hint">Regular</span>`;

            return `
              <tr>
                <td>
                  <b>${esc(t.number)}</b><br>
                  <small class="hint">${esc(t.token)} · ${esc(t.source || "online")}</small>
                </td>
                <td>
                  <b>${esc(t.clientName)}</b><br>
                  <small class="hint">${esc(t.studentId || "No ID")} · ${formatManilaTime(t.createdAt)}</small>
                </td>
                <td>
                  ${esc(t.transaction)}
                  ${t.notes ? `<br><small class="hint">Note: ${esc(t.notes)}</small>` : ""}
                </td>
                <td>
                  <select class="tbl-win" data-tid="${esc(t.id)}" style="border:1px solid #cbd5e1;border-radius:7px;padding:4px 6px;font-size:12px">
                    <option value="Window 1" ${t.assignedWindow === "Window 1" ? "selected" : ""}>Window 1</option>
                    <option value="Window 2" ${t.assignedWindow === "Window 2" ? "selected" : ""}>Window 2</option>
                    <option value="Window 3" ${t.assignedWindow === "Window 3" ? "selected" : ""}>Window 3</option>
                  </select>
                </td>
                <td>${prioControl}</td>
                <td><span class="badge ${statusClass(t.status)}">${esc(t.status)}</span></td>
                <td>
                  <div class="row" style="gap:5px">
                    ${t.status === "Waiting" || t.status === "Skipped" ? `<button class="btn sm tbl-act" data-tid="${esc(t.id)}" data-st="Called">Call</button>` : ""}
                    ${t.status === "Called" ? `<button class="btn sm tbl-act" data-tid="${esc(t.id)}" data-st="Serving">Serve</button>` : ""}
                    ${ACTIVE_STATUSES.includes(t.status) ? `<button class="btn sm success tbl-act" data-tid="${esc(t.id)}" data-st="Completed">Done</button>` : ""}
                    ${ACTIVE_STATUSES.includes(t.status) ? `<button class="btn sm warn tbl-act" data-tid="${esc(t.id)}" data-st="Skipped">Skip</button>` : ""}
                    <button class="btn sm secondary tbl-note" data-tid="${esc(t.id)}">Note</button>
                  </div>
                </td>
              </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;

  wrap.querySelectorAll(".tbl-verify").forEach((b) => {
    b.addEventListener("click", () => togglePriorityVerified(b.dataset.tid, b.dataset.val === "true"));
  });
  wrap.querySelectorAll(".tbl-win").forEach((s) => {
    s.addEventListener("change", () => reassignWindow(s.dataset.tid, s.value));
  });
  wrap.querySelectorAll(".tbl-act").forEach((b) => {
    b.addEventListener("click", () => transitionTicket(b.dataset.tid, b.dataset.st));
  });
  wrap.querySelectorAll(".tbl-note").forEach((b) => {
    b.addEventListener("click", () => {
      const t = dailyTickets.find((x) => x.id === b.dataset.tid);
      if (t) promptNote(t);
    });
  });
}

function renderDesk() {
  renderKpis();
  renderWindowsGrid();
  renderQueueTable();
  if (!$("lookupResult").classList.contains("hidden")) {
    performLookup();
  }
}

$("searchInput").addEventListener("input", renderQueueTable);
$("statusFilter").addEventListener("change", renderQueueTable);
$("windowFilter").addEventListener("change", renderQueueTable);

// QR / Token Lookup
function performLookup() {
  const raw = $("lookupInput").value.trim().toLowerCase();
  const box = $("lookupResult");
  if (!raw) {
    box.classList.add("hidden");
    $("lookupClearBtn").classList.add("hidden");
    return;
  }
  $("lookupClearBtn").classList.remove("hidden");

  const match = dailyTickets.find(
    (t) =>
      (t.token || "").toLowerCase() === raw ||
      (t.number || "").toLowerCase() === raw ||
      (t.studentId || "").toLowerCase() === raw
  );

  if (!match) {
    box.innerHTML = `<div class="notice">No ticket found for <b>${esc(raw)}</b> on ${esc(selectedDateKey)}.</div>`;
    box.classList.remove("hidden");
    return;
  }

  box.innerHTML = `
    <div class="card" style="padding:16px">
      <div class="row-between">
        <div>
          <span class="badge ${statusClass(match.status)}">${esc(match.status)}</span>
          <b style="font-size:20px;color:var(--navy);margin-left:8px">${esc(match.number)}</b>
          <span class="hint" style="margin-left:8px">${esc(match.token)}</span>
          <div style="margin-top:6px"><b>${esc(match.clientName)}</b> (${esc(match.studentId || "No ID")}) · ${esc(match.transaction)} · ${esc(match.assignedWindow)}</div>
          <div class="hint">Priority: ${esc(match.priority)} ${isPriorityCategory(match.priority) ? (match.priorityVerified ? "(Verified)" : "(Pending Verification)") : ""}</div>
        </div>
        <div class="row">
          ${isPriorityCategory(match.priority) ? `<button class="btn sm ${match.priorityVerified ? "secondary" : "warn"}" id="lkVerifyBtn">${match.priorityVerified ? "Unverify Priority" : "Verify Priority"}</button>` : ""}
          <button class="btn sm" id="lkCallBtn">Call</button>
          <button class="btn sm success" id="lkDoneBtn">Complete</button>
        </div>
      </div>
    </div>`;
  box.classList.remove("hidden");

  $("lkVerifyBtn")?.addEventListener("click", () => togglePriorityVerified(match.id, !match.priorityVerified));
  $("lkCallBtn")?.addEventListener("click", () => transitionTicket(match.id, "Called"));
  $("lkDoneBtn")?.addEventListener("click", () => transitionTicket(match.id, "Completed"));
}

$("lookupBtn").addEventListener("click", performLookup);
$("lookupInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") performLookup();
});
$("lookupClearBtn").addEventListener("click", () => {
  $("lookupInput").value = "";
  performLookup();
});

// Camera QR scanner (when BarcodeDetector is supported)
function stopCamera() {
  if (camTimer) {
    clearInterval(camTimer);
    camTimer = null;
  }
  if (camStream) {
    camStream.getTracks().forEach((tr) => tr.stop());
    camStream = null;
  }
  $("cameraScannerBox").classList.add("hidden");
}

$("stopCamBtn").addEventListener("click", stopCamera);

$("scanQrCamBtn").addEventListener("click", async () => {
  clearAlert("deskAlert");
  if (!("BarcodeDetector" in window)) {
    showAlert("deskAlert", "Camera QR scanning requires Chrome/Edge with BarcodeDetector support. You can also use a USB QR/barcode scanner or paste the token into the box.");
    return;
  }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const video = $("qrVideo");
    video.srcObject = camStream;
    $("cameraScannerBox").classList.remove("hidden");
    const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    camTimer = setInterval(async () => {
      if (video.readyState < 2) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length > 0) {
          $("lookupInput").value = codes[0].rawValue;
          stopCamera();
          performLookup();
        }
      } catch {
        // Ignore frame error
      }
    }, 350);
  } catch (err) {
    showAlert("deskAlert", err?.message || "Could not access camera.");
  }
});

// Walk-in Ticket
$("issueWalkinBtn").addEventListener("click", async () => {
  clearAlert("walkinAlert");
  const clientName = $("walkinName").value.trim();
  const studentId = $("walkinStudentId").value.trim();
  const transaction = $("walkinTransaction").value;
  const assignedWindow = $("walkinWindow").value;
  const priority = $("walkinPriority").value;

  if (!clientName || !transaction) {
    showAlert("walkinAlert", "Enter client name and select a transaction.");
    return;
  }

  const btn = $("issueWalkinBtn");
  btn.disabled = true;
  const dateKey = getTodayDateKey();
  const counterRef = doc(db, "counters", dateKey);
  const ticketRef = doc(collection(db, "tickets"));
  const token = generateToken();
  const priorityVerified = isPriorityCategory(priority);

  try {
    let issuedSeq = 1;
    await runTransaction(db, async (tx) => {
      const cSnap = await tx.get(counterRef);
      if (cSnap.exists()) {
        issuedSeq = (cSnap.data().lastSeq || 0) + 1;
        tx.update(counterRef, { lastSeq: issuedSeq, updatedAt: serverTimestamp() });
      } else {
        issuedSeq = 1;
        tx.set(counterRef, { lastSeq: 1, updatedAt: serverTimestamp() });
      }
      tx.set(ticketRef, {
        number: formatQueueNumber(issuedSeq),
        seq: issuedSeq,
        dateKey,
        userId: currentUser.uid,
        clientName,
        studentId,
        clientEmail: "",
        clientMobile: "",
        transaction,
        windowPreference: assignedWindow,
        assignedWindow,
        priority,
        priorityVerified,
        status: "Waiting",
        token,
        estimate: queueConfig.defaultEstimate || "15–25 minutes",
        notes: "Walk-in ticket",
        source: "walkin",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        calledAt: null,
        completedAt: null,
        handledByUid: currentUser.uid,
        handledByName: currentStaff.name
      });
    });

    const num = formatQueueNumber(issuedSeq);
    showAlert("walkinAlert", `Walk-in ticket ${num} created.`, "success");
    $("walkinResult").innerHTML = `
      <div class="ticket">
        <div class="ticket-top">
          <div><b>WALK-IN QUEUE SLIP</b><br><small>Marikina Polytechnic College · Registrar</small></div>
          <span class="badge badge-waiting">Waiting</span>
        </div>
        <div class="ticket-body">
          <div>
            <small class="hint">QUEUE NUMBER</small>
            <div class="queue-no">${esc(num)}</div>
            <div><b>${esc(clientName)}</b> · ${esc(transaction)}</div>
            <div class="hint" style="margin-top:6px">${esc(assignedWindow)} · ${esc(priority)}</div>
          </div>
          <div class="qrbox">
            ${renderQrSvg(token, 130)}
            <small>${esc(token)}</small>
          </div>
        </div>
      </div>`;
    $("walkinResult").classList.remove("hidden");
    $("walkinName").value = "";
    $("walkinStudentId").value = "";
  } catch (err) {
    showAlert("walkinAlert", err?.message || "Failed to issue walk-in ticket.");
  } finally {
    btn.disabled = false;
  }
});

// CSV Export
$("exportCsvBtn").addEventListener("click", () => {
  const rows = [
    ["Date", "Queue Number", "Client Name", "Student ID", "Transaction", "Window", "Priority", "Priority Verified", "Status", "Source", "Token", "Handled By", "Notes"]
  ];
  dailyTickets.forEach((t) => {
    rows.push([
      t.dateKey,
      t.number,
      t.clientName,
      t.studentId || "",
      t.transaction,
      t.assignedWindow,
      t.priority,
      t.priorityVerified ? "Yes" : "No",
      t.status,
      t.source || "online",
      t.token,
      t.handledByName || "",
      t.notes || ""
    ]);
  });
  downloadCsv(`regiq-queue-${selectedDateKey}.csv`, rows);
});

// Settings
$("saveSettingsBtn").addEventListener("click", async () => {
  clearAlert("settingsAlert");
  try {
    await setDoc(doc(db, "queue_settings", "config"), {
      announcement: $("cfgAnnouncement").value.trim().slice(0, 400),
      defaultEstimate: $("cfgEstimate").value.trim().slice(0, 60) || "15–25 minutes",
      campusName: "Marikina Polytechnic College",
      officeHours: $("cfgHours").value.trim().slice(0, 80) || "Mon–Fri · 8:00 AM – 5:00 PM",
      updatedAt: serverTimestamp(),
      updatedBy: currentStaff.email
    });
    showAlert("settingsAlert", "Queue settings saved and synced.", "success");
  } catch (err) {
    showAlert("settingsAlert", err?.message || "Failed to save settings.");
  }
});

$("initWindowsBtn").addEventListener("click", async () => {
  clearAlert("settingsAlert");
  try {
    await ensureDefaultWindows();
    showAlert("settingsAlert", "Default windows (Window 1–3) ensured.", "success");
  } catch (err) {
    showAlert("settingsAlert", err?.message || "Failed to initialize windows.");
  }
});

// Staff & Admin Panel
function renderStaffAdmin() {
  const reqWrap = $("pendingRequestsWrap");
  if (pendingRequests.length === 0) {
    reqWrap.innerHTML = `<div class="empty" style="padding:20px"><p class="hint" style="margin:0">No pending staff access requests.</p></div>`;
  } else {
    reqWrap.innerHTML = `
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Preferred Window</th><th>Actions</th></tr></thead>
        <tbody>
          ${pendingRequests
            .map(
              (r) => `
            <tr>
              <td><b>${esc(r.name)}</b><br><small class="hint">${esc(r.uid)}</small></td>
              <td>${esc(r.email)}</td>
              <td>${esc(r.requestedWindow)}</td>
              <td>
                <div class="row">
                  <button class="btn sm success req-approve" data-uid="${esc(r.uid)}" data-role="staff">Approve Staff</button>
                  <button class="btn sm req-approve" data-uid="${esc(r.uid)}" data-role="admin">Approve Admin</button>
                  <button class="btn sm danger req-reject" data-uid="${esc(r.uid)}">Reject</button>
                </div>
              </td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>`;

    reqWrap.querySelectorAll(".req-approve").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const req = pendingRequests.find((x) => x.uid === btn.dataset.uid);
        if (!req) return;
        try {
          await setDoc(doc(db, "staff", req.uid), {
            uid: req.uid,
            name: req.name,
            email: req.email,
            role: btn.dataset.role,
            assignedWindow: req.requestedWindow === "Any" ? "Window 1" : req.requestedWindow,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          await updateDoc(doc(db, "staff_requests", req.uid), {
            status: "approved",
            updatedAt: serverTimestamp()
          });
          showAlert("staffAdminAlert", `Approved ${req.name} as ${btn.dataset.role}.`, "success");
        } catch (err) {
          showAlert("staffAdminAlert", err?.message || "Failed to approve request.");
        }
      });
    });

    reqWrap.querySelectorAll(".req-reject").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await updateDoc(doc(db, "staff_requests", btn.dataset.uid), {
            status: "rejected",
            updatedAt: serverTimestamp()
          });
        } catch (err) {
          showAlert("staffAdminAlert", err?.message || "Failed to reject request.");
        }
      });
    });
  }

  const staffWrap = $("staffListWrap");
  staffWrap.innerHTML = `
    <table>
      <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Window</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        ${staffMembers
          .map(
            (s) => `
          <tr>
            <td><b>${esc(s.name)}</b></td>
            <td>${esc(s.email)}</td>
            <td>
              <select class="stf-role" data-uid="${esc(s.uid)}" ${s.uid === currentUser.uid ? "disabled" : ""} style="border:1px solid #cbd5e1;border-radius:7px;padding:4px 6px;font-size:12px">
                <option value="staff" ${s.role === "staff" ? "selected" : ""}>staff</option>
                <option value="admin" ${s.role === "admin" ? "selected" : ""}>admin</option>
              </select>
            </td>
            <td>
              <select class="stf-win" data-uid="${esc(s.uid)}" style="border:1px solid #cbd5e1;border-radius:7px;padding:4px 6px;font-size:12px">
                <option value="Window 1" ${s.assignedWindow === "Window 1" ? "selected" : ""}>Window 1</option>
                <option value="Window 2" ${s.assignedWindow === "Window 2" ? "selected" : ""}>Window 2</option>
                <option value="Window 3" ${s.assignedWindow === "Window 3" ? "selected" : ""}>Window 3</option>
                <option value="All Windows" ${s.assignedWindow === "All Windows" ? "selected" : ""}>All Windows</option>
              </select>
            </td>
            <td><span class="badge ${s.active ? "badge-completed" : "badge-cancelled"}">${s.active ? "Active" : "Disabled"}</span></td>
            <td>
              ${
                s.uid === currentUser.uid
                  ? `<span class="hint">You</span>`
                  : `<div class="row">
                      <button class="btn sm secondary stf-toggle" data-uid="${esc(s.uid)}" data-active="${!s.active}">${s.active ? "Disable" : "Enable"}</button>
                      <button class="btn sm danger stf-del" data-uid="${esc(s.uid)}">Remove</button>
                    </div>`
              }
            </td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  staffWrap.querySelectorAll(".stf-role").forEach((sel) => {
    sel.addEventListener("change", () =>
      updateDoc(doc(db, "staff", sel.dataset.uid), { role: sel.value, updatedAt: serverTimestamp() })
    );
  });
  staffWrap.querySelectorAll(".stf-win").forEach((sel) => {
    sel.addEventListener("change", () =>
      updateDoc(doc(db, "staff", sel.dataset.uid), { assignedWindow: sel.value, updatedAt: serverTimestamp() })
    );
  });
  staffWrap.querySelectorAll(".stf-toggle").forEach((btn) => {
    btn.addEventListener("click", () =>
      updateDoc(doc(db, "staff", btn.dataset.uid), { active: btn.dataset.active === "true", updatedAt: serverTimestamp() })
    );
  });
  staffWrap.querySelectorAll(".stf-del").forEach((btn) => {
    btn.addEventListener("click", () => deleteDoc(doc(db, "staff", btn.dataset.uid)));
  });
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  detachWorkspaceListeners();

  if (!user) {
    currentStaff = null;
    $("staffLabel").textContent = "Not signed in";
    $("headerSignOutBtn").classList.add("hidden");
    $("connPill").textContent = "● Sign in required";
    $("connPill").className = "pill warn";
    $("authGatePanel").classList.remove("hidden");
    $("staffLoginSection").classList.remove("hidden");
    $("onboardingSection").classList.add("hidden");
    $("consoleWorkspace").classList.add("hidden");
    return;
  }

  $("headerSignOutBtn").classList.remove("hidden");
  $("staffLabel").textContent = user.email;
  await loadStaffAndEnter(user);
});
