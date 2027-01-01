/**
 * Savings Jar — Main Application Controller
 * Zero fake data. Full loading, empty, and error states.
 */
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { auth, isFirebaseConfigured, isAdminUid } from "./firebase-client.js";
import {
  escapeHtml,
  formatINR,
  formatFriendlyDate,
  formatRelativeTime,
  formatInviteCodeDisplay,
  computeBalanceSummary,
  computeStreaks,
  computeMonthlyStats,
  computeGoalProgress,
  getTownState,
  getTodayInTimeZone,
  detectTimeZone,
  roundMoney,
  computeChallengeSummary,
  isChallengeEntry
} from "./utils.js?v=10";
import {
  renderTownSVG,
  renderPiggyBankSVG,
  renderTreeBadgeSVG,
  renderHistoryIcon3D,
  renderGroupsIcon3D
} from "./town-svg.js?v=12";
import { renderMonthlyChartSVG } from "./chart-svg.js?v=12";
import {
  signUpUser,
  createMissingProfile,
  loginUser,
  resetUserPassword,
  logoutUser,
  updateUserProfileDetails,
  deleteMyAccount,
  friendlyAuthError
} from "./auth.js?v=4";
import {
  subscribeUserProfile,
  subscribeEntries,
  addSavingsEntry,
  editSavingsEntry,
  deleteSavingsEntry,
  updateGoal
} from "./savings.js?v=10";
import {
  saveChallengeBox,
  undoChallengeBox,
  restartChallenge365
} from "./challenge.js?v=10";
import {
  subscribeMyGroups,
  subscribeGroupMembers,
  subscribeGroupMessages,
  createGroup,
  joinGroupByCode,
  leaveGroup,
  sendGroupMessage,
  deleteGroupMessage
} from "./groups.js";
import {
  fetchAllUsersForAdmin,
  fetchUserEntriesForAdmin,
  filterAdminUsers
} from "./admin.js?v=6";
import {
  getNotificationCapability,
  saveNotificationSettings,
  startLocalReminderWatcher,
  downloadReminderICS,
  openGoogleCalendarReminder
} from "./notifications.js?v=8";

const appEl = document.getElementById("app");
const bottomNavEl = document.getElementById("bottom-nav");
const modalRootEl = document.getElementById("modal-root");
const toastRootEl = document.getElementById("toast-root");

const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC"
];

const state = {
  authReady: false,
  user: null,
  profile: null,
  profileLoading: false,
  profileError: "",
  entries: [],
  entriesLoading: false,
  entriesError: "",
  groups: [],
  groupsLoading: false,
  groupsError: "",
  activeGroupId: null,
  groupMembers: [],
  groupMessages: [],
  groupDetailError: "",
  activeTab: "home", // home | history | groups | profile | admin
  authMode: "login", // login | signup | reset
  authError: "",
  authSuccess: "",
  authBusy: false,
  quickBusy: false,
  notifCap: null,
  adminData: null,
  adminLoading: false,
  adminError: "",
  adminSearch: "",
  challengeBusy: false,
  unsubs: [],
  groupUnsubs: [],
  fgUnsub: null,
  lastDisplayedTotal: null
};

// ---------------------------------------------------------------------------
// Helpers: Toast & Modal
// ---------------------------------------------------------------------------
function showToast(message, { type = "info", undoLabel = "", onUndo = null, duration = 4200 } = {}) {
  const el = document.createElement("div");
  el.className = `toast ${type === "error" ? "error" : ""}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;

  if (undoLabel && typeof onUndo === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-undo";
    btn.textContent = undoLabel;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      el.remove();
      await onUndo();
    });
    el.appendChild(btn);
  }

  toastRootEl.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, onUndo ? Math.max(duration, 7500) : duration);
}

function closeModal() {
  modalRootEl.classList.add("hidden");
  modalRootEl.innerHTML = "";
}

function openModal(html, onBind) {
  modalRootEl.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop" role="dialog" aria-modal="true">
      <div class="modal-sheet">${html}</div>
    </div>
  `;
  modalRootEl.classList.remove("hidden");

  const backdrop = document.getElementById("modal-backdrop");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });

  if (typeof onBind === "function") onBind(modalRootEl);
}

function activeTimeZone() {
  return state.profile?.notifications?.timeZone || detectTimeZone();
}

function todayLocal() {
  return getTodayInTimeZone(activeTimeZone());
}

function getEffectiveBalance() {
  if (state.entries.length > 0 || !state.entriesLoading) {
    return computeBalanceSummary(state.entries);
  }
  return {
    totalSaved: Math.max(0, roundMoney(state.profile?.totalSaved || 0)),
    savingEntryCount: Number(state.profile?.savingEntryCount || 0),
    lastSavedDate: state.profile?.lastSavedDate || ""
  };
}

function clearSubscriptions() {
  for (const fn of state.unsubs) {
    try { fn(); } catch {}
  }
  state.unsubs = [];
  clearGroupDetailSubs();
  if (state.fgUnsub) {
    try { state.fgUnsub(); } catch {}
    state.fgUnsub = null;
  }
}

function clearGroupDetailSubs() {
  for (const fn of state.groupUnsubs) {
    try { fn(); } catch {}
  }
  state.groupUnsubs = [];
}

function setTab(tab) {
  if (tab === "admin" && !isAdminUid(state.user?.uid)) return;
  state.activeTab = tab;
  if (tab !== "groups") {
    state.activeGroupId = null;
    clearGroupDetailSubs();
  }
  updateBottomNav();
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
  if (tab === "admin" && !state.adminData && !state.adminLoading) {
    loadAdminUsers();
  }
}

function updateBottomNav() {
  if (!state.user || !isFirebaseConfigured()) {
    bottomNavEl.classList.add("hidden");
    return;
  }
  bottomNavEl.classList.remove("hidden");
  const navTab =
    state.activeTab === "admin"
      ? "profile"
      : state.activeTab === "challenge"
        ? "home"
        : state.activeTab;
  bottomNavEl.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === navTab);
  });
}

// ---------------------------------------------------------------------------
// Privacy Notice Modal
// ---------------------------------------------------------------------------
function openPrivacyNoticeModal() {
  openModal(
    `
    <div class="card-header">
      <h2 class="section-title">Privacy Notice</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
    </div>
    <div class="stack-sm muted" style="line-height: 1.55;">
      <p><strong style="color: var(--green);">What we collect:</strong> Your name, email address, phone number, savings entries, savings goal, group memberships/messages, and (if you opt in) reminder time, time zone, and push notification token.</p>
      <p><strong style="color: var(--green);">Who can see your data:</strong> Only you can read your email, phone number, and savings entries. Firestore security rules block every other user. The app administrator (set by User ID) can view accounts and entries solely for support and administration.</p>
      <p><strong style="color: var(--green);">Groups privacy:</strong> When you join a group, other members of that group can see <em>only</em> your display name, your total saved amount, and your chat messages. Your email, phone, and individual entries are never shared in groups.</p>
      <p><strong style="color: var(--green);">Deleting your account:</strong> Use “Delete my account” in Profile at any time to permanently erase your profile, savings entries, group memberships, chat messages, and login account.</p>
    </div>
    <div style="margin-top: 16px;">
      <button type="button" class="btn btn-primary btn-block" id="privacy-ok">Got it</button>
    </div>
    `,
    (root) => {
      root.querySelector("#modal-close").addEventListener("click", closeModal);
      root.querySelector("#privacy-ok").addEventListener("click", closeModal);
    }
  );
}

// ---------------------------------------------------------------------------
// Setup Screen (only shown when firebase-config.js has placeholders)
// ---------------------------------------------------------------------------
function renderSetupScreen() {
  bottomNavEl.classList.add("hidden");
  appEl.innerHTML = `
    <div class="auth-wrap view-enter">
      <div class="auth-hero">
        <div class="brand-mark">₹</div>
        <h1>Savings Jar</h1>
        <p>Connect your Firebase project to launch Savings Town.</p>
      </div>
      <div class="card stack-md">
        <div class="alert warn">
          <strong>Setup needed:</strong> <code>firebase-config.js</code> still contains placeholder values. No demo or fake data is loaded.
        </div>
        <div class="stack-sm muted">
          <p><strong style="color: var(--green);">1. Create a Firebase project</strong> and enable Authentication (Email/Password) and Firestore Database.</p>
          <p><strong style="color: var(--green);">2. Add your public web config</strong> into <code>firebase-config.js</code> (no secret keys go there).</p>
          <p><strong style="color: var(--green);">3. Set your Admin UID</strong> in both <code>firebase-config.js</code> and <code>firestore.rules</code>, then deploy rules.</p>
          <p><strong style="color: var(--green);">4. 100% Free Spark Plan:</strong> Scheduled Cloud Functions (background push) are skipped so no billing card is required. In-app &amp; open-tab reminders work for free.</p>
        </div>
        <p class="tiny">Follow the complete step-by-step instructions in <code>README.md</code>, then reload this page.</p>
        <button type="button" class="btn btn-primary btn-block" id="btn-reload">I’ve updated firebase-config.js</button>
      </div>
    </div>
  `;
  document.getElementById("btn-reload")?.addEventListener("click", () => window.location.reload());
}

