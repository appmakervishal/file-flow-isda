import { useState, type FormEvent } from "react";
import { Check, Copy, Download, KeyRound } from "lucide-react";
import {
  createVaultBundle,
  formatConfigModule,
  validateFirebaseConfig,
  type FirebaseWebConfig,
} from "../lib/cryptoVault";
import { isVaultConfigured } from "../lib/firebase";
import { copyText } from "../lib/common";

interface SetupGuideViewProps {
  unlockedConfig: FirebaseWebConfig | null;
  onBackToReceive: () => void;
}

export function SetupGuideView({
  unlockedConfig,
  onBackToReceive,
}: SetupGuideViewProps) {
  const configured = isVaultConfigured();

  const [apiKey, setApiKey] = useState(unlockedConfig?.apiKey ?? "");
  const [authDomain, setAuthDomain] = useState(unlockedConfig?.authDomain ?? "");
  const [projectId, setProjectId] = useState(unlockedConfig?.projectId ?? "");
  const [storageBucket, setStorageBucket] = useState(
    unlockedConfig?.storageBucket ?? ""
  );
  const [messagingSenderId, setMessagingSenderId] = useState(
    unlockedConfig?.messagingSenderId ?? ""
  );
  const [appId, setAppId] = useState(unlockedConfig?.appId ?? "");
  const [measurementId, setMeasurementId] = useState(
    unlockedConfig?.measurementId ?? ""
  );
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [generatedModule, setGeneratedModule] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    setGenError(null);
    if (newPassword.length < 8) {
      setGenError("Password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setGenError("Passwords do not match.");
      return;
    }

    setGenerating(true);
    try {
      const cfg = validateFirebaseConfig({
        apiKey,
        authDomain,
        projectId,
        storageBucket,
        messagingSenderId,
        appId,
        measurementId,
      });
      const { passwordHash, encryptedConfig } = await createVaultBundle(
        cfg,
        newPassword
      );
      setGeneratedModule(formatConfigModule(passwordHash, encryptedConfig));
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setGenError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadConfig = () => {
    if (!generatedModule) return;
    const blob = new Blob([generatedModule], { type: "text/typescript" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "config.ts";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 30000);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Encrypt / Rotate Vault Credentials
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            PBKDF2-SHA256 + AES-256-GCM
          </span>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Generate a new encrypted <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">src/config.ts</code> containing only your salted password hash and AES-256-GCM ciphertext. Replace <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">src/config.ts</code> before pushing to GitHub so no plaintext keys appear in your repository.
        </p>

        <form onSubmit={handleGenerate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                API Key
              </label>
              <input
                type="text"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Firebase Web apiKey"
                required
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Auth Domain
              </label>
              <input
                type="text"
                value={authDomain}
                onChange={(e) => setAuthDomain(e.target.value)}
                placeholder="project.firebaseapp.com"
                required
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Project ID
              </label>
              <input
                type="text"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="project-id"
                required
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Storage Bucket
              </label>
              <input
                type="text"
                value={storageBucket}
                onChange={(e) => setStorageBucket(e.target.value)}
                placeholder="project.firebasestorage.app"
                required
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Messaging Sender ID
              </label>
              <input
                type="text"
                value={messagingSenderId}
                onChange={(e) => setMessagingSenderId(e.target.value)}
                placeholder="1234567890"
                required
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                App ID
              </label>
              <input
                type="text"
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
                placeholder="1:123456:web:abcdef"
                required
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Measurement ID (optional)
              </label>
              <input
                type="text"
                value={measurementId}
                onChange={(e) => setMeasurementId(e.target.value)}
                placeholder="G-XXXXXXXXXX"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                New Vault Password (min 8 chars)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Choose a strong password"
                required
                minLength={8}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Confirm Password
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Re-enter password"
                required
                minLength={8}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {genError && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200">
              {genError}
            </div>
          )}

          <button
            type="submit"
            disabled={generating}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            {generating ? "Deriving Keys & Encrypting…" : "Encrypt & Generate src/config.ts"}
          </button>
        </form>

        {generatedModule && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Generated src/config.ts (safe to commit to GitHub)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (await copyText(generatedModule)) {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadConfig}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download config.ts
                </button>
              </div>
            </div>
            <textarea
              readOnly
              value={generatedModule}
              rows={10}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-[11px] font-mono text-slate-800 dark:text-slate-200"
            />
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            GitHub Pages &amp; Firebase Checklist
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {configured ? "Encrypted vault active" : "No vault configured"}
          </span>
        </div>

        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-400">
          <p>
            1. Enable <strong>Firestore Database</strong> and <strong>Authentication → Anonymous</strong> in Firebase Console, then publish <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">firebase/firestore.rules</code> and TTL policies in <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">firebase/firestore.indexes.json</code>.
          </p>
          <p>
            2. Add <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">&lt;your-username&gt;.github.io</code> under <strong>Authentication → Settings → Authorized domains</strong>.
          </p>
          <p>
            3. Push to <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">main</code> and set <strong>Repository Settings → Pages → Source</strong> to <strong>GitHub Actions</strong>.
          </p>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={onBackToReceive}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
          >
            Back to Receiver
          </button>
        </div>
      </section>
    </div>
  );
}
