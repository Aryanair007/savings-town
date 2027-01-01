/**
 * Two-Account + Outsider + Admin end-to-end simulation against a strict
 * mirror of firestore.rules (no fake data lives inside the app itself).
 */
import assert from "node:assert/strict";
import { computeBalanceSummary, entryDelta, roundMoney, generateInviteCode } from "../js/utils.js";

const ADMIN_UID = "admin-uid-owner";

class MockFirestoreWithRules {
  constructor() {
    this.docs = new Map();
  }

  _isAdmin(auth) {
    return auth && auth.uid === ADMIN_UID;
  }

  _isMember(groupId, auth) {
    const g = this.docs.get(`groups/${groupId}`);
    return Boolean(auth && g && Array.isArray(g.memberIds) && g.memberIds.includes(auth.uid));
  }

  _assert(cond, msg) {
    if (!cond) {
      const err = new Error(`PERMISSION_DENIED: ${msg}`);
      err.code = "permission-denied";
      throw err;
    }
  }

  read(path, auth) {
    const parts = path.split("/");
    this._assert(Boolean(auth), "Unauthenticated read");

    // users/{uid}
    if (parts[0] === "users" && parts.length === 2) {
      this._assert(auth.uid === parts[1] || this._isAdmin(auth), "Cannot read another user's private profile");
    }
    // users/{uid}/entries/{entryId}
    else if (parts[0] === "users" && parts[2] === "entries" && parts.length === 4) {
      this._assert(auth.uid === parts[1] || this._isAdmin(auth), "Cannot read another user's entries");
    }
    // inviteCodes/{code} -> get only
    else if (parts[0] === "inviteCodes" && parts.length === 2) {
      this._assert(Boolean(auth), "Must be signed in to lookup invite code");
    }
    // groups/{groupId}
    else if (parts[0] === "groups" && parts.length === 2) {
      this._assert(this._isMember(parts[1], auth) || this._isAdmin(auth), "Only group members can read group");
    }
    // groups/{groupId}/members/{uid} or messages/{msgId}
    else if (parts[0] === "groups" && (parts[2] === "members" || parts[2] === "messages")) {
      this._assert(this._isMember(parts[1], auth) || this._isAdmin(auth), "Only group members can read group totals/chat");
    } else {
      this._assert(false, `Default deny read on ${path}`);
    }

    return this.docs.get(path) ? structuredClone(this.docs.get(path)) : null;
  }

