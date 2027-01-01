/**
 * Savings Jar — Pure Utilities & Domain Logic
 * No DOM or Firebase side effects, so every function is directly testable.
 */

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function formatINR(amount, { compact = false, showSign = false } = {}) {
  const num = roundMoney(amount);
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : showSign && num > 0 ? "+" : "";

  if (compact && abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(abs >= 1000000 ? 1 : 2).replace(/\.?0+$/, "")}L`;
  }
  if (compact && abs >= 1000) {
    return `${sign}₹${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1).replace(/\.0$/, "")}k`;
  }

  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.001;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0
  }).format(abs);
  return `${sign}₹${formatted}`;
}

export function isValidDateStr(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function detectTimeZone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
}

export function isValidTimeZone(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getTodayInTimeZone(timeZone = detectTimeZone(), now = new Date()) {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : "Asia/Kolkata";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);

  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

export function getMinutesInTimeZone(timeZone = detectTimeZone(), now = new Date()) {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : "Asia/Kolkata";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: safeTz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(now);

  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const hh = Number(map.hour) === 24 ? 0 : Number(map.hour);
  const mm = Number(map.minute);
  return hh * 60 + mm;
}

export function parseDateUTC(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function diffDays(fromDateStr, toDateStr) {
  return Math.round((parseDateUTC(toDateStr) - parseDateUTC(fromDateStr)) / 86400000);
}

export function addDays(dateStr, days) {
  const dt = new Date(parseDateUTC(dateStr) + days * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatFriendlyDate(dateStr, todayStr) {
  if (!isValidDateStr(dateStr)) return dateStr || "";
  if (todayStr) {
    if (dateStr === todayStr) return "Today";
    if (dateStr === addDays(todayStr, -1)) return "Yesterday";
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  }).format(dt);
}

export function formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return {
    short: new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(dt),
    long: new Intl.DateTimeFormat("en-IN", {
      month: "long",
      year: "numeric",
      timeZone: "UTC"
    }).format(dt)
  };
}

export function entryDelta(entry) {
  if (!entry) return 0;
  const amt = roundMoney(entry.amount);
  return entry.type === "withdrawal" ? -amt : amt;
}

export function computeBalanceSummary(entries) {
  let saved = 0;
  let withdrawn = 0;
  let savingCount = 0;
  let lastSavedDate = "";

  for (const e of entries) {
    const amt = roundMoney(e.amount);
    if (e.type === "withdrawal") {
      withdrawn = roundMoney(withdrawn + amt);
    } else {
      saved = roundMoney(saved + amt);
      savingCount += 1;
      if (e.date && e.date > lastSavedDate) lastSavedDate = e.date;
    }
  }

  return {
    totalSaved: Math.max(0, roundMoney(saved - withdrawn)),
    rawNet: roundMoney(saved - withdrawn),
    totalDeposited: saved,
    totalWithdrawn: withdrawn,
    savingEntryCount: savingCount,
    lastSavedDate
  };
}

export function hasSavedOnDate(entries, dateStr) {
  return entries.some((e) => e.type === "saving" && e.date === dateStr && Number(e.amount) > 0);
}

export function computeStreaks(entries, todayStr = getTodayInTimeZone()) {
  const dateSet = new Set();
  for (const e of entries) {
    if (e.type === "saving" && isValidDateStr(e.date) && Number(e.amount) > 0) {
      dateSet.add(e.date);
    }
  }
  const sortedDates = Array.from(dateSet).sort();
  if (sortedDates.length === 0) {
    return { current: 0, longest: 0, savedToday: false };
  }

  // Longest consecutive streak across all dates
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    if (diffDays(sortedDates[i - 1], sortedDates[i]) === 1) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 1;
    }
  }

  const savedToday = dateSet.has(todayStr);
  const yesterdayStr = addDays(todayStr, -1);

  // Active streak stays alive if the user saved today OR yesterday
  let current = 0;
  let cursor = savedToday ? todayStr : dateSet.has(yesterdayStr) ? yesterdayStr : null;
  while (cursor && dateSet.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  return { current, longest, savedToday };
}

export function computeMonthlyStats(entries, todayStr = getTodayInTimeZone(), count = 6) {
  const byMonth = new Map();
  for (const e of entries) {
    if (!isValidDateStr(e.date)) continue;
    const key = e.date.slice(0, 7);
    const cur = byMonth.get(key) || { key, saved: 0, withdrawn: 0, net: 0, count: 0 };
    const amt = roundMoney(e.amount);
    if (e.type === "withdrawal") {
      cur.withdrawn = roundMoney(cur.withdrawn + amt);
      cur.net = roundMoney(cur.net - amt);
    } else {
      cur.saved = roundMoney(cur.saved + amt);
      cur.net = roundMoney(cur.net + amt);
      cur.count += 1;
    }
    byMonth.set(key, cur);
  }

  // Best month = highest positive net savings (ties broken by saved amount, then latest month)
  let bestMonth = null;
  for (const item of byMonth.values()) {
    if (item.net <= 0) continue;
    if (
      !bestMonth ||
      item.net > bestMonth.net ||
      (item.net === bestMonth.net && item.saved > bestMonth.saved) ||
      (item.net === bestMonth.net && item.saved === bestMonth.saved && item.key > bestMonth.key)
    ) {
      bestMonth = { ...item, ...formatMonthLabel(item.key) };
    }
  }

  // Build ordered trailing month list ending at current month
  const [curYear, curMonth] = todayStr.slice(0, 7).split("-").map(Number);
  const months = [];
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(curYear, curMonth - 1 - i, 1));
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    const stats = byMonth.get(key) || { key, saved: 0, withdrawn: 0, net: 0, count: 0 };
    const displayNet = Math.max(0, stats.net);
    months.push({
      ...stats,
      displayNet,
      ...formatMonthLabel(key)
    });
  }

  return { months, bestMonth };
}

export function computeGoalProgress(totalSaved, goalAmount, goalDate, todayStr = getTodayInTimeZone()) {
  const saved = Math.max(0, roundMoney(totalSaved));
  const target = roundMoney(goalAmount);
  if (target <= 0) {
    return {
      hasGoal: false,
      target: 0,
      saved,
      percent: 0,
      amountLeft: 0,
      daysLeft: null,
      neededPerDay: null,
      isComplete: false,
      isOverdue: false,
      goalDate: ""
    };
  }

  const amountLeft = Math.max(0, roundMoney(target - saved));
  const percent = Math.min(100, Math.round((saved / target) * 100));
  const isComplete = amountLeft <= 0;

  let daysLeft = null;
  let neededPerDay = null;
  let isOverdue = false;

  if (isValidDateStr(goalDate)) {
    daysLeft = diffDays(todayStr, goalDate);
    if (isComplete) {
      neededPerDay = 0;
    } else if (daysLeft < 0) {
      isOverdue = true;
      neededPerDay = amountLeft;
    } else if (daysLeft === 0) {
      neededPerDay = amountLeft;
    } else {
      neededPerDay = Math.ceil(amountLeft / daysLeft);
    }
  }

  return {
    hasGoal: true,
    target,
    saved,
    percent,
    amountLeft,
    daysLeft,
    neededPerDay,
    isComplete,
    isOverdue,
    goalDate: isValidDateStr(goalDate) ? goalDate : ""
  };
}

export function getTownState(totalSaved, savingEntryCount) {
  const total = Math.max(0, roundMoney(totalSaved));
  const trees = Math.min(8, Math.max(0, Math.floor(Number(savingEntryCount) || 0)));

  const hasCoral = total > 0;
  const hasGreen = total > 1000;
  const hasGold = total > 3000;
  const hasPurple = total > 6000;

  // Smooth building heights (pixels in SVG isometric space)
  const coralHeight = hasCoral
    ? Math.round(28 + Math.min(1, Math.log10(total + 10) / 4.2) * 84)
    : 0;
  const greenHeight = hasGreen
    ? Math.round(32 + Math.min(1, (total - 1000) / 6000) * 58)
    : 0;
  const goldHeight = hasGold
    ? Math.round(36 + Math.min(1, (total - 3000) / 8000) * 62)
    : 0;
  const purpleHeight = hasPurple
    ? Math.round(42 + Math.min(1, (total - 6000) / 14000) * 76)
    : 0;

  const milestones = [
    { key: "coral", label: "Pavilion", rule: "First save", threshold: 0, unlocked: hasCoral, color: "#9C9FA0" },
    { key: "green", label: "Block", rule: "> ₹1,000", threshold: 1000, unlocked: hasGreen, color: "#777B7D" },
    { key: "gold", label: "Studio", rule: "> ₹3,000", threshold: 3000, unlocked: hasGold, color: "#4B4E50" },
    { key: "purple", label: "Tower", rule: "> ₹6,000", threshold: 6000, unlocked: hasPurple, color: "#292B2D" }
  ];

  let nextMilestone = null;
  if (!hasCoral) nextMilestone = { label: "Pavilion", needed: 1, hint: "Make your first saving" };
  else if (!hasGreen) nextMilestone = { label: "Block", needed: roundMoney(1001 - total), hint: "Above ₹1,000" };
  else if (!hasGold) nextMilestone = { label: "Studio", needed: roundMoney(3001 - total), hint: "Above ₹3,000" };
  else if (!hasPurple) nextMilestone = { label: "Tower", needed: roundMoney(6001 - total), hint: "Above ₹6,000" };

  return {
    total,
    trees,
    hasCoral,
    hasGreen,
    hasGold,
    hasPurple,
    coralHeight,
    greenHeight,
    goldHeight,
    purpleHeight,
    milestones,
    nextMilestone
  };
}

export function normalizeInviteCode(input) {
  return String(input || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
}

export function generateInviteCode(length = 8) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const arr = new Uint8Array(length);
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(arr);
    for (let i = 0; i < length; i++) {
      code += chars[arr[i] % chars.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return code;
}

export function formatInviteCodeDisplay(code) {
  const clean = normalizeInviteCode(code);
  if (clean.length === 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return clean;
}

export function shouldSendDailyReminder(user, now = new Date(), windowMinutes = 15) {
  if (!user || !user.notifications || user.notifications.enabled !== true) return false;
  const { time, timeZone, lastNotifiedDate } = user.notifications;
  if (typeof time !== "string" || !/^\d{2}:\d{2}$/.test(time)) return false;

  const tz = isValidTimeZone(timeZone) ? timeZone : "Asia/Kolkata";
  const localToday = getTodayInTimeZone(tz, now);

  // Skip if user already saved today or was already notified today
  if (user.lastSavedDate === localToday) return false;
  if (lastNotifiedDate === localToday) return false;

  const [targetH, targetM] = time.split(":").map(Number);
  const targetMinutes = targetH * 60 + targetM;
  const nowMinutes = getMinutesInTimeZone(tz, now);

  return nowMinutes >= targetMinutes && nowMinutes < targetMinutes + windowMinutes;
}

export function formatRelativeTime(ts) {
  if (!ts) return "";
  const date = typeof ts.toDate === "function" ? ts.toDate() : ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    day: "numeric",
    month: "short"
  }).format(date);
}

function escapeICSText(text) {
  return String(text || "")
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function formatICSLocalDateTime(dateStr, totalMinutes) {
  let dayOffset = 0;
  let mins = Math.round(totalMinutes);
  while (mins >= 1440) {
    mins -= 1440;
    dayOffset += 1;
  }
  const targetDate = dayOffset > 0 ? addDays(dateStr, dayOffset) : dateStr;
  const hh = String(Math.floor(mins / 60)).padStart(2, "0");
  const mm = String(mins % 60).padStart(2, "0");
  return `${targetDate.replaceAll("-", "")}T${hh}${mm}00`;
}

function formatICSStampUTC(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

/**
 * Build an RFC 5545 recurring daily .ics calendar reminder.
 * Works natively on iPhone (Apple Calendar), Android, Google Calendar & Outlook
 * for true closed-app phone alerts at zero server cost.
 */
export function buildDailyReminderICS({
  time = "20:00",
  timeZone = detectTimeZone(),
  title = "Savings Town — Daily Save",
  description = "Add today's saving to grow your Savings Town!",
  url = "https://savings-jar-eight.vercel.app",
  startDate = "",
  now = new Date()
} = {}) {
  const cleanTime = /^\d{2}:\d{2}$/.test(String(time || "")) ? time : "20:00";
  const safeTz = isValidTimeZone(timeZone) ? timeZone : "Asia/Kolkata";
  const baseDate = isValidDateStr(startDate) ? startDate : getTodayInTimeZone(safeTz, now);

  const [hh, mm] = cleanTime.split(":").map(Number);
  const startMins = hh * 60 + mm;
  const dtStart = formatICSLocalDateTime(baseDate, startMins);
  const dtEnd = formatICSLocalDateTime(baseDate, startMins + 15);
  const dtStamp = formatICSStampUTC(now);

  const safeUrl = String(url || "").trim();
  const fullDesc = safeUrl ? `${description}\n\nOpen Savings Town: ${safeUrl}` : description;
  const uid = `daily-reminder-${dtStart}@savings-town`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Savings Town//Daily Reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-TIMEZONE:${escapeICSText(safeTz)}`,
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    "RRULE:FREQ=DAILY",
    `SUMMARY:${escapeICSText(title)}`,
    `DESCRIPTION:${escapeICSText(fullDesc)}`,
    ...(safeUrl ? [`URL:${safeUrl}`] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeICSText(title)}`,
    "TRIGGER:PT0S",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    ""
  ];

  return lines.join("\r\n");
}

/**
 * Build a one-tap Google Calendar recurring daily event URL.
 */
export function buildGoogleCalendarUrl({
  time = "20:00",
  timeZone = detectTimeZone(),
  title = "Savings Town — Daily Save",
  description = "Add today's saving to grow your Savings Town!",
  url = "https://savings-jar-eight.vercel.app",
  startDate = "",
  now = new Date()
} = {}) {
  const cleanTime = /^\d{2}:\d{2}$/.test(String(time || "")) ? time : "20:00";
  const safeTz = isValidTimeZone(timeZone) ? timeZone : "Asia/Kolkata";
  const baseDate = isValidDateStr(startDate) ? startDate : getTodayInTimeZone(safeTz, now);

  const [hh, mm] = cleanTime.split(":").map(Number);
  const startMins = hh * 60 + mm;
  const dtStart = formatICSLocalDateTime(baseDate, startMins);
  const dtEnd = formatICSLocalDateTime(baseDate, startMins + 15);
  const safeUrl = String(url || "").trim();
  const fullDesc = safeUrl ? `${description}\n\nOpen Savings Town: ${safeUrl}` : description;

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${dtStart}/${dtEnd}`,
    recur: "RRULE:FREQ=DAILY",
    ctz: safeTz,
    details: fullDesc
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// 365 Days Saving Challenge (₹1 + ₹2 + ... + ₹365 = ₹66,795)
// ---------------------------------------------------------------------------
export const CHALLENGE_365_DAYS = 365;
export const CHALLENGE_365_TARGET = (CHALLENGE_365_DAYS * (CHALLENGE_365_DAYS + 1)) / 2; // 66795

