import { doc, setDoc, serverTimestamp } from "./firebase.js";
import { IP_LOOKUP_URL, COLLECT_IP } from "../config.js";

export function envInfo() {
  const ua = navigator.userAgent;
  return {
    ua,
    platform: navigator.userAgentData?.platform || navigator.platform || null,
    mobile: navigator.userAgentData?.mobile ?? /Mobi|Android/i.test(ua),
    lang: navigator.language,
    screen: `${screen.width}x${screen.height}`,
    cores: navigator.hardwareConcurrency || null,
    memGB: navigator.deviceMemory || null,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone
  };
}

export async function ipInfo() {
  if (!COLLECT_IP) return {};
  try {
    const j = await (await fetch(IP_LOOKUP_URL)).json();
    return { ip: j.ip || j.query || null, country: j.country || null, city: j.city || null, isp: j.connection?.isp || j.isp || null };
  } catch { return {}; }
}

/** Returns a log(fields) function writing to transfers/{sid}-{role}. No-op if Firestore is unavailable. */
export function makeLogger(ctx, sid, role) {
  if (!ctx) return () => {};
  const ref = doc(ctx.db, "transfers", `${sid}-${role}`);
  return fields => setDoc(ref, { uid: ctx.user.uid, sid, role, ...fields, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
}
