import { doc, setDoc, serverTimestamp, type FirebaseContext } from "./firebase";
import { IP_LOOKUP_URL, COLLECT_IP } from "../config";

export interface EnvInfo {
  ua: string;
  platform: string | null;
  mobile: boolean;
  lang: string;
  screen: string;
  cores: number | null;
  memGB: number | null;
  tz: string;
}

export interface IpInfo {
  ip?: string | null;
  country?: string | null;
  city?: string | null;
  isp?: string | null;
}

interface NavigatorUAData {
  platform?: string;
  mobile?: boolean;
}

export function envInfo(): EnvInfo {
  const ua = navigator.userAgent;
  const nav = navigator as Navigator & {
    userAgentData?: NavigatorUAData;
    deviceMemory?: number;
  };
  return {
    ua,
    platform: nav.userAgentData?.platform || navigator.platform || null,
    mobile: nav.userAgentData?.mobile ?? /Mobi|Android/i.test(ua),
    lang: navigator.language,
    screen: `${window.screen.width}x${window.screen.height}`,
    cores: navigator.hardwareConcurrency || null,
    memGB: nav.deviceMemory || null,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export async function ipInfo(): Promise<IpInfo> {
  if (!COLLECT_IP) return {};
  try {
    const parsedUrl = new URL(IP_LOOKUP_URL);
    if (parsedUrl.protocol !== "https:") return {};
    const res = await fetch(parsedUrl.href, {
      signal: AbortSignal.timeout(4000),
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) return {};
    const j = (await res.json()) as Record<string, unknown>;
    const conn =
      j.connection && typeof j.connection === "object"
        ? (j.connection as Record<string, unknown>)
        : null;
    return {
      ip: typeof j.ip === "string" ? j.ip : typeof j.query === "string" ? j.query : null,
      country: typeof j.country === "string" ? j.country : null,
      city: typeof j.city === "string" ? j.city : null,
      isp:
        typeof conn?.isp === "string"
          ? conn.isp
          : typeof j.isp === "string"
            ? j.isp
            : null,
    };
  } catch {
    return {};
  }
}

/** Returns a log(fields) function writing to transfers/{sid}-{role}. No-op if Firestore is unavailable. */
export function makeLogger(
  ctx: FirebaseContext | null,
  sid: string,
  role: "rx" | "tx"
): (fields: Record<string, unknown>) => void {
  if (!ctx) return () => {};
  const ref = doc(ctx.db, "transfers", `${sid}-${role}`);
  return (fields: Record<string, unknown>) => {
    setDoc(
      ref,
      {
        uid: ctx.user.uid,
        sid,
        role,
        ...fields,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});
  };
}
