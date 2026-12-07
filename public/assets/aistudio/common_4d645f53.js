import { STUN, TURN } from "../config.js";

export const CHUNK = 16 * 1024;            // safe size across browsers
export const HIGH = 4 * 1024 * 1024;       // pause when channel buffer exceeds this
export const WINDOW = 32 * 1024 * 1024;    // max bytes in flight not yet written to disk by receiver
export const ACK_EVERY = 4 * 1024 * 1024;
export const READ_BLOCK = 1024 * 1024;
export const SESSION_TTL_MS = 15 * 60 * 1000;

export const $ = id => document.getElementById(id);
export const iceServers = () => [{ urls: STUN }, ...(TURN ? [TURN] : [])];
export const randomId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
export const isSid = s => /^[0-9a-f]{32}$/.test(s || "");

export function fmtBytes(n) {
  const u = ["B", "KB", "MB", "GB"]; let i = 0;
  while (n >= 1024 && i < 3) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + " " + u[i];
}
export const mbps = (bytes, secs) => secs > 0 ? (bytes * 8) / 1e6 / secs : 0;

export async function keepAwake() {
  try { return await navigator.wakeLock?.request("screen"); } catch { return null; }
}
export function waitIceComplete(pc, ms = 6000) {
  return new Promise(res => {
    if (pc.iceGatheringState === "complete") return res();
    const done = () => pc.iceGatheringState === "complete" && res();
    pc.addEventListener("icegatheringstatechange", done);
    setTimeout(res, ms);
  });
}
export const normalizeSdp = s => s.trim().replace(/\r?\n/g, "\r\n") + "\r\n";
export const copyText = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
