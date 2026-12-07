export const PBKDF2_ITERATIONS = 310000;

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a, b) {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

async function importPasswordKey(password) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits", "deriveKey"]
  );
}

export async function hashPassword(password, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const salt = saltBytes || crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await importPasswordKey(password);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    256
  );
  return {
    alg: "PBKDF2-SHA256",
    iterations,
    salt: toBase64(salt),
    hash: toBase64(new Uint8Array(bits)),
  };
}

export async function verifyPassword(password, record) {
  if (
    !password ||
    !record ||
    record.alg !== "PBKDF2-SHA256" ||
    record.iterations < 100000
  ) {
    return false;
  }
  const salt = fromBase64(record.salt);
  const expected = fromBase64(record.hash);
  const derived = await hashPassword(password, salt, record.iterations);
  const actual = fromBase64(derived.hash);
  return constantTimeEqual(actual, expected);
}

export function validateFirebaseConfig(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Decrypted configuration is not an object.");
  }
  const required = [
    "apiKey",
    "authDomain",
    "projectId",
    "storageBucket",
    "messagingSenderId",
    "appId",
  ];
  for (const key of required) {
    const val = raw[key];
    if (typeof val !== "string" || !val.trim() || val.startsWith("YOUR_")) {
      throw new Error(`Invalid or missing Firebase config field: ${key}`);
    }
  }
  const out = {
    apiKey: raw.apiKey.trim(),
    authDomain: raw.authDomain.trim(),
    projectId: raw.projectId.trim(),
    storageBucket: raw.storageBucket.trim(),
    messagingSenderId: raw.messagingSenderId.trim(),
    appId: raw.appId.trim(),
  };
  if (typeof raw.measurementId === "string" && raw.measurementId.trim()) {
    out.measurementId = raw.measurementId.trim();
  }
  return out;
}

export async function encryptCredentials(config, password) {
  const validated = validateFirebaseConfig(config);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await importPasswordKey(password);

  const aesKey = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );

  const plaintext = new TextEncoder().encode(JSON.stringify(validated));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    plaintext
  );

  return {
    alg: "AES-256-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

export async function decryptCredentials(payload, password) {
  if (
    !payload ||
    payload.alg !== "AES-256-GCM" ||
    payload.kdf !== "PBKDF2-SHA256" ||
    payload.iterations < 100000
  ) {
    throw new Error("Unsupported encryption format.");
  }

  const salt = fromBase64(payload.salt);
  const iv = fromBase64(payload.iv);
  const ciphertext = fromBase64(payload.ciphertext);
  const baseKey = await importPasswordKey(password);

  const aesKey = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: payload.iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  let decrypted;
  try {
    decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      aesKey,
      ciphertext
    );
  } catch {
    throw new Error("Incorrect password or corrupted credential vault.");
  }

  const parsed = JSON.parse(new TextDecoder().decode(decrypted));
  return validateFirebaseConfig(parsed);
}

export async function createVaultBundle(config, password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Vault password must be at least 8 characters long.");
  }
  const [passwordHash, encryptedConfig] = await Promise.all([
    hashPassword(password),
    encryptCredentials(config, password),
  ]);
  return { passwordHash, encryptedConfig };
}

export function formatConfigJs(passwordHash, encryptedConfig) {
  return `// ============================================================
//  ENCRYPTED CREDENTIAL VAULT (safe for public GitHub Pages)
//  Decrypted in memory only after verifying the vault password.
// ============================================================

export const PASSWORD_HASH = ${JSON.stringify(passwordHash, null, 2)};

export const ENCRYPTED_FIREBASE_CONFIG = ${JSON.stringify(encryptedConfig, null, 2)};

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
`;
}
