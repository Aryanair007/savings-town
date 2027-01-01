import assert from "node:assert/strict";
import {
  formatINR,
  computeBalanceSummary,
  computeStreaks,
  computeMonthlyStats,
  computeGoalProgress,
  getTownState,
  shouldSendDailyReminder,
  normalizeInviteCode,
  formatInviteCodeDisplay,
  buildDailyReminderICS,
  buildGoogleCalendarUrl,
  CHALLENGE_365_DAYS,
  CHALLENGE_365_TARGET,
  computeChallengeSummary,
  isChallengeEntry
} from "../js/utils.js";
import { renderTownSVG } from "../js/town-svg.js";
import { renderMonthlyChartSVG } from "../js/chart-svg.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`✓ ${name}`);
}

test("Indian rupee formatting uses en-IN grouping", () => {
  assert.equal(formatINR(0), "₹0");
  assert.equal(formatINR(500), "₹500");
  assert.equal(formatINR(1000), "₹1,000");
  assert.equal(formatINR(125000), "₹1,25,000");
  assert.equal(formatINR(150.5), "₹150.50");
  assert.equal(formatINR(1000, { compact: true }), "₹1k");
  assert.equal(formatINR(250000, { compact: true }), "₹2.5L");
});

test("Savings Town building thresholds & tree cap at 8", () => {
  const empty = getTownState(0, 0);
  assert.equal(empty.hasCoral, false);
  assert.equal(empty.hasGreen, false);
  assert.equal(empty.hasGold, false);
  assert.equal(empty.hasPurple, false);
  assert.equal(empty.trees, 0);

  const first = getTownState(50, 1);
  assert.equal(first.hasCoral, true);
  assert.equal(first.hasGreen, false);
  assert.equal(first.trees, 1);

  const at1000 = getTownState(1000, 3);
  assert.equal(at1000.hasGreen, false, "Green requires ABOVE ₹1,000");

  const over1000 = getTownState(1001, 3);
  assert.equal(over1000.hasGreen, true);
  assert.equal(over1000.hasGold, false);

  const at3000 = getTownState(3000, 5);
  assert.equal(at3000.hasGold, false, "Gold requires ABOVE ₹3,000");

  const over3000 = getTownState(3001, 5);
  assert.equal(over3000.hasGold, true);
  assert.equal(over3000.hasPurple, false);

  const at6000 = getTownState(6000, 12);
  assert.equal(at6000.hasPurple, false, "Purple requires ABOVE ₹6,000");
  assert.equal(at6000.trees, 8, "Trees capped at maximum 8");

  const over6000 = getTownState(8500, 20);
  assert.equal(over6000.hasCoral, true);
  assert.equal(over6000.hasGreen, true);
  assert.equal(over6000.hasGold, true);
  assert.equal(over6000.hasPurple, true);
  assert.equal(over6000.trees, 8);
  assert.ok(over6000.coralHeight > first.coralHeight, "Coral building grows taller as savings increase");
});

test("Town SVG renders buildings, clouds, and capped trees", () => {
  const emptySvg = renderTownSVG(0, 0);
  assert.ok(emptySvg.includes("town-empty-marker"));
  assert.ok(emptySvg.includes("cloud-1"));
  assert.ok(!emptySvg.includes("building-coral"));

  const fullSvg = renderTownSVG(7500, 12);
  assert.ok(fullSvg.includes("building-coral"));
  assert.ok(fullSvg.includes("building-green"));
  assert.ok(fullSvg.includes("building-gold"));
  assert.ok(fullSvg.includes("building-purple"));
  const treeMatches = fullSvg.match(/class="town-tree"/g) || [];
  assert.equal(treeMatches.length, 8);
});

test("Balance summary never returns negative totalSaved", () => {
  const sum = computeBalanceSummary([
    { type: "saving", amount: 500, date: "2026-12-20" },
    { type: "withdrawal", amount: 200, date: "2026-12-21" },
    { type: "saving", amount: 100, date: "2026-12-22" }
  ]);
  assert.equal(sum.totalSaved, 400);
  assert.equal(sum.savingEntryCount, 2);
  assert.equal(sum.lastSavedDate, "2026-12-22");

  const over = computeBalanceSummary([
    { type: "saving", amount: 100, date: "2026-12-20" },
    { type: "withdrawal", amount: 250, date: "2026-12-21" }
  ]);
  assert.equal(over.rawNet, -150);
  assert.equal(over.totalSaved, 0);
});

