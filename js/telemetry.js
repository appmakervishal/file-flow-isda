import { doc, setDoc, serverTimestamp } from "./firebase.js";
import { IP_LOOKUP_URL, COLLECT_IP } from "../config.js";

export function envInfo() {
  const ua = navigator.userAgent;
  return {
    ua,
    platform: navigator.userAgentData?.platform || navigator.platform || null,
    mobile: navigator.userAgentData?.mobile ?? /Mobi|Android/i.test(ua),
    lang: navigator.language,
    screen: `${window.screen.width}x${window.screen.height}`,
    cores: navigator.hardwareConcurrency || null,
    memGB: navigator.deviceMemory || null,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export async function ipInfo() {
  if (!COLLECT_IP) return {};
  try {
    const parsedUrl = new URL(IP_LOOKUP_URL);
    if (parsedUrl.protocol !== "https:") return {};
    const res = await fetch(parsedUrl.href, {
      signal: AbortSignal.timeout(4000),
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) return {};
    const j = await res.json();
    return {
      ip: typeof j.ip === "string" ? j.ip : typeof j.query === "string" ? j.query : null,
      country: typeof j.country === "string" ? j.country : null,
      city: typeof j.city === "string" ? j.city : null,
      isp:
        typeof j.connection?.isp === "string"
          ? j.connection.isp
          : typeof j.isp === "string"
            ? j.isp
            : null,
    };
  } catch {
    return {};
  }
}

export function makeLogger(ctx, sid, role) {
  if (!ctx) return () => {};
  const ref = doc(ctx.db, "transfers", `${sid}-${role}`);
  return (fields) =>
    setDoc(
      ref,
      { uid: ctx.user.uid, sid, role, ...fields, updatedAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {});
}
