/**
 * Savings Jar — Authentication & Account Lifecycle
 * Supports email/password sign up (name, email, phone, privacy consent),
 * login, password reset, profile updates, and complete "Delete my account".
 */
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  deleteUser,
  EmailAuthProvider,
  reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  writeBatch,
  arrayRemove,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { auth, db } from "./firebase-client.js";
import { detectTimeZone } from "./utils.js";

export function friendlyAuthError(err) {
  const code = err?.code || "";
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try logging in.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Incorrect email or password. Please try again.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error. Please check your internet connection.";
    case "auth/requires-recent-login":
      return "For your security, please enter your password to confirm account deletion.";
    default:
      return err?.message || "Something went wrong. Please try again.";
  }
}

export async function signUpUser({ name, email, phone, password, privacyConsent }) {
  const cleanName = String(name || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = String(phone || "").trim();

  if (cleanName.length < 1) {
    throw new Error("Please enter your name.");
  }
  if (cleanName.length > 80) {
    throw new Error("Name is too long (maximum 80 characters).");
  }
  if (!cleanEmail) {
    throw new Error("Please enter your email address.");
  }
  if (cleanPhone.length < 7 || cleanPhone.length > 20) {
    throw new Error("Please enter a valid phone number.");
  }
  if (!password || password.length < 6) {
    throw new Error("Password must be at least 6 characters.");
  }
  if (!privacyConsent) {
    throw new Error("Please accept the privacy notice to create an account.");
  }

  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  const user = cred.user;

  await updateProfile(user, { displayName: cleanName }).catch(() => {});

  const userRef = doc(db, "users", user.uid);
  await setDoc(userRef, {
    name: cleanName,
    email: user.email,
    phone: cleanPhone,
    privacyConsent: true,
    privacyConsentAt: serverTimestamp(),
    totalSaved: 0,
    savingEntryCount: 0,
    lastSavedDate: "",
    goalAmount: 0,
    goalDate: "",
    groupIds: [],
    notifications: {
      enabled: false,
      time: "20:00",
      timeZone: detectTimeZone(),
      lastNotifiedDate: ""
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return user;
}

export async function createMissingProfile({ name, phone, privacyConsent }) {
  const user = auth.currentUser;
  if (!user) throw new Error("You are not signed in.");

  const cleanName = String(name || "").trim();
  const cleanPhone = String(phone || "").trim();
  if (cleanName.length < 1) throw new Error("Please enter your name.");
  if (cleanName.length > 80) throw new Error("Name is too long (maximum 80 characters).");
  if (cleanPhone.length < 7 || cleanPhone.length > 20) {
    throw new Error("Please enter a valid phone number.");
  }
  if (!privacyConsent) {
    throw new Error("Please accept the privacy notice to continue.");
  }

  await updateProfile(user, { displayName: cleanName }).catch(() => {});

  const userRef = doc(db, "users", user.uid);
  await setDoc(userRef, {
    name: cleanName,
    email: user.email,
    phone: cleanPhone,
    privacyConsent: true,
    privacyConsentAt: serverTimestamp(),
    totalSaved: 0,
    savingEntryCount: 0,
    lastSavedDate: "",
    goalAmount: 0,
    goalDate: "",
    groupIds: [],
    notifications: {
      enabled: false,
      time: "20:00",
      timeZone: detectTimeZone(),
      lastNotifiedDate: ""
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
}

export async function loginUser({ email, password }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error("Please enter both email and password.");
  }
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return cred.user;
}

export async function resetUserPassword(email) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error("Enter your email address first to reset your password.");
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function logoutUser() {
  await signOut(auth);
}

export async function updateUserProfileDetails({ uid, name, phone, groupIds = [] }) {
  const cleanName = String(name || "").trim();
  const cleanPhone = String(phone || "").trim();

  if (cleanName.length < 1) {
    throw new Error("Please enter your name.");
  }
  if (cleanName.length > 80) {
    throw new Error("Name is too long (maximum 80 characters).");
  }
  if (cleanPhone.length < 7 || cleanPhone.length > 20) {
    throw new Error("Please enter a valid phone number.");
  }

  const userRef = doc(db, "users", uid);
  await updateDoc(userRef, {
    name: cleanName,
    phone: cleanPhone,
    updatedAt: serverTimestamp()
  });

  if (auth.currentUser && auth.currentUser.uid === uid) {
    await updateProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});
  }

  // Keep name synced inside each joined group (only name + updatedAt, never email/phone!)
  if (Array.isArray(groupIds) && groupIds.length > 0) {
    const tasks = groupIds.map(async (gid) => {
      try {
        const mRef = doc(db, "groups", gid, "members", uid);
        const snap = await getDoc(mRef);
        if (snap.exists()) {
          await updateDoc(mRef, {
            name: cleanName,
            totalSaved: snap.data().totalSaved ?? 0,
            joinedAt: snap.data().joinedAt || serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }
      } catch {
        // Ignore if user was removed from group concurrently
      }
    });
    await Promise.all(tasks);
  }
}

async function deleteCollectionInBatches(colRef, batchSize = 400) {
  while (true) {
    const snap = await getDocs(colRef);
    if (snap.empty) break;
    const docs = snap.docs.slice(0, batchSize);
    const batch = writeBatch(db);
    for (const d of docs) batch.delete(d.ref);
    await batch.commit();
    if (snap.size <= batchSize) break;
  }
}

/**
 * Completely deletes the signed-in user's data and Firebase Auth account:
 * 1. Re-authenticates first if password is provided (prevents partial wipe).
 * 2. Deletes all entries under users/{uid}/entries.
 * 3. Removes user's messages, member record, and membership from all groups
 *    (deletes group + invite code if user was the last member).
 * 4. Deletes users/{uid}.
 * 5. Deletes the Firebase Auth account.
 */
export async function deleteMyAccount({ password = "" } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("You are not signed in.");
  const uid = user.uid;

  // Re-authenticate before deleting anything if password is supplied
  if (password && user.email) {
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);
  }

  // 1. Delete all savings entries
  await deleteCollectionInBatches(collection(db, "users", uid, "entries"));

  // 2. Remove from all groups & delete own chat messages
  const groupsQuery = query(collection(db, "groups"), where("memberIds", "array-contains", uid));
  const groupsSnap = await getDocs(groupsQuery);

  for (const gDoc of groupsSnap.docs) {
    const gid = gDoc.id;
    const gData = gDoc.data();
    const memberIds = Array.isArray(gData.memberIds) ? gData.memberIds : [];

    // Delete this user's messages in the group
    const myMsgsQuery = query(collection(db, "groups", gid, "messages"), where("uid", "==", uid));
    const myMsgsSnap = await getDocs(myMsgsQuery);
    if (!myMsgsSnap.empty) {
      for (let i = 0; i < myMsgsSnap.docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const mDoc of myMsgsSnap.docs.slice(i, i + 400)) {
          batch.delete(mDoc.ref);
        }
        await batch.commit();
      }
    }

    // Delete member record
    await deleteDoc(doc(db, "groups", gid, "members", uid)).catch(() => {});

    // Delete group + invite code if last member; otherwise remove uid
    if (memberIds.length <= 1) {
      if (gData.inviteCode) {
        await deleteDoc(doc(db, "inviteCodes", gData.inviteCode)).catch(() => {});
      }
      await deleteDoc(doc(db, "groups", gid)).catch(() => {});
    } else {
      await updateDoc(doc(db, "groups", gid), {
        memberIds: arrayRemove(uid),
        updatedAt: serverTimestamp()
      }).catch(() => {});
    }
  }

  // 3. Delete private user profile
  await deleteDoc(doc(db, "users", uid));

  // 4. Delete Firebase Auth account
  await deleteUser(user);
}
