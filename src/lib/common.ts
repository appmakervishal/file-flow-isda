import { STUN, TURN } from "../config";

export const CHUNK = 16 * 1024; // safe size across browsers
export const HIGH = 4 * 1024 * 1024; // pause when channel buffer exceeds this
export const WINDOW = 32 * 1024 * 1024; // max bytes in flight not yet written to disk by receiver
export const ACK_EVERY = 4 * 1024 * 1024;
export const READ_BLOCK = 1024 * 1024;
export const SESSION_TTL_MS = 15 * 60 * 1000;

export const iceServers = (): RTCIceServer[] => [{ urls: STUN }, ...(TURN ? [TURN] : [])];

export const randomId = (): string =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export const isSid = (s: string | null | undefined): boolean =>
  /^[0-9a-f]{32}$/.test(s || "");

export function fmtBytes(n: number): string {
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  let val = n;
  while (val >= 1024 && i < 3) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i ? 1 : 0)} ${u[i]}`;
}

export const mbps = (bytes: number, secs: number): number =>
  secs > 0 ? (bytes * 8) / 1e6 / secs : 0;

export async function keepAwake(): Promise<WakeLockSentinel | null> {
  try {
    return (await navigator.wakeLock?.request("screen")) ?? null;
  } catch {
    return null;
  }
}

export function waitIceComplete(pc: RTCPeerConnection, ms = 6000): Promise<void> {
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

export const normalizeSdp = (s: string): string =>
  s.trim().replace(/\r?\n/g, "\r\n") + "\r\n";

export const copyText = async (t: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    return false;
  }
};

export function sanitizeFilename(raw: unknown): string {
  const cleaned = String(raw ?? "download")
    .replace(/[\\/\x00-\x1f\x7f]/g, "_")
    .replace(/^\.+/, "")
    .trim();
  return (cleaned || "download").slice(0, 255);
}

export function isValidSdpObject(
  val: unknown,
  expectedType: "offer" | "answer"
): val is RTCSessionDescriptionInit {
  if (!val || typeof val !== "object") return false;
  const obj = val as Record<string, unknown>;
  return (
    obj.type === expectedType &&
    typeof obj.sdp === "string" &&
    obj.sdp.length > 0 &&
    obj.sdp.length < 25000
  );
}

export function isValidIceCandidate(val: unknown): val is RTCIceCandidateInit {
  if (!val || typeof val !== "object") return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.candidate === "string" &&
    obj.candidate.length < 2000 &&
    (obj.sdpMid === undefined || obj.sdpMid === null || typeof obj.sdpMid === "string") &&
    (obj.sdpMLineIndex === undefined ||
      obj.sdpMLineIndex === null ||
      typeof obj.sdpMLineIndex === "number")
  );
}

export function buildSenderLink(sid: string): string {
  if (!isSid(sid)) {
    throw new Error("Invalid session ID format");
  }
  const url = new URL("./send.html", window.location.href);
  url.hash = `s=${sid}`;
  return url.href;
}

export function readSidFromHash(): string {
  const raw = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  const candidate = new URLSearchParams(raw).get("s") || "";
  return isSid(candidate) ? candidate : "";
}
