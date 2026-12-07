import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import {
  APP_CHECK_SITE_KEY,
  ENCRYPTED_FIREBASE_CONFIG,
  PASSWORD_HASH,
} from "../config.js";
import { validateFirebaseConfig } from "./cryptoVault.js";

export * from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export function isVaultConfigured() {
  return Boolean(ENCRYPTED_FIREBASE_CONFIG && PASSWORD_HASH);
}

export async function initFirebase(decryptedConfig) {
  const validated = validateFirebaseConfig(decryptedConfig);
  const app = getApps().length ? getApp() : initializeApp(validated);
  if (validated.measurementId) {
    import("https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js")
      .then(async ({ getAnalytics, isSupported }) => {
        if (await isSupported()) getAnalytics(app);
      })
      .catch(() => {});
  }
  if (APP_CHECK_SITE_KEY) {
    const m = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js");
    m.initializeAppCheck(app, {
      provider: new m.ReCaptchaV3Provider(APP_CHECK_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
  }
  const auth = getAuth(app);
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  return { db: getFirestore(app), user };
}
