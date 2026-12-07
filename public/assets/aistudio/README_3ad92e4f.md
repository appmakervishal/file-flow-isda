# P2P file transfer: WebRTC + QR + Firestore (static, no backend)

Browser-to-browser transfer of files up to 2 GB over an RTCDataChannel. Firestore is used only for signaling
(SDP/ICE) and telemetry. No npm, no Python, no server. Hosted on GitHub Pages.

```
docs/                  <- deployed to GitHub Pages
  config.js            <- ONLY file you edit (Firebase config placeholders, TURN, limits)
  index.html           receiver (QR, link, CMD line, save, raw SDP)
  send.html            sender (command bar, file picker, drag & drop, manual SDP)
  sw.js                service-worker streaming download (Firefox/Safari fallback)
  js/                  common, firebase, telemetry, writer, receiver, sender, send-page
  css/style.css
firebase/              firestore.rules, firestore.indexes.json (TTL policies)
firebase.json, .firebaserc
.github/workflows/pages.yml
```

## Setup (about 10 minutes)

### 1. Firebase
1. https://console.firebase.google.com -> Add project.
2. Build -> Firestore Database -> Create database (production mode, any region).
3. Build -> Authentication -> Get started -> Sign-in method -> enable **Anonymous**.
4. Project settings -> Your apps -> Web (</>) -> register -> copy the config.
5. Paste it into `docs/config.js`, replacing each `YOUR_...` placeholder
   (apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId).
6. Firestore -> Rules -> paste `firebase/firestore.rules` -> Publish.
7. Firestore -> Indexes/TTL (Time-to-live) -> add two policies:
   collection group `sessions`, field `expiresAt`; collection group `candidates`, field `expiresAt`.
   (Optional CLI route: `firebase deploy --only firestore` using the included files, needs firebase-tools.)
8. Authentication -> Settings -> Authorized domains -> add `YOUR_GITHUB_USERNAME.github.io`.
9. Optional hardening: Build -> App Check -> register the web app with reCAPTCHA v3, put the site key in
   `APP_CHECK_SITE_KEY`, then enforce for Firestore and Authentication once it works.

### 2. GitHub Pages
1. Create a repo, push this folder to `main`.
2. Repo Settings -> Pages -> Source: **GitHub Actions** (uses the included workflow),
   or Source: Deploy from branch -> `main` -> `/docs` (then the workflow is not needed).
3. Site URL: `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPO/`.

### 3. Optional TURN
Without TURN, roughly 10-20% of network pairs (symmetric NAT, some mobile carriers) cannot connect.
Fill `TURN` in `docs/config.js` with credentials from any provider (Cloudflare Calls, Metered, your own coturn).

## Using it
1. Open `index.html` (Chrome/Edge for direct-to-disk saving). It shows QR, link, session ID and a CMD line.
2. Sender, any of:
   - Scan the QR with Google Lens / camera on a phone -> send.html opens with the session filled in.
   - CMD on Windows: `start "" "<link>"` (copy button on the receiver).
   - Open send.html, use the command bar: `sid <id>`, `file`, `send`, `status`, `help`; or drag a file in.
   - Browser AI agents (e.g. Claude in Chrome) can drive the page; console API: `p2p.session(id); p2p.pick(); p2p.send()`.
3. Receiver clicks **Choose where to save** when the file offer appears. Transfer starts.
4. No Firestore? Use **Raw SDP / manual mode** on both pages: copy offer -> sender -> copy answer back -> Apply.

## Firestore data
- `sessions/{id}`: offer, answer, uid, status, createdAt, expiresAt (deleted after success, TTL otherwise)
- `sessions/{id}/candidates/{n}`: from (rx|tx), c (ICE), expiresAt
- `transfers/{id}-rx|tx`: file {name,size,mime}, env {ua, platform, mobile, lang, screen, cores, memGB, tz},
  ip/country/city/isp, status, bytes, seconds, mbps, writer, updatedAt. Readable only from the console.

## Design notes
- 16 KB chunks; sender pauses at 4 MB `bufferedAmount`; receiver acks after bytes hit disk, sender keeps <= 32 MB in flight.
- Writer order: File System Access API -> service-worker stream (sw.js) -> in-RAM Blob (warns above 1.5 GB).
- Keep the receiver tab in the foreground; the page requests a screen wake lock during transfer.
- Telemetry includes IP addresses. Set `COLLECT_IP = false` in config.js if you do not want that, and tell your users.

## Known limits
No resume after disconnect, integrity check is size only (no hash), no TURN by default, and a browser cannot
attach a file from a CMD command (it can only open the sender page). Written without being run: test with
100 MB first, then 2 GB.
