/**
 * Savings Jar — Admin Console Data Access
 * Enforced on the server by firestore.rules (isAdmin() matches exact ADMIN_UID).
 */
import {
  collection,
  getDocs,
  orderBy,
  query
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db, isAdminUid } from "./firebase-client.js";
import { roundMoney } from "./utils.js";

export async function fetchAllUsersForAdmin(currentUid) {
  if (!isAdminUid(currentUid)) {
    throw new Error("Admin access is restricted to the configured admin account.");
  }

  const snap = await getDocs(collection(db, "users"));
  const users = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => Number(b.totalSaved || 0) - Number(a.totalSaved || 0));

  const totalUsers = users.length;
  const totalSavings = roundMoney(
    users.reduce((sum, u) => sum + Math.max(0, Number(u.totalSaved || 0)), 0)
  );

  return { users, totalUsers, totalSavings };
}

export async function fetchUserEntriesForAdmin(currentUid, targetUid) {
  if (!isAdminUid(currentUid)) {
    throw new Error("Admin access denied.");
  }
  const q = query(
    collection(db, "users", targetUid, "entries"),
    orderBy("date", "desc")
  );
  const snap = await getDocs(q);
  const toMs = (ts) => {
    if (!ts) return 0;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    return 0;
  };
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => {
      const dCmp = String(b.date || "").localeCompare(String(a.date || ""));
      if (dCmp !== 0) return dCmp;
      return toMs(b.createdAt) - toMs(a.createdAt);
    });
}

export function filterAdminUsers(users, searchQuery) {
  const q = String(searchQuery || "").trim().toLowerCase();
  if (!q) return users;
  return users.filter((u) => {
    const name = String(u.name || "").toLowerCase();
    const email = String(u.email || "").toLowerCase();
    const phone = String(u.phone || "").toLowerCase();
    const uid = String(u.id || "").toLowerCase();
    return name.includes(q) || email.includes(q) || phone.includes(q) || uid.includes(q);
  });
}
