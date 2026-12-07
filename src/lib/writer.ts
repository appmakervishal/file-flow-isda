import { randomId, fmtBytes } from "./common";

export interface FileWriter {
  kind: string;
  write: (buf: ArrayBuffer) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
}

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: { suggestedName?: string }) => Promise<{
    createWritable: () => Promise<{
      write: (data: ArrayBuffer) => Promise<void>;
      close: () => Promise<void>;
      abort: () => Promise<void>;
    }>;
  }>;
}

/**
 * Unified writer: { kind, write(ArrayBuffer): Promise, close(): Promise, abort(): Promise }
 * 1) File System Access API (Chromium)      -> straight to disk
 * 2) Service-worker stream download (sw.js) -> Firefox / Safari, streams to disk
 * 3) Blob in RAM (last resort, warns for big files)
 * Must be called from a user gesture (save picker requirement).
 */
export async function openWriter(
  name: string,
  size: number,
  onLargeRamFallback?: (sizeFormatted: string) => Promise<boolean>
): Promise<FileWriter> {
  const win = window as SaveFilePickerWindow;
  if (win.showSaveFilePicker) {
    try {
      const handle = await win.showSaveFilePicker({ suggestedName: name });
      const w = await handle.createWritable();
      return {
        kind: "File System Access",
        write: (b) => w.write(b),
        close: () => w.close(),
        abort: () => w.abort().catch(() => {}),
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      console.warn("File System Access fallback:", err);
    }
  }

  if ("serviceWorker" in navigator) {
    try {
      return await swWriter(name, size);
    } catch (e) {
      console.warn("SW writer failed", e);
    }
  }

  if (size > 1.5 * 1024 ** 3) {
    const proceed = onLargeRamFallback
      ? await onLargeRamFallback(fmtBytes(size))
      : false;
    if (!proceed) throw new Error("Cancelled");
  }
  return blobWriter(name);
}

async function swWriter(name: string, size: number): Promise<FileWriter> {
  const swUrl = new URL("./sw.js", window.location.href).href;
  const reg = await navigator.serviceWorker.register(swUrl);
  await navigator.serviceWorker.ready;
  const sw = reg.active || (await navigator.serviceWorker.ready).active;
  if (!sw) throw new Error("No active service worker");

  const id = randomId();
  const { port1, port2 } = new MessageChannel();
  let waiter: { res: () => void; rej: (err: Error) => void } | null = null;
  let cancelled = false;

  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error("SW register timeout")), 4000);
    port1.onmessage = (e) => {
      if (e.data.t === "registered") {
        clearTimeout(t);
        res();
      }
    };
    sw.postMessage({ t: "register", id, name, size, port: port2 }, [port2]);
  });

  port1.onmessage = (e) => {
    if (e.data.t === "ok" && waiter) {
      const r = waiter;
      waiter = null;
      r.res();
    }
    if (e.data.t === "cancel") {
      cancelled = true;
      if (waiter) {
        waiter.rej(new Error("Download cancelled"));
        waiter = null;
      }
    }
  };

  const iframe = document.createElement("iframe");
  iframe.hidden = true;
  iframe.src = new URL(`./dl/${id}`, window.location.href).href;
  document.body.appendChild(iframe);

  return {
    kind: "Service-worker stream",
    write: (buf: ArrayBuffer) =>
      new Promise<void>((res, rej) => {
        if (cancelled) return rej(new Error("Download cancelled"));
        waiter = { res, rej };
        port1.postMessage({ t: "chunk", buf }, [buf]);
      }),
    close: async () => {
      port1.postMessage({ t: "close" });
      setTimeout(() => iframe.remove(), 60000);
    },
    abort: async () => {
      port1.postMessage({ t: "abort" });
      iframe.remove();
    },
  };
}

function blobWriter(name: string): FileWriter {
  const parts: ArrayBuffer[] = [];
  return {
    kind: "In-memory Blob (fallback)",
    write: async (b: ArrayBuffer) => {
      parts.push(b);
    },
    close: async () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(parts));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 60000);
    },
    abort: async () => {
      parts.length = 0;
    },
  };
}