// ---------------------------------------------------------------------------
// Auth Screen
// ---------------------------------------------------------------------------
function renderAuthScreen() {
  bottomNavEl.classList.add("hidden");
  const mode = state.authMode;
  appEl.innerHTML = `
    <div class="auth-wrap view-enter">
      <div class="auth-hero">
        <div class="brand-mark">₹</div>
        <h1>SAVINGS TOWN</h1>
        <p>Grow your town, one save at a time.</p>
      </div>

      <div class="card stack-md">
        <div class="segmented" role="tablist">
          <button type="button" class="${mode === "login" ? "active" : ""}" data-auth-mode="login">Log in</button>
          <button type="button" class="${mode === "signup" ? "active" : ""}" data-auth-mode="signup">Sign up</button>
        </div>

        ${state.authError ? `<div class="alert error" role="alert">${escapeHtml(state.authError)}</div>` : ""}
        ${state.authSuccess ? `<div class="alert success" role="status">${escapeHtml(state.authSuccess)}</div>` : ""}

        ${
          mode === "login"
            ? `
          <form id="auth-form" class="stack-sm">
            <div class="field">
              <label for="login-email">Email</label>
              <input class="input" id="login-email" type="email" autocomplete="email" placeholder="you@example.com" required />
            </div>
            <div class="field">
              <label for="login-password">Password</label>
              <input class="input" id="login-password" type="password" autocomplete="current-password" placeholder="Your password" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block" ${state.authBusy ? "disabled" : ""}>
              ${state.authBusy ? "Logging in…" : "Log in"}
            </button>
            <div style="text-align: center; margin-top: 6px;">
              <button type="button" class="link-btn tiny" data-auth-mode="reset">Forgot password?</button>
            </div>
          </form>
        `
            : mode === "signup"
              ? `
          <form id="auth-form" class="stack-sm">
            <div class="field">
              <label for="su-name">Full name</label>
              <input class="input" id="su-name" type="text" autocomplete="name" maxlength="80" placeholder="Your name" required />
            </div>
            <div class="field">
              <label for="su-email">Email</label>
              <input class="input" id="su-email" type="email" autocomplete="email" placeholder="you@example.com" required />
            </div>
            <div class="field">
              <label for="su-phone">Phone number</label>
              <input class="input" id="su-phone" type="tel" autocomplete="tel" maxlength="20" placeholder="+91 98765 43210" required />
            </div>
            <div class="field">
              <label for="su-password">Password</label>
              <input class="input" id="su-password" type="password" autocomplete="new-password" minlength="6" placeholder="At least 6 characters" required />
            </div>
            <label class="checkbox-row" for="su-consent">
              <input id="su-consent" type="checkbox" required />
              <span>I consent to the <button type="button" class="link-btn" id="open-privacy-link">Privacy Notice</button>. My email, phone, and entries stay private.</span>
            </label>
            <button type="submit" class="btn btn-primary btn-block" ${state.authBusy ? "disabled" : ""}>
              ${state.authBusy ? "Creating account…" : "Create account"}
            </button>
          </form>
        `
              : `
          <form id="auth-form" class="stack-sm">
            <p class="muted">Enter your email and we’ll send you a password reset link.</p>
            <div class="field">
              <label for="reset-email">Email</label>
              <input class="input" id="reset-email" type="email" autocomplete="email" placeholder="you@example.com" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block" ${state.authBusy ? "disabled" : ""}>
              ${state.authBusy ? "Sending…" : "Send reset link"}
            </button>
            <div style="text-align: center; margin-top: 6px;">
              <button type="button" class="link-btn tiny" data-auth-mode="login">Back to log in</button>
            </div>
          </form>
        `
        }
      </div>
    </div>
  `;

  appEl.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.authMode = btn.dataset.authMode;
      state.authError = "";
      state.authSuccess = "";
      renderAuthScreen();
    });
  });

  document.getElementById("open-privacy-link")?.addEventListener("click", (e) => {
    e.preventDefault();
    openPrivacyNoticeModal();
  });

  document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalBtnText = submitBtn ? submitBtn.textContent : "";

    // Read all input values BEFORE changing UI state
    const payload =
      mode === "login"
        ? {
            email: document.getElementById("login-email")?.value || "",
            password: document.getElementById("login-password")?.value || ""
          }
        : mode === "signup"
          ? {
              name: document.getElementById("su-name")?.value || "",
              email: document.getElementById("su-email")?.value || "",
              phone: document.getElementById("su-phone")?.value || "",
              password: document.getElementById("su-password")?.value || "",
              privacyConsent: Boolean(document.getElementById("su-consent")?.checked)
            }
          : {
              email: document.getElementById("reset-email")?.value || ""
            };

    state.authError = "";
    state.authSuccess = "";
    state.authBusy = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent =
        mode === "login"
          ? "Logging in…"
          : mode === "signup"
            ? "Creating account…"
            : "Sending…";
    }

    try {
      if (mode === "login") {
        await loginUser(payload);
      } else if (mode === "signup") {
        await signUpUser(payload);
      } else {
        await resetUserPassword(payload.email);
        state.authSuccess = "Password reset email sent. Check your inbox (and spam folder).";
      }
    } catch (err) {
      state.authError = friendlyAuthError(err);
    } finally {
      state.authBusy = false;
      if (!state.user) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalBtnText;
        }
        // Show error or success inline while preserving typed inputs
        const existingAlerts = form.parentElement?.querySelectorAll(".alert");
        existingAlerts?.forEach((a) => a.remove());
        if (state.authError) {
          const alert = document.createElement("div");
          alert.className = "alert error";
          alert.setAttribute("role", "alert");
          alert.textContent = state.authError;
          form.before(alert);
        } else if (state.authSuccess) {
          const alert = document.createElement("div");
          alert.className = "alert success";
          alert.setAttribute("role", "status");
          alert.textContent = state.authSuccess;
          form.before(alert);
        }
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Entry Modal (Add / Edit Saving or Withdrawal)
// ---------------------------------------------------------------------------
function openEntryModal({ entry = null, defaultType = "saving" } = {}) {
  const isEdit = Boolean(entry);
  const type = entry ? entry.type : defaultType;
  const amount = entry ? entry.amount : "";
  const date = entry ? entry.date : todayLocal();
  const note = entry ? entry.note || "" : "";

  openModal(
    `
    <div class="card-header">
      <h2 class="section-title">${isEdit ? "Edit entry" : type === "withdrawal" ? "Withdraw savings" : "Add saving"}</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
    </div>
    <form id="entry-modal-form" class="stack-sm">
      <div class="segmented" role="group" aria-label="Entry type">
        <button type="button" class="${type === "saving" ? "active" : ""}" data-entry-type="saving">Saving (+)</button>
        <button type="button" class="${type === "withdrawal" ? "active" : ""}" data-entry-type="withdrawal">Withdrawal (−)</button>
      </div>
      <input type="hidden" id="em-type" value="${type}" />
      <div id="em-error" class="alert error hidden"></div>
      <div class="input-row">
        <div class="field">
          <label for="em-amount">Amount (₹)</label>
          <input class="input" id="em-amount" type="number" inputmode="decimal" min="0.01" step="0.01" value="${escapeHtml(amount)}" placeholder="250" required />
        </div>
        <div class="field">
          <label for="em-date">Date</label>
          <input class="input" id="em-date" type="date" value="${escapeHtml(date)}" required />
        </div>
      </div>
      <div class="field">
        <label for="em-note">Note (optional)</label>
        <input class="input" id="em-note" type="text" maxlength="120" value="${escapeHtml(note)}" placeholder="Tea skipped, bonus, emergency…" />
      </div>
      <button type="submit" class="btn btn-primary btn-block" id="em-submit">
        ${isEdit ? "Save changes" : type === "withdrawal" ? "Record withdrawal" : "Save money"}
      </button>
    </form>
    `,
    (root) => {
      const typeInput = root.querySelector("#em-type");
      const errBox = root.querySelector("#em-error");
      const submitBtn = root.querySelector("#em-submit");

      root.querySelector("#modal-close").addEventListener("click", closeModal);
      root.querySelectorAll("[data-entry-type]").forEach((btn) => {
        btn.addEventListener("click", () => {
          typeInput.value = btn.dataset.entryType;
          root.querySelectorAll("[data-entry-type]").forEach((b) =>
            b.classList.toggle("active", b === btn)
          );
          if (!isEdit) {
            submitBtn.textContent =
              typeInput.value === "withdrawal" ? "Record withdrawal" : "Save money";
          }
        });
      });

      root.querySelector("#entry-modal-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        errBox.classList.add("hidden");
        submitBtn.disabled = true;
        submitBtn.textContent = "Saving…";

        try {
          const payload = {
            uid: state.user.uid,
            type: typeInput.value,
            amount: root.querySelector("#em-amount").value,
            date: root.querySelector("#em-date").value,
            note: root.querySelector("#em-note").value,
            existingEntries: state.entries,
            userName: state.profile?.name || state.user.displayName || "Saver",
            groupIds: state.groups.map((g) => g.id)
          };

          if (isEdit) {
            await editSavingsEntry({ ...payload, entryId: entry.id });
            showToast("Entry updated.");
          } else {
            const res = await addSavingsEntry(payload);
            const verb = payload.type === "withdrawal" ? "Withdrew" : "Saved";
            showToast(`${verb} ${formatINR(payload.amount)}`, {
              undoLabel: "Undo",
              onUndo: () => handleUndoEntry(res.entryId)
            });
          }
          closeModal();
        } catch (err) {
          errBox.textContent = err?.message || "Could not save entry.";
          errBox.classList.remove("hidden");
          submitBtn.disabled = false;
          submitBtn.textContent = isEdit ? "Save changes" : "Try again";
        }
      });
    }
  );
}

// ---------------------------------------------------------------------------
// Goal Modal
// ---------------------------------------------------------------------------
function openGoalModal() {
  const goalAmount = state.profile?.goalAmount || "";
  const goalDate = state.profile?.goalDate || "";

  openModal(
    `
    <div class="card-header">
      <h2 class="section-title">Savings goal</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
    </div>
    <form id="goal-form" class="stack-sm">
      <div id="goal-error" class="alert error hidden"></div>
      <div class="field">
        <label for="gm-amount">Target amount (₹)</label>
        <input class="input" id="gm-amount" type="number" inputmode="decimal" min="0" step="1" value="${escapeHtml(goalAmount)}" placeholder="10000" />
      </div>
      <div class="field">
        <label for="gm-date">Target date</label>
        <input class="input" id="gm-date" type="date" value="${escapeHtml(goalDate)}" />
      </div>
      <p class="tiny">Set amount to 0 to clear your goal.</p>
      <button type="submit" class="btn btn-primary btn-block" id="gm-submit">Save goal</button>
    </form>
    `,
    (root) => {
      root.querySelector("#modal-close").addEventListener("click", closeModal);
      root.querySelector("#goal-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const errBox = root.querySelector("#goal-error");
        const btn = root.querySelector("#gm-submit");
        errBox.classList.add("hidden");
        btn.disabled = true;
        btn.textContent = "Saving…";
        try {
          await updateGoal({
            uid: state.user.uid,
            goalAmount: root.querySelector("#gm-amount").value || 0,
            goalDate: root.querySelector("#gm-date").value || ""
          });
          showToast("Goal saved.");
          closeModal();
        } catch (err) {
          errBox.textContent = err?.message || "Could not save goal.";
          errBox.classList.remove("hidden");
          btn.disabled = false;
          btn.textContent = "Save goal";
        }
      });
    }
  );
}

// ---------------------------------------------------------------------------
// Quick Save & Undo
// ---------------------------------------------------------------------------
async function handleQuickSave(amount) {
  if (state.quickBusy || !state.user) return;
  state.quickBusy = true;
  render();
  try {
    const res = await addSavingsEntry({
      uid: state.user.uid,
      type: "saving",
      amount,
      date: todayLocal(),
      note: "Quick save",
      existingEntries: state.entries,
      userName: state.profile?.name || state.user.displayName || "Saver",
      groupIds: state.groups.map((g) => g.id)
    });
    showToast(`Saved ${formatINR(amount)} to your town!`, {
      undoLabel: "Undo",
      onUndo: () => handleUndoEntry(res.entryId)
    });
  } catch (err) {
    showToast(err?.message || "Could not save right now.", { type: "error" });
  } finally {
    state.quickBusy = false;
    render();
  }
}

async function handleUndoEntry(entryId) {
  if (!state.user || !entryId) return;
  try {
    await deleteSavingsEntry({
      uid: state.user.uid,
      entryId,
      existingEntries: state.entries,
      userName: state.profile?.name || state.user.displayName || "Saver",
      groupIds: state.groups.map((g) => g.id)
    });
    showToast("Entry undone.");
  } catch (err) {
    showToast(err?.message || "Could not undo entry.", { type: "error" });
  }
}

function getGreeting(name) {
  const hour = new Date().getHours();
  const salutation = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = String(name || "Friend").trim().split(/\s+/)[0] || "Friend";
  return `${salutation}, ${first}`;
}

function animateBalanceCounter(el, targetAmount) {
  if (!el) return;
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const to = Math.max(0, roundMoney(targetAmount));
  const from = state.lastDisplayedTotal;
  state.lastDisplayedTotal = to;

  if (reduced || from === null || from === to) {
    el.textContent = formatINR(to);
    return;
  }

  const start = performance.now();
  const duration = 520;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const cur = from + (to - from) * eased;
    el.textContent = formatINR(cur);
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = formatINR(to);
    }
  };
  requestAnimationFrame(step);
}

