import {
  $,
  isSid,
  fmtBytes,
  copyText,
  readSidFromHash,
  initThemeToggle,
} from "./common.js";
import { startSend } from "./sender.js";
import { setupVaultGate } from "./vaultUi.js";

initThemeToggle();

let currentCtx = null;
let activeTransfer = null;

const term = $("term");
const say = (t) => {
  $("status").textContent = t;
  term.textContent += "> " + t + "\n";
  term.scrollTop = term.scrollHeight;
};

$("sid").value = readSidFromHash();
window.addEventListener("hashchange", () => {
  const next = readSidFromHash();
  if (next) $("sid").value = next;
});

const ui = {
  onStatus: say,
  onProgress: (s, t, m) => {
    $("progressWrap").classList.remove("hidden");
    const pct = t > 0 ? Math.min(100, (s / t) * 100) : 100;
    $("progressFill").style.width = `${pct}%`;
    $("speedText").textContent = `${m.toFixed(0)} Mbit/s`;
    $("bytesText").textContent = `${fmtBytes(s)} / ${fmtBytes(t)} (${pct.toFixed(0)}%)`;
  },
  onAnswer: (sdp) => {
    $("answer").value = sdp;
  },
  onComplete: () => {
    $("go").disabled = false;
    $("goManual").disabled = false;
  },
};

async function go(manual) {
  const file = $("file").files[0];
  if (!file) return say("Pick a file first.");
  const sid = $("sid").value.trim();
  if (!manual && !isSid(sid)) return say("Session ID must be 32 hex characters.");
  if (manual && !$("offer").value.trim()) return say("Paste the receiver's offer SDP first.");

  $("go").disabled = true;
  $("goManual").disabled = true;
  try {
    activeTransfer = await startSend({
      sid: manual ? null : sid,
      file,
      manualOffer: manual ? $("offer").value : null,
      ctx: currentCtx,
      ui,
    });
  } catch (e) {
    say("Error: " + e.message);
    $("go").disabled = false;
    $("goManual").disabled = false;
  }
}

$("go").onclick = () => go(false);
$("goManual").onclick = () => go(true);
$("topPrimaryBtn").onclick = () => $("file").click();
$("dropzone").onclick = () => $("file").click();
$("dropzone").onkeydown = (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    $("file").click();
  }
};

$("copyAnswer").onclick = async () => {
  if (!$("answer").value) return;
  if (await copyText($("answer").value)) {
    const orig = $("copyAnswer").textContent;
    $("copyAnswer").textContent = "Copied";
    setTimeout(() => {
      $("copyAnswer").textContent = orig;
    }, 1600);
  }
};

function updateFileDisplay(f) {
  if (!f) return;
  $("fileLabel").textContent = f.name;
  $("fileSub").textContent = `${fmtBytes(f.size)} · Click or drop to replace`;
  say(`file: ${f.name} (${fmtBytes(f.size)})`);
}

$("file").addEventListener("change", () => updateFileDisplay($("file").files[0]));

window.addEventListener("dragover", (e) => {
  e.preventDefault();
  $("dropzone").classList.add("dragging");
});
window.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) $("dropzone").classList.remove("dragging");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  $("dropzone").classList.remove("dragging");
  if (e.dataTransfer?.files?.length) {
    $("file").files = e.dataTransfer.files;
    updateFileDisplay($("file").files[0]);
  }
});

// terminal-style command bar + scriptable window.p2p API
window.p2p = {
  session: (id) => {
    $("sid").value = id;
  },
  pick: () => $("file").click(),
  send: () => $("go").click(),
  status: () => $("status").textContent,
};

$("cmd").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const [c, ...a] = e.target.value.trim().split(/\s+/);
  e.target.value = "";
  if (c === "help") say("commands: sid <id> | file | send | status | clear | help");
  else if (c === "sid" && a[0]) {
    window.p2p.session(a[0]);
    say("session set");
  } else if (c === "file") window.p2p.pick();
  else if (c === "send") window.p2p.send();
  else if (c === "clear") term.textContent = "";
  else if (c === "status") {
    say(`session ${$("sid").value || "none"}, file ${$("file").files[0]?.name || "none"}`);
  } else if (c) say("unknown command, try: help");
});

setupVaultGate({
  onUnlocked: (ctx) => {
    currentCtx = ctx;
    $("manualDetails").open = false;
    say("Firestore ready. Pick a file, confirm session ID, press Send.");
  },
  onManualOnly: () => {
    currentCtx = null;
    $("manualDetails").open = true;
    say("Manual SDP mode active — paste receiver offer SDP below.");
  },
  onLocked: () => {
    currentCtx = null;
    activeTransfer?.close?.();
    activeTransfer = null;
  },
});
