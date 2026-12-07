import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, signInAnonymously, type User } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import {
  APP_CHECK_SITE_KEY,
  ENCRYPTED_FIREBASE_CONFIG,
  PASSWORD_HASH,
} from "../config";
import { validateFirebaseConfig, type FirebaseWebConfig } from "./cryptoVault";

export {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  collection,
  addDoc,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";

export interface FirebaseContext {
  db: Firestore;
  user: User;
}

export function isVaultConfigured(): boolean {
  return Boolean(ENCRYPTED_FIREBASE_CONFIG && PASSWORD_HASH);
}

/**
 * Initializes Firebase in memory using decrypted credentials.
 * Never persists credentials to browser storage.
 */
export async function initFirebase(
  decryptedConfig: FirebaseWebConfig
): Promise<FirebaseContext> {
  const validated = validateFirebaseConfig(decryptedConfig);
  const app = getApps().length ? getApp() : initializeApp(validated);
  if (validated.measurementId) {
    import("firebase/analytics")
      .then(async ({ getAnalytics, isSupported }) => {
        if (await isSupported()) getAnalytics(app);
      })
      .catch(() => {});
  }
  if (APP_CHECK_SITE_KEY) {
    const { initializeAppCheck, ReCaptchaV3Provider } = await import(
      "firebase/app-check"
    );
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(APP_CHECK_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
  }
  const auth = getAuth(app);
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  return { db: getFirestore(app), user };
}