// ---------------------------------------------------------------------------
// Render: Home — Concrete Grey + Neon Electric Lime + 3D Architectural Town
// ---------------------------------------------------------------------------
function formatMonthlyGrowthLabel(months) {
  const cur = months[months.length - 1] || { net: 0 };
  const prev = months[months.length - 2] || { net: 0 };
  const curNet = Math.max(0, roundMoney(cur.net));
  const prevNet = Math.max(0, roundMoney(prev.net));

  if (prevNet > 0) {
    const pct = ((curNet - prevNet) / prevNet) * 100;
    const rounded = Math.round(pct * 10) / 10;
    const sign = rounded > 0 ? "+" : "";
    return `${sign}${rounded}% this month`;
  }
  if (curNet > 0) {
    return `+${formatINR(curNet)} this month`;
  }
  return "Start saving this month";
}

function renderHomeView() {
  const today = todayLocal();
  const bal = getEffectiveBalance();
  const streaks = computeStreaks(state.entries, today);
  const town = getTownState(bal.totalSaved, bal.savingEntryCount);
  const { months } = computeMonthlyStats(state.entries, today, 2);
  const growthLabel = formatMonthlyGrowthLabel(months);
  const goal = computeGoalProgress(
    bal.totalSaved,
    state.profile?.goalAmount || 0,
    state.profile?.goalDate || "",
    today
  );
  const name = state.profile?.name || state.user?.displayName || "Friend";
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0] || "")
    .join("")
    .toUpperCase() || "S";
  const isAdmin = isAdminUid(state.user?.uid);
  const challenge = computeChallengeSummary(state.profile?.challenge365);

  const milestoneHtml = town.milestones
    .map(
      (m) => `
      <div class="milestone-chip ${m.unlocked ? "unlocked" : ""}">
        <div><span class="milestone-dot" style="background: ${m.color};"></span>${escapeHtml(m.label)}</div>
        <div class="tiny" style="font-size: 9.5px;">${escapeHtml(m.rule)}</div>
      </div>
    `
    )
    .join("");

  return `
    <div class="view-enter">
      <!-- Header: Stacked Wordmark + Tagline + Profile Ring -->
      <header class="top-bar">
        <div>
          <h1 class="wordmark">SAVINGS<br />TOWN<span class="wordmark-dot">.</span></h1>
          <div class="wordmark-tagline">A LITTLE SAVING. A BIGGER WORLD.</div>
        </div>
        <div class="header-actions">
          <button type="button" class="pill-badge lime-soft" id="btn-top-challenge" title="Open 365 Days Saving Challenge">365</button>
          ${isAdmin ? `<button type="button" class="pill-badge accent" id="btn-go-admin" title="Open Admin">Admin</button>` : ""}
          <button type="button" class="profile-ring-btn" id="btn-top-profile" aria-label="Open Profile">
            <span class="profile-ring-inner">${escapeHtml(initials)}</span>
          </button>
        </div>
      </header>

      ${state.entriesError ? `<div class="alert error" style="margin-bottom: 14px;">${escapeHtml(state.entriesError)}</div>` : ""}

      <!-- Daily Savings Reminder Card (3D Piggy Bank + Floating Lime Coin) -->
      ${
        !state.entriesLoading && !streaks.savedToday
          ? `
        <div class="reminder-banner" role="status">
          <div class="reminder-left">
            <div class="piggy-wrap">${renderPiggyBankSVG()}</div>
            <div class="reminder-content">
              <div class="reminder-title">You haven't saved today!</div>
              <div class="reminder-sub">Let's add to your town.</div>
            </div>
          </div>
          <button type="button" class="btn-lime-cta" id="banner-save-btn">SAVE</button>
        </div>
      `
          : ""
      }

      <!-- Total Savings Section | Thin Divider | 3D Tree x/8 -->
      <section class="total-split" aria-label="Total savings summary">
        <div class="total-left">
          <div class="micro-label">TOTAL SAVINGS.</div>
          <div class="balance-amount-wrap">
            <div class="balance-amount" id="hero-balance-value">${formatINR(bal.totalSaved)}</div>
          </div>
          <div>
            <span class="growth-text">
              <span class="growth-dot" aria-hidden="true"></span>
              <span>${escapeHtml(growthLabel)}</span>
            </span>
          </div>
        </div>
        <div class="total-divider" aria-hidden="true"></div>
        <div class="tree-progress-col" aria-label="${town.trees} of 8 trees planted">
          ${renderTreeBadgeSVG()}
          <div class="tree-count">${town.trees}/8</div>
          <div class="tree-label">TREES.</div>
        </div>
      </section>

      <!-- Main Isometric 3D Architectural Town Diorama -->
      <section class="town-showcase" id="town-showcase" aria-label="3D Savings Town diorama">
        <div class="town-parallax-wrap" id="town-parallax-wrap">
          ${renderTownSVG(bal.totalSaved, bal.savingEntryCount)}
        </div>
      </section>

      <!-- Motivational Text -->
      <p class="town-caption">Grow your town,<br />one save at a time.</p>

      <!-- Raised Neon-Lime Primary CTA -->
      <button type="button" class="cta-save-today" id="cta-save-today">
        <span>SAVE TODAY</span>
        <span aria-hidden="true" style="font-size: 18px; line-height: 1;">↗</span>
      </button>

      <!-- One-Tap Quick Save Chips with Undo -->
      <div class="quick-save-strip" aria-label="Quick save amounts">
        <button type="button" class="btn-quick" data-quick="50" ${state.quickBusy ? "disabled" : ""}>+₹50</button>
        <button type="button" class="btn-quick" data-quick="100" ${state.quickBusy ? "disabled" : ""}>+₹100</button>
        <button type="button" class="btn-quick" data-quick="500" ${state.quickBusy ? "disabled" : ""}>+₹500</button>
      </div>

      <!-- Side-by-side HISTORY & GROUPS Dimensional Cards -->
      <div class="secondary-grid">
        <button type="button" class="nav-card" id="home-go-history">
          <div class="nav-card-top">
            <span class="nav-card-icon-3d" aria-hidden="true">${renderHistoryIcon3D()}</span>
          </div>
          <div>
            <div class="nav-card-title">HISTORY.</div>
            <div class="nav-card-desc">View previous savings.</div>
          </div>
        </button>

        <button type="button" class="nav-card" id="home-go-groups">
          <div class="nav-card-top">
            <span class="nav-card-icon-3d" aria-hidden="true">${renderGroupsIcon3D()}</span>
          </div>
          <div>
            <div class="nav-card-title">GROUPS.</div>
            <div class="nav-card-desc">Save together with friends.</div>
          </div>
        </button>
      </div>

      <!-- 365 Days Saving Challenge Card -->
      <button type="button" class="challenge-teaser" id="home-go-challenge" aria-label="Open 365 Days Saving Challenge">
        <div class="challenge-teaser-head">
          <div>
            <div class="micro-label">365 DAYS SAVING CHALLENGE.</div>
            <div style="font-family: var(--font-display); font-size: 18px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums;">
              ${formatINR(challenge.totalSaved)} <span class="tiny" style="font-weight: 500;">/ ${formatINR(challenge.target)}</span>
            </div>
          </div>
          <span class="pill-badge accent">${challenge.daysCompleted}/365</span>
        </div>
        <div class="progress-track" style="margin: 10px 0 8px;">
          <div class="progress-fill" style="width: ${challenge.percent}%;"></div>
        </div>
        <div class="row-between tiny">
          <span>${challenge.boxesRemaining} boxes left · ${formatINR(challenge.amountRemaining)} remaining</span>
          <strong style="color: var(--ink);">Open ↗</strong>
        </div>
      </button>

      <!-- Compact Town Milestones & Goal Progress -->
      <section class="card" style="margin-top: 14px;">
        <div class="card-header" style="margin-bottom: 4px;">
          <h2 class="section-title">Goal progress</h2>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-edit-goal">${goal.hasGoal ? "Edit" : "Set goal"}</button>
        </div>
        ${
          goal.hasGoal
            ? `
          <div class="row-between" style="margin-top: 8px;">
            <strong style="font-size: 13.5px; font-variant-numeric: tabular-nums;">${formatINR(goal.saved)} of ${formatINR(goal.target)}</strong>
            <span class="pill-badge accent">${goal.percent}%</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${goal.percent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" style="width: ${goal.percent}%;"></div>
          </div>
          <div class="goal-stats">
            <div class="stat-tile">
              <div class="stat-val">${formatINR(goal.amountLeft)}</div>
              <div class="stat-label">Left</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val">${goal.neededPerDay !== null ? formatINR(goal.neededPerDay) : "—"}</div>
              <div class="stat-label">Per day</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val">${
                goal.goalDate
                  ? goal.isComplete
                    ? "Done"
                    : goal.isOverdue
                      ? "Due"
                      : `${goal.daysLeft}d`
                  : "—"
              }</div>
              <div class="stat-label">${goal.goalDate ? escapeHtml(formatFriendlyDate(goal.goalDate, today)) : "Target"}</div>
            </div>
          </div>
        `
            : `
          <div class="row-between" style="margin-top: 8px;">
            <p class="muted">Set a target amount and date to calculate your daily pace.</p>
            <button type="button" class="btn btn-accent btn-sm" id="btn-empty-goal" style="flex-shrink: 0;">Set</button>
          </div>
        `
        }
        <div class="milestone-strip">
          ${milestoneHtml}
        </div>
      </section>

      <!-- Custom Amount & Withdrawal -->
      <section class="card">
        <div class="card-header">
          <h2 class="section-title">Custom entry</h2>
          <button type="button" class="btn btn-secondary btn-sm" id="home-withdraw-btn">− Withdraw</button>
        </div>
        <form id="custom-save-form" class="stack-sm">
          <div class="input-row">
            <div class="field">
              <label for="cs-amount">Amount (₹)</label>
              <input class="input" id="cs-amount" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="250" required />
            </div>
            <div class="field">
              <label for="cs-date">Date</label>
              <input class="input" id="cs-date" type="date" value="${today}" required />
            </div>
          </div>
          <div class="field">
            <label for="cs-note">Note (optional)</label>
            <input class="input" id="cs-note" type="text" maxlength="120" placeholder="What did you save for?" />
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="cs-submit">Add saving</button>
        </form>
      </section>
    </div>
  `;
}

