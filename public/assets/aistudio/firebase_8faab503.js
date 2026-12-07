import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, APP_CHECK_SITE_KEY } from "../config.js";

export * from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/** Returns { db, user }. Throws if config still has placeholders. */
export async function init() {
  if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("YOUR_"))
    throw new Error("Firebase not configured (edit docs/config.js)");
  const app = initializeApp(firebaseConfig);
  if (APP_CHECK_SITE_KEY) {
    const m = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js");
    m.initializeAppCheck(app, { provider: new m.ReCaptchaV3Provider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
  }
  const { user } = await signInAnonymously(getAuth(app));
  return { db: getFirestore(app), user };
}
