import { $, copyText, initThemeToggle } from "./common.js";
import {
  createVaultBundle,
  formatConfigJs,
  validateFirebaseConfig,
} from "./cryptoVault.js";
import { isVaultConfigured } from "./firebase.js";

initThemeToggle();

const configured = isVaultConfigured();
$("vaultStatusBadge").textContent = configured
  ? "Encrypted vault active"
  : "No vault configured";

let generatedText = "";

function setError(msg) {
  const box = $("genError");
  if (msg) {
    box.textContent = msg;
    box.classList.remove("hidden");
  } else {
    box.textContent = "";
    box.classList.add("hidden");
  }
}

$("encryptForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  setError(null);

  const newPw = $("newPw").value;
  const confirmPw = $("confirmPw").value;
  if (newPw.length < 8) {
    return setError("Password must be at least 8 characters long.");
  }
  if (newPw !== confirmPw) {
    return setError("Passwords do not match.");
  }

  const btn = $("genBtn");
  btn.disabled = true;
  btn.textContent = "Deriving Keys & Encrypting…";

  try {
    const cfg = validateFirebaseConfig({
      apiKey: $("cfgApiKey").value,
      authDomain: $("cfgAuthDomain").value,
      projectId: $("cfgProjectId").value,
      storageBucket: $("cfgStorageBucket").value,
      messagingSenderId: $("cfgMessagingSenderId").value,
      appId: $("cfgAppId").value,
      measurementId: $("cfgMeasurementId").value,
    });
    const { passwordHash, encryptedConfig } = await createVaultBundle(cfg, newPw);
    generatedText = formatConfigJs(passwordHash, encryptedConfig);
    $("genOutput").value = generatedText;
    $("genOutputWrap").classList.remove("hidden");
    $("newPw").value = "";
    $("confirmPw").value = "";
  } catch (err) {
    setError(err?.message || String(err));
  } finally {
    btn.disabled = false;
    btn.textContent = "Encrypt & Generate config.js";
  }
});

$("copyGenBtn").addEventListener("click", async () => {
  if (!generatedText) return;
  if (await copyText(generatedText)) {
    const btn = $("copyGenBtn");
    btn.textContent = "Copied";
    setTimeout(() => {
      btn.textContent = "Copy";
    }, 1600);
  }
});

$("downloadGenBtn").addEventListener("click", () => {
  if (!generatedText) return;
  const blob = new Blob([generatedText], { type: "application/javascript" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "config.js";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 30000);
});