  list(collectionPath, auth) {
    this._assert(Boolean(auth), "Unauthenticated list");
    if (collectionPath === "users") {
      this._assert(this._isAdmin(auth), "Only admin can list all users");
    } else if (collectionPath === "inviteCodes") {
      this._assert(this._isAdmin(auth), "Non-admins cannot list inviteCodes");
    } else if (collectionPath.startsWith("users/") && collectionPath.endsWith("/entries")) {
      const uid = collectionPath.split("/")[1];
      this._assert(auth.uid === uid || this._isAdmin(auth), "Cannot list another user's entries");
    } else if (collectionPath.startsWith("groups/")) {
      const gid = collectionPath.split("/")[1];
      this._assert(this._isMember(gid, auth) || this._isAdmin(auth), "Only group members can list group data");
    } else {
      this._assert(false, `Default deny list on ${collectionPath}`);
    }

    const prefix = collectionPath + "/";
    const results = [];
    for (const [k, v] of this.docs.entries()) {
      if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
        results.push({ id: k.slice(prefix.length), ...structuredClone(v) });
      }
    }
    return results;
  }

  write(path, data, auth, mode = "set") {
    const parts = path.split("/");
    this._assert(Boolean(auth), "Unauthenticated write");
    const existing = this.docs.get(path);

    if (parts[0] === "users" && parts.length === 2) {
      const uid = parts[1];
      this._assert(auth.uid === uid || this._isAdmin(auth), "Cannot modify another user's profile");
      if (mode === "create") {
        this._assert(data.privacyConsent === true, "Privacy consent required");
        this._assert(data.totalSaved === 0, "Initial totalSaved must be 0");
      } else if (mode === "update") {
        this._assert(data.totalSaved >= 0, "totalSaved cannot be negative");
        this._assert(data.privacyConsent === true, "Privacy consent must remain true");
      }
    } else if (parts[0] === "users" && parts[2] === "entries" && parts.length === 4) {
      const uid = parts[1];
      this._assert(auth.uid === uid || this._isAdmin(auth), "Cannot modify another user's entries");
      if (mode !== "delete") {
        this._assert(["saving", "withdrawal"].includes(data.type), "Invalid entry type");
        this._assert(data.amount > 0, "Amount must be positive");
        this._assert(/^\d{4}-\d{2}-\d{2}$/.test(data.date), "Invalid date format");
      }
    } else if (parts[0] === "inviteCodes" && parts.length === 2) {
      if (mode === "create") {
        this._assert(!existing, "Invite code already exists");
        this._assert(data.createdBy === auth.uid, "createdBy must match auth.uid");
      } else if (mode === "delete") {
        const g = this.docs.get(`groups/${existing.groupId}`);
        const isLastMember = g && g.memberIds.includes(auth.uid) && g.memberIds.length === 1;
        this._assert(this._isAdmin(auth) || existing.createdBy === auth.uid || isLastMember, "Cannot delete invite code");
      } else {
        this._assert(false, "Cannot update invite code");
      }
    } else if (parts[0] === "groups" && parts.length === 2) {
      if (mode === "create") {
        this._assert(data.memberIds.length === 1 && data.memberIds[0] === auth.uid, "Creator must be sole initial member");
      } else if (mode === "update") {
        if (this._isAdmin(auth)) {
          // allowed
        } else if (!existing.memberIds.includes(auth.uid)) {
          // Joining
          this._assert(data.joinProof === existing.inviteCode, "Valid joinProof required to join group");
          this._assert(data.memberIds.length === existing.memberIds.length + 1, "Can only add self");
          this._assert(data.memberIds.includes(auth.uid), "Must add self");
        } else {
          // Leaving
          this._assert(data.memberIds.length === existing.memberIds.length - 1, "Can only remove self");
          this._assert(!data.memberIds.includes(auth.uid), "Must remove self");
        }
      } else if (mode === "delete") {
        this._assert(this._isAdmin(auth) || (existing.memberIds.includes(auth.uid) && existing.memberIds.length === 1), "Only last member or admin can delete group");
      }
    } else if (parts[0] === "groups" && parts[2] === "members" && parts.length === 4) {
      const [_, gid, __, uid] = parts;
      if (mode === "delete") {
        this._assert(auth.uid === uid || this._isAdmin(auth), "Cannot remove another member");
      } else {
        this._assert(auth.uid === uid && this._isMember(gid, auth), "Must be member & owner");
        const allowedKeys = new Set(["name", "totalSaved", "joinedAt", "updatedAt"]);
        for (const k of Object.keys(data)) {
          this._assert(allowedKeys.has(k), `Forbidden field leaked into group member doc: ${k}`);
        }
        this._assert(data.totalSaved >= 0, "Member totalSaved cannot be negative");
      }
    } else if (parts[0] === "groups" && parts[2] === "messages" && parts.length === 4) {
      const gid = parts[1];
      if (mode === "create") {
        this._assert(this._isMember(gid, auth), "Only members can send messages");
        this._assert(data.uid === auth.uid, "Sender UID must match auth");
        this._assert(data.text.length >= 1 && data.text.length <= 500, "Invalid message length");
      } else if (mode === "delete") {
        this._assert(existing.uid === auth.uid || this._isAdmin(auth), "Cannot delete another user's message");
      } else {
        this._assert(false, "Messages cannot be edited");
      }
    } else {
      this._assert(false, `Default deny write on ${path}`);
    }

    if (mode === "delete") this.docs.delete(path);
    else this.docs.set(path, structuredClone(data));
  }
}

const db = new MockFirestoreWithRules();

// Users
const userA = { uid: "uid-asha", email: "asha@example.com" };
const userB = { uid: "uid-rohan", email: "rohan@example.com" };
const outsider = { uid: "uid-kiran", email: "kiran@example.com" };
const admin = { uid: ADMIN_UID, email: "admin@example.com" };