function bindHomeView() {
  const bal = getEffectiveBalance();
  animateBalanceCounter(document.getElementById("hero-balance-value"), bal.totalSaved);

  document.getElementById("btn-top-profile")?.addEventListener("click", () => setTab("profile"));
  document.getElementById("btn-top-challenge")?.addEventListener("click", () => setTab("challenge"));
  document.getElementById("btn-go-admin")?.addEventListener("click", () => setTab("admin"));
  document.getElementById("banner-save-btn")?.addEventListener("click", () => openEntryModal());
  document.getElementById("cta-save-today")?.addEventListener("click", () => openEntryModal());
  document.getElementById("home-go-history")?.addEventListener("click", () => setTab("history"));
  document.getElementById("home-go-groups")?.addEventListener("click", () => setTab("groups"));
  document.getElementById("home-go-challenge")?.addEventListener("click", () => setTab("challenge"));
  document.getElementById("home-withdraw-btn")?.addEventListener("click", () =>
    openEntryModal({ defaultType: "withdrawal" })
  );
  document.getElementById("btn-edit-goal")?.addEventListener("click", openGoalModal);
  document.getElementById("btn-empty-goal")?.addEventListener("click", openGoalModal);

  appEl.querySelectorAll("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => handleQuickSave(Number(btn.dataset.quick)));
  });

  // Subtle lightweight parallax tilt on town illustration (respects reduced motion)
  const showcase = document.getElementById("town-showcase");
  const parallaxWrap = document.getElementById("town-parallax-wrap");
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (showcase && parallaxWrap && !prefersReduced) {
    showcase.addEventListener("pointermove", (e) => {
      const rect = showcase.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      parallaxWrap.style.transform = `translate3d(${(nx * 6).toFixed(1)}px, ${(ny * 4).toFixed(1)}px, 0)`;
    });
    showcase.addEventListener("pointerleave", () => {
      parallaxWrap.style.transform = "translate3d(0, 0, 0)";
    });
  }

  document.getElementById("custom-save-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("cs-submit");
    const amount = document.getElementById("cs-amount").value;
    const date = document.getElementById("cs-date").value;
    const note = document.getElementById("cs-note").value;
    btn.disabled = true;
    btn.textContent = "Saving…";

    try {
      const res = await addSavingsEntry({
        uid: state.user.uid,
        type: "saving",
        amount,
        date,
        note,
        existingEntries: state.entries,
        userName: state.profile?.name || state.user.displayName || "Saver",
        groupIds: state.groups.map((g) => g.id)
      });
      showToast(`Saved ${formatINR(amount)}`, {
        undoLabel: "Undo",
        onUndo: () => handleUndoEntry(res.entryId)
      });
    } catch (err) {
      showToast(err?.message || "Could not save entry.", { type: "error" });
      btn.disabled = false;
      btn.textContent = "Add saving";
    }
  });
}

// ---------------------------------------------------------------------------
// Render: History
// ---------------------------------------------------------------------------
function renderHistoryView() {
  const today = todayLocal();
  const streaks = computeStreaks(state.entries, today);
  const { months, bestMonth } = computeMonthlyStats(state.entries, today, 6);

  // Group entries by date descending
  const groupsMap = new Map();
  for (const e of state.entries) {
    const key = e.date || "Unknown";
    if (!groupsMap.has(key)) groupsMap.set(key, []);
    groupsMap.get(key).push(e);
  }
  const dateKeys = Array.from(groupsMap.keys()).sort((a, b) => b.localeCompare(a));

  const historyHtml = state.entriesLoading
    ? `<div class="empty-state"><div class="spinner" style="margin: 0 auto 10px;"></div><p>Loading history…</p></div>`
    : state.entriesError
      ? `<div class="alert error">${escapeHtml(state.entriesError)}</div>`
      : dateKeys.length === 0
        ? `
          <div class="empty-state">
            <div class="empty-state-icon">🌱</div>
            <h3>No entries yet</h3>
            <p>Add your first saving to start your history and plant your first tree.</p>
            <button type="button" class="btn btn-primary btn-sm" id="hist-empty-add">Add first saving</button>
          </div>
        `
        : dateKeys
            .map((dateKey) => {
              const items = groupsMap.get(dateKey);
              const dayNet = roundMoney(
                items.reduce(
                  (sum, item) => sum + (item.type === "withdrawal" ? -Number(item.amount) : Number(item.amount)),
                  0
                )
              );
              const chSummary = computeChallengeSummary(state.profile?.challenge365);
              const rows = items
                .map((item) => {
                  const isW = item.type === "withdrawal";
                  const isCh = isChallengeEntry(item);
                  const isActiveCh = isCh && Object.values(chSummary.boxes).some((b) => b.entryId === item.id);
                  const badgeHtml = isCh
                    ? `<span class="challenge-badge">${isActiveCh ? "365" : "365 Past"}</span>`
                    : "";
                  const actionsHtml = isCh
                    ? `<button type="button" class="btn btn-secondary btn-sm" data-undo-ch-entry="${escapeHtml(item.id)}" data-ch-amount="${escapeHtml(item.challengeBox || item.amount)}" style="padding: 6px 10px; font-size: 11px;">Undo</button>`
                    : `
                        <button type="button" class="icon-btn" data-edit-entry="${escapeHtml(item.id)}" aria-label="Edit entry">✎</button>
                        <button type="button" class="icon-btn danger" data-del-entry="${escapeHtml(item.id)}" aria-label="Delete entry">✕</button>
                      `;
                  return `
                    <div class="entry-item">
                      <div class="entry-icon ${isW ? "withdrawal" : "saving"}">${isW ? "−" : "+"}</div>
                      <div class="entry-main">
                        <div class="entry-title">${escapeHtml(item.note || (isW ? "Withdrawal" : "Saving"))}${badgeHtml}</div>
                        <div class="entry-sub">${isCh ? "Challenge entry · undo only" : isW ? "Withdrawal" : "Saving"}</div>
                      </div>
                      <div class="entry-amount ${isW ? "withdrawal" : "saving"}">${isW ? "−" : "+"}${formatINR(item.amount)}</div>
                      <div class="row" style="gap: 6px;">
                        ${actionsHtml}
                      </div>
                    </div>
                  `;
                })
                .join("");

              return `
                <div class="date-group">
                  <div class="date-group-header">
                    <span>${escapeHtml(formatFriendlyDate(dateKey, today))}</span>
                    <span>${formatINR(dayNet, { showSign: true })}</span>
                  </div>
                  ${rows}
                </div>
              `;
            })
            .join("");

  return `
    <div class="view-enter">
      <header class="top-bar">
        <div>
          <h1 class="page-title">HISTORY</h1>
          <div class="brand-sub">Entries, streaks &amp; monthly chart</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="hist-add-btn">+ Add</button>
      </header>

      <div class="goal-stats" style="margin-top: 0; margin-bottom: 14px;">
        <div class="card stat-tile" style="padding: 14px 10px;">
          <div class="stat-val">${streaks.current}d</div>
          <div class="stat-label">Current streak</div>
        </div>
        <div class="card stat-tile" style="padding: 14px 10px;">
          <div class="stat-val">${streaks.longest}d</div>
          <div class="stat-label">Longest streak</div>
        </div>
        <div class="card stat-tile" style="padding: 14px 10px;">
          <div class="stat-val">${bestMonth ? formatINR(bestMonth.net, { compact: true }) : "—"}</div>
          <div class="stat-label">${bestMonth ? escapeHtml(bestMonth.short + " best") : "Best month"}</div>
        </div>
      </div>

      <section class="card">
        <div class="card-header">
          <h2 class="section-title">Monthly chart</h2>
          ${bestMonth ? `<span class="pill-badge accent">Best: ${escapeHtml(bestMonth.long)}</span>` : ""}
        </div>
        ${renderMonthlyChartSVG(months, bestMonth?.key)}
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="section-title">By date</h2>
          <button type="button" class="btn btn-secondary btn-sm" id="hist-withdraw-btn">− Withdraw</button>
        </div>
        ${historyHtml}
      </section>
    </div>
  `;
}

function bindHistoryView() {
  document.getElementById("hist-add-btn")?.addEventListener("click", () => openEntryModal());
  document.getElementById("hist-empty-add")?.addEventListener("click", () => openEntryModal());
  document.getElementById("hist-withdraw-btn")?.addEventListener("click", () =>
    openEntryModal({ defaultType: "withdrawal" })
  );

  appEl.querySelectorAll("[data-edit-entry]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const entry = state.entries.find((e) => e.id === btn.dataset.editEntry);
      if (entry) openEntryModal({ entry });
    });
  });

  appEl.querySelectorAll("[data-del-entry]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const entry = state.entries.find((e) => e.id === btn.dataset.delEntry);
      if (!entry) return;
      if (!confirm(`Delete this ${entry.type} of ${formatINR(entry.amount)}?`)) return;
      try {
        await deleteSavingsEntry({
          uid: state.user.uid,
          entryId: entry.id,
          existingEntries: state.entries,
          userName: state.profile?.name || state.user.displayName || "Saver",
          groupIds: state.groups.map((g) => g.id)
        });
        showToast("Entry deleted.");
      } catch (err) {
        showToast(err?.message || "Could not delete entry.", { type: "error" });
      }
    });
  });

  appEl.querySelectorAll("[data-undo-ch-entry]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const entryId = btn.dataset.undoChEntry;
      const amt = Number(btn.dataset.chAmount);
      if (!confirm(`Undo this ${formatINR(amt)} challenge saving? If it belongs to your current round, the box will return to your grid.`)) return;
      btn.disabled = true;
      try {
        await undoChallengeBox({
          uid: state.user.uid,
          amount: amt,
          entryId,
          existingEntries: state.entries,
          userName: state.profile?.name || state.user.displayName || "Saver",
          groupIds: state.groups.map((g) => g.id)
        });
        showToast(`Undid ${formatINR(amt)}.`);
      } catch (err) {
        btn.disabled = false;
        showToast(err?.message || "Could not undo challenge entry.", { type: "error" });
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Render: 365 Days Saving Challenge
// ---------------------------------------------------------------------------
function openChallengeConfirmModal(amount) {
  openModal(
    `
    <div class="card-header">
      <h2 class="section-title">365 Days Challenge</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
    </div>
    <div class="stack-md" style="text-align: center; padding: 6px 0;">
      <div class="brand-mark" style="margin: 0 auto; width: 64px; height: 64px; font-size: 20px; color: var(--accent);">${formatINR(amount)}</div>
      <h3 style="font-family: var(--font-display); font-size: 22px; font-weight: 700;">Save ${formatINR(amount)} today?</h3>
      <p class="muted">This box will disappear from your grid and ${formatINR(amount)} will be added to your total savings for today (${escapeHtml(todayLocal())}).</p>
      <div id="ch-confirm-err" class="alert error hidden"></div>
      <div class="input-row">
        <button type="button" class="btn btn-secondary btn-block" id="ch-cancel">Cancel</button>
        <button type="button" class="btn btn-accent btn-block" id="ch-confirm">Save ${formatINR(amount)}</button>
      </div>
    </div>
    `,
    (root) => {
      root.querySelector("#modal-close").addEventListener("click", closeModal);
      root.querySelector("#ch-cancel").addEventListener("click", closeModal);
      root.querySelector("#ch-confirm").addEventListener("click", async () => {
        const btn = root.querySelector("#ch-confirm");
        const errBox = root.querySelector("#ch-confirm-err");
        errBox.classList.add("hidden");
        btn.disabled = true;
        btn.textContent = "Saving…";
        state.challengeBusy = true;
        try {
          const res = await saveChallengeBox({
            uid: state.user.uid,
            amount,
            date: todayLocal(),
            userName: state.profile?.name || state.user.displayName || "Saver",
            groupIds: state.groups.map((g) => g.id)
          });
          closeModal();
          showToast(`Saved ${formatINR(amount)}!`, {
            undoLabel: "Undo",
            onUndo: async () => {
              try {
                await undoChallengeBox({
                  uid: state.user.uid,
                  amount,
                  entryId: res.entryId,
                  existingEntries: state.entries,
                  userName: state.profile?.name || state.user.displayName || "Saver",
                  groupIds: state.groups.map((g) => g.id)
                });
                showToast(`${formatINR(amount)} box restored.`);
              } catch (err) {
                showToast(err?.message || "Could not undo box.", { type: "error" });
              }
            }
          });
        } catch (err) {
          errBox.textContent = err?.message || "Could not save this box.";
          errBox.classList.remove("hidden");
          btn.disabled = false;
          btn.textContent = `Save ${formatINR(amount)}`;
        } finally {
          state.challengeBusy = false;
        }
      });
    }
  );
}

function openChallengeSavedModal() {
  const ch = computeChallengeSummary(state.profile?.challenge365);
  const today = todayLocal();

  const buildList = (summary) => {
    if (summary.savedItems.length === 0) {
      return `
        <div class="empty-state" style="padding: 18px 8px;">
          <h3>No boxes saved yet</h3>
          <p>Tap any box from ₹1 to ₹365 to start your challenge.</p>
        </div>
      `;
    }
    return summary.savedItems
      .map(
        (item) => `
        <div class="entry-item">
          <div class="entry-icon saving" style="font-size: 13px;">✓</div>
          <div class="entry-main">
            <div class="entry-title">${formatINR(item.amount)}</div>
            <div class="entry-sub">${escapeHtml(formatFriendlyDate(item.date, today))} (${escapeHtml(item.date)})</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-modal-undo-box="${item.amount}" data-modal-undo-id="${escapeHtml(item.entryId)}" style="padding: 6px 11px; font-size: 11.5px;">Undo</button>
        </div>
      `
      )
      .join("");
  };

  openModal(
    `
    <div class="card-header">
      <div>
        <h2 class="section-title">Saved amounts</h2>
        <p class="tiny" id="ch-saved-meta">${ch.daysCompleted} / 365 saved · ${formatINR(ch.totalSaved)} total</p>
      </div>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
    </div>
    <div id="ch-saved-err" class="alert error hidden" style="margin-bottom: 10px;"></div>
    <div id="ch-saved-list" class="stack-sm">${buildList(ch)}</div>
    `,
    (root) => {
      root.querySelector("#modal-close").addEventListener("click", closeModal);

      const bindUndo = () => {
        root.querySelectorAll("[data-modal-undo-box]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const amount = Number(btn.dataset.modalUndoBox);
            const entryId = btn.dataset.modalUndoId;
            const errBox = root.querySelector("#ch-saved-err");
            errBox.classList.add("hidden");
            btn.disabled = true;
            btn.textContent = "…";
            try {
              await undoChallengeBox({
                uid: state.user.uid,
                amount,
                entryId,
                existingEntries: state.entries,
                userName: state.profile?.name || state.user.displayName || "Saver",
                groupIds: state.groups.map((g) => g.id)
              });
              showToast(`Brought ${formatINR(amount)} back to your grid.`);
              // Wait briefly for snapshot, or update locally immediately
              const nextProfile = { ...(state.profile || {}) };
              if (nextProfile.challenge365?.boxes) {
                const copyBoxes = { ...nextProfile.challenge365.boxes };
                delete copyBoxes[String(amount)];
                nextProfile.challenge365 = { ...nextProfile.challenge365, boxes: copyBoxes };
              }
              const updated = computeChallengeSummary(nextProfile.challenge365);
              const listEl = root.querySelector("#ch-saved-list");
              const metaEl = root.querySelector("#ch-saved-meta");
              if (listEl) listEl.innerHTML = buildList(updated);
              if (metaEl) metaEl.textContent = `${updated.daysCompleted} / 365 saved · ${formatINR(updated.totalSaved)} total`;
              bindUndo();
            } catch (err) {
              errBox.textContent = err?.message || "Could not undo this box.";
              errBox.classList.remove("hidden");
              btn.disabled = false;
              btn.textContent = "Undo";
            }
          });
        });
      };
      bindUndo();
    }
  );
}

