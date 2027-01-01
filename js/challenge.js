/**
 * Savings Jar — 365 Days Saving Challenge (Firestore atomic transactions)
 * Stored per user inside users/{uid}.challenge365 so it persists across
 * logouts, works with existing Firestore security rules, and is automatically
 * wiped when the user deletes their account.
 *
 * Guarantees:
 * - Same box (1..365) can NEVER be counted twice in the same round.
 * - Each box tap adds an entry with today's date, source: "challenge365",
 *   and updates totalSaved/savingEntryCount/lastSavedDate atomically.
 * - Undo deletes the entry, recalculates balance (never < 0), and puts
 *   the box back into the grid atomically.
 * - Restart clears only the active challenge boxes and increments round,
 *   keeping all past savings entries and totalSaved intact.
 */
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  deleteField
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db } from "./firebase-client.js";
import {
  roundMoney,
  isValidDateStr,
  isValidChallengeBox,
  normalizeChallengeState,
  entryDelta,
  computeBalanceSummary,
  formatINR
} from "./utils.js?v=10";
import { syncTotalToGroups } from "./savings.js?v=10";

export async function saveChallengeBox({
  uid,
  amount,
  date,
  userName = "",
  groupIds = []
}) {
  const boxAmount = Number(amount);
  if (!isValidChallengeBox(boxAmount)) {
    throw new Error("Please select a valid box between ₹1 and ₹365.");
  }
  if (!isValidDateStr(date)) {
    throw new Error("Please provide a valid date.");
  }

  const userRef = doc(db, "users", uid);
  const entryRef = doc(collection(db, "users", uid, "entries"));
  const boxKey = String(boxAmount);

  const finalTotal = await runTransaction(db, async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) throw new Error("User profile not found.");
    const u = userSnap.data();

    const ch = normalizeChallengeState(u.challenge365);
    if (ch.boxes[boxKey]) {
      throw new Error(`₹${boxAmount} is already saved in your challenge.`);
    }

    const curTotal = roundMoney(u.totalSaved || 0);
    const nextTotal = roundMoney(curTotal + boxAmount);
    const prevCount = Number(u.savingEntryCount || 0);
    const prevLast = u.lastSavedDate || "";
    const nextLast = date > prevLast ? date : prevLast;

    tx.set(entryRef, {
      type: "saving",
      amount: boxAmount,
      date,
      note: `365 Days Challenge · ₹${boxAmount}`,
      source: "challenge365",
      challengeBox: boxAmount,
      challengeRound: ch.round,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    const nextBoxes = {
      ...ch.boxes,
      [boxKey]: {
        amount: boxAmount,
        date,
        entryId: entryRef.id,
        round: ch.round
      }
    };

    tx.update(userRef, {
      totalSaved: nextTotal,
      savingEntryCount: prevCount + 1,
      lastSavedDate: nextLast,
      challenge365: {
        boxes: nextBoxes,
        round: ch.round,
        startedAt: ch.startedAt || serverTimestamp()
      },
      updatedAt: serverTimestamp()
    });

    return nextTotal;
  });

  await syncTotalToGroups({
    uid,
    name: userName,
    totalSaved: finalTotal,
    groupIds
  });

  return { entryId: entryRef.id, amount: boxAmount, totalSaved: finalTotal };
}

export async function undoChallengeBox({
  uid,
  amount = null,
  entryId = "",
  existingEntries = [],
  userName = "",
  groupIds = []
}) {
  const userRef = doc(db, "users", uid);

  // Locate target entry from current list when known
  const matchedById = entryId
    ? existingEntries.find((e) => e.id === entryId)
    : null;

  const finalTotal = await runTransaction(db, async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) throw new Error("User profile not found.");
    const u = userSnap.data();
    const ch = normalizeChallengeState(u.challenge365);

    let targetBoxKey = null;
    let targetEntryId = entryId || "";

    if (amount !== null && isValidChallengeBox(Number(amount))) {
      const candidateKey = String(Number(amount));
      const boxMeta = ch.boxes[candidateKey];
      if (boxMeta) {
        if (!targetEntryId || boxMeta.entryId === targetEntryId) {
          targetBoxKey = candidateKey;
          targetEntryId = boxMeta.entryId;
        }
      }
    }

    if (!targetBoxKey && targetEntryId) {
      for (const [k, meta] of Object.entries(ch.boxes)) {
        if (meta.entryId === targetEntryId) {
          targetBoxKey = k;
          break;
        }
      }
    }

    if (!targetEntryId && matchedById) {
      targetEntryId = matchedById.id;
    }

    if (!targetEntryId) {
      throw new Error("Could not find the saved challenge entry to undo.");
    }

    const entryRef = doc(db, "users", uid, "entries", targetEntryId);
    const entrySnap = await tx.get(entryRef);

    // Ensure total never goes below zero
    const remaining = existingEntries.filter((e) => e.id !== targetEntryId);
    const projected = computeBalanceSummary(remaining);
    if (projected.rawNet < 0) {
      throw new Error(
        `Cannot undo ${amount ? formatINR(amount) : "this entry"} because withdrawals depend on it (total cannot go below ₹0).`
      );
    }

    let nextTotal = roundMoney(u.totalSaved || 0);
    if (entrySnap.exists()) {
      const oldEntry = entrySnap.data();
      nextTotal = roundMoney(nextTotal - entryDelta(oldEntry));
      if (nextTotal < 0) {
        throw new Error("Cannot undo this entry because your total would go below ₹0.");
      }
      tx.delete(entryRef);
    }

    const userUpdates = {
      totalSaved: nextTotal,
      savingEntryCount: projected.savingEntryCount,
      lastSavedDate: projected.lastSavedDate,
      updatedAt: serverTimestamp()
    };

    if (targetBoxKey && ch.boxes[targetBoxKey]) {
      userUpdates[`challenge365.boxes.${targetBoxKey}`] = deleteField();
    }

    tx.update(userRef, userUpdates);
    return nextTotal;
  });

  await syncTotalToGroups({
    uid,
    name: userName,
    totalSaved: finalTotal,
    groupIds
  });

  return { totalSaved: finalTotal };
}

export async function restartChallenge365({ uid }) {
  const userRef = doc(db, "users", uid);

  const nextRound = await runTransaction(db, async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) throw new Error("User profile not found.");
    const u = userSnap.data();
    const ch = normalizeChallengeState(u.challenge365);
    const round = ch.round + 1;

    // Only reset challenge boxes & increment round — NEVER touch entries or totalSaved
    tx.update(userRef, {
      challenge365: {
        boxes: {},
        round,
        startedAt: serverTimestamp()
      },
      updatedAt: serverTimestamp()
    });

    return round;
  });

  return { round: nextRound };
}
