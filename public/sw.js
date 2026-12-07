// Same-origin streaming download helper (replaces StreamSaver's mitm page).
// Page registers a stream over a MessagePort; navigating to ./dl/<id> returns it as a file download.
const streams = new Map();
const MAX_PENDING_STREAMS = 20;

function sanitizeDownloadName(raw) {
  const cleaned = String(raw || "download")
    .replace(/[\\/\x00-\x1f\x7f]/g, "_")
    .replace(/^\.+/, "")
    .trim();
  return (cleaned || "download").slice(0, 255);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("message", e => {
  const d = e.data;
  if (!d || d.t !== "register" || !d.port) return;
  const { id, name, size, port } = d;
  if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return;
  if (streams.size >= MAX_PENDING_STREAMS) {
    const oldestKey = streams.keys().next().value;
    if (oldestKey) streams.delete(oldestKey);
  }

  const safeName = sanitizeDownloadName(name);
  const safeSize = Number.isSafeInteger(size) && size >= 0 ? size : 0;

  let ctrl, waiting = null;
  const stream = new ReadableStream({
    start(c) { ctrl = c; },
    pull() { if (waiting) { waiting(); waiting = null; } },
    cancel() { port.postMessage({ t: "cancel" }); }
  }, new CountQueuingStrategy({ highWaterMark: 256 })); // ~4 MB of 16 KB chunks

  port.onmessage = ev => {
    const m = ev.data;
    if (!m || typeof m !== "object") return;
    try {
      if (m.t === "chunk" && m.buf instanceof ArrayBuffer) {
        ctrl.enqueue(new Uint8Array(m.buf));
        if (ctrl.desiredSize > 0) port.postMessage({ t: "ok" });
        else waiting = () => port.postMessage({ t: "ok" });
      } else if (m.t === "close") ctrl.close();
      else if (m.t === "abort") ctrl.error(new Error("aborted"));
    } catch (_) { /* stream already cancelled */ }
  };

  const headers = {
    "Content-Type": "application/octet-stream; charset=utf-8",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(safeName).replace(/['()]/g, escape),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store"
  };
  if (safeSize > 0) headers["Content-Length"] = String(safeSize);
  streams.set(id, { stream, headers });
  setTimeout(() => streams.delete(id), 120000);
  port.postMessage({ t: "registered" });
});

self.addEventListener("fetch", e => {
  const m = new URL(e.request.url).pathname.match(/\/dl\/([0-9a-f]{32})$/);
  if (!m) return;
  const s = streams.get(m[1]);
  if (!s) return;
  streams.delete(m[1]);
  e.respondWith(new Response(s.stream, { headers: s.headers }));
});
