import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { MAX_FILE_BYTES } from "../config";
import {
  ACK_EVERY,
  SESSION_TTL_MS,
  buildSenderLink,
  copyText,
  fmtBytes,
  iceServers,
  keepAwake,
  mbps,
  normalizeSdp,
  randomId,
  sanitizeFilename,
  isValidSdpObject,
  isValidIceCandidate,
  waitIceComplete,
} from "../lib/common";
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type FirebaseContext,
} from "../lib/firebase";
import { envInfo, ipInfo, makeLogger } from "../lib/telemetry";
import { openWriter, type FileWriter } from "../lib/writer";

interface ReceiverViewProps {
  ctx: FirebaseContext | null;
  vaultConfigured: boolean;
  firebaseError: string | null;
  sessionNonce: number;
  onNewSession: () => void;
  onRequestUnlock: () => void;
  onOpenSetup: () => void;
}

interface IncomingMeta {
  name: string;
  size: number;
  mime?: string;
}

export function ReceiverView({
  ctx,
  vaultConfigured,
  firebaseError,
  sessionNonce,
  onNewSession,
  onRequestUnlock,
  onOpenSetup,
}: ReceiverViewProps) {
  const [sid, setSid] = useState<string>(() => randomId());
  const [status, setStatus] = useState<string>("Initializing WebRTC session…");
  const [statusKind, setStatusKind] = useState<"neutral" | "active" | "success" | "error">("neutral");
  const [secondsLeft, setSecondsLeft] = useState<number>(Math.round(SESSION_TTL_MS / 1000));
  const [connected, setConnected] = useState<boolean>(false);
  const [offerSdp, setOfferSdp] = useState<string>("");
  const [answerInput, setAnswerInput] = useState<string>("");
  const [meta, setMeta] = useState<IncomingMeta | null>(null);
  const [awaitingSave, setAwaitingSave] = useState<boolean>(false);
  const [receiving, setReceiving] = useState<boolean>(false);
  const [writtenBytes, setWrittenBytes] = useState<number>(0);
  const [rateMbps, setRateMbps] = useState<number>(0);
  const [writerKind, setWriterKind] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState<boolean>(false);
  const [largeRamPrompt, setLargeRamPrompt] = useState<{
    sizeLabel: string;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const chRef = useRef<RTCDataChannel | null>(null);
  const writerRef = useRef<FileWriter | null>(null);
  const metaRef = useRef<IncomingMeta | null>(null);
  const applyAnswerRef = useRef<((ans: RTCSessionDescriptionInit) => Promise<void>) | null>(null);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const writtenRef = useRef<number>(0);
  const lastAckRef = useRef<number>(0);
  const t0Ref = useRef<number>(0);
  const startedRef = useRef<boolean>(false);
  const finishedRef = useRef<boolean>(false);
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  const senderLink = buildSenderLink(sid);
  const cmdLine = `start "" "${senderLink}"`;

  const flashCopy = useCallback(async (key: string, text: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1800);
    }
  }, []);

  useEffect(() => {
    if (!qrCanvasRef.current) return;
    QRCode.toCanvas(qrCanvasRef.current, senderLink, {
      width: 220,
      margin: 1,
      color: { dark: "#0f172a", light: "#ffffff" },
    }).catch(() => {});
  }, [senderLink]);

  useEffect(() => {
    let active = true;
    const currentSid = randomId();
    setSid(currentSid);
    setStatus("Starting WebRTC offer…");
    setStatusKind("neutral");
    setConnected(false);
    setOfferSdp("");
    setAnswerInput("");
    setMeta(null);
    setAwaitingSave(false);
    setReceiving(false);
    setWrittenBytes(0);
    setRateMbps(0);
    setWriterKind(null);
    setLargeRamPrompt(null);
    setManualOpen(!ctx);

    metaRef.current = null;
    writerRef.current = null;
    writtenRef.current = 0;
    lastAckRef.current = 0;
    t0Ref.current = 0;
    startedRef.current = false;
    finishedRef.current = false;
    chainRef.current = Promise.resolve();

    const expiresAtMs = Date.now() + SESSION_TTL_MS;
    setSecondsLeft(Math.round(SESSION_TTL_MS / 1000));

    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.round((expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(left);
    }, 1000);

    const log = makeLogger(ctx, currentSid, "rx");
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const ch = pc.createDataChannel("file", { ordered: true });
    ch.binaryType = "arraybuffer";
    pcRef.current = pc;
    chRef.current = ch;

    const sref = ctx ? doc(ctx.db, "sessions", currentSid) : null;
    const pendingCandidates: RTCIceCandidateInit[] = [];
    let unsubSession: (() => void) | null = null;
    let unsubCandidates: (() => void) | null = null;

    const flushPending = async () => {
      for (const c of pendingCandidates.splice(0)) {
        await pc.addIceCandidate(c).catch(() => {});
      }
    };

    const applyAnswer = async (answer: RTCSessionDescriptionInit) => {
      if (pc.remoteDescription) return;
      if (answer.sdp) setAnswerInput(answer.sdp);
      await pc.setRemoteDescription(answer);
      await flushPending();
    };
    applyAnswerRef.current = applyAnswer;

    const failTransfer = (msg: string) => {
      if (!active) return;
      finishedRef.current = true;
      setStatus(msg);
      setStatusKind("error");
      setReceiving(false);
      writerRef.current?.abort().catch(() => {});
      wakeRef.current?.release?.().catch(() => {});
      log({ status: "failed", error: msg, bytes: writtenRef.current });
    };

    pc.onicecandidate = (e) => {
      if (e.candidate && sref) {
        addDoc(collection(sref, "candidates"), {
          from: "rx",
          c: e.candidate.toJSON(),
          expiresAt: Timestamp.fromMillis(expiresAtMs),
        }).catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (!active) return;
      if (pc.connectionState === "connected") {
        setConnected(true);
      }
      if (pc.connectionState === "failed") {
        setStatus("Connection failed. Strict NAT? Configure a TURN relay in src/config.ts.");
        setStatusKind("error");
      } else if (!finishedRef.current) {
        setStatus("Connection: " + pc.connectionState);
        setStatusKind(pc.connectionState === "connected" ? "active" : "neutral");
      }
    };

    const env = envInfo();
    ch.onopen = async () => {
      if (!active) return;
      setConnected(true);
      setStatus("Connected. Waiting for sender to choose a file…");
      setStatusKind("active");
      log({ env, ...(await ipInfo()), status: "connected" });
    };

    ch.onclose = () => {
      if (startedRef.current && !finishedRef.current) {
        failTransfer("Sender disconnected before the file finished.");
      }
    };

    ch.onmessage = (e) => {
      if (!active) return;
      if (typeof e.data === "string") {
        let m: Record<string, unknown>;
        try {
          const parsed = JSON.parse(e.data);
          if (!parsed || typeof parsed !== "object") return;
          m = parsed as Record<string, unknown>;
        } catch {
          return;
        }

        if (m.t === "meta") {
          if (
            typeof m.size !== "number" ||
            !Number.isSafeInteger(m.size) ||
            m.size < 0 ||
            m.size > MAX_FILE_BYTES
          ) {
            ch.send(JSON.stringify({ t: "reject", reason: "invalid or oversized file" }));
            setStatus(`Rejected: file exceeds limit (${fmtBytes(MAX_FILE_BYTES)})`);
            setStatusKind("error");
            return;
          }
          const safeName = sanitizeFilename(m.name);
          const safeMime =
            typeof m.mime === "string" ? m.mime.slice(0, 128) : undefined;
          const incoming: IncomingMeta = {
            name: safeName,
            size: m.size,
            mime: safeMime,
          };
          metaRef.current = incoming;
          setMeta(incoming);
          setAwaitingSave(true);
          setStatus("Incoming file ready. Choose where to save.");
          setStatusKind("active");
          log({
            file: { name: safeName, size: m.size, mime: safeMime || null },
            status: "offered",
          });
        } else if (m.t === "done") {
          chainRef.current = chainRef.current
            .then(async () => {
              const writer = writerRef.current;
              const currentMeta = metaRef.current;
              if (!writer || !currentMeta || !active) return;
              await writer.close();
              const secs = (performance.now() - t0Ref.current) / 1000;
              const ok = writtenRef.current === currentMeta.size;
              finishedRef.current = true;
              wakeRef.current?.release?.().catch(() => {});
              setReceiving(false);
              setStatus(
                ok
                  ? `Saved (${fmtBytes(writtenRef.current)} in ${secs.toFixed(1)}s)`
                  : `Size mismatch: ${writtenRef.current} / ${currentMeta.size} bytes`
              );
              setStatusKind(ok ? "success" : "error");
              log({
                status: ok ? "complete" : "failed",
                bytes: writtenRef.current,
                seconds: secs,
                mbps: mbps(writtenRef.current, secs),
                writer: writer.kind,
              });
              ch.send(JSON.stringify({ t: "saved", ok }));
              if (sref && ctx) deleteDoc(sref).catch(() => {});
            })
            .catch((err) => failTransfer("Finish error: " + err.message));
        }
        return;
      }

      chainRef.current = chainRef.current
        .then(async () => {
          const writer = writerRef.current;
          if (!writer || !active) return;
          const buf = e.data as ArrayBuffer;
          await writer.write(buf);
          writtenRef.current += buf.byteLength;
          setWrittenBytes(writtenRef.current);
          if (writtenRef.current - lastAckRef.current >= ACK_EVERY) {
            lastAckRef.current = writtenRef.current;
            ch.send(JSON.stringify({ t: "ack", bytes: writtenRef.current }));
          }
          const secs = (performance.now() - t0Ref.current) / 1000;
          setRateMbps(mbps(writtenRef.current, secs));
        })
        .catch((err) => failTransfer("Write error: " + err.message));
    };

    (async () => {
      try {
        const offer = await pc.createOffer();
        if (!active) return;
        await pc.setLocalDescription(offer);
        if (pc.localDescription?.sdp) setOfferSdp(pc.localDescription.sdp);

        waitIceComplete(pc).then(() => {
          if (active && pc.localDescription?.sdp) {
            setOfferSdp(pc.localDescription.sdp);
          }
        });

        if (sref && ctx && pc.localDescription) {
          await setDoc(sref, {
            offer: {
              type: pc.localDescription.type,
              sdp: pc.localDescription.sdp,
            },
            uid: ctx.user.uid,
            status: "waiting",
            createdAt: serverTimestamp(),
            expiresAt: Timestamp.fromMillis(expiresAtMs),
          });
          if (!active) return;

          unsubSession = onSnapshot(sref, async (s) => {
            const d = s.data();
            if (isValidSdpObject(d?.answer, "answer") && !pc.remoteDescription) {
              await applyAnswer(d.answer);
            }
          });
          unsubCandidates = onSnapshot(collection(sref, "candidates"), (snap) => {
            snap.docChanges().forEach((x) => {
              const d = x.doc.data();
              if (x.type !== "added" || d.from !== "tx" || !isValidIceCandidate(d.c)) return;
              if (pc.remoteDescription) {
                pc.addIceCandidate(d.c).catch(() => {});
              } else {
                pendingCandidates.push(d.c);
              }
            });
          });
          setStatus("Waiting for sender — scan the QR code or share the link.");
        } else {
          setManualOpen(true);
          setStatus("Manual SDP mode active — copy the offer and paste the sender's answer.");
        }
      } catch (err) {
        if (!active) return;
        const message = err instanceof Error ? err.message : String(err);
        setStatus("Session setup error: " + message);
        setStatusKind("error");
      }
    })();

    return () => {
      active = false;
      window.clearInterval(timer);
      unsubSession?.();
      unsubCandidates?.();
      wakeRef.current?.release?.().catch(() => {});
      writerRef.current?.abort().catch(() => {});
      ch.close();
      pc.close();
    };
  }, [ctx, sessionNonce]);

  const handleSave = async () => {
    const currentMeta = metaRef.current;
    const ch = chRef.current;
    if (!currentMeta || !ch) return;

    try {
      const w = await openWriter(
        currentMeta.name,
        currentMeta.size,
        (sizeLabel) =>
          new Promise<boolean>((resolve) => {
            setLargeRamPrompt({ sizeLabel, resolve });
          })
      );
      setLargeRamPrompt(null);
      writerRef.current = w;
      setWriterKind(w.kind);
      setAwaitingSave(false);
      setReceiving(true);
      startedRef.current = true;
      t0Ref.current = performance.now();
      wakeRef.current = await keepAwake();
      makeLogger(ctx, sid, "rx")({ status: "started", writer: w.kind });
      ch.send(JSON.stringify({ t: "ready" }));
      setStatus(`Receiving via ${w.kind}…`);
      setStatusKind("active");
    } catch (e) {
      setLargeRamPrompt(null);
      const msg = e instanceof Error ? e.message : String(e);
      setStatus("Save cancelled: " + msg);
      setStatusKind("neutral");
    }
  };

  const handleApplyManualAnswer = async () => {
    if (!applyAnswerRef.current || !answerInput.trim()) return;
    try {
      await applyAnswerRef.current({
        type: "answer",
        sdp: normalizeSdp(answerInput),
      });
      setStatus("Answer applied. Establishing peer connection…");
      setStatusKind("active");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setStatus("Invalid answer SDP: " + msg);
      setStatusKind("error");
    }
  };

  const expiryText = connected
    ? "Peer connected"
    : secondsLeft > 0
      ? `Expires in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`
      : "Session expired";

  const progressPct =
    meta && meta.size > 0 ? Math.min(100, (writtenBytes / meta.size) * 100) : 0;

  return (
    <div className="space-y-6">
      {!ctx && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-start sm:items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-amber-600 dark:text-amber-400" />
            <span>
              {firebaseError
                ? firebaseError
                : vaultConfigured
                  ? "Credential vault is locked — enter the vault password to use Firestore/QR signaling, or use Manual SDP mode below."
                  : "No encrypted credential vault configured yet. Manual SDP mode works without credentials."}
            </span>
          </div>
          <button
            type="button"
            onClick={vaultConfigured ? onRequestUnlock : onOpenSetup}
            className="text-xs font-semibold underline underline-offset-4 hover:opacity-80 whitespace-nowrap shrink-0 text-left sm:text-right cursor-pointer"
          >
            {vaultConfigured ? "Unlock with password" : "Encrypt credentials"}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: QR Pairing & Session Credentials */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Pair Sender Device
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {expiryText}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center py-4 px-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
            <div className="p-3 bg-white rounded-lg border border-slate-200">
              <canvas
                ref={qrCanvasRef}
                width={220}
                height={220}
                className="block w-[200px] h-[200px]"
              />
            </div>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 text-center">
              Scan with phone camera or Google Lens to open the sender page.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => flashCopy("link", senderLink)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedField === "link" ? (
                <>
                  <Check className="w-4 h-4" />
                  Link Copied
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copy Sender Link
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/70 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reset
            </button>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
            <div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
                <span>Session ID</span>
                <button
                  type="button"
                  onClick={() => flashCopy("sid", sid)}
                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedField === "sid" ? "Copied" : "Copy"}
                </button>
              </div>
              <code className="block w-full px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-mono break-all select-all">
                {sid}
              </code>
            </div>

            <div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
                <span>Sender URL</span>
                <a
                  href={senderLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <code className="block w-full px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 font-mono break-all text-[11px]">
                {senderLink}
              </code>
            </div>

            <div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
                <span>Windows CMD</span>
                <button
                  type="button"
                  onClick={() => flashCopy("cmd", cmdLine)}
                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedField === "cmd" ? "Copied" : "Copy"}
                </button>
              </div>
              <code className="block w-full px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 font-mono break-all text-[11px]">
                {cmdLine}
              </code>
            </div>
          </div>
        </section>

        {/* Right column: Incoming Transfer & Manual SDP */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Incoming Transfer
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Max {fmtBytes(MAX_FILE_BYTES)}
                {writerKind ? ` · ${writerKind}` : ""}
              </span>
            </div>

            <div
              className={`px-4 py-3 rounded-lg border text-sm ${
                statusKind === "error"
                  ? "border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-200"
                  : statusKind === "success"
                    ? "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200"
                    : statusKind === "active"
                      ? "border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200"
                      : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-700 dark:text-slate-300"
              }`}
            >
              {status}
            </div>

            {meta ? (
              <div className="pt-2 space-y-4">
                <div className="flex items-baseline justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {meta.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {meta.mime || "application/octet-stream"}
                    </p>
                  </div>
                  <span className="text-sm font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300 shrink-0">
                    {fmtBytes(meta.size)}
                  </span>
                </div>

                {largeRamPrompt && (
                  <div className="p-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 space-y-3">
                    <p className="text-sm text-amber-900 dark:text-amber-200">
                      This browser can only buffer in memory ({largeRamPrompt.sizeLabel}). Continue anyway?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => largeRamPrompt.resolve(true)}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                      >
                        Continue
                      </button>
                      <button
                        type="button"
                        onClick={() => largeRamPrompt.resolve(false)}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {awaitingSave && (
                  <button
                    type="button"
                    onClick={handleSave}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Choose where to save
                  </button>
                )}

                {(receiving || writtenBytes > 0) && (
                  <div className="space-y-2">
                    <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-150"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <span>{rateMbps.toFixed(0)} Mbit/s</span>
                      <span>
                        {fmtBytes(writtenBytes)} / {fmtBytes(meta.size)} ({progressPct.toFixed(0)}%)
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  No file offered yet.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-500 mt-1">
                  Keep this tab in the foreground during transfer; screen wake lock activates automatically.
                </p>
              </div>
            )}
          </section>

          {/* Raw SDP / Manual Mode */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setManualOpen((o) => !o)}
              className="w-full flex items-center justify-between px-6 py-4 text-left text-sm font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
            >
              <span>Raw SDP / Manual Mode (no Firestore)</span>
              <ChevronDown
                className={`w-4 h-4 text-slate-500 transition-transform duration-150 ${
                  manualOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {manualOpen && (
              <div className="px-6 pb-6 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Receiver Offer SDP (includes ICE candidates once gathered)</span>
                    <button
                      type="button"
                      onClick={() => flashCopy("offer", offerSdp)}
                      className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {copiedField === "offer" ? "Copied" : "Copy offer"}
                    </button>
                  </div>
                  <textarea
                    readOnly
                    value={offerSdp}
                    rows={4}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-[11px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs text-slate-500 dark:text-slate-400">
                    Sender Answer SDP (paste here, then click Apply)
                  </label>
                  <textarea
                    value={answerInput}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    placeholder="Paste sender answer SDP…"
                    rows={4}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-[11px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleApplyManualAnswer}
                  disabled={!answerInput.trim()}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                >
                  Apply answer
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
