import { $, iceServers, randomId, fmtBytes, mbps, keepAwake, waitIceComplete, normalizeSdp, copyText,
         ACK_EVERY, SESSION_TTL_MS } from "./common.js";
import { init, doc, setDoc, deleteDoc, onSnapshot, collection, addDoc, serverTimestamp, Timestamp } from "./firebase.js";
import { envInfo, ipInfo, makeLogger } from "./telemetry.js";
import { openWriter } from "./writer.js";
import { MAX_FILE_BYTES } from "../config.js";

const setStatus = t => { $("status").textContent = t; };

let ctx = null;
try { ctx = await init(); } catch (e) { setStatus("Firestore unavailable (" + e.message + "). Manual SDP mode only."); }

const sid = randomId();
const log = makeLogger(ctx, sid, "rx");
const pc = new RTCPeerConnection({ iceServers: iceServers() });
const ch = pc.createDataChannel("file", { ordered: true });
ch.binaryType = "arraybuffer";
const expires = Date.now() + SESSION_TTL_MS;
const sref = ctx ? doc(ctx.db, "sessions", sid) : null;
let connected = false, finished = false, wake = null;

// ---------- signaling ----------
pc.onicecandidate = e => {
  if (e.candidate && sref) addDoc(collection(sref, "candidates"), {
    from: "rx", c: e.candidate.toJSON(), expiresAt: Timestamp.fromMillis(expires)
  }).catch(() => {});
};
pc.onconnectionstatechange = () => {
  if (pc.connectionState === "connected") { connected = true; }
  if (pc.connectionState === "failed") setStatus("Connection failed. Strict NAT? Configure a TURN relay in docs/config.js.");
  else if (!finished) setStatus("Connection: " + pc.connectionState);
};

await pc.setLocalDescription(await pc.createOffer());
$("offer").value = pc.localDescription.sdp;
waitIceComplete(pc).then(() => { $("offer").value = pc.localDescription.sdp; }); // full SDP with candidates for manual mode

const base = location.href.split("#")[0].replace(/[^/]*$/, "");
const link = `${base}send.html#s=${sid}`;
$("lnk").href = link; $("lnk").textContent = link;
$("cmd").textContent = `start "" "${link}"`;
$("sid").textContent = sid;
QRCode.toCanvas($("qr"), link, { width: 240, margin: 1 });

if (sref) {
  await setDoc(sref, {
    offer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
    uid: ctx.user.uid, status: "waiting",
    createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(expires)
  });
  const pending = [];
  onSnapshot(sref, async s => {
    const d = s.data();
    if (d?.answer && !pc.remoteDescription) await applyAnswer(d.answer);
  });
  onSnapshot(collection(sref, "candidates"), snap => snap.docChanges().forEach(x => {
    const d = x.doc.data();
    if (x.type !== "added" || d.from !== "tx") return;
    pc.remoteDescription ? pc.addIceCandidate(d.c).catch(() => {}) : pending.push(d.c);
  }));
  var flush = async () => { for (const c of pending.splice(0)) await pc.addIceCandidate(c).catch(() => {}); };
}
async function applyAnswer(answer) {
  if (pc.remoteDescription) return;
  $("answer").value = answer.sdp;
  await pc.setRemoteDescription(answer);
  await flush?.();
}
setStatus(sref ? "Waiting for sender… scan the QR or use the link." : "Manual mode: send the offer, paste the answer below.");

// manual SDP path
$("applyAnswer").onclick = async () => {
  try { await applyAnswer({ type: "answer", sdp: normalizeSdp($("answer").value) }); setStatus("Answer applied."); }
  catch (e) { setStatus("Bad answer SDP: " + e.message); }
};
$("copyLink").onclick = async () => setStatus((await copyText(link)) ? "Link copied" : "Copy failed");
$("copyCmd").onclick = async () => setStatus((await copyText($("cmd").textContent)) ? "Command copied" : "Copy failed");
$("newSession").onclick = () => location.reload();

setInterval(() => {
  const left = Math.max(0, Math.round((expires - Date.now()) / 1000));
  $("expiry").textContent = connected ? "" : left ? `Session expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Session expired. Click New session.";
}, 1000);

// ---------- telemetry ----------
const env = envInfo();
ch.onopen = async () => {
  setStatus("Connected. Waiting for file info…");
  log({ env, ...(await ipInfo()), status: "connected" });
};

// ---------- transfer protocol: meta -> user picks save -> ready -> chunks (+acks) -> done -> saved ----------
let meta, writer, written = 0, lastAck = 0, t0 = 0, chain = Promise.resolve(), started = false, wl = null;

ch.onmessage = e => {
  if (typeof e.data === "string") return onControl(JSON.parse(e.data));
  chain = chain.then(async () => {
    if (!writer) return;
    await writer.write(e.data);
    written += e.data.byteLength;
    $("bar").value = written;
    if (written - lastAck >= ACK_EVERY) { lastAck = written; ch.send(JSON.stringify({ t: "ack", bytes: written })); }
    const secs = (performance.now() - t0) / 1000;
    $("speed").textContent = `${mbps(written, secs).toFixed(0)} Mbit/s · ${fmtBytes(written)} / ${fmtBytes(meta.size)}`;
  }).catch(err => fail("Write error: " + err.message));
};

function onControl(m) {
  if (m.t === "meta") {
    if (!(m.size >= 0) || m.size > MAX_FILE_BYTES) {
      ch.send(JSON.stringify({ t: "reject", reason: "too large" }));
      return setStatus(`Rejected: file larger than limit (${fmtBytes(MAX_FILE_BYTES)})`);
    }
    meta = m;
    $("fileinfo").textContent = `${m.name} · ${fmtBytes(m.size)}`;
    setStatus("Incoming file. Click “Choose where to save”.");
    log({ file: { name: m.name, size: m.size, mime: m.mime || null }, status: "offered" });
    $("saveBtn").hidden = false;
  } else if (m.t === "done") {
    chain = chain.then(async () => {
      if (!writer) return;
      await writer.close();
      const secs = (performance.now() - t0) / 1000, ok = written === meta.size;
      finished = true; wl?.release?.();
      setStatus(ok ? "Saved ✔" : `Size mismatch: ${written}/${meta.size}`);
      log({ status: ok ? "complete" : "failed", bytes: written, seconds: secs, mbps: mbps(written, secs), writer: writer.kind });
      ch.send(JSON.stringify({ t: "saved", ok }));
      if (sref && ctx) deleteDoc(sref).catch(() => {});
    }).catch(err => fail("Finish error: " + err.message));
  }
}

function fail(msg) {
  finished = true; setStatus(msg);
  writer?.abort?.(); wl?.release?.();
  log({ status: "failed", error: msg, bytes: written });
}
ch.onclose = () => { if (started && !finished) fail("Sender disconnected before the file finished."); };

$("saveBtn").onclick = async () => {
  try { writer = await openWriter(meta.name, meta.size); }
  catch (e) { return setStatus("Save cancelled: " + e.message); }
  $("saveBtn").hidden = true;
  $("bar").hidden = false; $("bar").max = meta.size;
  started = true; t0 = performance.now();
  wl = await keepAwake();
  log({ status: "started", writer: writer.kind });
  ch.send(JSON.stringify({ t: "ready" }));
  setStatus(`Receiving via ${writer.kind}…`);
};