function openChallengeRestartModal() {
  const ch = computeChallengeSummary(state.profile?.challenge365);
  openModal(
    `
    <div class="card-header">
      <h2 class="section-title">Restart challenge?</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
    </div>
    <div class="stack-md">
      <div class="alert warn">
        All 365 boxes (₹1 to ₹365) will return to your grid and progress will reset to <strong>0/365</strong>. Your past savings entries (${formatINR(ch.totalSaved)} from this round) and total balance will be <strong>kept safely</strong> in History.
      </div>
      <div id="ch-restart-err" class="alert error hidden"></div>
      <div class="input-row">
        <button type="button" class="btn btn-secondary btn-block" id="ch-restart-cancel">Cancel</button>
        <button type="button" class="btn btn-danger-solid btn-block" id="ch-restart-confirm">Restart</button>
      </div>
    </div>
    `,
    (root) => {
      root.querySelector("#modal-close").addEventListener("click", closeModal);
      root.querySelector("#ch-restart-cancel").addEventListener("click", closeModal);
      root.querySelector("#ch-restart-confirm").addEventListener("click", async () => {
        const btn = root.querySelector("#ch-restart-confirm");
        const errBox = root.querySelector("#ch-restart-err");
        errBox.classList.add("hidden");
        btn.disabled = true;
        btn.textContent = "Restarting…";
        try {
          await restartChallenge365({ uid: state.user.uid });
          closeModal();
          showToast("Challenge restarted! Your past savings were kept.");
        } catch (err) {
          errBox.textContent = err?.message || "Could not restart challenge.";
          errBox.classList.remove("hidden");
          btn.disabled = false;
          btn.textContent = "Restart";
        }
      });
    }
  );
}

function renderChallengeView() {
  const ch = computeChallengeSummary(state.profile?.challenge365);

  const gridHtml = ch.isComplete
    ? `
      <div class="empty-state">
        <div class="empty-state-icon" style="background: var(--accent); color: var(--accent-ink);">★</div>
        <h3>Challenge completed!</h3>
        <p>You saved all 365 boxes for a total of ${formatINR(ch.target)}.</p>
        <button type="button" class="btn btn-accent btn-sm" id="ch-complete-restart">Start a new round</button>
      </div>
    `
    : `
      <div class="challenge-grid" id="challenge-grid" aria-label="Remaining savings boxes from 1 to 365 rupees">
        ${ch.remainingBoxes
          .map(
            (amt) =>
              `<button type="button" class="challenge-box" data-ch-box="${amt}" ${state.challengeBusy ? "disabled" : ""}>₹${amt}</button>`
          )
          .join("")}
      </div>
    `;

  return `
    <div class="view-enter">
      <header class="top-bar">
        <div>
          <button type="button" class="btn btn-secondary btn-sm" id="ch-back" style="margin-bottom: 10px;">← Home</button>
          <h1 class="page-title">365 DAYS</h1>
          <div class="brand-sub">Target ${formatINR(ch.target)} · tap boxes in any order</div>
        </div>
        ${ch.round > 0 ? `<span class="pill-badge soft">Round ${ch.round + 1}</span>` : ""}
      </header>

      <!-- 4 Top Summary Cards -->
      <section class="challenge-stats-grid" aria-label="Challenge summary">
        <div class="challenge-stat-card highlight">
          <div class="challenge-stat-label">Total saved</div>
          <div class="challenge-stat-value">${formatINR(ch.totalSaved)}</div>
        </div>
        <div class="challenge-stat-card">
          <div class="challenge-stat-label">Days completed</div>
          <div class="challenge-stat-value">${ch.daysCompleted}<span style="font-size: 14px; color: var(--ink-muted); font-weight: 500;">/365</span></div>
        </div>
        <div class="challenge-stat-card">
          <div class="challenge-stat-label">Boxes remaining</div>
          <div class="challenge-stat-value">${ch.boxesRemaining}</div>
        </div>
        <div class="challenge-stat-card">
          <div class="challenge-stat-label">Amount remaining</div>
          <div class="challenge-stat-value">${formatINR(ch.amountRemaining)}</div>
        </div>
      </section>

      <!-- Progress Bar -->
      <section class="card" style="margin-bottom: 14px;">
        <div class="row-between">
          <span class="section-title">Progress</span>
          <span class="pill-badge accent">${ch.percent}%</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${ch.percent}" aria-valuemin="0" aria-valuemax="100" style="margin: 10px 0 6px;">
          <div class="progress-fill" style="width: ${ch.percent}%;"></div>
        </div>
        <div class="row-between tiny">
          <span>${formatINR(ch.totalSaved)} saved</span>
          <span>Target ${formatINR(ch.target)}</span>
        </div>
      </section>

      <!-- Actions: View saved amounts + Restart -->
      <div class="challenge-actions">
        <button type="button" class="btn btn-primary" id="btn-ch-view-saved">
          View saved amounts (${ch.daysCompleted})
        </button>
        <button type="button" class="btn btn-secondary" id="btn-ch-restart" ${ch.daysCompleted === 0 ? "disabled" : ""}>
          Restart
        </button>
      </div>

      <!-- 5-per-row Grid of Remaining Boxes (₹1 to ₹365) -->
      <section class="card">
        <div class="card-header">
          <h2 class="section-title">Tap a box to save</h2>
          <span class="tiny">${ch.boxesRemaining} left</span>
        </div>
        ${gridHtml}
      </section>
    </div>
  `;
}

function bindChallengeView() {
  document.getElementById("ch-back")?.addEventListener("click", () => setTab("home"));
  document.getElementById("btn-ch-view-saved")?.addEventListener("click", openChallengeSavedModal);
  document.getElementById("btn-ch-restart")?.addEventListener("click", openChallengeRestartModal);
  document.getElementById("ch-complete-restart")?.addEventListener("click", openChallengeRestartModal);

  document.getElementById("challenge-grid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ch-box]");
    if (!btn) return;
    const amt = Number(btn.dataset.chBox);
    if (amt >= 1 && amt <= 365) openChallengeConfirmModal(amt);
  });
}

// ---------------------------------------------------------------------------
// Render: Groups
// ---------------------------------------------------------------------------
function openGroupDetail(groupId) {
  state.activeGroupId = groupId;
  state.groupMembers = [];
  state.groupMessages = [];
  state.groupDetailError = "";
  clearGroupDetailSubs();

  state.groupUnsubs.push(
    subscribeGroupMembers(
      groupId,
      (members) => {
        state.groupMembers = members;
        if (state.activeTab === "groups" && state.activeGroupId === groupId) {
          patchGroupMembersDom();
        }
      },
      (err) => {
        state.groupDetailError = err?.message || "Could not load group members.";
        if (state.activeTab === "groups" && state.activeGroupId === groupId) {
          patchGroupMembersDom();
        }
      }
    )
  );

  state.groupUnsubs.push(
    subscribeGroupMessages(
      groupId,
      (messages) => {
        state.groupMessages = messages;
        if (state.activeTab === "groups" && state.activeGroupId === groupId) {
          patchGroupMessagesDom();
        }
      },
      (err) => {
        state.groupDetailError = err?.message || "Could not load messages.";
        if (state.activeTab === "groups" && state.activeGroupId === groupId) {
          patchGroupMessagesDom();
        }
      }
    )
  );

  render();
}

function buildMembersListHtml() {
  if (state.groupDetailError) {
    return `<div class="alert error">${escapeHtml(state.groupDetailError)}</div>`;
  }
  if (state.groupMembers.length === 0) {
    return `<p class="muted">Loading members…</p>`;
  }
  return state.groupMembers
    .map((m, idx) => {
      const isMe = m.id === state.user?.uid;
      return `
        <div class="member-row">
          <div class="row">
            <div class="rank-badge ${idx === 0 ? "first" : ""}">${idx + 1}</div>
            <div>
              <div style="font-weight: 700; font-size: 14px;">${escapeHtml(m.name || "Saver")}${isMe ? " (You)" : ""}</div>
            </div>
          </div>
          <strong style="font-variant-numeric: tabular-nums;">${formatINR(m.totalSaved || 0)}</strong>
        </div>
      `;
    })
    .join("");
}

