/**
 * Savings Jar — Savings Entries, Goal & Balance Transactions
 * Enforces that totalSaved NEVER goes below zero.
 * Syncs only { name, totalSaved } to joined groups.
 */
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db } from "./firebase-client.js";
import {
  roundMoney,
  isValidDateStr,
  entryDelta,
  computeBalanceSummary,
  formatINR,
  isChallengeEntry
} from "./utils.js?v=10";

export function subscribeUserProfile(uid, onData, onError) {
  const userRef = doc(db, "users", uid);
  return onSnapshot(
    userRef,
    (snap) => onData(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    onError
  );
}

function sortEntriesDesc(items) {
  const toMs = (ts) => {
    if (!ts) return 0;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    const d = new Date(ts).getTime();
    return Number.isFinite(d) ? d : 0;
  };
  return items.sort((a, b) => {
    const dCmp = String(b.date || "").localeCompare(String(a.date || ""));
    if (dCmp !== 0) return dCmp;
    return toMs(b.createdAt) - toMs(a.createdAt);
  });
}

export function subscribeEntries(uid, onData, onError) {
  const q = query(
    collection(db, "users", uid, "entries"),
    orderBy("date", "desc")
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = sortEntriesDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      onData(items);
    },
    onError
  );
}

/** Sync ONLY { name, totalSaved, updatedAt } to each group the user belongs to. */
export async function syncTotalToGroups({ uid, name, totalSaved, groupIds = [] }) {
  if (!uid || !Array.isArray(groupIds) || groupIds.length === 0) return;
  const safeName = String(name || "Saver").slice(0, 80);
  const safeTotal = Math.max(0, roundMoney(totalSaved));

  await Promise.all(
    groupIds.map(async (gid) => {
      try {
        const mRef = doc(db, "groups", gid, "members", uid);
        const snap = await getDoc(mRef);
        if (snap.exists()) {
          await updateDoc(mRef, {
            name: safeName,
            totalSaved: safeTotal,
            joinedAt: snap.data().joinedAt || serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }
      } catch {
        // Non-fatal if group was left concurrently
      }
    })
  );
}

export async function addSavingsEntry({
  uid,
  type = "saving",
  amount,
  date,
  note = "",
  existingEntries = [],
  userName = "",
  groupIds = []
}) {
  const cleanType = type === "withdrawal" ? "withdrawal" : "saving";
  const cleanAmount = roundMoney(amount);
  const cleanNote = String(note || "").trim().slice(0, 120);

  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error("Please enter an amount greater than ₹0.");
  }
  if (cleanAmount > 100000000) {
    throw new Error("Amount is too large. Please enter a smaller value.");
  }
  if (!isValidDateStr(date)) {
    throw new Error("Please select a valid date.");
  }

  const userRef = doc(db, "users", uid);
  const entryRef = doc(collection(db, "users", uid, "entries"));

  const newEntry = {
    type: cleanType,
    amount: cleanAmount,
    date,
    note: cleanNote
  };

  // Pre-calculate exact summary including the new entry
  const projected = computeBalanceSummary([...existingEntries, { id: entryRef.id, ...newEntry }]);
  if (projected.rawNet < 0) {
    const currentTotal = computeBalanceSummary(existingEntries).totalSaved;
    throw new Error(
      `Cannot withdraw ${formatINR(cleanAmount)}. Your balance is ${formatINR(currentTotal)} and cannot go below ₹0.`
    );
  }

  const finalTotal = await runTransaction(db, async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) throw new Error("User profile not found.");
    const u = userSnap.data();
    const curTotal = roundMoney(u.totalSaved || 0);
    const nextTotal = roundMoney(curTotal + entryDelta(newEntry));

    if (nextTotal < 0) {
      throw new Error(
        `Cannot withdraw ${formatINR(cleanAmount)}. Your balance is ${formatINR(curTotal)} and cannot go below ₹0.`
      );
    }

    const prevCount = Number(u.savingEntryCount || 0);
    const nextCount = cleanType === "saving" ? prevCount + 1 : prevCount;
    const prevLast = u.lastSavedDate || "";
    const nextLast = cleanType === "saving" && date > prevLast ? date : prevLast;

    tx.set(entryRef, {
      ...newEntry,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    tx.update(userRef, {
      totalSaved: nextTotal,
      savingEntryCount: nextCount,
      lastSavedDate: nextLast,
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

  return { entryId: entryRef.id, totalSaved: finalTotal };
}

export async function editSavingsEntry({
  uid,
  entryId,
  type,
  amount,
  date,
  note = "",
  existingEntries = [],
  userName = "",
  groupIds = []
}) {
  const cleanType = type === "withdrawal" ? "withdrawal" : "saving";
  const cleanAmount = roundMoney(amount);
  const cleanNote = String(note || "").trim().slice(0, 120);

  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error("Please enter an amount greater than ₹0.");
  }
  if (cleanAmount > 100000000) {
    throw new Error("Amount is too large. Please enter a smaller value.");
  }
  if (!isValidDateStr(date)) {
    throw new Error("Please select a valid date.");
  }

  const userRef = doc(db, "users", uid);
  const entryRef = doc(db, "users", uid, "entries", entryId);

  const updatedEntry = {
    type: cleanType,
    amount: cleanAmount,
    date,
    note: cleanNote
  };

  const nextEntries = existingEntries.map((e) =>
    e.id === entryId ? { ...e, ...updatedEntry } : e
  );
  const projected = computeBalanceSummary(nextEntries);
  if (projected.rawNet < 0) {
    throw new Error("This change would make your total go below ₹0.");
  }

  const finalTotal = await runTransaction(db, async (tx) => {
    const [userSnap, entrySnap] = await Promise.all([tx.get(userRef), tx.get(entryRef)]);
    if (!userSnap.exists()) throw new Error("User profile not found.");
    if (!entrySnap.exists()) throw new Error("Entry no longer exists.");

    const oldEntry = entrySnap.data();
    if (isChallengeEntry(oldEntry)) {
      throw new Error("365 Days Challenge entries cannot be edited separately. Use Undo instead.");
    }
    const curTotal = roundMoney(userSnap.data().totalSaved || 0);
    const diff = entryDelta(updatedEntry) - entryDelta(oldEntry);
    const nextTotal = roundMoney(curTotal + diff);

    if (nextTotal < 0) {
      throw new Error("This change would make your total go below ₹0.");
    }

    tx.update(entryRef, {
      ...updatedEntry,
      updatedAt: serverTimestamp()
    });

    tx.update(userRef, {
      totalSaved: nextTotal,
      savingEntryCount: projected.savingEntryCount,
      lastSavedDate: projected.lastSavedDate,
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

  return { entryId, totalSaved: finalTotal };
}

export async function deleteSavingsEntry({
  uid,
  entryId,
  existingEntries = [],
  userName = "",
  groupIds = []
}) {
  const userRef = doc(db, "users", uid);
  const entryRef = doc(db, "users", uid, "entries", entryId);

  const remaining = existingEntries.filter((e) => e.id !== entryId);
  const projected = computeBalanceSummary(remaining);
  if (projected.rawNet < 0) {
    throw new Error("Cannot delete this saving because withdrawals depend on it (total cannot go below ₹0).");
  }

  const finalTotal = await runTransaction(db, async (tx) => {
    const [userSnap, entrySnap] = await Promise.all([tx.get(userRef), tx.get(entryRef)]);
    if (!userSnap.exists()) throw new Error("User profile not found.");
    if (!entrySnap.exists()) return roundMoney(userSnap.data().totalSaved || 0);

    const oldEntry = entrySnap.data();
    const curTotal = roundMoney(userSnap.data().totalSaved || 0);
    const nextTotal = roundMoney(curTotal - entryDelta(oldEntry));

    if (nextTotal < 0) {
      throw new Error("Cannot delete this saving because your total would go below ₹0.");
    }

    tx.delete(entryRef);
    tx.update(userRef, {
      totalSaved: nextTotal,
      savingEntryCount: projected.savingEntryCount,
      lastSavedDate: projected.lastSavedDate,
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

  return { totalSaved: finalTotal };
}

export async function updateGoal({ uid, goalAmount, goalDate }) {
  const cleanAmount = roundMoney(goalAmount);
  const cleanDate = String(goalDate || "").trim();

  if (!Number.isFinite(cleanAmount) || cleanAmount < 0) {
    throw new Error("Please enter a goal amount of ₹0 or more.");
  }
  if (cleanDate && !isValidDateStr(cleanDate)) {
    throw new Error("Please choose a valid target date.");
  }

  await updateDoc(doc(db, "users", uid), {
    goalAmount: cleanAmount,
    goalDate: cleanDate,
    updatedAt: serverTimestamp()
  });
}
