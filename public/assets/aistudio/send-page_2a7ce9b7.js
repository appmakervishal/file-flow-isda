import { $, isSid, fmtBytes } from "./common.js";
import { init } from "./firebase.js";
import { startSend } from "./sender.js";

const term = $("term");
const say = t => { $("status").textContent = t; term.textContent += "> " + t + "\n"; term.scrollTop = term.scrollHeight; };

let ctx = null;
try { ctx = await init(); say("Ready. Pick a file, enter/confirm session, press Send."); }
catch (e) { say("Firestore unavailable: " + e.message + " — use manual SDP mode."); }

$("sid").value = new URLSearchParams(location.hash.slice(1)).get("s") || "";
addEventListener("hashchange", () => { $("sid").value = new URLSearchParams(location.hash.slice(1)).get("s") || $("sid").value; });

const ui = {
  onStatus: say,
  onProgress: (s, t, m) => { $("bar").hidden = false; $("bar").max = t; $("bar").value = s; $("speed").textContent = `${m.toFixed(0)} Mbit/s · ${fmtBytes(s)} / ${fmtBytes(t)}`; },
  onAnswer: sdp => { $("answer").value = sdp; }
};

async function go(manual) {
  const file = $("file").files[0];
  if (!file) return say("Pick a file first.");
  const sid = $("sid").value.trim();
  if (!manual && !isSid(sid)) return say("Session ID must be 32 hex characters.");
  if (manual && !$("offer").value.trim()) return say("Paste the receiver's offer SDP first.");
  $("go").disabled = $("goManual").disabled = true;
  try { await startSend({ sid: manual ? null : sid, file, manualOffer: manual ? $("offer").value : null, ctx, ui }); }
  catch (e) { say("Error: " + e.message); $("go").disabled = $("goManual").disabled = false; }
}
$("go").onclick = () => go(false);
$("goManual").onclick = () => go(true);

// terminal-style command bar, also scriptable via window.p2p
window.p2p = {
  session: id => { $("sid").value = id; },
  pick: () => $("file").click(),
  send: () => $("go").click(),
  status: () => $("status").textContent
};
$("cmd").addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  const [c, ...a] = e.target.value.trim().split(/\s+/); e.target.value = "";
  if (c === "help") say("commands: sid <id> | file | send | status | clear | help");
  else if (c === "sid" && a[0]) { p2p.session(a[0]); say("session set"); }
  else if (c === "file") p2p.pick();
  else if (c === "send") p2p.send();
  else if (c === "clear") term.textContent = "";
  else if (c === "status") say(`session ${$("sid").value || "none"}, file ${$("file").files[0]?.name || "none"}`);
  else if (c) say("unknown command, try: help");
});
$("file").addEventListener("change", () => { const f = $("file").files[0]; if (f) say(`file: ${f.name} (${fmtBytes(f.size)})`); });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); if (e.dataTransfer.files.length) { $("file").files = e.dataTransfer.files; $("file").dispatchEvent(new Event("change")); } });