function buildMessagesListHtml() {
  if (state.groupMessages.length === 0) {
    return `<p class="muted" style="text-align: center; margin: auto;">No messages yet. Say hello to your group!</p>`;
  }
  return state.groupMessages
    .map((msg) => {
      const isMine = msg.uid === state.user?.uid;
      return `
        <div class="chat-msg ${isMine ? "mine" : ""}">
          <div class="chat-meta">
            <span><strong>${escapeHtml(isMine ? "You" : msg.senderName || "Saver")}</strong> · ${escapeHtml(formatRelativeTime(msg.createdAt))}</span>
            ${isMine ? `<button type="button" class="chat-del-btn" data-del-msg="${escapeHtml(msg.id)}">Delete</button>` : ""}
          </div>
          <div class="chat-text">${escapeHtml(msg.text || "")}</div>
        </div>
      `;
    })
    .join("");
}

function patchGroupMembersDom() {
  const el = document.getElementById("members-list");
  if (el) el.innerHTML = buildMembersListHtml();
}

function patchGroupMessagesDom() {
  const el = document.getElementById("chat-messages");
  if (!el) return;
  el.innerHTML = buildMessagesListHtml();
  el.scrollTop = el.scrollHeight;
  el.querySelectorAll("[data-del-msg]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await deleteGroupMessage({ groupId: state.activeGroupId, messageId: btn.dataset.delMsg });
      } catch (err) {
        showToast(err?.message || "Could not delete message.", { type: "error" });
      }
    });
  });
}

function renderGroupsView() {
  if (state.activeGroupId) {
    const group = state.groups.find((g) => g.id === state.activeGroupId);
    if (!group) {
      return `
        <div class="card empty-state view-enter">
          <h3>Group unavailable</h3>
          <p>You are no longer a member of this group.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-back-groups">Back to groups</button>
        </div>
      `;
    }

    return `
      <div class="view-enter">
        <header class="top-bar">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-back-groups">← Back</button>
          <button type="button" class="btn btn-danger btn-sm" id="btn-leave-group">Leave</button>
        </header>

        <section class="card">
          <h2 style="font-family: var(--font-display); font-size: 22px; font-weight: 700; letter-spacing: -0.02em;">${escapeHtml(group.name)}</h2>
          <div class="row wrap" style="margin-top: 10px;">
            <span class="code-chip" id="invite-code-chip">${escapeHtml(formatInviteCodeDisplay(group.inviteCode))}</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-code">Copy invite code</button>
          </div>
          <p class="tiny" style="margin-top: 8px;">Share this code with friends so they can join. Only names and total saved amounts are visible to group members.</p>
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="section-title">Members (${(group.memberIds || []).length})</h2>
            <span class="tiny">Totals only</span>
          </div>
          <div id="members-list">${buildMembersListHtml()}</div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="section-title">Group chat</h2>
          </div>
          <div id="chat-messages" class="chat-box">${buildMessagesListHtml()}</div>
          <form id="chat-form" class="chat-form">
            <input class="input" id="chat-input" type="text" maxlength="500" placeholder="Write a message…" required autocomplete="off" />
            <button type="submit" class="btn btn-primary btn-sm" id="chat-send-btn">Send</button>
          </form>
        </section>
      </div>
    `;
  }

  const listHtml = state.groupsLoading
    ? `<div class="empty-state"><div class="spinner" style="margin: 0 auto 10px;"></div><p>Loading groups…</p></div>`
    : state.groupsError
      ? `<div class="alert error">${escapeHtml(state.groupsError)}</div>`
      : state.groups.length === 0
        ? `
          <div class="empty-state">
            <div class="empty-state-icon">👥</div>
            <h3>No groups yet</h3>
            <p>Create a savings group or join one with an invite code to cheer each other on.</p>
          </div>
        `
        : state.groups
            .map(
              (g) => `
              <button type="button" class="group-item" data-open-group="${escapeHtml(g.id)}">
                <div>
                  <div style="font-size: 15px; font-weight: 800;">${escapeHtml(g.name)}</div>
                  <div class="tiny">${(g.memberIds || []).length} ${(g.memberIds || []).length === 1 ? "member" : "members"} · Code: ${escapeHtml(formatInviteCodeDisplay(g.inviteCode))}</div>
                </div>
                <span style="font-weight: 800;">→</span>
              </button>
            `
            )
            .join("");

  return `
    <div class="view-enter">
      <header class="top-bar">
        <div>
          <h1 class="page-title">GROUPS</h1>
          <div class="brand-sub">Save together, stay private</div>
        </div>
      </header>

      <section class="card stack-sm">
        <div class="input-row">
          <button type="button" class="btn btn-primary btn-block" id="btn-open-create-group">+ Create group</button>
          <button type="button" class="btn btn-accent btn-block" id="btn-open-join-group">Join by code</button>
        </div>
        <p class="tiny">Members see only each other’s name and total saved — never email, phone, or entries.</p>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="section-title">Your groups</h2>
        </div>
        <div class="stack-sm">${listHtml}</div>
      </section>
    </div>
  `;
}

function bindGroupsView() {
  if (state.activeGroupId) {
    const group = state.groups.find((g) => g.id === state.activeGroupId);
    document.getElementById("btn-back-groups")?.addEventListener("click", () => {
      state.activeGroupId = null;
      clearGroupDetailSubs();
      render();
    });

    document.getElementById("btn-copy-code")?.addEventListener("click", async () => {
      const code = formatInviteCodeDisplay(group?.inviteCode || "");
      try {
        await navigator.clipboard.writeText(code);
        showToast("Invite code copied!");
      } catch {
        showToast(`Code: ${code}`);
      }
    });

    document.getElementById("btn-leave-group")?.addEventListener("click", async () => {
      if (!group) return;
      const isLast = (group.memberIds || []).length <= 1;
      const msg = isLast
        ? `You are the last member. Leaving will delete "${group.name}". Continue?`
        : `Leave "${group.name}"?`;
      if (!confirm(msg)) return;
      try {
        await leaveGroup({ uid: state.user.uid, group });
        state.activeGroupId = null;
        clearGroupDetailSubs();
        showToast("You left the group.");
        render();
      } catch (err) {
        showToast(err?.message || "Could not leave group.", { type: "error" });
      }
    });

    patchGroupMessagesDom();

    document.getElementById("chat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("chat-input");
      const btn = document.getElementById("chat-send-btn");
      const text = input.value;
      if (!text.trim()) return;
      btn.disabled = true;
      try {
        await sendGroupMessage({
          groupId: group.id,
          uid: state.user.uid,
          senderName: state.profile?.name || state.user.displayName || "Saver",
          text
        });
        input.value = "";
      } catch (err) {
        showToast(err?.message || "Could not send message.", { type: "error" });
      } finally {
        btn.disabled = false;
        input.focus();
      }
    });
    return;
  }

  appEl.querySelectorAll("[data-open-group]").forEach((btn) => {
    btn.addEventListener("click", () => openGroupDetail(btn.dataset.openGroup));
  });

  document.getElementById("btn-open-create-group")?.addEventListener("click", () => {
    openModal(
      `
      <div class="card-header">
        <h2 class="section-title">Create a group</h2>
        <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
      </div>
      <form id="cg-form" class="stack-sm">
        <div id="cg-error" class="alert error hidden"></div>
        <div class="field">
          <label for="cg-name">Group name</label>
          <input class="input" id="cg-name" type="text" maxlength="60" placeholder="Goa Trip Fund" required />
        </div>
        <button type="submit" class="btn btn-primary btn-block" id="cg-submit">Create group</button>
      </form>
      `,
      (root) => {
        root.querySelector("#modal-close").addEventListener("click", closeModal);
        root.querySelector("#cg-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const errBox = root.querySelector("#cg-error");
          const btn = root.querySelector("#cg-submit");
          errBox.classList.add("hidden");
          btn.disabled = true;
          btn.textContent = "Creating…";
          try {
            const bal = getEffectiveBalance();
            const created = await createGroup({
              uid: state.user.uid,
              userName: state.profile?.name || state.user.displayName || "Saver",
              totalSaved: bal.totalSaved,
              groupName: root.querySelector("#cg-name").value
            });
            closeModal();
            showToast(`Group created! Code: ${formatInviteCodeDisplay(created.inviteCode)}`);
            openGroupDetail(created.id);
          } catch (err) {
            errBox.textContent = err?.message || "Could not create group.";
            errBox.classList.remove("hidden");
            btn.disabled = false;
            btn.textContent = "Create group";
          }
        });
      }
    );
  });

  document.getElementById("btn-open-join-group")?.addEventListener("click", () => {
    openModal(
      `
      <div class="card-header">
        <h2 class="section-title">Join by invite code</h2>
        <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
      </div>
      <form id="jg-form" class="stack-sm">
        <div id="jg-error" class="alert error hidden"></div>
        <div class="field">
          <label for="jg-code">Invite code</label>
          <input class="input" id="jg-code" type="text" maxlength="12" placeholder="K7M9-P2XQ" style="text-transform: uppercase; letter-spacing: 0.08em;" required />
        </div>
        <button type="submit" class="btn btn-primary btn-block" id="jg-submit">Join group</button>
      </form>
      `,
      (root) => {
        root.querySelector("#modal-close").addEventListener("click", closeModal);
        root.querySelector("#jg-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const errBox = root.querySelector("#jg-error");
          const btn = root.querySelector("#jg-submit");
          errBox.classList.add("hidden");
          btn.disabled = true;
          btn.textContent = "Joining…";
          try {
            const bal = getEffectiveBalance();
            const groupId = await joinGroupByCode({
              uid: state.user.uid,
              userName: state.profile?.name || state.user.displayName || "Saver",
              totalSaved: bal.totalSaved,
              code: root.querySelector("#jg-code").value,
              currentGroupIds: state.groups.map((g) => g.id)
            });
            closeModal();
            showToast("Joined group!");
            openGroupDetail(groupId);
          } catch (err) {
            errBox.textContent = err?.message || "Could not join group.";
            errBox.classList.remove("hidden");
            btn.disabled = false;
            btn.textContent = "Join group";
          }
        });
      }
    );
  });
}

