// Same-origin streaming download helper (replaces StreamSaver's mitm page).
// Page registers a stream over a MessagePort; navigating to ./dl/<id> returns it as a file download.
const streams = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("message", e => {
  const d = e.data;
  if (!d || d.t !== "register") return;
  const { id, name, size, port } = d;
  let ctrl, waiting = null;
  const stream = new ReadableStream({
    start(c) { ctrl = c; },
    pull() { if (waiting) { waiting(); waiting = null; } },
    cancel() { port.postMessage({ t: "cancel" }); }
  }, new CountQueuingStrategy({ highWaterMark: 256 })); // ~4 MB of 16 KB chunks

  port.onmessage = ev => {
    const m = ev.data;
    try {
      if (m.t === "chunk") {
        ctrl.enqueue(new Uint8Array(m.buf));
        if (ctrl.desiredSize > 0) port.postMessage({ t: "ok" });
        else waiting = () => port.postMessage({ t: "ok" });
      } else if (m.t === "close") ctrl.close();
      else if (m.t === "abort") ctrl.error(new Error("aborted"));
    } catch (_) { /* stream already cancelled */ }
  };

  const headers = {
    "Content-Type": "application/octet-stream; charset=utf-8",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(name).replace(/['()]/g, escape),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store"
  };
  if (size > 0) headers["Content-Length"] = String(size);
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