export function isValidChallengeBox(amount) {
  const n = Number(amount);
  return Number.isInteger(n) && n >= 1 && n <= CHALLENGE_365_DAYS;
}

export function normalizeChallengeState(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawBoxes = src.boxes && typeof src.boxes === "object" ? src.boxes : {};
  const boxes = {};

  for (const [k, v] of Object.entries(rawBoxes)) {
    const num = Number(k);
    if (!isValidChallengeBox(num) || !v || typeof v !== "object") continue;
    boxes[String(num)] = {
      amount: num,
      date: isValidDateStr(v.date) ? v.date : "",
      entryId: typeof v.entryId === "string" ? v.entryId : "",
      round: Number.isInteger(v.round) ? v.round : 0
    };
  }

  return {
    boxes,
    round: Number.isInteger(src.round) && src.round >= 0 ? src.round : 0,
    startedAt: src.startedAt || null
  };
}

export function computeChallengeSummary(raw) {
  const normalized = normalizeChallengeState(raw);
  const savedItems = Object.values(normalized.boxes).sort((a, b) => {
    const dCmp = String(b.date || "").localeCompare(String(a.date || ""));
    if (dCmp !== 0) return dCmp;
    return b.amount - a.amount;
  });

  const daysCompleted = savedItems.length;
  const totalSaved = savedItems.reduce((sum, item) => sum + item.amount, 0);
  const boxesRemaining = Math.max(0, CHALLENGE_365_DAYS - daysCompleted);
  const amountRemaining = Math.max(0, CHALLENGE_365_TARGET - totalSaved);
  const rawPercent = (totalSaved / CHALLENGE_365_TARGET) * 100;
  const percent =
    daysCompleted === CHALLENGE_365_DAYS
      ? 100
      : totalSaved === 0
        ? 0
        : Math.min(99.9, Math.round(rawPercent * 10) / 10);

  const remainingBoxes = [];
  for (let i = 1; i <= CHALLENGE_365_DAYS; i++) {
    if (!normalized.boxes[String(i)]) remainingBoxes.push(i);
  }

  return {
    target: CHALLENGE_365_TARGET,
    totalDays: CHALLENGE_365_DAYS,
    round: normalized.round,
    boxes: normalized.boxes,
    savedItems,
    remainingBoxes,
    daysCompleted,
    boxesRemaining,
    totalSaved,
    amountRemaining,
    percent,
    isComplete: daysCompleted === CHALLENGE_365_DAYS
  };
}

export function isChallengeEntry(entry) {
  return Boolean(entry && entry.source === "challenge365");
}