// ---------------------------------------------------------------------------
// Render: Profile
// ---------------------------------------------------------------------------
function renderProfileView() {
  const p = state.profile || {};
  const name = p.name || state.user?.displayName || "Saver";
  const email = p.email || state.user?.email || "";
  const phone = p.phone || "";
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0] || "")
    .join("")
    .toUpperCase() || "S";

  const notif = p.notifications || { enabled: false, time: "20:00", timeZone: detectTimeZone() };
  const tzList = Array.from(new Set([notif.timeZone || detectTimeZone(), detectTimeZone(), ...COMMON_TIMEZONES]));
  const isAdmin = isAdminUid(state.user?.uid);
  const goal = computeGoalProgress(
    getEffectiveBalance().totalSaved,
    p.goalAmount || 0,
    p.goalDate || "",
    todayLocal()
  );

  return `
    <div class="view-enter">
      <header class="top-bar">
        <div>
          <h1 class="page-title">PROFILE</h1>
          <div class="brand-sub">Account, reminders &amp; privacy</div>
        </div>
      </header>

      <section class="card">
        <div class="row-between">
          <div class="row" style="min-width: 0;">
            <div class="avatar">${escapeHtml(initials)}</div>
            <div style="min-width: 0;">
              <div style="font-size: 17px; font-weight: 800;">${escapeHtml(name)}</div>
              <div class="muted" style="overflow: hidden; text-overflow: ellipsis;">${escapeHtml(email)}</div>
              <div class="tiny">${escapeHtml(phone || "No phone added")}</div>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-edit-profile">Edit</button>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="section-title">Savings goal</h2>
          <button type="button" class="btn btn-secondary btn-sm" id="prof-edit-goal">${goal.hasGoal ? "Edit" : "Set"}</button>
        </div>
        ${
          goal.hasGoal
            ? `<p class="muted">Target <strong style="color: var(--green);">${formatINR(goal.target)}</strong>${goal.goalDate ? ` by ${escapeHtml(formatFriendlyDate(goal.goalDate, todayLocal()))}` : ""} · ${formatINR(goal.amountLeft)} left</p>`
            : `<p class="muted">No savings goal set yet.</p>`
        }
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="section-title">Daily reminder</h2>
          <span class="pill-badge soft">Free tier</span>
        </div>
        <p class="tiny" style="margin-bottom: 10px;">Reminds you at your chosen time and time zone if you haven't saved yet that day (in-app banner + browser notification while the app is open).</p>
        <div class="alert warn" style="margin-bottom: 12px; font-weight: 500;">
          <strong>Skipped to stay 100% free:</strong> Background push when the app is closed requires Firebase Cloud Functions (Blaze plan / card on file), so it is not included.
        </div>
        ${
          state.notifCap && !state.notifCap.supported
            ? `<div class="alert warn" style="margin-bottom: 10px;">${escapeHtml(state.notifCap.reason)}</div>`
            : ""
        }
        <form id="notif-form" class="stack-sm">
          <div class="row-between">
            <label class="toggle-switch" for="notif-enabled">
              <input id="notif-enabled" type="checkbox" ${notif.enabled ? "checked" : ""} />
              <span>Enable daily reminder</span>
            </label>
          </div>
          <div class="input-row">
            <div class="field">
              <label for="notif-time">Time</label>
              <input class="input" id="notif-time" type="time" value="${escapeHtml(notif.time || "20:00")}" required />
            </div>
            <div class="field">
              <label for="notif-tz">Time zone</label>
              <select class="select" id="notif-tz">
                ${tzList
                  .map(
                    (tz) => `<option value="${escapeHtml(tz)}" ${tz === notif.timeZone ? "selected" : ""}>${escapeHtml(tz)}</option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="notif-save-btn">Save reminder settings</button>
        </form>

        <div style="margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border);" class="stack-sm">
          <div class="row-between">
            <div>
              <div class="micro-label" style="color: var(--ink);">Phone alert (always free)</div>
              <p class="tiny" style="margin-top: 2px;">Add a repeating daily alarm to your phone's calendar so it rings even when Savings Town is closed.</p>
            </div>
          </div>
          <div class="input-row">
            <button type="button" class="btn btn-accent btn-sm btn-block" id="btn-add-ics">Download .ics</button>
            <button type="button" class="btn btn-secondary btn-sm btn-block" id="btn-add-gcal">Google Calendar</button>
          </div>
        </div>
      </section>

      ${
        isAdmin
          ? `
        <section class="card" style="border: 1px solid var(--ink); background: var(--accent-soft);">
          <div class="row-between">
            <div>
              <h2 class="section-title">Admin console</h2>
              <p class="tiny">View total users, savings &amp; entries</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="prof-open-admin">Open</button>
          </div>
        </section>
      `
          : ""
      }

      <section class="card stack-sm">
        <button type="button" class="btn btn-secondary btn-block" id="prof-privacy-btn">Privacy Notice</button>
        <button type="button" class="btn btn-secondary btn-block" id="btn-logout">Log out</button>
        <button type="button" class="btn btn-danger btn-block" id="btn-delete-account">Delete my account</button>
        <p class="tiny" style="text-align: center;">Your User ID: <code>${escapeHtml(state.user?.uid || "")}</code></p>
      </section>
    </div>
  `;
}

function bindProfileView() {
  document.getElementById("prof-edit-goal")?.addEventListener("click", openGoalModal);
  document.getElementById("prof-privacy-btn")?.addEventListener("click", openPrivacyNoticeModal);
  document.getElementById("prof-open-admin")?.addEventListener("click", () => setTab("admin"));

  document.getElementById("btn-edit-profile")?.addEventListener("click", () => {
    openModal(
      `
      <div class="card-header">
        <h2 class="section-title">Edit profile</h2>
        <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
      </div>
      <form id="ep-form" class="stack-sm">
        <div id="ep-error" class="alert error hidden"></div>
        <div class="field">
          <label for="ep-name">Full name</label>
          <input class="input" id="ep-name" type="text" maxlength="80" value="${escapeHtml(state.profile?.name || "")}" required />
        </div>
        <div class="field">
          <label for="ep-phone">Phone number</label>
          <input class="input" id="ep-phone" type="tel" maxlength="20" value="${escapeHtml(state.profile?.phone || "")}" required />
        </div>
        <button type="submit" class="btn btn-primary btn-block" id="ep-submit">Save profile</button>
      </form>
      `,
      (root) => {
        root.querySelector("#modal-close").addEventListener("click", closeModal);
        root.querySelector("#ep-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const errBox = root.querySelector("#ep-error");
          const btn = root.querySelector("#ep-submit");
          errBox.classList.add("hidden");
          btn.disabled = true;
          btn.textContent = "Saving…";
          try {
            await updateUserProfileDetails({
              uid: state.user.uid,
              name: root.querySelector("#ep-name").value,
              phone: root.querySelector("#ep-phone").value,
              groupIds: state.groups.map((g) => g.id)
            });
            showToast("Profile updated.");
            closeModal();
          } catch (err) {
            errBox.textContent = err?.message || "Could not update profile.";
            errBox.classList.remove("hidden");
            btn.disabled = false;
            btn.textContent = "Save profile";
          }
        });
      }
    );
  });

  document.getElementById("notif-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("notif-save-btn");
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
      const enabled = document.getElementById("notif-enabled").checked;
      const time = document.getElementById("notif-time").value;
      const timeZone = document.getElementById("notif-tz").value;
      const res = await saveNotificationSettings({
        uid: state.user.uid,
        enabled,
        time,
        timeZone
      });
      if (enabled && res.permission === "denied") {
        showToast("Saved! Browser notifications are blocked, so you'll see the in-app reminder.");
      } else {
        showToast(enabled ? `Daily reminder set for ${time} (${timeZone}).` : "Daily reminders turned off.");
      }
    } catch (err) {
      showToast(err?.message || "Could not save notification settings.", { type: "error" });
    } finally {
      btn.disabled = false;
      btn.textContent = "Save reminder settings";
    }
  });

  document.getElementById("btn-add-ics")?.addEventListener("click", () => {
    const saved = state.profile?.notifications || {};
    const time = document.getElementById("notif-time")?.value || saved.time || "20:00";
    const timeZone = document.getElementById("notif-tz")?.value || saved.timeZone || detectTimeZone();
    downloadReminderICS({ time, timeZone });
    showToast("Calendar file downloaded! Open it to add your daily phone alert.");
  });

  document.getElementById("btn-add-gcal")?.addEventListener("click", () => {
    const saved = state.profile?.notifications || {};
    const time = document.getElementById("notif-time")?.value || saved.time || "20:00";
    const timeZone = document.getElementById("notif-tz")?.value || saved.timeZone || detectTimeZone();
    openGoogleCalendarReminder({ time, timeZone });
  });

  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    try {
      await logoutUser();
    } catch (err) {
      showToast(err?.message || "Could not log out.", { type: "error" });
    }
  });

  document.getElementById("btn-delete-account")?.addEventListener("click", () => {
    openModal(
      `
      <div class="card-header">
        <h2 class="section-title" style="color: var(--coral);">Delete my account</h2>
        <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
      </div>
      <form id="del-acct-form" class="stack-sm">
        <div class="alert error">
          This permanently deletes your profile, all savings entries, group memberships, chat messages, and login account. It cannot be undone.
        </div>
        <div id="da-error" class="alert error hidden"></div>
        <div class="field">
          <label for="da-password">Enter your password to confirm</label>
          <input class="input" id="da-password" type="password" autocomplete="current-password" placeholder="Your password" required />
        </div>
        <div class="field">
          <label for="da-confirm">Type DELETE to confirm</label>
          <input class="input" id="da-confirm" type="text" placeholder="DELETE" required />
        </div>
        <button type="submit" class="btn btn-danger-solid btn-block" id="da-submit">Permanently delete account</button>
      </form>
      `,
      (root) => {
        root.querySelector("#modal-close").addEventListener("click", closeModal);
        root.querySelector("#del-acct-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const errBox = root.querySelector("#da-error");
          const btn = root.querySelector("#da-submit");
          const confirmText = root.querySelector("#da-confirm").value.trim();
          const password = root.querySelector("#da-password").value;

          errBox.classList.add("hidden");
          if (confirmText !== "DELETE") {
            errBox.textContent = "Please type DELETE exactly to confirm.";
            errBox.classList.remove("hidden");
            return;
          }

          btn.disabled = true;
          btn.textContent = "Deleting your data…";
          try {
            clearSubscriptions();
            await deleteMyAccount({ password });
            closeModal();
            showToast("Your account and all data were permanently deleted.");
          } catch (err) {
            errBox.textContent = friendlyAuthError(err);
            errBox.classList.remove("hidden");
            btn.disabled = false;
            btn.textContent = "Permanently delete account";
          }
        });
      }
    );
  });
}

// ---------------------------------------------------------------------------
// Render: Admin Console (restricted strictly by ADMIN_UID & firestore.rules)
// ---------------------------------------------------------------------------
async function loadAdminUsers() {
  state.adminLoading = true;
  state.adminError = "";
  if (state.activeTab === "admin") render();
  try {
    state.adminData = await fetchAllUsersForAdmin(state.user?.uid);
  } catch (err) {
    state.adminError = err?.message || "Could not load admin data. Check ADMIN_UID in firestore.rules.";
  } finally {
    state.adminLoading = false;
    if (state.activeTab === "admin") render();
  }
}

function buildAdminUsersHtml() {
  if (state.adminLoading) {
    return `<div class="empty-state"><div class="spinner" style="margin: 0 auto 10px;"></div><p>Loading users…</p></div>`;
  }
  if (state.adminError) {
    return `<div class="alert error">${escapeHtml(state.adminError)}</div>`;
  }
  if (!state.adminData || state.adminData.users.length === 0) {
    return `<div class="empty-state"><p>No registered users found yet.</p></div>`;
  }
  const filtered = filterAdminUsers(state.adminData.users, state.adminSearch);
  if (filtered.length === 0) {
    return `<div class="empty-state"><p>No users match "${escapeHtml(state.adminSearch)}".</p></div>`;
  }

  return filtered
    .map(
      (u) => `
      <div class="admin-user-card">
        <div class="row-between">
          <div style="min-width: 0;">
            <div style="font-weight: 800; font-size: 15px;">${escapeHtml(u.name || "Unnamed")}</div>
            <div class="muted" style="overflow-wrap: anywhere;">${escapeHtml(u.email || "—")}</div>
            <div class="tiny">${escapeHtml(u.phone || "—")} · ${Number(u.savingEntryCount || 0)} savings</div>
          </div>
          <div style="text-align: right;">
            <div style="font-weight: 800; font-size: 16px; font-variant-numeric: tabular-nums;">${formatINR(u.totalSaved || 0)}</div>
            <button type="button" class="btn btn-secondary btn-sm" style="margin-top: 6px;" data-admin-entries="${escapeHtml(u.id)}">Entries</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");
}

