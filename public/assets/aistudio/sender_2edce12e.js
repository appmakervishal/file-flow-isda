import { iceServers, randomId, fmtBytes, mbps, keepAwake, waitIceComplete, normalizeSdp,
         CHUNK, HIGH, WINDOW, READ_BLOCK } from "./common.js";
import { doc, getDoc, updateDoc, onSnapshot, collection, addDoc, Timestamp } from "./firebase.js";
import { envInfo, ipInfo, makeLogger } from "./telemetry.js";

/**
 * startSend({ sid, file, manualOffer, ctx, ui })
 *  - Firestore mode: pass sid (+ ctx from init())
 *  - Manual mode:   pass manualOffer (SDP text); ui.onAnswer(sdp) receives the answer to paste back
 * ui: { onStatus(text), onProgress(sent,total,mbps), onAnswer(sdp) }
 */
export async function startSend({ sid, file, manualOffer, ctx, ui }) {
  const manual = !!manualOffer;
  const logId = sid || "manual-" + randomId().slice(0, 8);
  const log = makeLogger(ctx, logId, "tx");
  const sref = !manual && ctx ? doc(ctx.db, "sessions", sid) : null;
  let offer;

  if (manual) offer = { type: "offer", sdp: normalizeSdp(manualOffer) };
  else {
    if (!sref) throw new Error("Firestore unavailable. Use manual SDP mode.");
    const snap = await getDoc(sref);
    if (!snap.exists()) throw new Error("Session not found or expired");
    offer = snap.data().offer;
  }

  const pc = new RTCPeerConnection({ iceServers: iceServers() });
  const dcPromise = new Promise(res => { pc.ondatachannel = e => res(e.channel); }); // registered before signaling
  let finished = false, sent = 0, acked = 0, t0 = 0, wake = null, wl = null;
  const pending = [];

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") ui.onStatus("Connection failed. Strict NAT? Configure a TURN relay in docs/config.js.");
    else if (!finished) ui.onStatus("Connection: " + pc.connectionState);
  };

  if (sref) {
    pc.onicecandidate = e => e.candidate && addDoc(collection(sref, "candidates"), {
      from: "tx", c: e.candidate.toJSON(), expiresAt: Timestamp.fromMillis(Date.now() + 15 * 60 * 1000)
    }).catch(() => {});
    onSnapshot(collection(sref, "candidates"), s => s.docChanges().forEach(x => {
      const d = x.doc.data();
      if (x.type !== "added" || d.from !== "rx") return;
      pc.remoteDescription ? pc.addIceCandidate(d.c).catch(() => {}) : pending.push(d.c);
    }));
  }

  await pc.setRemoteDescription(offer);
  for (const c of pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
  await pc.setLocalDescription(await pc.createAnswer());

  if (manual) {
    await waitIceComplete(pc);
    ui.onAnswer?.(pc.localDescription.sdp);
    ui.onStatus("Answer ready. Paste it into the receiver and click Apply.");
  } else {
    await updateDoc(sref, { answer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp }, status: "answered" });
    ui.onAnswer?.(pc.localDescription.sdp);
    ui.onStatus("Answer sent. Connecting…");
  }

  log({ env: envInfo(), file: { name: file.name, size: file.size, mime: file.type || "application/octet-stream" }, status: "connecting" });
  ipInfo().then(i => log(i));

  const dc = await dcPromise;
  dc.binaryType = "arraybuffer";
  dc.bufferedAmountLowThreshold = HIGH / 2;
  const nap = () => new Promise(r => { wake = r; setTimeout(r, 20); });
  dc.onbufferedamountlow = () => wake?.();
  dc.onclose = () => { if (!finished) { finished = true; ui.onStatus("Receiver disconnected."); log({ status: "failed", bytes: sent }); wl?.release?.(); } };
  if (dc.readyState !== "open") await new Promise(r => dc.addEventListener("open", r, { once: true }));

  dc.onmessage = async e => {
    const j = JSON.parse(e.data);
    if (j.t === "ack") { acked = j.bytes; wake?.(); }
    else if (j.t === "ready") await stream();
    else if (j.t === "reject") { finished = true; ui.onStatus("Receiver rejected the file: " + j.reason); }
    else if (j.t === "saved") {
      finished = true; wl?.release?.();
      const secs = (performance.now() - t0) / 1000;
      ui.onStatus(j.ok ? `Done: ${fmtBytes(sent)} in ${secs.toFixed(1)}s (${mbps(sent, secs).toFixed(0)} Mbit/s)` : "Receiver reported a size mismatch");
      log({ status: j.ok ? "complete" : "failed", bytes: sent, seconds: secs, mbps: mbps(sent, secs) });
      setTimeout(() => { dc.close(); pc.close(); }, 500);
    }
  };

  dc.send(JSON.stringify({ t: "meta", v: 1, name: file.name, size: file.size, mime: file.type || "application/octet-stream" }));
  ui.onStatus("Waiting for the receiver to choose a save location…");

  async function stream() {
    t0 = performance.now();
    wl = await keepAwake();
    log({ status: "started" });
    ui.onStatus("Sending…");
    for (let off = 0; off < file.size && !finished; off += READ_BLOCK) {
      const block = await file.slice(off, off + READ_BLOCK).arrayBuffer();
      for (let i = 0; i < block.byteLength; i += CHUNK) {
        while ((dc.bufferedAmount > HIGH || sent - acked > WINDOW) && !finished) await nap();
        if (dc.readyState !== "open") return;
        const part = block.slice(i, i + CHUNK);
        dc.send(part);
        sent += part.byteLength;
      }
      ui.onProgress?.(sent, file.size, mbps(sent, (performance.now() - t0) / 1000));
    }
    if (dc.readyState === "open") dc.send(JSON.stringify({ t: "done" }));
  }

  return { close: () => { finished = true; dc.close(); pc.close(); } };
}
