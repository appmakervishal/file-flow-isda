# P2P File Transfer (WebRTC + QR + Firestore, hosted on GitHub Pages)

Browser-to-browser transfer of files up to 2 GB over an `RTCDataChannel`. Firestore is used only for WebRTC signaling (SDP/ICE) and optional transfer telemetry. Static build hosted on GitHub Pages.

## Project Structure

- `src/config.ts` — Firebase web config, optional App Check key, STUN/TURN servers, and limits
- `index.html` & `send.html` — Multi-page static entry points (Receiver and Sender)
- `public/sw.js` — Service-worker streaming download fallback (Firefox/Safari)
- `firebase/` — `firestore.rules` and `firestore.indexes.json` (TTL policies)
- `.github/workflows/pages.yml` — Automated GitHub Pages build and deployment

## Setup

### 1. Firebase
1. Create a project in the [Firebase Console](https://console.firebase.google.com).
2. Enable **Firestore Database** (production mode) and **Authentication -> Anonymous**.
3. Register a Web app (`</>`), copy the `firebaseConfig` object, and paste it into `src/config.ts` (and update `.firebaserc` if using Firebase CLI).
4. Publish `firebase/firestore.rules` and apply the TTL policies in `firebase/firestore.indexes.json` (or run `firebase deploy --only firestore`).
5. Under **Authentication -> Settings -> Authorized domains**, add `YOUR_GITHUB_USERNAME.github.io`.

### 2. GitHub Pages
1. Push this repository to `main` on GitHub.
2. Open **Settings -> Pages -> Build and deployment -> Source** and choose **GitHub Actions**.
3. Your site deploys automatically via `.github/workflows/pages.yml` to `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPO/`.