function bindAdminEntriesButtons() {
  appEl.querySelectorAll("[data-admin-entries]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetUid = btn.dataset.adminEntries;
      const targetUser = state.adminData?.users.find((u) => u.id === targetUid);
      openModal(
        `
        <div class="card-header">
          <div>
            <h2 class="section-title">${escapeHtml(targetUser?.name || "User")} entries</h2>
            <p class="tiny">${escapeHtml(targetUser?.email || "")}</p>
          </div>
          <button type="button" class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <div id="admin-entries-body" class="empty-state">
          <div class="spinner" style="margin: 0 auto 10px;"></div>
          <p>Loading entries…</p>
        </div>
        `,
        (root) => {
          root.querySelector("#modal-close").addEventListener("click", closeModal);
        }
      );

      const body = document.getElementById("admin-entries-body");
      try {
        const entries = await fetchUserEntriesForAdmin(state.user.uid, targetUid);
        if (!body) return;
        if (entries.length === 0) {
          body.innerHTML = `<p class="muted">No entries for this user yet.</p>`;
          return;
        }
        body.className = "stack-sm";
        body.innerHTML = entries
          .map((e) => {
            const isW = e.type === "withdrawal";
            return `
              <div class="entry-item">
                <div class="entry-icon ${isW ? "withdrawal" : "saving"}">${isW ? "−" : "+"}</div>
                <div class="entry-main">
                  <div class="entry-title">${escapeHtml(e.note || (isW ? "Withdrawal" : "Saving"))}</div>
                  <div class="entry-sub">${escapeHtml(e.date || "")}</div>
                </div>
                <div class="entry-amount ${isW ? "withdrawal" : "saving"}">${isW ? "−" : "+"}${formatINR(e.amount)}</div>
              </div>
            `;
          })
          .join("");
      } catch (err) {
        if (body) body.innerHTML = `<div class="alert error">${escapeHtml(err?.message || "Failed to load entries.")}</div>`;
      }
    });
  });
}

function renderAdminView() {
  const totalUsers = state.adminData ? state.adminData.totalUsers : "—";
  const totalSavings = state.adminData ? formatINR(state.adminData.totalSavings) : "—";

  return `
    <div class="view-enter">
      <header class="top-bar">
        <button type="button" class="btn btn-secondary btn-sm" id="admin-back">← Profile</button>
        <button type="button" class="btn btn-secondary btn-sm" id="admin-refresh">Refresh</button>
      </header>

      <div class="input-row" style="margin-bottom: 14px;">
        <div class="card stat-tile" style="padding: 16px;">
          <div class="stat-val" style="font-size: 22px;">${totalUsers}</div>
          <div class="stat-label">Total users</div>
        </div>
        <div class="card stat-tile" style="padding: 16px;">
          <div class="stat-val" style="font-size: 22px;">${totalSavings}</div>
          <div class="stat-label">Total savings</div>
        </div>
      </div>

      <section class="card stack-sm">
        <h2 class="section-title">All users</h2>
        <input class="input" id="admin-search" type="search" value="${escapeHtml(state.adminSearch)}" placeholder="Search by name, email, or phone…" />
        <div id="admin-users-list">${buildAdminUsersHtml()}</div>
      </section>
    </div>
  `;
}

function bindAdminView() {
  document.getElementById("admin-back")?.addEventListener("click", () => setTab("profile"));
  document.getElementById("admin-refresh")?.addEventListener("click", loadAdminUsers);
  document.getElementById("admin-search")?.addEventListener("input", (e) => {
    state.adminSearch = e.target.value;
    const list = document.getElementById("admin-users-list");
    if (list) {
      list.innerHTML = buildAdminUsersHtml();
      bindAdminEntriesButtons();
    }
  });
  bindAdminEntriesButtons();
}

// ---------------------------------------------------------------------------
// Root Render Dispatcher
// ---------------------------------------------------------------------------
function render() {
  if (!isFirebaseConfigured()) {
    renderSetupScreen();
    return;
  }

  if (!state.authReady) {
    bottomNavEl.classList.add("hidden");
    appEl.innerHTML = `
      <div class="loading-screen">
        <div class="spinner"></div>
        <p class="muted">Opening your Savings Town…</p>
      </div>
    `;
    return;
  }

  if (!state.user) {
    renderAuthScreen();
    return;
  }

  updateBottomNav();

  if (state.profileLoading && !state.profile) {
    appEl.innerHTML = `
      <div class="loading-screen">
        <div class="spinner"></div>
        <p class="muted">Loading your profile…</p>
      </div>
    `;
    return;
  }

  if (state.profileError) {
    const isPerm = /permission/i.test(state.profileError);
    appEl.innerHTML = `
      <div class="card stack-sm" style="margin-top: 24px;">
        <div class="alert error">${escapeHtml(state.profileError)}</div>
        ${
          isPerm
            ? `<p class="muted">Publish your <code>firestore.rules</code> in <strong>Firebase Console → Firestore Database → Rules</strong> (paste the file and click <strong>Publish</strong>), then reload this page.</p>
               <p class="tiny">Your User ID (for Admin): <code>${escapeHtml(state.user?.uid || "")}</code></p>`
            : ""
        }
        <button type="button" class="btn btn-primary btn-block" id="err-retry">Reload</button>
        <button type="button" class="btn btn-secondary btn-block" id="err-logout">Log out</button>
      </div>
    `;
    document.getElementById("err-retry")?.addEventListener("click", () => window.location.reload());
    document.getElementById("err-logout")?.addEventListener("click", logoutUser);
    return;
  }

  if (!state.profile) {
    bottomNavEl.classList.add("hidden");
    appEl.innerHTML = `
      <div class="auth-wrap view-enter">
        <div class="auth-hero">
          <div class="brand-mark">₹</div>
          <h1>Finish setup</h1>
          <p>Save your profile details to enter Savings Town.</p>
        </div>
        <div class="card stack-sm">
          <div id="cp-error" class="alert error hidden"></div>
          <form id="cp-form" class="stack-sm">
            <div class="field">
              <label for="cp-name">Full name</label>
              <input class="input" id="cp-name" type="text" maxlength="80" value="${escapeHtml(state.user?.displayName || "")}" placeholder="Your name" required />
            </div>
            <div class="field">
              <label for="cp-phone">Phone number</label>
              <input class="input" id="cp-phone" type="tel" maxlength="20" placeholder="+91 98765 43210" required />
            </div>
            <label class="checkbox-row" for="cp-consent">
              <input id="cp-consent" type="checkbox" required />
              <span>I consent to the <button type="button" class="link-btn" id="cp-privacy-link">Privacy Notice</button>. My email, phone, and entries stay private.</span>
            </label>
            <button type="submit" class="btn btn-primary btn-block" id="cp-submit">Save &amp; continue</button>
            <button type="button" class="btn btn-secondary btn-block" id="cp-logout">Log out</button>
          </form>
        </div>
      </div>
    `;
    document.getElementById("cp-privacy-link")?.addEventListener("click", (e) => {
      e.preventDefault();
      openPrivacyNoticeModal();
    });
    document.getElementById("cp-logout")?.addEventListener("click", logoutUser);
    document.getElementById("cp-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("cp-error");
      const btn = document.getElementById("cp-submit");
      const name = document.getElementById("cp-name").value;
      const phone = document.getElementById("cp-phone").value;
      const privacyConsent = Boolean(document.getElementById("cp-consent").checked);
      errBox.classList.add("hidden");
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        await createMissingProfile({ name, phone, privacyConsent });
      } catch (err) {
        errBox.textContent = friendlyAuthError(err);
        errBox.classList.remove("hidden");
        btn.disabled = false;
        btn.textContent = "Save & continue";
      }
    });
    return;
  }

  switch (state.activeTab) {
    case "home":
      appEl.innerHTML = renderHomeView();
      bindHomeView();
      break;
    case "challenge":
      appEl.innerHTML = renderChallengeView();
      bindChallengeView();
      break;
    case "history":
      appEl.innerHTML = renderHistoryView();
      bindHistoryView();
      break;
    case "groups":
      appEl.innerHTML = renderGroupsView();
      bindGroupsView();
      break;
    case "profile":
      appEl.innerHTML = renderProfileView();
      bindProfileView();
      break;
    case "admin":
      appEl.innerHTML = renderAdminView();
      bindAdminView();
      break;
    default:
      appEl.innerHTML = renderHomeView();
      bindHomeView();
  }
}

// ---------------------------------------------------------------------------
// Wire Bottom Nav, Service Worker & Auth State
// ---------------------------------------------------------------------------
bottomNavEl.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => setTab(btn.dataset.tab));
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
  });
}

if (!isFirebaseConfigured()) {
  renderSetupScreen();
} else {
  onAuthStateChanged(auth, async (user) => {
    clearSubscriptions();
    state.authReady = true;
    state.user = user;
    state.profile = null;
    state.entries = [];
    state.groups = [];
    state.activeGroupId = null;
    state.adminData = null;
    state.profileError = "";
    state.entriesError = "";
    state.groupsError = "";

    if (!user) {
      state.activeTab = "home";
      render();
      return;
    }

    state.profileLoading = true;
    state.entriesLoading = true;
    state.groupsLoading = true;
    render();

    state.notifCap = getNotificationCapability();

    state.fgUnsub = startLocalReminderWatcher({
      getProfile: () => state.profile,
      getEntries: () => state.entries,
      onRemind: (msg) => showToast(msg)
    });

    state.unsubs.push(
      subscribeUserProfile(
        user.uid,
        (profile) => {
          state.profile = profile;
          state.profileLoading = false;
          render();
        },
        (err) => {
          state.profileLoading = false;
          state.profileError = err?.message || "Could not load your profile.";
          render();
        }
      )
    );

    state.unsubs.push(
      subscribeEntries(
        user.uid,
        (entries) => {
          state.entries = entries;
          state.entriesLoading = false;
          state.entriesError = "";
          if (
            state.activeTab === "home" ||
            state.activeTab === "history" ||
            state.activeTab === "profile" ||
            state.activeTab === "challenge"
          ) {
            render();
          }
        },
        (err) => {
          state.entriesLoading = false;
          state.entriesError = err?.message || "Could not load savings entries.";
          render();
        }
      )
    );

    state.unsubs.push(
      subscribeMyGroups(
        user.uid,
        (groups) => {
          state.groups = groups;
          state.groupsLoading = false;
          state.groupsError = "";
          if (state.activeTab === "groups") render();
        },
        (err) => {
          state.groupsLoading = false;
          state.groupsError = err?.message || "Could not load groups.";
          if (state.activeTab === "groups") render();
        }
      )
    );
  });
}
