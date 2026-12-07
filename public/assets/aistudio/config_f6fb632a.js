// ============================================================
//  EDIT THIS FILE. It is the only place you configure the app.
//  Firebase web config values are PUBLIC by design; security
//  comes from firebase/firestore.rules (+ optional App Check).
// ============================================================

// Firebase console -> Project settings -> Your apps -> Web app -> SDK config
export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",   // unused, but part of the standard config
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// Optional: Firebase App Check (reCAPTCHA v3 site key). Leave "" to disable.
export const APP_CHECK_SITE_KEY = "";

// STUN servers (free). Add your own if you like.
export const STUN = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

// Optional TURN relay for strict NATs / mobile carriers. Leave null to disable.
// Example: { urls: ["turn:YOUR_TURN_HOST:3478"], username: "YOUR_TURN_USER", credential: "YOUR_TURN_PASSWORD" }
export const TURN = null;

// Optional IP lookup endpoint used for telemetry (must be HTTPS on GitHub Pages).
// ip-api.com's free tier is HTTP-only and gets blocked as mixed content, so use an HTTPS one.
export const IP_LOOKUP_URL = "https://ipwho.is/";
// Set false to skip IP lookup entirely (privacy).
export const COLLECT_IP = true;

// Hard limit enforced by the receiver (bytes).
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