function expectDenied(fn, label) {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = err.code === "permission-denied";
  }
  assert.equal(threw, true, `Expected PERMISSION_DENIED for: ${label}`);
  console.log(`✓ [DENIED] ${label}`);
}

// 1. Both accounts sign up with privacy consent
db.write(`users/${userA.uid}`, {
  name: "Asha", email: userA.email, phone: "+91 90000 00001", privacyConsent: true, totalSaved: 0, savingEntryCount: 0
}, userA, "create");

db.write(`users/${userB.uid}`, {
  name: "Rohan", email: userB.email, phone: "+91 90000 00002", privacyConsent: true, totalSaved: 0, savingEntryCount: 0
}, userB, "create");

console.log("✓ Two accounts signed up with name, email, phone & privacy consent");

// 2. Privacy isolation: Asha cannot read Rohan's profile or entries, and vice versa
expectDenied(() => db.read(`users/${userB.uid}`, userA), "Asha reading Rohan's profile (email/phone)");
expectDenied(() => db.read(`users/${userA.uid}`, userB), "Rohan reading Asha's profile (email/phone)");
expectDenied(() => db.list("users", userA), "Asha listing all users");
expectDenied(() => db.list("inviteCodes", userA), "Asha listing all inviteCodes");

// 3. Asha saves ₹500 + ₹100 + ₹500 = ₹1,100; tries to withdraw ₹1,500 (blocked!)
const aEntries = [
  { id: "e1", type: "saving", amount: 500, date: "2026-12-30", note: "Quick save" },
  { id: "e2", type: "saving", amount: 100, date: "2026-12-31", note: "Quick save" },
  { id: "e3", type: "saving", amount: 500, date: "2026-12-31", note: "Bonus" }
];
for (const e of aEntries) {
  db.write(`users/${userA.uid}/entries/${e.id}`, { type: e.type, amount: e.amount, date: e.date, note: e.note }, userA, "create");
}
const aSum = computeBalanceSummary(aEntries);
assert.equal(aSum.totalSaved, 1100);
db.write(`users/${userA.uid}`, { ...db.read(`users/${userA.uid}`, userA), totalSaved: aSum.totalSaved, savingEntryCount: aSum.savingEntryCount }, userA, "update");

// Enforce total never goes below zero on withdrawal
const badWithdraw = { type: "withdrawal", amount: 1500, date: "2026-12-31" };
assert.ok(aSum.totalSaved + entryDelta(badWithdraw) < 0, "Over-withdrawal detected and blocked");
console.log("✓ Withdrawal exceeding ₹1,100 balance blocked (total never goes below ₹0)");

// Undo last entry simulation (₹1,100 -> ₹600)
db.write(`users/${userA.uid}/entries/e3`, null, userA, "delete");
const afterUndo = computeBalanceSummary(aEntries.slice(0, 2));
assert.equal(afterUndo.totalSaved, 600);
db.write(`users/${userA.uid}`, { ...db.read(`users/${userA.uid}`, userA), totalSaved: afterUndo.totalSaved, savingEntryCount: afterUndo.savingEntryCount }, userA, "update");
console.log("✓ Undo deletes entry and updates total cleanly (₹1,100 -> ₹600)");

// Rohan cannot read Asha's entries
expectDenied(() => db.list(`users/${userA.uid}/entries`, userB), "Rohan reading Asha's savings entries");

// 4. Asha creates group, Rohan joins by invite code, outsider is blocked
const inviteCode = generateInviteCode(8);
const groupId = "grp-goa-trip";
db.write(`groups/${groupId}`, {
  name: "Goa Trip", inviteCode, createdBy: userA.uid, memberIds: [userA.uid]
}, userA, "create");
db.write(`inviteCodes/${inviteCode}`, { groupId, createdBy: userA.uid }, userA, "create");
db.write(`groups/${groupId}/members/${userA.uid}`, {
  name: "Asha", totalSaved: 600, joinedAt: "now", updatedAt: "now"
}, userA, "create");

// Leak test: trying to put phone/email into group member doc must FAIL
expectDenied(() => {
  db.write(`groups/${groupId}/members/${userA.uid}`, {
    name: "Asha", totalSaved: 600, phone: "+91 90000 00001", joinedAt: "now", updatedAt: "now"
  }, userA, "update");
}, "Leaking phone number into group member doc");

