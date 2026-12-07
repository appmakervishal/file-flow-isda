import { ENCRYPTED_FIREBASE_CONFIG, PASSWORD_HASH } from "../config.js";
import { decryptCredentials, verifyPassword } from "./cryptoVault.js";
import { initFirebase, isVaultConfigured } from "./firebase.js";
import { $ } from "./common.js";

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 15;

export function setupVaultGate({ onUnlocked, onManualOnly, onLocked }) {
  const configured = isVaultConfigured();
  const gate = $("vaultGate");
  const workspace = $("appWorkspace");
  const form = $("vaultForm");
  const pwInput = $("vaultPassword");
  const toggleBtn = $("toggleVaultPw");
  const errBox = $("vaultError");
  const unlockBtn = $("unlockBtn");
  const bypassBtn = $("bypassVaultBtn");
  const banner = $("vaultBanner");
  const bannerText = $("vaultBannerText");
  const bannerBtn = $("vaultBannerBtn");
  const lockBtn = $("lockVaultBtn");
  const topPrimaryBtn = $("topPrimaryBtn");

  let failedAttempts = 0;
  let cooldown = 0;
  let cooldownTimer = null;

  const setErr = (msg) => {
    if (!errBox) return;
    if (msg) {
      errBox.textContent = msg;
      errBox.classList.remove("hidden");
    } else {
      errBox.textContent = "";
      errBox.classList.add("hidden");
    }
  };

  const syncCooldownBtn = () => {
    if (!unlockBtn) return;
    if (cooldown > 0) {
      unlockBtn.disabled = true;
      unlockBtn.textContent = `Retry in ${cooldown}s`;
    } else {
      unlockBtn.disabled = false;
      unlockBtn.textContent = "Unlock Vault";
    }
  };

  const showGate = () => {
    gate?.classList.remove("hidden");
    workspace?.classList.add("hidden");
    topPrimaryBtn?.classList.add("hidden");
    pwInput?.focus();
  };

  const showWorkspace = (isUnlocked) => {
    gate?.classList.add("hidden");
    workspace?.classList.remove("hidden");
    topPrimaryBtn?.classList.remove("hidden");
    if (isUnlocked) {
      banner?.classList.add("hidden");
      lockBtn?.classList.remove("hidden");
    } else {
      lockBtn?.classList.add("hidden");
      if (banner && bannerText && bannerBtn) {
        banner.classList.remove("hidden");
        if (configured) {
          bannerText.textContent =
            "Credential vault is locked — unlock with your password for Firestore/QR signaling, or use Manual SDP mode below.";
          bannerBtn.textContent = "Unlock with password";
        } else {
          bannerText.textContent =
            "No encrypted credential vault configured yet. Manual SDP mode works without credentials.";
          bannerBtn.textContent = "Configure vault";
        }
      }
    }
  };

  toggleBtn?.addEventListener("click", () => {
    if (!pwInput) return;
    const isHidden = pwInput.type === "password";
    pwInput.type = isHidden ? "text" : "password";
    toggleBtn.textContent = isHidden ? "Hide" : "Show";
  });

  bypassBtn?.addEventListener("click", () => {
    showWorkspace(false);
    onManualOnly?.();
  });

  bannerBtn?.addEventListener("click", () => {
    if (configured) {
      showGate();
    } else {
      window.location.href = "./setup.html";
    }
  });

  lockBtn?.addEventListener("click", () => {
    if (pwInput) pwInput.value = "";
    setErr(null);
    onLocked?.();
    if (configured) {
      showGate();
    } else {
      showWorkspace(false);
    }
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (cooldown > 0 || !unlockBtn) return;
    const password = pwInput?.value || "";
    if (!PASSWORD_HASH || !ENCRYPTED_FIREBASE_CONFIG) {
      return setErr("Encrypted credential vault is not configured in config.js.");
    }
    if (!password) {
      return setErr("Enter your vault password to decrypt the signaling credentials.");
    }

    unlockBtn.disabled = true;
    unlockBtn.textContent = "Verifying & Decrypting…";
    setErr(null);

    try {
      const ok = await verifyPassword(password, PASSWORD_HASH);
      if (!ok) {
        failedAttempts += 1;
        if (failedAttempts >= MAX_ATTEMPTS) {
          failedAttempts = 0;
          cooldown = COOLDOWN_SECONDS;
          setErr(`Too many failed attempts. Wait ${COOLDOWN_SECONDS}s before retrying.`);
          syncCooldownBtn();
          clearInterval(cooldownTimer);
          cooldownTimer = setInterval(() => {
            cooldown = Math.max(0, cooldown - 1);
            syncCooldownBtn();
            if (cooldown <= 0) clearInterval(cooldownTimer);
          }, 1000);
        } else {
          setErr("Incorrect password. Credentials remain encrypted.");
          unlockBtn.disabled = false;
          unlockBtn.textContent = "Unlock Vault";
        }
        return;
      }

      const decrypted = await decryptCredentials(ENCRYPTED_FIREBASE_CONFIG, password);
      const ctx = await initFirebase(decrypted);
      if (pwInput) pwInput.value = "";
      failedAttempts = 0;
      unlockBtn.disabled = false;
      unlockBtn.textContent = "Unlock Vault";
      showWorkspace(true);
      onUnlocked?.(ctx);
    } catch (err) {
      setErr(err?.message || String(err));
      unlockBtn.disabled = false;
      unlockBtn.textContent = "Unlock Vault";
    }
  });

  if (configured) {
    showGate();
  } else {
    showWorkspace(false);
    onManualOnly?.();
  }

  return { showGate, showWorkspace };
}
