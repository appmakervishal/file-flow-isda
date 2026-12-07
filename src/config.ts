import type { EncryptedPayload, PasswordHashRecord } from "./lib/cryptoVault";

// ============================================================
//  ENCRYPTED CREDENTIAL VAULT (safe for public GitHub Pages)
//  Decrypted in memory only after verifying the vault password.
// ============================================================

export const PASSWORD_HASH: PasswordHashRecord | null = {
  alg: "PBKDF2-SHA256",
  iterations: 310000,
  salt: "PCrEpkmk6gjF0IxTRosPPw==",
  hash: "qQWLjG+/2PeN0vfNPW+vzfGUDvxbXlZSZycWE1D681g="
};

export const ENCRYPTED_FIREBASE_CONFIG: EncryptedPayload | null = {
  alg: "AES-256-GCM",
  kdf: "PBKDF2-SHA256",
  iterations: 310000,
  salt: "7BpLSiWppN7Jn4aLfuwOSw==",
  iv: "Q/amxIdMCDLQbDYp",
  ciphertext: "nLIj9pwiDtx93RejqQcsdQoFVg6Nf23aGJBX8p+TG1nxwSM4lfZR1nZRGKoh9H8+FTmIvRddOG8MNRjXRco0FNt0DnTKNVuY+aACOYmSDM5SdIP0FYNAHexcZDWp9MXEIpHyrLnwGFg6ARAok2pUfrTpxWwbimfsChvLzaTABF81FVjWZJ7UOU0cQUMbduCQclHta5K1TuT6TFxYDp8grcD6gvtyzDK92JT31swIsYVArIS/FCEIshp17iIuAtNrRZexDNTy7LEkIUSURkkhfcf7osurQFbZMUJ7syOVmmx95S6OkZVwX5KWFkv1wS+EHZpyNo62owErlLHVMMoAcY9RKz4FsMgA5F9fP2FeaHnWGocV+34bS+07wTacUi4yPSveLPHAF2g+t6cT+s69p4FJQN/YT+Us2C7vVYKLZgbE0CQoMa8="
};

// Optional: Firebase App Check (reCAPTCHA v3 site key). Leave "" to disable.
export const APP_CHECK_SITE_KEY = "";

// STUN servers (free). Add your own if you like.
export const STUN = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

// Optional TURN relay for strict NATs / mobile carriers. Leave null to disable.
export const TURN: RTCIceServer | null = null;

// Optional IP lookup endpoint used for telemetry (must be HTTPS on GitHub Pages).
export const IP_LOOKUP_URL = "https://ipwho.is/";
// Disabled by default for user privacy; set true only if you disclose IP collection.
export const COLLECT_IP = false;

// Hard limit enforced by the receiver (bytes).
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
