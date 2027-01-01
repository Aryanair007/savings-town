/**
 * Savings Jar — Firebase SDK Initialization (Modular v11 CDN)
 * Reads public config from self.SAVINGS_JAR_CONFIG (firebase-config.js).
 * No secret keys live in client code. 100% free Spark Plan compatible.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const rootConfig = self.SAVINGS_JAR_CONFIG || {};
const fbConfig = rootConfig.firebase || {};

export const ADMIN_UID = String(rootConfig.adminUid || "").trim();

export function isFirebaseConfigured() {
  const required = ["apiKey", "authDomain", "projectId", "appId"];
  return required.every((k) => {
    const val = fbConfig[k];
    return typeof val === "string" && val.trim().length > 0 && !val.startsWith("REPLACE_WITH_");
  });
}

export function isAdminUid(uid) {
  return (
    Boolean(uid) &&
    Boolean(ADMIN_UID) &&
    !ADMIN_UID.startsWith("REPLACE_WITH_") &&
    uid === ADMIN_UID
  );
}

let app = null;
let auth = null;
let db = null;

if (isFirebaseConfigured()) {
  app = initializeApp(fbConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

export { app, auth, db };
