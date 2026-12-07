import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { ENCRYPTED_FIREBASE_CONFIG, PASSWORD_HASH } from "../config";
import {
  decryptCredentials,
  verifyPassword,
  type FirebaseWebConfig,
} from "../lib/cryptoVault";
import { initFirebase, type FirebaseContext } from "../lib/firebase";

interface VaultGateProps {
  onUnlocked: (ctx: FirebaseContext, config: FirebaseWebConfig) => void;
  onContinueManual: () => void;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 15;

export function VaultGate({ onUnlocked, onContinueManual }: VaultGateProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = window.setTimeout(() => setCooldownLeft((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldownLeft]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || cooldownLeft > 0) return;
    if (!PASSWORD_HASH || !ENCRYPTED_FIREBASE_CONFIG) {
      setError("Encrypted credential vault is not configured in src/config.ts.");
      return;
    }
    if (!password) {
      setError("Enter your vault password to decrypt the signaling credentials.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const hashOk = await verifyPassword(password, PASSWORD_HASH);
      if (!hashOk) {
        const nextFailed = failedAttempts + 1;
        setFailedAttempts(nextFailed);
        if (nextFailed >= MAX_ATTEMPTS) {
          setFailedAttempts(0);
          setCooldownLeft(COOLDOWN_SECONDS);
          setError(`Too many failed attempts. Wait ${COOLDOWN_SECONDS}s before retrying.`);
        } else {
          setError("Incorrect password. Credentials remain encrypted.");
        }
        return;
      }

      const decrypted = await decryptCredentials(ENCRYPTED_FIREBASE_CONFIG, password);
      const ctx = await initFirebase(decrypted);
      setPassword("");
      setFailedAttempts(0);
      onUnlocked(ctx, decrypted);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400">
            <Lock className="w-4 h-4" />
            <span>Encrypted Credential Vault</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Unlock Signaling Credentials
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Firebase credentials are stored encrypted with AES-256-GCM and verified against a salted PBKDF2-SHA256 hash. Enter your password to decrypt them in memory for this session.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="vault-password"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Vault Password
            </label>
            <div className="relative">
              <input
                id="vault-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                autoFocus
                placeholder="Enter password to decrypt"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-3 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || cooldownLeft > 0}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            {busy
              ? "Verifying & Decrypting…"
              : cooldownLeft > 0
                ? `Retry in ${cooldownLeft}s`
                : "Unlock Vault"}
          </button>
        </form>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              Decrypted credentials remain strictly in browser memory and are cleared automatically when you close the tab or lock the vault.
            </span>
          </div>

          <button
            type="button"
            onClick={onContinueManual}
            className="w-full px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Continue without password (Manual SDP mode only)
          </button>
        </div>
      </section>
    </div>
  );
}
