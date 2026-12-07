import { useState, useEffect } from "react";
import { Lock, Moon, Sun } from "lucide-react";
import { type FirebaseWebConfig } from "./lib/cryptoVault";
import { isVaultConfigured, type FirebaseContext } from "./lib/firebase";
import { ReceiverView } from "./components/ReceiverView";
import { SendView } from "./components/SendView";
import { SetupGuideView } from "./components/SetupGuideView";
import { VaultGate } from "./components/VaultGate";

type AppTab = "receive" | "send" | "setup";

function detectInitialTab(): AppTab {
  if (typeof window === "undefined") return "receive";
  if (window.location.pathname.endsWith("/send.html")) return "send";
  if (window.location.hash.includes("s=")) return "send";
  return "receive";
}

export default function App() {
  const vaultConfigured = isVaultConfigured();
  const [tab, setTab] = useState<AppTab>(detectInitialTab);
  const [ctx, setCtx] = useState<FirebaseContext | null>(null);
  const [unlockedConfig, setUnlockedConfig] = useState<FirebaseWebConfig | null>(null);
  const [showGate, setShowGate] = useState<boolean>(vaultConfigured);
  const [firebaseError, setFirebaseError] = useState<string | null>(null);
  const [sessionNonce, setSessionNonce] = useState<number>(0);
  const [pickNonce, setPickNonce] = useState<number>(0);
  const [dark, setDark] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const handleUnlocked = (
    firebaseCtx: FirebaseContext,
    decrypted: FirebaseWebConfig
  ) => {
    setCtx(firebaseCtx);
    setUnlockedConfig(decrypted);
    setFirebaseError(null);
    setShowGate(false);
  };

  const handleLockVault = () => {
    setCtx(null);
    setUnlockedConfig(null);
    setFirebaseError(null);
    setShowGate(vaultConfigured);
  };

  const primaryAction = () => {
    if (showGate) {
      setShowGate(false);
      return;
    }
    if (tab === "receive") {
      setSessionNonce((n) => n + 1);
    } else if (tab === "send") {
      setPickNonce((n) => n + 1);
    } else {
      setTab("receive");
    }
  };

  const primaryLabel = showGate
    ? "Manual SDP"
    : tab === "receive"
      ? "New Session"
      : tab === "send"
        ? "Pick File"
        : "Open Receiver";

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="./index.html"
            onClick={(e) => {
              e.preventDefault();
              setShowGate(false);
              setTab("receive");
            }}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            P2P File Transfer
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <button
              type="button"
              onClick={() => {
                setShowGate(false);
                setTab("receive");
              }}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                !showGate && tab === "receive"
                  ? "border-blue-600 text-slate-900 dark:text-slate-100"
                  : "border-transparent hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Receive
            </button>
            <button
              type="button"
              onClick={() => {
                setShowGate(false);
                setTab("send");
              }}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                !showGate && tab === "send"
                  ? "border-blue-600 text-slate-900 dark:text-slate-100"
                  : "border-transparent hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Send
            </button>
            <button
              type="button"
              onClick={() => {
                setShowGate(false);
                setTab("setup");
              }}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                !showGate && tab === "setup"
                  ? "border-blue-600 text-slate-900 dark:text-slate-100"
                  : "border-transparent hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Setup Guide
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={primaryAction}
              className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {showGate ? (
          <VaultGate
            onUnlocked={handleUnlocked}
            onContinueManual={() => setShowGate(false)}
          />
        ) : (
          <>
            {tab === "receive" && (
              <ReceiverView
                ctx={ctx}
                vaultConfigured={vaultConfigured}
                firebaseError={firebaseError}
                sessionNonce={sessionNonce}
                onNewSession={() => setSessionNonce((n) => n + 1)}
                onRequestUnlock={() => setShowGate(true)}
                onOpenSetup={() => setTab("setup")}
              />
            )}
            {tab === "send" && (
              <SendView
                ctx={ctx}
                vaultConfigured={vaultConfigured}
                firebaseError={firebaseError}
                pickRequestNonce={pickNonce}
                onRequestUnlock={() => setShowGate(true)}
                onOpenSetup={() => setTab("setup")}
              />
            )}
            {tab === "setup" && (
              <SetupGuideView
                unlockedConfig={unlockedConfig}
                onBackToReceive={() => setTab("receive")}
              />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-4 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>WebRTC DataChannel · Encrypted Credential Vault</span>
          <div className="flex items-center gap-4">
            {ctx && (
              <button
                type="button"
                onClick={handleLockVault}
                className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock vault</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
              aria-label="Toggle color theme"
            >
              {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{dark ? "Light theme" : "Dark theme"}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
