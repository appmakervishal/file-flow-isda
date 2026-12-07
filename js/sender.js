import {
  iceServers,
  randomId,
  fmtBytes,
  mbps,
  keepAwake,
  waitIceComplete,
  normalizeSdp,
  isValidSdpObject,
  isValidIceCandidate,
  CHUNK,
  HIGH,
  WINDOW,
  READ_BLOCK,
} from "./common.js";
import {
  doc,
  getDoc,
  updateDoc,
  onSnapshot,
  collection,
  addDoc,
  Timestamp,
} from "./firebase.js";
import { envInfo, ipInfo, makeLogger } from "./telemetry.js";

export async function startSend({ sid, file, manualOffer, ctx, ui }) {
  const manual = Boolean(manualOffer);
  const logId = sid || "manual-" + randomId().slice(0, 8);
  const log = makeLogger(ctx, logId, "tx");
  const sref = !manual && ctx && sid ? doc(ctx.db, "sessions", sid) : null;
  let offer;

  if (manual && manualOffer) {
    offer = { type: "offer", sdp: normalizeSdp(manualOffer) };
  } else {
    if (!sref) throw new Error("Firestore unavailable. Use manual SDP mode.");
    const snap = await getDoc(sref);
    if (!snap.exists()) throw new Error("Session not found or expired");
    const data = snap.data();
    if (data.expiresAt?.toMillis && data.expiresAt.toMillis() < Date.now()) {
      throw new Error("Session expired. Ask the receiver to click Reset.");
    }
    if (data.answer) {
      throw new Error("Session already answered. Ask the receiver for a new session.");
    }
    const rawOffer = data.offer;
    if (!isValidSdpObject(rawOffer, "offer")) {
      throw new Error("Invalid session offer received from signaling.");
    }
    offer = rawOffer;
  }

  const pc = new RTCPeerConnection({ iceServers: iceServers() });
  const dcPromise = new Promise((res) => {
    pc.ondatachannel = (e) => res(e.channel);
  });

  let finished = false;
  let sent = 0;
  let acked = 0;
  let t0 = 0;
  let wake = null;
  let wl = null;
  let unsubCandidates = null;
  const pending = [];

  const cleanup = () => {
    unsubCandidates?.();
    wl?.release?.().catch(() => {});
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") {
      ui.onStatus("Connection failed. Strict NAT? Configure a TURN relay in config.js.");
    } else if (!finished) {
      ui.onStatus("Connection: " + pc.connectionState);
    }
  };

  if (sref) {
    pc.onicecandidate = (e) => {
      if (e.candidate?.candidate) {
        addDoc(collection(sref, "candidates"), {
          from: "tx",
          c: e.candidate.toJSON(),
          expiresAt: Timestamp.fromMillis(Date.now() + 15 * 60 * 1000),
        }).catch(() => {});
      }
    };
    unsubCandidates = onSnapshot(collection(sref, "candidates"), (s) => {
      s.docChanges().forEach((x) => {
        const d = x.doc.data();
        if (x.type !== "added" || d.from !== "rx" || !isValidIceCandidate(d.c)) return;
        if (pc.remoteDescription) {
          pc.addIceCandidate(d.c).catch(() => {});
        } else {
          pending.push(d.c);
        }
      });
    });
  }

  try {
    await pc.setRemoteDescription(offer);
    for (const c of pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    await pc.setLocalDescription(await pc.createAnswer());

    if (manual) {
      await waitIceComplete(pc);
      ui.onAnswer?.(pc.localDescription.sdp);
      ui.onStatus("Answer ready. Paste it into the receiver and click Apply.");
    } else {
      await updateDoc(sref, {
        answer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
        status: "answered",
      });
      ui.onAnswer?.(pc.localDescription.sdp);
      ui.onStatus("Answer sent. Connecting…");
    }
  } catch (err) {
    cleanup();
    pc.close();
    throw err;
  }

  log({
    env: envInfo(),
    file: { name: file.name, size: file.size, mime: file.type || "application/octet-stream" },
    status: "connecting",
  });
  ipInfo().then((i) => log(i));

  const dc = await dcPromise;
  dc.binaryType = "arraybuffer";
  dc.bufferedAmountLowThreshold = HIGH / 2;

  const nap = () =>
    new Promise((r) => {
      wake = r;
      setTimeout(r, 20);
    });

  dc.onbufferedamountlow = () => wake?.();
  dc.onclose = () => {
    if (!finished) {
      finished = true;
      ui.onStatus("Receiver disconnected.");
      log({ status: "failed", bytes: sent });
      cleanup();
      ui.onComplete?.();
    }
  };

  if (dc.readyState !== "open") {
    await new Promise((r) => dc.addEventListener("open", r, { once: true }));
  }

  dc.onmessage = async (e) => {
    if (typeof e.data !== "string") return;
    let j;
    try {
      const parsed = JSON.parse(e.data);
      if (!parsed || typeof parsed !== "object") return;
      j = parsed;
    } catch {
      return;
    }

    if (j.t === "ack") {
      if (typeof j.bytes === "number" && Number.isFinite(j.bytes) && j.bytes >= 0) {
        acked = j.bytes;
        wake?.();
      }
    } else if (j.t === "ready") {
      await stream();
    } else if (j.t === "reject") {
      finished = true;
      const reason = typeof j.reason === "string" ? j.reason.slice(0, 120) : "rejected";
      ui.onStatus("Receiver rejected the file: " + reason);
      cleanup();
      ui.onComplete?.();
    } else if (j.t === "saved") {
      finished = true;
      cleanup();
      const secs = (performance.now() - t0) / 1000;
      ui.onStatus(
        j.ok
          ? `Done: ${fmtBytes(sent)} in ${secs.toFixed(1)}s (${mbps(sent, secs).toFixed(0)} Mbit/s)`
          : "Receiver reported a size mismatch"
      );
      log({
        status: j.ok ? "complete" : "failed",
        bytes: sent,
        seconds: secs,
        mbps: mbps(sent, secs),
      });
      ui.onComplete?.();
      setTimeout(() => {
        dc.close();
        pc.close();
      }, 500);
    }
  };

  dc.send(
    JSON.stringify({
      t: "meta",
      v: 1,
      name: file.name,
      size: file.size,
      mime: file.type || "application/octet-stream",
    })
  );
  ui.onStatus("Waiting for the receiver to choose a save location…");

  async function stream() {
    t0 = performance.now();
    wl = await keepAwake();
    log({ status: "started" });
    ui.onStatus("Sending…");
    for (let off = 0; off < file.size && !finished; off += READ_BLOCK) {
      const block = await file.slice(off, off + READ_BLOCK).arrayBuffer();
      for (let i = 0; i < block.byteLength; i += CHUNK) {
        while ((dc.bufferedAmount > HIGH || sent - acked > WINDOW) && !finished) {
          await nap();
        }
        if (dc.readyState !== "open") return;
        const part = block.slice(i, i + CHUNK);
        dc.send(part);
        sent += part.byteLength;
      }
      ui.onProgress?.(sent, file.size, mbps(sent, (performance.now() - t0) / 1000));
    }
    if (dc.readyState === "open") {
      dc.send(JSON.stringify({ t: "done" }));
    }
  }

  return {
    close: () => {
      finished = true;
      cleanup();
      dc.close();
      pc.close();
    },
  };
}
