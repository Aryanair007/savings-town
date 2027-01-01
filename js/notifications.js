/**
 * Savings Jar — Free-Tier Daily Reminders (No Cloud Functions / No Blaze Plan)
 *
 * Skipped paid-tier feature:
 * - Scheduled Firebase Cloud Functions + Cloud Scheduler (background FCM push
 *   while the app is closed) require upgrading to the Blaze plan with a billing
 *   card on file, so they are intentionally skipped to keep this app 100% free.
 *
 * Included free reminder features:
 * - Always-on in-app banner: "You haven't saved anything today".
 * - Optional browser notification check while the app is open, respecting the
 *   user's chosen time and time zone (saved in Firestore on the free Spark plan).
 */
import {
  doc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db } from "./firebase-client.js";
import {
  detectTimeZone,
  isValidTimeZone,
  getTodayInTimeZone,
  shouldSendDailyReminder,
  buildDailyReminderICS,
  buildGoogleCalendarUrl
} from "./utils.js?v=8";

export function getNotificationCapability() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      supported: false,
      permission: "unsupported",
      reason: "Browser notifications aren't supported here — the in-app reminder banner still works."
    };
  }
  return {
    supported: true,
    permission: Notification.permission,
    reason: ""
  };
}

export async function saveNotificationSettings({ uid, enabled, time, timeZone }) {
  if (!/^\d{2}:\d{2}$/.test(String(time || ""))) {
    throw new Error("Please select a valid reminder time.");
  }
  const safeTz = isValidTimeZone(timeZone) ? timeZone : detectTimeZone();

  if (enabled && typeof window !== "undefined" && "Notification" in window) {
    if (Notification.permission === "default") {
      await Notification.requestPermission().catch(() => "default");
    }
  }

  await updateDoc(doc(db, "users", uid), {
    "notifications.enabled": Boolean(enabled),
    "notifications.time": time,
    "notifications.timeZone": safeTz,
    updatedAt: serverTimestamp()
  });

  return {
    enabled: Boolean(enabled),
    permission:
      typeof window !== "undefined" && "Notification" in window
        ? Notification.permission
        : "unsupported"
  };
}

/**
 * Checks once per minute (only while the app is open) whether the user's
 * chosen daily reminder time has arrived with nothing saved today.
 */
export function startLocalReminderWatcher({ getProfile, getEntries, onRemind }) {
  let checking = false;

  const check = async () => {
    if (checking) return;
    const profile = getProfile();
    if (!profile || !profile.id || !profile.notifications?.enabled) return;

    const tz = isValidTimeZone(profile.notifications.timeZone)
      ? profile.notifications.timeZone
      : detectTimeZone();
    const today = getTodayInTimeZone(tz);
    const entries = getEntries() || [];
    const savedToday = entries.some(
      (e) => e.type === "saving" && e.date === today && Number(e.amount) > 0
    );

    const candidate = {
      ...profile,
      lastSavedDate: savedToday ? today : profile.lastSavedDate
    };

    if (!shouldSendDailyReminder(candidate, new Date(), 15)) return;

    checking = true;
    try {
      const firstName = String(profile.name || "").trim().split(/\s+/)[0] || "there";
      const body = `Hi ${firstName}! You haven't saved anything today. Keep your Savings Town growing.`;

      if (typeof onRemind === "function") onRemind(body);

      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        new Notification("Savings Jar reminder", {
          body,
          icon: "./icons/icon-192.png",
          tag: "savings-jar-daily-reminder"
        });
      }

      await updateDoc(doc(db, "users", profile.id), {
        "notifications.lastNotifiedDate": today,
        updatedAt: serverTimestamp()
      }).catch(() => {});
    } finally {
      checking = false;
    }
  };

  const timer = setInterval(check, 60000);
  // Check once shortly after sign-in/load
  const initial = setTimeout(check, 2500);

  return () => {
    clearInterval(timer);
    clearTimeout(initial);
  };
}

export function getReminderAppUrl() {
  if (typeof window !== "undefined" && window.location?.origin?.startsWith("http")) {
    return window.location.origin;
  }
  return "https://savings-jar-eight.vercel.app";
}

export function downloadReminderICS({ time, timeZone }) {
  const ics = buildDailyReminderICS({
    time,
    timeZone,
    url: getReminderAppUrl()
  });
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = "savings-town-daily-reminder.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export function openGoogleCalendarReminder({ time, timeZone }) {
  const link = buildGoogleCalendarUrl({
    time,
    timeZone,
    url: getReminderAppUrl()
  });
  window.open(link, "_blank", "noopener,noreferrer");
}