test("Streaks calculate current and longest accurately", () => {
  const entries = [
    { type: "saving", amount: 50, date: "2026-12-10" },
    { type: "saving", amount: 50, date: "2026-12-11" },
    { type: "saving", amount: 50, date: "2026-12-12" },
    { type: "saving", amount: 50, date: "2026-12-13" },
    { type: "saving", amount: 100, date: "2026-12-29" },
    { type: "saving", amount: 100, date: "2026-12-30" },
    { type: "saving", amount: 100, date: "2026-12-31" }
  ];
  const s1 = computeStreaks(entries, "2026-12-31");
  assert.equal(s1.savedToday, true);
  assert.equal(s1.current, 3);
  assert.equal(s1.longest, 4);

  // If today is Jan 1 and user saved Dec 31, streak stays alive at 3
  const s2 = computeStreaks(entries, "2027-01-01");
  assert.equal(s2.savedToday, false);
  assert.equal(s2.current, 3);

  // If today is Jan 2 with no saving on Jan 1, current resets to 0
  const s3 = computeStreaks(entries, "2027-01-02");
  assert.equal(s3.current, 0);
  assert.equal(s3.longest, 4);
});

test("Monthly stats identify best month and render chart SVG", () => {
  const entries = [
    { type: "saving", amount: 1000, date: "2026-10-05" },
    { type: "saving", amount: 2500, date: "2026-11-12" },
    { type: "withdrawal", amount: 300, date: "2026-11-18" },
    { type: "saving", amount: 800, date: "2026-12-02" }
  ];
  const { months, bestMonth } = computeMonthlyStats(entries, "2026-12-31", 6);
  assert.equal(months.length, 6);
  assert.equal(bestMonth.key, "2026-11");
  assert.equal(bestMonth.net, 2200);

  const svg = renderMonthlyChartSVG(months, bestMonth.key);
  assert.ok(svg.includes("monthly-chart-svg"));
  assert.ok(svg.includes("Nov"));
});

test("Goal progress computes amount left, days left, and needed per day", () => {
  const g = computeGoalProgress(2000, 5000, "2027-01-10", "2026-12-31");
  assert.equal(g.hasGoal, true);
  assert.equal(g.amountLeft, 3000);
  assert.equal(g.daysLeft, 10);
  assert.equal(g.neededPerDay, 300);
  assert.equal(g.percent, 40);

  const done = computeGoalProgress(5500, 5000, "2027-01-10", "2026-12-31");
  assert.equal(done.isComplete, true);
  assert.equal(done.amountLeft, 0);
  assert.equal(done.neededPerDay, 0);
  assert.equal(done.percent, 100);
});

test("Daily push notification respects user timezone & skips if saved today", () => {
  // 2026-12-31T14:35:00Z == 20:05 IST (Asia/Kolkata, UTC+5:30)
  const now = new Date("2026-12-31T14:35:00Z");

  const userDue = {
    lastSavedDate: "2026-12-30",
    notifications: { enabled: true, time: "20:00", timeZone: "Asia/Kolkata", lastNotifiedDate: "" }
  };
  assert.equal(shouldSendDailyReminder(userDue, now), true);

  const userAlreadySaved = {
    lastSavedDate: "2026-12-31",
    notifications: { enabled: true, time: "20:00", timeZone: "Asia/Kolkata", lastNotifiedDate: "" }
  };
  assert.equal(shouldSendDailyReminder(userAlreadySaved, now), false);

  const userAlreadyNotified = {
    lastSavedDate: "2026-12-30",
    notifications: { enabled: true, time: "20:00", timeZone: "Asia/Kolkata", lastNotifiedDate: "2026-12-31" }
  };
  assert.equal(shouldSendDailyReminder(userAlreadyNotified, now), false);

  const userWrongTZ = {
    lastSavedDate: "2026-12-30",
    notifications: { enabled: true, time: "20:00", timeZone: "UTC", lastNotifiedDate: "" }
  };
  assert.equal(shouldSendDailyReminder(userWrongTZ, now), false);

  const userOff = {
    lastSavedDate: "2026-12-30",
    notifications: { enabled: false, time: "20:00", timeZone: "Asia/Kolkata", lastNotifiedDate: "" }
  };
  assert.equal(shouldSendDailyReminder(userOff, now), false);
});

