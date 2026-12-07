import {
  $,
  iceServers,
  randomId,
  fmtBytes,
  mbps,
  keepAwake,
  waitIceComplete,
  normalizeSdp,
  copyText,
  sanitizeFilename,
  isValidSdpObject,
  isValidIceCandidate,
  buildSenderLink,
  initThemeToggle,
  ACK_EVERY,
  SESSION_TTL_MS,
} from "./common.js";
import {
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  collection,
  addDoc,
  serverTimestamp,
  Timestamp,
} from "./firebase.js";
import { envInfo, ipInfo, makeLogger } from "./telemetry.js";
import { openWriter } from "./writer.js";
import { setupVaultGate } from "./vaultUi.js";
import { MAX_FILE_BYTES } from "../config.js";
import QRCode from "./vendor/qrcode.js";

initThemeToggle();
$("limitInfo").textContent = `Max ${fmtBytes(MAX_FILE_BYTES)}`;

let currentCtx = null;
let teardownSession = null;

function setStatus(text, kind = "neutral") {
  const box = $("status");
  box.textContent = text;
  box.className = "status-box" + (kind !== "neutral" ? " " + kind : "");
}

function flashBtn(btn, label) {
  if (!btn) return;
  const orig = btn.textContent;
  btn.textContent = label;
  setTimeout(() => {
    btn.textContent = orig;
  }, 1600);
}

function promptLargeRam(sizeLabel) {
  return new Promise((resolve) => {
    const box = $("ramPrompt");
    $("ramPromptText").textContent = `This browser can only buffer in memory (${sizeLabel}). Continue anyway?`;
    box.classList.remove("hidden");

    const done = (ok) => {
      box.classList.add("hidden");
      $("ramConfirmBtn").onclick = null;
      $("ramCancelBtn").onclick = null;
      resolve(ok);
    };
    $("ramConfirmBtn").onclick = () => done(true);
    $("ramCancelBtn").onclick = () => done(false);
  });
}

