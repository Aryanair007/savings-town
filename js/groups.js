/**
 * Savings Jar — Groups (Invite Code, Member Totals, Real-time Text Chat)
 * Strict privacy: members only share { name, totalSaved } — NEVER email,
 * phone, or individual entries.
 */
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch,
  addDoc,
  updateDoc,
  deleteDoc,
  arrayUnion,
  arrayRemove,
  serverTimestamp,
  limit
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db } from "./firebase-client.js";
import { generateInviteCode, normalizeInviteCode, roundMoney } from "./utils.js";

export function subscribeMyGroups(uid, onData, onError) {
  const q = query(collection(db, "groups"), where("memberIds", "array-contains", uid));
  return onSnapshot(
    q,
    (snap) => {
      const groups = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      onData(groups);
    },
    onError
  );
}

export function subscribeGroupMembers(groupId, onData, onError) {
  const q = query(
    collection(db, "groups", groupId, "members"),
    orderBy("totalSaved", "desc")
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export function subscribeGroupMessages(groupId, onData, onError) {
  const q = query(
    collection(db, "groups", groupId, "messages"),
    orderBy("createdAt", "asc"),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

async function allocateUniqueInviteCode() {
  for (let i = 0; i < 6; i++) {
    const candidate = generateInviteCode(8);
    const snap = await getDoc(doc(db, "inviteCodes", candidate));
    if (!snap.exists()) return candidate;
  }
  throw new Error("Could not generate a unique invite code. Please try again.");
}

export async function createGroup({ uid, userName, totalSaved, groupName }) {
  const cleanName = String(groupName || "").trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new Error("Group name must be between 2 and 60 characters.");
  }

  const inviteCode = await allocateUniqueInviteCode();
  const groupRef = doc(collection(db, "groups"));
  const inviteRef = doc(db, "inviteCodes", inviteCode);
  const memberRef = doc(db, "groups", groupRef.id, "members", uid);
  const userRef = doc(db, "users", uid);

  const batch = writeBatch(db);
  batch.set(groupRef, {
    name: cleanName,
    inviteCode,
    createdBy: uid,
    memberIds: [uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  batch.set(inviteRef, {
    groupId: groupRef.id,
    createdBy: uid,
    createdAt: serverTimestamp()
  });
  batch.set(memberRef, {
    name: String(userName || "Saver").slice(0, 80),
    totalSaved: Math.max(0, roundMoney(totalSaved || 0)),
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  batch.update(userRef, {
    groupIds: arrayUnion(groupRef.id),
    updatedAt: serverTimestamp()
  });

  await batch.commit();
  return { id: groupRef.id, name: cleanName, inviteCode };
}

export async function joinGroupByCode({ uid, userName, totalSaved, code, currentGroupIds = [] }) {
  const cleanCode = normalizeInviteCode(code);
  if (cleanCode.length < 6 || cleanCode.length > 10) {
    throw new Error("Please enter a valid invite code (6–10 letters/numbers).");
  }

  const inviteSnap = await getDoc(doc(db, "inviteCodes", cleanCode));
  if (!inviteSnap.exists()) {
    throw new Error("Invite code not found. Please check the code and try again.");
  }

  const { groupId } = inviteSnap.data();
  if (!groupId) {
    throw new Error("This invite code is invalid.");
  }
  if (currentGroupIds.includes(groupId)) {
    throw new Error("You are already a member of this group.");
  }

  const groupRef = doc(db, "groups", groupId);
  const memberRef = doc(db, "groups", groupId, "members", uid);
  const userRef = doc(db, "users", uid);

  const batch = writeBatch(db);
  batch.update(groupRef, {
    memberIds: arrayUnion(uid),
    joinProof: cleanCode,
    updatedAt: serverTimestamp()
  });
  batch.set(memberRef, {
    name: String(userName || "Saver").slice(0, 80),
    totalSaved: Math.max(0, roundMoney(totalSaved || 0)),
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  batch.update(userRef, {
    groupIds: arrayUnion(groupId),
    updatedAt: serverTimestamp()
  });

  try {
    await batch.commit();
  } catch (err) {
    if (err?.code === "permission-denied") {
      throw new Error("Could not join group. You may already be a member, or the code has expired.");
    }
    throw err;
  }

  return groupId;
}

export async function leaveGroup({ uid, group }) {
  if (!group || !group.id) return;
  const groupId = group.id;
  const memberIds = Array.isArray(group.memberIds) ? group.memberIds : [];

  const batch = writeBatch(db);
  batch.delete(doc(db, "groups", groupId, "members", uid));
  batch.update(doc(db, "users", uid), {
    groupIds: arrayRemove(groupId),
    updatedAt: serverTimestamp()
  });

  if (memberIds.length <= 1) {
    batch.delete(doc(db, "groups", groupId));
    if (group.inviteCode) {
      batch.delete(doc(db, "inviteCodes", group.inviteCode));
    }
  } else {
    batch.update(doc(db, "groups", groupId), {
      memberIds: arrayRemove(uid),
      updatedAt: serverTimestamp()
    });
  }

  await batch.commit();
}

export async function sendGroupMessage({ groupId, uid, senderName, text }) {
  const cleanText = String(text || "").trim();
  if (!cleanText) throw new Error("Type a message first.");
  if (cleanText.length > 500) throw new Error("Message must be 500 characters or fewer.");

  await addDoc(collection(db, "groups", groupId, "messages"), {
    uid,
    senderName: String(senderName || "Saver").slice(0, 80),
    text: cleanText,
    createdAt: serverTimestamp()
  });
}

export async function deleteGroupMessage({ groupId, messageId }) {
  await deleteDoc(doc(db, "groups", groupId, "messages", messageId));
}