test("Invite code normalization and display formatting", () => {
  assert.equal(normalizeInviteCode("k7m9-p2xq"), "K7M9P2XQ");
  assert.equal(formatInviteCodeDisplay("K7M9P2XQ"), "K7M9-P2XQ");
});

test("Add-to-Calendar .ics and Google Calendar URL build valid daily reminders", () => {
  const ics = buildDailyReminderICS({
    time: "23:55",
    timeZone: "Asia/Kolkata",
    startDate: "2027-01-01",
    url: "https://savings-jar-eight.vercel.app",
    now: new Date("2027-01-01T10:00:00Z")
  });
  assert.ok(ics.includes("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.includes("DTSTART:20270101T235500\r\n"));
  assert.ok(ics.includes("DTEND:20270102T001000\r\n"), "Rolls over midnight cleanly");
  assert.ok(ics.includes("RRULE:FREQ=DAILY\r\n"));
  assert.ok(ics.includes("BEGIN:VALARM\r\n"));
  assert.ok(ics.includes("TRIGGER:PT0S\r\n"));
  assert.ok(ics.includes("URL:https://savings-jar-eight.vercel.app\r\n"));
  assert.ok(ics.includes("END:VCALENDAR\r\n"));

  const gcal = buildGoogleCalendarUrl({
    time: "20:00",
    timeZone: "Asia/Kolkata",
    startDate: "2027-01-01",
    url: "https://savings-jar-eight.vercel.app"
  });
  assert.ok(gcal.startsWith("https://calendar.google.com/calendar/render?"));
  assert.ok(gcal.includes("dates=20270101T200000%2F20270101T201500"));
  assert.ok(gcal.includes("recur=RRULE%3AFREQ%3DDAILY"));
  assert.ok(gcal.includes("ctz=Asia%2FKolkata"));
});

test("365 Days Saving Challenge math, remaining boxes, and entry guard", () => {
  assert.equal(CHALLENGE_365_DAYS, 365);
  assert.equal(CHALLENGE_365_TARGET, 66795);

  const empty = computeChallengeSummary(null);
  assert.equal(empty.totalSaved, 0);
  assert.equal(empty.daysCompleted, 0);
  assert.equal(empty.boxesRemaining, 365);
  assert.equal(empty.amountRemaining, 66795);
  assert.equal(empty.percent, 0);
  assert.equal(empty.remainingBoxes.length, 365);

  const partial = computeChallengeSummary({
    round: 1,
    boxes: {
      "1": { amount: 1, date: "2027-01-01", entryId: "e1", round: 1 },
      "100": { amount: 100, date: "2027-01-01", entryId: "e2", round: 1 },
      "365": { amount: 365, date: "2026-12-31", entryId: "e3", round: 1 },
      "999": { amount: 999, date: "2027-01-01", entryId: "bad", round: 1 } // ignored invalid box
    }
  });
  assert.equal(partial.daysCompleted, 3);
  assert.equal(partial.boxesRemaining, 362);
  assert.equal(partial.totalSaved, 466);
  assert.equal(partial.amountRemaining, 66795 - 466);
  assert.equal(partial.remainingBoxes.includes(1), false);
  assert.equal(partial.remainingBoxes.includes(100), false);
  assert.equal(partial.remainingBoxes.includes(365), false);
  assert.equal(partial.remainingBoxes.includes(2), true);
  assert.ok(partial.percent > 0 && partial.percent < 1);
  assert.equal(partial.savedItems[0].amount, 100); // sorted newest date, then largest amount
  assert.equal(isChallengeEntry({ source: "challenge365" }), true);
  assert.equal(isChallengeEntry({ source: "manual" }), false);
});

console.log(`\nAll ${passed} logic tests passed!`);
