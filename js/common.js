import { STUN, TURN } from "../config.js";

export const CHUNK = 16 * 1024;
export const HIGH = 4 * 1024 * 1024;
export const WINDOW = 32 * 1024 * 1024;
export const ACK_EVERY = 4 * 1024 * 1024;
export const READ_BLOCK = 1024 * 1024;
export const SESSION_TTL_MS = 15 * 60 * 1000;

export const $ = (id) => document.getElementById(id);

export const iceServers = () => [{ urls: STUN }, ...(TURN ? [TURN] : [])];

export const randomId = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export const isSid = (s) => /^[0-9a-f]{32}$/.test(s || "");

export function fmtBytes(n) {
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  let val = n;
  while (val >= 1024 && i < 3) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i ? 1 : 0)} ${u[i]}`;
}

export const mbps = (bytes, secs) => (secs > 0 ? (bytes * 8) / 1e6 / secs : 0);

export async function keepAwake() {
  try {
    return (await navigator.wakeLock?.request("screen")) ?? null;
  } catch {
    return null;
  }
}

export function waitIceComplete(pc, ms = 6000) {
  return new Promise((res) => {
    if (pc.iceGatheringState === "complete") return res();
    const done = () => {
      if (pc.iceGatheringState === "complete") {
        pc.removeEventListener("icegatheringstatechange", done);
        res();
      }
    };
    pc.addEventListener("icegatheringstatechange", done);
    setTimeout(() => {
      pc.removeEventListener("icegatheringstatechange", done);
      res();
    }, ms);
  });
}

export const normalizeSdp = (s) => s.trim().replace(/\r?\n/g, "\r\n") + "\r\n";

export async function copyText(t) {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    return false;
  }
}

export function sanitizeFilename(raw) {
  const cleaned = String(raw ?? "download")
    .replace(/[\\/\x00-\x1f\x7f]/g, "_")
    .replace(/^\.+/, "")
    .trim();
  return (cleaned || "download").slice(0, 255);
}

export function isValidSdpObject(val, expectedType) {
  if (!val || typeof val !== "object") return false;
  return (
    val.type === expectedType &&
    typeof val.sdp === "string" &&
    val.sdp.length > 0 &&
    val.sdp.length < 25000
  );
}

export function isValidIceCandidate(val) {
  if (!val || typeof val !== "object") return false;
  return (
    typeof val.candidate === "string" &&
    val.candidate.length < 2000 &&
    (val.sdpMid === undefined || val.sdpMid === null || typeof val.sdpMid === "string") &&
    (val.sdpMLineIndex === undefined ||
      val.sdpMLineIndex === null ||
      typeof val.sdpMLineIndex === "number")
  );
}

export function buildSenderLink(sid) {
  if (!isSid(sid)) throw new Error("Invalid session ID format");
  const url = new URL("./send.html", window.location.href);
  url.hash = `s=${sid}`;
  return url.href;
}

export function readSidFromHash() {
  const raw = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  const candidate = new URLSearchParams(raw).get("s") || "";
  return isSid(candidate) ? candidate : "";
}

export function initThemeToggle() {
  const btn = $("themeToggle");
  let dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const sync = () => {
    document.documentElement.classList.toggle("dark", dark);
    if (btn) btn.textContent = dark ? "Light theme" : "Dark theme";
  };
  sync();
  btn?.addEventListener("click", () => {
    dark = !dark;
    sync();
  });
}
