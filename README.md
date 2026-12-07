# P2P File Transfer (WebRTC + QR + Encrypted Firebase Vault)

Browser-to-browser transfer of files up to 2 GB over an `RTCDataChannel`. Built with pure HTML, CSS, JavaScript, and JSON so it hosts directly from a GitHub branch on GitHub Pages with no build step required.

## File Structure

- `index.html` — Receiver page (QR pairing, file save, manual SDP fallback, vault unlock)
- `send.html` — Sender page (file picker, drag & drop, command bar, `window.p2p` API, manual SDP)
- `setup.html` — Vault & Setup page (encrypt/rotate `config.js` with your own password)
- `config.js` — Stores the salted `PBKDF2-SHA256` password hash (`PASSWORD_HASH`) and `AES-256-GCM` encrypted Firebase config (`ENCRYPTED_FIREBASE_CONFIG`)
- `sw.js` — Service-worker streaming download fallback (Firefox/Safari)
- `js/` — Modular ES JavaScript (`common.js`, `cryptoVault.js`, `firebase.js`, `vaultUi.js`, `telemetry.js`, `writer.js`, `receiver.js`, `sender.js`, `send-page.js`, `setup.js`)
- `css/style.css` — Light/dark stylesheet
- `firebase/` — `firestore.rules` and `firestore.indexes.json` (TTL policies)

## Hosting on GitHub Pages (Deploy from Branch)

1. Open `setup.html` in the app, enter your Firebase web config and a strong password, and download the generated `config.js` to replace the root `config.js` (no plaintext API keys or passwords are stored in the repository).
2. In Firebase Console:
   - Enable **Firestore Database** and **Authentication → Anonymous**.
   - Publish `firebase/firestore.rules` and add the `expiresAt` TTL policies from `firebase/firestore.indexes.json`.
   - Under **Authentication → Settings → Authorized domains**, add `<your-username>.github.io`.
3. Push the repository to `main` on GitHub.
4. Open **Repository Settings → Pages → Build and deployment → Source**, choose **Deploy from a branch**, select **`main`** and **`/ (root)`**, and save.
