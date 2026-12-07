import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  FileUp,
  Send,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { fmtBytes, isSid, copyText, readSidFromHash } from "../lib/common";
import { type FirebaseContext } from "../lib/firebase";
import { startSend } from "../lib/sender";

interface SendViewProps {
  ctx: FirebaseContext | null;
  vaultConfigured: boolean;
  firebaseError: string | null;
  pickRequestNonce: number;
  onRequestUnlock: () => void;
  onOpenSetup: () => void;
}

declare global {
  interface Window {
    p2p?: {
      session: (id: string) => void;
      pick: () => void;
      send: () => void;
      status: () => string;
    };
  }
}

export function SendView({
  ctx,
  vaultConfigured,
  firebaseError,
  pickRequestNonce,
  onRequestUnlock,
  onOpenSetup,
}: SendViewProps) {
  const [sid, setSid] = useState<string>(() => readSidFromHash());
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<string>("Ready.");
  const [logs, setLogs] = useState<string[]>(["> Sender console initialized."]);
  const [cmdInput, setCmdInput] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);
  const [sentBytes, setSentBytes] = useState<number>(0);
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [rateMbps, setRateMbps] = useState<number>(0);
  const [manualOpen, setManualOpen] = useState<boolean>(!ctx);
  const [offerInput, setOfferInput] = useState<string>("");
  const [answerSdp, setAnswerSdp] = useState<string>("");
  const [dragging, setDragging] = useState<boolean>(false);
  const [copiedAnswer, setCopiedAnswer] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const termRef = useRef<HTMLPreElement | null>(null);
  const activeTransferRef = useRef<{ close: () => void } | null>(null);
  const sidRef = useRef<string>(sid);
  const fileRef = useRef<File | null>(file);
  const statusRef = useRef<string>(status);

  sidRef.current = sid;
  fileRef.current = file;
  statusRef.current = status;

  const say = useCallback((text: string) => {
    setStatus(text);
    setLogs((prev) => [...prev.slice(-120), `> ${text}`]);
  }, []);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.scrollTop = termRef.current.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    if (ctx) {
      setManualOpen(false);
      say("Firestore ready. Pick a file, confirm session ID, press Send.");
    } else {
      setManualOpen(true);
      say(
        firebaseError
          ? `Firestore error (${firebaseError}) — use manual SDP mode.`
          : vaultConfigured
            ? "Credential vault locked — unlock with password for Firestore, or use manual SDP mode."
            : "No credential vault configured — use manual SDP mode."
      );
    }
  }, [ctx, vaultConfigured, firebaseError, say]);

  useEffect(() => {
    if (pickRequestNonce > 0) {
      fileInputRef.current?.click();
    }
  }, [pickRequestNonce]);

  useEffect(() => {
    const onHash = () => {
      const next = readSidFromHash();
      if (next) setSid(next);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    return () => {
      activeTransferRef.current?.close();
    };
  }, []);

  const handleSelectFile = useCallback(
    (chosen: File | null) => {
      if (!chosen) return;
      setFile(chosen);
      setSentBytes(0);
      setTotalBytes(chosen.size);
      setRateMbps(0);
      say(`file: ${chosen.name} (${fmtBytes(chosen.size)})`);
    },
    [say]
  );

  const runSend = useCallback(
    async (manual: boolean) => {
      const currentFile = fileRef.current;
      const currentSid = sidRef.current.trim();
      if (!currentFile) return say("Pick a file first.");
      if (!manual && !isSid(currentSid)) {
        return say("Session ID must be 32 hex characters.");
      }
      if (manual && !offerInput.trim()) {
        return say("Paste the receiver's offer SDP first.");
      }

      setSending(true);
      setSentBytes(0);
      setTotalBytes(currentFile.size);
      setRateMbps(0);

      try {
        activeTransferRef.current = await startSend({
          sid: manual ? null : currentSid,
          file: currentFile,
          manualOffer: manual ? offerInput : null,
          ctx,
          ui: {
            onStatus: say,
            onProgress: (s, t, m) => {
              setSentBytes(s);
              setTotalBytes(t);
              setRateMbps(m);
            },
            onAnswer: (sdp) => setAnswerSdp(sdp),
            onComplete: () => setSending(false),
          },
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        say("Error: " + msg);
        setSending(false);
      }
    },
    [ctx, offerInput, say]
  );

  // Preserve window.p2p console API compatibility
  useEffect(() => {
    window.p2p = {
      session: (id: string) => setSid(id),
      pick: () => fileInputRef.current?.click(),
      send: () => {
        void runSend(false);
      },
      status: () => statusRef.current,
    };
    return () => {
      delete window.p2p;
    };
  }, [runSend]);

  // Global drag & drop support
  useEffect(() => {
    const onDragOver = (e: globalThis.DragEvent) => {
      e.preventDefault();
      setDragging(true);
    };
    const onDragLeave = (e: globalThis.DragEvent) => {
      if (e.relatedTarget === null) setDragging(false);
    };
    const onDrop = (e: globalThis.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const dropped = e.dataTransfer?.files?.[0];
      if (dropped) handleSelectFile(dropped);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleSelectFile]);

  const handleCommandSubmit = (raw: string) => {
    const [c, ...args] = raw.trim().split(/\s+/);
    if (!c) return;
    if (c === "help") {
      say("commands: sid <id> | file | send | status | clear | help");
    } else if (c === "sid" && args[0]) {
      setSid(args[0]);
      say("session set");
    } else if (c === "file") {
      fileInputRef.current?.click();
    } else if (c === "send") {
      void runSend(false);
    } else if (c === "clear") {
      setLogs([]);
    } else if (c === "status") {
      say(
        `session ${sidRef.current || "none"}, file ${fileRef.current?.name || "none"}`
      );
    } else {
      say("unknown command, try: help");
    }
  };

  const handleDropZone = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) handleSelectFile(dropped);
  };

  const progressPct =
    totalBytes > 0 ? Math.min(100, (sentBytes / totalBytes) * 100) : 0;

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
                  ? "Credential vault is locked — enter the vault password to unlock Firestore signaling, or transfer using Manual SDP mode below."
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
        {/* Left column: Session & File Transfer */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Send File
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Direct WebRTC
            </span>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="sid-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Session ID (32 hex characters)
            </label>
            <input
              id="sid-input"
              type="text"
              value={sid}
              onChange={(e) => setSid(e.target.value)}
              placeholder="Paste 32-character hex session ID"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDropZone}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`rounded-lg border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
              dragging
                ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30"
                : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-slate-50/60 dark:bg-slate-950/40"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
            />
            <FileUp className="w-6 h-6 mx-auto text-slate-400 dark:text-slate-500 mb-2" />
            {file ? (
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-all">
                  {file.name}
                </p>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {fmtBytes(file.size)} · Click or drop to replace
                </p>
              </div>
            ) : (
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Choose a file or drop it anywhere
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-500">
                  Streamed directly peer-to-peer up to 2 GB
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={sending}
            onClick={() => runSend(false)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {sending ? "Transferring…" : "Send File"}
          </button>

          <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs text-slate-700 dark:text-slate-300">
            {status}
          </div>

          {(sending || sentBytes > 0) && totalBytes > 0 && (
            <div className="space-y-2 pt-1">
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                <span>{rateMbps.toFixed(0)} Mbit/s</span>
                <span>
                  {fmtBytes(sentBytes)} / {fmtBytes(totalBytes)} ({progressPct.toFixed(0)}%)
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Right column: Command Console & Manual SDP */}
        <div className="lg:col-span-6 space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Command Bar
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                window.p2p
              </span>
            </div>

            <pre
              ref={termRef}
              className="h-44 overflow-auto rounded-lg bg-slate-950 text-emerald-400 p-3.5 text-xs font-mono leading-relaxed whitespace-pre-wrap border border-slate-800"
            >
              {logs.join("\n")}
            </pre>

            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleCommandSubmit(cmdInput);
                  setCmdInput("");
                }
              }}
              autoComplete="off"
              placeholder="Type command: sid <id>, file, send, status, clear, help"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </section>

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
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Paste the receiver's offer SDP, press Generate answer &amp; send, then copy your answer back to the receiver.
                </p>

                <textarea
                  value={offerInput}
                  onChange={(e) => setOfferInput(e.target.value)}
                  placeholder="Paste receiver offer SDP…"
                  rows={4}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-[11px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => runSend(true)}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                >
                  Generate answer &amp; send
                </button>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Your Answer SDP</span>
                    {answerSdp && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyText(answerSdp)) {
                            setCopiedAnswer(true);
                            setTimeout(() => setCopiedAnswer(false), 1800);
                          }
                        }}
                        className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {copiedAnswer ? (
                          <>
                            <Check className="w-3 h-3" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copy answer
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <textarea
                    readOnly
                    value={answerSdp}
                    placeholder="Your answer SDP appears here…"
                    rows={4}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-[11px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
