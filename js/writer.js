import { randomId, fmtBytes } from "./common.js";

export async function openWriter(name, size, onLargeRamFallback) {
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: name });
      const w = await handle.createWritable();
      return {
        kind: "File System Access",
        write: (b) => w.write(b),
        close: () => w.close(),
        abort: () => w.abort().catch(() => {}),
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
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

async function swWriter(name, size) {
  const swUrl = new URL("./sw.js", window.location.href).href;
  const reg = await navigator.serviceWorker.register(swUrl);
  await navigator.serviceWorker.ready;
  const sw = reg.active || (await navigator.serviceWorker.ready).active;
  if (!sw) throw new Error("No active service worker");

  const id = randomId();
  const { port1, port2 } = new MessageChannel();
  let waiter = null;
  let cancelled = false;

  await new Promise((res, rej) => {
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
    write: (buf) =>
      new Promise((res, rej) => {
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

function blobWriter(name) {
  const parts = [];
  return {
    kind: "In-memory Blob (fallback)",
    write: async (b) => {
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