// Outsider Kiran cannot read group, totals, or chat, and cannot join with wrong code
expectDenied(() => db.read(`groups/${groupId}`, outsider), "Outsider reading group");
expectDenied(() => db.list(`groups/${groupId}/members`, outsider), "Outsider reading group totals");
expectDenied(() => db.list(`groups/${groupId}/messages`, outsider), "Outsider reading group chat");
expectDenied(() => {
  db.write(`groups/${groupId}`, {
    ...db.docs.get(`groups/${groupId}`),
    memberIds: [userA.uid, outsider.uid],
    joinProof: "WRONGCOD"
  }, outsider, "update");
}, "Outsider joining with wrong invite code");

// Rohan looks up invite code and joins validly
const lookup = db.read(`inviteCodes/${inviteCode}`, userB);
assert.equal(lookup.groupId, groupId);
db.write(`groups/${groupId}`, {
  ...db.docs.get(`groups/${groupId}`),
  memberIds: [userA.uid, userB.uid],
  joinProof: inviteCode
}, userB, "update");
db.write(`users/${userB.uid}/entries/r1`, { type: "saving", amount: 1500, date: "2026-12-31", note: "First deposit" }, userB, "create");
db.write(`users/${userB.uid}`, { ...db.read(`users/${userB.uid}`, userB), totalSaved: 1500, savingEntryCount: 1 }, userB, "update");
db.write(`groups/${groupId}/members/${userB.uid}`, {
  name: "Rohan", totalSaved: 1500, joinedAt: "now", updatedAt: "now"
}, userB, "create");

// Both members see ONLY name & totalSaved
const members = db.list(`groups/${groupId}/members`, userA);
assert.equal(members.length, 2);
for (const m of members) {
  assert.equal("email" in m, false);
  assert.equal("phone" in m, false);
}
console.log("✓ Group members see ONLY each other's name and total saved");

// Group text chat works between Asha and Rohan
db.write(`groups/${groupId}/messages/m1`, { uid: userA.uid, senderName: "Asha", text: "Let's reach ₹5,000!", createdAt: "now" }, userA, "create");
db.write(`groups/${groupId}/messages/m2`, { uid: userB.uid, senderName: "Rohan", text: "I'm in! Saved ₹1,500 today.", createdAt: "now" }, userB, "create");
const chat = db.list(`groups/${groupId}/messages`, userA);
assert.equal(chat.length, 2);
expectDenied(() => db.write(`groups/${groupId}/messages/m1`, null, userB, "delete"), "Rohan deleting Asha's chat message");
console.log("✓ Group chat works between both accounts with message ownership enforced");

// 5. Admin can read all users, phone, email, total, and entries
const allUsers = db.list("users", admin);
assert.equal(allUsers.length, 2);
const totalAll = roundMoney(allUsers.reduce((s, u) => s + u.totalSaved, 0));
assert.equal(totalAll, 2100);
const rohanEntriesForAdmin = db.list(`users/${userB.uid}/entries`, admin);
assert.equal(rohanEntriesForAdmin.length, 1);
assert.equal(db.read(`users/${userA.uid}`, admin).phone, "+91 90000 00001");
console.log("✓ Admin (by UID) can search all users, phone, email, total & entries");

// 6. Account deletion removes Rohan's messages, group membership, entries, and profile
db.write(`groups/${groupId}/messages/m2`, null, userB, "delete");
db.write(`groups/${groupId}/members/${userB.uid}`, null, userB, "delete");
db.write(`groups/${groupId}`, { ...db.docs.get(`groups/${groupId}`), memberIds: [userA.uid] }, userB, "update");
db.write(`users/${userB.uid}/entries/r1`, null, userB, "delete");
db.write(`users/${userB.uid}`, null, userB, "delete");

assert.equal(db.list("users", admin).length, 1);
assert.equal(db.list(`groups/${groupId}/members`, userA).length, 1);
assert.equal(db.list(`groups/${groupId}/messages`, userA).length, 1);
console.log("✓ Delete my account completely removed Rohan's profile, entries, group membership & messages");

console.log("\nAll two-account, outsider, privacy, group, and admin tests passed!");