async function startSession(ctx) {
  teardownSession?.();

  let active = true;
  const sid = randomId();
  const log = makeLogger(ctx, sid, "rx");
  const pc = new RTCPeerConnection({ iceServers: iceServers() });
  const ch = pc.createDataChannel("file", { ordered: true });
  ch.binaryType = "arraybuffer";

  const expires = Date.now() + SESSION_TTL_MS;
  const sref = ctx ? doc(ctx.db, "sessions", sid) : null;
  let connected = false;
  let finished = false;
  let started = false;
  let wake = null;
  let meta = null;
  let writer = null;
  let written = 0;
  let lastAck = 0;
  let t0 = 0;
  let chain = Promise.resolve();
  let unsubSession = null;
  let unsubCandidates = null;

  // Reset UI
  $("answer").value = "";
  $("offer").value = "";
  $("fileBox").classList.add("hidden");
  $("emptyOffer").classList.remove("hidden");
  $("saveBtn").classList.add("hidden");
  $("progressWrap").classList.add("hidden");
  $("ramPrompt").classList.add("hidden");
  $("progressFill").style.width = "0%";
  $("limitInfo").textContent = `Max ${fmtBytes(MAX_FILE_BYTES)}`;
  if (!ctx) $("manualDetails").open = true;

  const link = buildSenderLink(sid);
  const cmdLine = `start "" "${link}"`;
  $("lnk").href = link;
  $("lnkText").textContent = link;
  $("cmd").textContent = cmdLine;
  $("sid").textContent = sid;

  const qrCanvas = $("qr");
  const qrFallback = $("qrFallback");
  qrCanvas.classList.remove("hidden");
  qrFallback.classList.add("hidden");
  qrFallback.textContent = "";

  QRCode.toCanvas(qrCanvas, link, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#0f172a", light: "#ffffff" },
  }).catch((err) => {
    qrCanvas.classList.add("hidden");
    qrFallback.classList.remove("hidden");
    qrFallback.textContent = "QR unavailable: " + (err?.message || "render error");
  });

  $("copyLink").onclick = async () => {
    if (await copyText(link)) flashBtn($("copyLink"), "Link Copied");
  };
  $("copySid").onclick = async () => {
    if (await copyText(sid)) flashBtn($("copySid"), "Copied");
  };
  $("copyCmd").onclick = async () => {
    if (await copyText(cmdLine)) flashBtn($("copyCmd"), "Copied");
  };
  $("copyOffer").onclick = async () => {
    if (await copyText($("offer").value)) flashBtn($("copyOffer"), "Copied");
  };

  const expiryTimer = setInterval(() => {
    const left = Math.max(0, Math.round((expires - Date.now()) / 1000));
    $("expiry").textContent = finished
      ? "Transfer complete"
      : connected
        ? "Peer connected"
        : left
          ? `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
          : "Session expired";
  }, 1000);
  $("expiry").textContent = `Expires in ${Math.floor(SESSION_TTL_MS / 60000)}:00`;

  const pending = [];
  const flush = async () => {
    for (const c of pending.splice(0)) {
      await pc.addIceCandidate(c).catch(() => {});
    }
  };

  async function applyAnswer(answer) {
    if (pc.remoteDescription) return;
    $("answer").value = answer.sdp;
    await pc.setRemoteDescription(answer);
    await flush();
  }

  function fail(msg) {
    if (!active) return;
    finished = true;
    setStatus(msg, "error");
    writer?.abort?.();
    wake?.release?.().catch(() => {});
    log({ status: "failed", error: msg, bytes: written });
  }

  pc.onicecandidate = (e) => {
    if (e.candidate?.candidate && sref) {
      addDoc(collection(sref, "candidates"), {
        from: "rx",
        c: e.candidate.toJSON(),
        expiresAt: Timestamp.fromMillis(expires),
      }).catch(() => {});
    }
  };

  pc.onconnectionstatechange = () => {
    if (!active) return;
    if (pc.connectionState === "connected") connected = true;
    if (pc.connectionState === "failed") {
      setStatus("Connection failed. Strict NAT? Configure a TURN relay in config.js.", "error");
    } else if (!finished) {
      setStatus("Connection: " + pc.connectionState, pc.connectionState === "connected" ? "active" : "neutral");
    }
  };

  const env = envInfo();
  ch.onopen = async () => {
    if (!active) return;
    connected = true;
    setStatus("Connected. Waiting for file info…", "active");
    log({ env, ...(await ipInfo()), status: "connected" });
  };

  ch.onclose = () => {
    if (started && !finished) fail("Sender disconnected before the file finished.");
  };

  ch.onmessage = (e) => {
    if (!active) return;
    if (typeof e.data === "string") {
      let m;
      try {
        const parsed = JSON.parse(e.data);
        if (!parsed || typeof parsed !== "object") return;
        m = parsed;
      } catch {
        return;
      }

      if (m.t === "meta") {
        if (
          typeof m.size !== "number" ||
          !Number.isSafeInteger(m.size) ||
          m.size < 0 ||
          m.size > MAX_FILE_BYTES
        ) {
          ch.send(JSON.stringify({ t: "reject", reason: "invalid or oversized file" }));
          return setStatus(`Rejected: file exceeds limit (${fmtBytes(MAX_FILE_BYTES)})`, "error");
        }
        const safeName = sanitizeFilename(m.name);
        const safeMime = typeof m.mime === "string" ? m.mime.slice(0, 128) : "application/octet-stream";
        meta = { name: safeName, size: m.size, mime: safeMime };
        $("fileName").textContent = safeName;
        $("fileMime").textContent = safeMime;
        $("fileSize").textContent = fmtBytes(m.size);
        $("emptyOffer").classList.add("hidden");
        $("fileBox").classList.remove("hidden");
        $("saveBtn").classList.remove("hidden");
        setStatus("Incoming file ready. Click “Choose where to save”.", "active");
        log({ file: { name: safeName, size: m.size, mime: safeMime || null }, status: "offered" });
      } else if (m.t === "done") {
        chain = chain
          .then(async () => {
            if (!writer || !meta || !active) return;
            await writer.close();
            const secs = (performance.now() - t0) / 1000;
            const ok = written === meta.size;
            finished = true;
            wake?.release?.().catch(() => {});
            setStatus(
              ok
                ? `Saved (${fmtBytes(written)} in ${secs.toFixed(1)}s)`
                : `Size mismatch: ${written} / ${meta.size} bytes`,
              ok ? "success" : "error"
            );
            log({
              status: ok ? "complete" : "failed",
              bytes: written,
              seconds: secs,
              mbps: mbps(written, secs),
              writer: writer.kind,
            });
            ch.send(JSON.stringify({ t: "saved", ok }));
            if (sref && ctx) deleteDoc(sref).catch(() => {});
          })
          .catch((err) => fail("Finish error: " + err.message));
      }
      return;
    }

    chain = chain
      .then(async () => {
        if (!writer || !meta || !active) return;
        await writer.write(e.data);
        written += e.data.byteLength;
        const pct = meta.size > 0 ? Math.min(100, (written / meta.size) * 100) : 100;
        $("progressFill").style.width = `${pct}%`;
        const secs = (performance.now() - t0) / 1000;
        $("speedText").textContent = `${mbps(written, secs).toFixed(0)} Mbit/s`;
        $("bytesText").textContent = `${fmtBytes(written)} / ${fmtBytes(meta.size)} (${pct.toFixed(0)}%)`;
        if (written - lastAck >= ACK_EVERY) {
          lastAck = written;
          ch.send(JSON.stringify({ t: "ack", bytes: written }));
        }
      })
      .catch((err) => fail("Write error: " + err.message));
  };

  $("saveBtn").onclick = async () => {
    if (!meta) return;
    try {
      writer = await openWriter(meta.name, meta.size, promptLargeRam);
    } catch (e) {
      return setStatus("Save cancelled: " + e.message, "neutral");
    }
    $("saveBtn").classList.add("hidden");
    $("progressWrap").classList.remove("hidden");
    $("limitInfo").textContent = `Max ${fmtBytes(MAX_FILE_BYTES)} · ${writer.kind}`;
    started = true;
    t0 = performance.now();
    wake = await keepAwake();
    log({ status: "started", writer: writer.kind });
    ch.send(JSON.stringify({ t: "ready" }));
    setStatus(`Receiving via ${writer.kind}…`, "active");
  };

  $("applyAnswer").onclick = async () => {
    try {
      await applyAnswer({ type: "answer", sdp: normalizeSdp($("answer").value) });
      setStatus("Answer applied. Connecting…", "active");
    } catch (e) {
      setStatus("Bad answer SDP: " + e.message, "error");
    }
  };

  teardownSession = () => {
    active = false;
    clearInterval(expiryTimer);
    unsubSession?.();
    unsubCandidates?.();
    wake?.release?.().catch(() => {});
    writer?.abort?.().catch(() => {});
    if (sref && ctx && !connected && !finished) {
      deleteDoc(sref).catch(() => {});
    }
    ch.close();
    pc.close();
  };

  try {
    setStatus("Creating WebRTC offer…");
    await pc.setLocalDescription(await pc.createOffer());
    if (!active) return;
    $("offer").value = pc.localDescription.sdp;
    waitIceComplete(pc).then(() => {
      if (active && pc.localDescription?.sdp) $("offer").value = pc.localDescription.sdp;
    });

    if (sref) {
      await setDoc(sref, {
        offer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
        uid: ctx.user.uid,
        status: "waiting",
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(expires),
      });
      if (!active) return;

      unsubSession = onSnapshot(sref, async (s) => {
        const d = s.data();
        if (isValidSdpObject(d?.answer, "answer") && !pc.remoteDescription) {
          await applyAnswer(d.answer);
        }
      });
      unsubCandidates = onSnapshot(collection(sref, "candidates"), (snap) => {
        snap.docChanges().forEach((x) => {
          const d = x.doc.data();
          if (x.type !== "added" || d.from !== "tx" || !isValidIceCandidate(d.c)) return;
          pc.remoteDescription ? pc.addIceCandidate(d.c).catch(() => {}) : pending.push(d.c);
        });
      });
      setStatus("Waiting for sender… scan the QR code or share the link.");
    } else {
      setStatus("Manual SDP mode: copy the offer and paste the sender's answer below.");
    }
  } catch (e) {
    if (active) setStatus("Session error: " + e.message, "error");
  }
}

$("newSession").onclick = () => startSession(currentCtx);
$("topPrimaryBtn").onclick = () => startSession(currentCtx);

setupVaultGate({
  onUnlocked: (ctx) => {
    currentCtx = ctx;
    startSession(ctx);
  },
  onManualOnly: () => {
    currentCtx = null;
    startSession(null);
  },
  onLocked: () => {
    currentCtx = null;
    teardownSession?.();
    teardownSession = null;
  },
});
