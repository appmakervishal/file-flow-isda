// ============================================================
//  ENCRYPTED CREDENTIAL VAULT (safe for public GitHub Pages)
//  Decrypted in memory only after verifying the vault password.
// ============================================================

export const PASSWORD_HASH = {
  "alg": "PBKDF2-SHA256",
  "iterations": 310000,
  "salt": "paxdXyGNQkV0H9FlXLWteQ==",
  "hash": "0kSC3ndYTLg+k7PnV7rJ2a1EMnrhocUYskLVY3cOesA="
};

export const ENCRYPTED_FIREBASE_CONFIG = {
  "alg": "AES-256-GCM",
  "kdf": "PBKDF2-SHA256",
  "iterations": 310000,
  "salt": "CJ4UYc6Ge886Dc5RSmz3wA==",
  "iv": "5MAQR9B5kTKy4biC",
  "ciphertext": "isDam27PuHTP64UrlFK2bm09xV/T82B14fmhZBsBjgCaX/TNfv8l3iZl2ANEQ3t8/7TccB93TmNii8JycHHHLLVDYy7wxgmPplvhdYVX3uB5fjRsMNrewbwFPK3lXFEyMX0Fwhf8myCzLL9yHhCv2U082X07hjDY+inGrTSYm8aFyYao4PIN/rxpuAjt8OMlmR8+8BjimvpbQqGUmJlPRmkLRY4O2FN+UKBjit+hZrjeRYbtS2XxK1RCJaTSTccEzD+MXv+wD0GyDsEy2KiNM8xTX2cx2a971RObC/s1frABT6ZUtv9c/FAgjnW1cGsWeMovbyeTIcKhnpeGilsCrqjwHlcFi5f64iTusFzSgJHIEL6xicwNb2I9s8+mGwk+0k4rccPtXVCJ16qp909jIzvoLkya+dVL4ONt9f2TYp8xzMQJOcU="
};

// Optional: Firebase App Check (reCAPTCHA v3 site key). Leave "" to disable.
export const APP_CHECK_SITE_KEY = "";

// STUN servers (free). Add your own if you like.
export const STUN = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

// Optional TURN relay for strict NATs / mobile carriers. Leave null to disable.
export const TURN = null;

// Optional IP lookup endpoint used for telemetry (must be HTTPS on GitHub Pages).
export const IP_LOOKUP_URL = "https://ipwho.is/";
// Disabled by default for user privacy; set true only if you disclose IP collection.
export const COLLECT_IP = false;

// Hard limit enforced by the receiver (bytes).
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
