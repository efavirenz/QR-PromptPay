# QR & PromptPay (PWA) — v2.4

A single-page app that turns text or links into a QR code and creates **PromptPay** QR codes for receiving money in Thailand. It is responsive on desktop and mobile, installable to the home screen (PWA), and works offline.
There is no build step and no Node installation needed: it is plain HTML / CSS / JS, ready to deploy on GitHub Pages.

## File structure

```
qr-generator-pwa/
├── index.html                  # Main page (SPA)
├── manifest.json               # PWA manifest (app name, icons, colours). Static, so it is English only
├── sw.js                       # Service Worker (caching for offline use, update handling)
├── .nojekyll                   # Tells GitHub Pages not to process the site with Jekyll
├── README.md                   # Project documentation (English)
├── AGENTS.md                   # Engineering rules (local only; not published — see .gitignore)
├── css/
│   └── style.css               # Styles + 10 colour themes (5 light, 5 dark)
├── js/
│   ├── version.js              # The app version (APP_VERSION). Bump it here to release
│   ├── app.js                  # App logic (modes, i18n, PromptPay, QR, download/share, themes, update check)
│   └── vendor/
│       ├── qrcode.js           # qrcode-generator library (MIT), bundled for offline use
│       └── LICENSE-qrcode-generator.txt
└── icons/
    ├── icon-192.png
    ├── icon-512.png
    ├── icon-maskable-512.png   # For Android (adaptive icon)
    └── apple-touch-icon.png    # For iOS
└── test/                       # Zero-dependency Node.js regression tests (never in sw.js APP_SHELL)
    ├── test-promptpay.js       # PromptPay amounts, normalization, TLV/CRC-16, masking, NID privacy
    ├── test-sw-update.js       # Service Worker routing, APP_SHELL hygiene, update races, timeout handling
    └── test-ui-logic.js        # Drawer radio keyboard UX, popover focusout, toast A11y/i18n, scroll restore, canvas guards
```

> Every path in the project is a **relative path**, so it works both at `https://<user>.github.io/<repo>/` and on a root domain.

## Features

- **Top bar:** hamburger menu at the top **left** (the menu slides in from the left), version button (for example `v2.4`) at the top **right**
- **Two modes** (switch in the menu): **Text** and **PromptPay**
- **Generate** button (themed colour) and **Clear** button (always red). The QR code appears below only after pressing Generate
- **Desktop:** click the QR code to open a small menu with "Download QR Code" (saved as a `.png`)
- **Mobile:** tap (or long-press) the QR code to open a bottom action sheet with "Download" and "Share" (Share is shown when the browser supports the Web Share API)
- **Language: EN / TH.** The first visit follows the browser language (Thai → TH, anything else → EN). The choice is remembered. It covers all text: labels, hints, error messages, theme names, `aria-label`s and `<html lang>`. `manifest.json` is a static file, so the app name there cannot switch language
- **10 colour themes:**
  - Light: Blue, Green, Purple, Orange, Pink
  - Dark: Midnight Blue, Forest Green, Plum, Ember, Charcoal
  - Text and button contrast passes WCAG AA in every theme. The QR code itself is **always black on white**, even in dark themes, so it scans reliably
- **Menu order:** 1. Language, 2. Mode, 3. Themes. Choosing a theme or a mode closes the menu; choosing a language keeps it open so you see the change immediately
- Shortcut: `Ctrl/Cmd + Enter` in the Text box generates the QR code

### Text mode

A large text box that accepts text or a URL (Thai and emoji supported; encoded as UTF-8). Includes an optional "Remember this text" checkbox to save input across sessions.

### PromptPay mode

**Output:** a QR code built the same way as the PHP library [kittinan/php-promptpay-qr](https://github.com/kittinan/php-promptpay-qr) (`src/PromptPay.php`): Thai QR Payment (EMV) payload, PromptPay ID `A000000677010111`, THB (`764`), country `TH`, CRC-16/CCITT. The output was checked against that library's own test values. (Two upstream static e-Wallet test vectors carry a length typo, `2937`; the app's EMV-correct `2939` matches the 39-byte Tag 29 payload.)

**Inputs:**

| Box | What to enter | Rules |
|---|---|---|
| 1. Destination | Phone number (**10** digits), national ID (**13** digits) or e-Wallet ID (**15** digits) | Digits only: anything else is removed while you type or paste (Thai digits are converted). International `+66` (explicit `+` on paste/drop/autofill or Generate), pasted/dropped `66` (11 digits) and `0066` (13 digits, matching `[2-9]\d{8}`) 10-digit phone numbers are normalised to domestic `0` format on paste/drop or when you press Generate — never mid-typing bare digits, so a `66…` national ID or e-Wallet ID is not mutated while typing (typing `+` character-by-character is stripped by the digits-only filter, then normalised on Generate). 9-digit Thai landlines are not accepted. Exactly 10, 13 or 15 digits are accepted. The detected type is shown under the box (announced to screen readers). A 10-digit phone number must start with `0`, because the library replaces only a leading `0` with `66` (`0891234567` → `66891234567`); other numbers would produce a wrong target. For 13 digits the app checks the national-ID check digit and shows a **warning only** (it does not block) |
| 2. Amount (THB) | Optional | Empty or `0` = no amount (static QR, the payer types the amount). Up to 2 decimals, maximum `9,999,999.99`. Input is non-destructive while typing; strict validation runs on Generate so out-of-range values, sub-satang entries, negative numbers and malformed dots/commas are rejected instead of silently truncated. Thousands separators (`1,000`, `12,500`), trailing decimal dots (`5.`), leading zeros (`00000005` → `5.00`) and European decimal commas (`12,50`, `1.234,50`) are accepted. Numeric keyboard with decimals on phones |

**After Generate:** the QR code is shown with the account type and the amount below it. The destination is partly hidden (for example `089-xxx-9999`). The same download / share sheet is used. No PromptPay logo is added. Modifying any input field immediately clears the generated QR to avoid stale scans.

### What is remembered on the device (`localStorage`)

Saved automatically, restored when you open the app again (only the input boxes are restored, no QR code is generated automatically):

- Mode, language, theme
- Text mode: the text (only when "Remember this text" is checked)
- PromptPay mode: destination and amount (stored separately from Text mode)
- **Clear** empties the boxes of the current mode **and** the saved values for them

> **Privacy note:** `localStorage` is plain text on the device. A national ID is therefore **never stored**. Text input is saved only when explicitly opted in via "Remember this text" (default is off for shared device privacy). The destination is saved **only when you press Generate** (or during an update reload) and only when it is a complete 10-digit phone number starting with `0` or a 15-digit e-Wallet ID — never on keystrokes, so special-category `0`-prefixed or `66`-prefixed 13-digit national IDs cannot leak mid-typing. Everything else (including 11–14 digits) is deleted from storage.
>
> `localStorage` belongs to the whole origin, not to this page: other projects you publish under the same `github.io` account (or the same domain) can read these keys. (The Service Worker's `CacheStorage` is scope-namespaced by deployment path, so sibling apps do not delete each other's caches.) If the browser refuses storage (private browsing, full quota), the app still works, but nothing is remembered and a short warning is shown once per session.

### Version button and updates

The button at the top right shows the app version, for example `v2.4`. Tap it to check for a new version:

| Situation | What happens |
|---|---|
| A new version exists | It is activated and the page reloads. Opted-in text, saved non-ID destinations and valid amounts are kept (un-opted-in text and national IDs are intentionally dropped) |
| Already the newest | A short message: "You are on the latest version." |
| Offline / server not reachable | A message that the check is not possible |

How it works: the button reads `js/version.js` from the server (never from a cache). If the number differs, it first checks whether the active Service Worker already serves that version (for example when another tab updated first), otherwise asks the Service Worker to update, waits until the new files are cached and active, then reloads. Eligible boxes are saved in `localStorage` before reloading.

## Run locally

The Service Worker only works on `https://` or `http://localhost`. Opening the file directly via `file://` still lets the app work, but without offline mode and without the update check.

```bash
cd qr-generator-pwa
python3 -m http.server 8080
# then open http://localhost:8080
```

## Commit to GitHub and enable GitHub Pages

### 1) Create a repository on GitHub

1. Go to <https://github.com/new>
2. Name the repository, e.g. `qr-generator-pwa`
3. Choose **Public** (free GitHub Pages works with public repos; private repos need a plan that supports it)
4. Do **not** tick "Add a README", since the project already has one. Click **Create repository**

### 2) Commit and push from your machine

```bash
cd qr-generator-pwa
git init
git add .
git commit -m "feat: QR & PromptPay v2.4"
git branch -M main
git remote add origin https://github.com/<USERNAME>/qr-generator-pwa.git
git push -u origin main
```

Replace `<USERNAME>` with your GitHub username. `git add .` includes the hidden `.nojekyll` file.

> Not using the command line? Open the repository on GitHub, choose **Add file → Upload files**, drag in all the project's files and folders (including `.nojekyll`), then **Commit changes**.

### 3) Enable GitHub Pages

1. Go to the repository → **Settings** → **Pages** (left menu)
2. Under **Build and deployment** → **Source**, choose **Deploy from a branch**
3. For **Branch**, choose `main` and the `/ (root)` folder, then click **Save**
4. Wait about 1–2 minutes, then refresh Settings → Pages. It will show a link such as
   `https://<USERNAME>.github.io/qr-generator-pwa/`

This works because the app is fully static (no server code), every path is relative, the Service Worker is registered as `sw.js` next to `index.html` (so its scope is the repository sub-path), and GitHub Pages serves everything over HTTPS, which Service Workers require.

### 4) Verify everything works

| What to check | How |
|---|---|
| The page loads | Open the Pages link, type some text, then Generate and Clear |
| Download | Click the QR code (desktop) → "Download QR Code" gives you a `qrcode.png` file (`promptpay-qr.png` in PromptPay mode) |
| It really scans | Open the PNG and scan it with a phone camera. For PromptPay, scan with a banking app |
| Menu | Hamburger at the top left opens a drawer from the left: Language, Mode, Themes |
| Language | Switch EN / TH: all text changes and the menu stays open |
| Memory | Type something, close the tab, open the app again: the boxes are filled again (a 13-digit ID is not) |
| Version button | Tap `v2.4` at the top right: "You are on the latest version." Turn off the network and tap again: the check is reported as not possible |
| Manifest / Service Worker | Chrome DevTools (F12) → **Application** tab → **Manifest** shows no errors, and **Service Workers** shows *activated and running* |
| Offline | Application → Service Workers → tick **Offline**, then refresh. The app should still open and generate QR codes |
| Install the app | Desktop Chrome: install icon in the address bar / Android Chrome: ⋮ menu → **Install app** or **Add to Home screen** / iOS Safari: Share button → **Add to Home Screen**. The name is **QR & PromptPay** |
| Overall scores | Chrome DevTools → **Lighthouse** → select *Progressive Web App* and *Accessibility* |

## Releasing a new version (bumping the version)

1. Make your changes.
2. Update the version synchronously in all four places (matching `AGENTS.md` §8):
   - `self.APP_VERSION` in `js/version.js` (`'2.4'` → e.g. `'2.5'`). This single number drives the version button **and** the scope-namespaced offline cache (`qr-generator:<scope-path>:v2.5`), so browsers detect the updated Service Worker automatically.
   - Static button label in `index.html` (`#versionBtn`).
   - Heading, version examples and changelog in `README.md`.
   - `Current Release Version` in `AGENTS.md`.
3. If you add, remove or rename any static asset, update the `APP_SHELL` list in `sw.js`.
4. If you edit the inline pre-paint `<script>` in `index.html`, recompute its SHA-256 hash and update the CSP `script-src` directive (see `AGENTS.md` §4). (Optional local check script: `./_NoGit/check-release.sh`.)
5. Commit and push. After GitHub Pages finishes publishing (1–2 minutes), spot-check that live shell URLs with `?v=<version>` return HTTP 200 and updated content (e.g. `curl -sI "https://<USER>.github.io/<REPO>/js/version.js?v=2.5"`).
6. Because navigation is **cache-first**, existing users always receive a consistent HTML/CSS/JS set from one cache generation. They receive the new version when they tap the version button or on a cold start after the waiting Service Worker activates.

> Never change `index.html`, CSS or JS without bumping `APP_VERSION` — cached users will stay on the old shell until a bump occurs.

To add or change theme colours: edit the `[data-theme="..."]` / `[data-sw="..."]` blocks at the top of `css/style.css`, add a `<label class="theme-option">` entry in `index.html`, add the theme's `--bg` hex to the pre-paint `bg` map in `index.html` (and recompute the CSP SHA-256 hash!), add the theme name to `THEMES` (and `isDark` if dark) in `js/app.js`, and add its name to both languages in the `I18N` table.

## Good to know

- **iOS (Safari / installed app):** downloading may open the image instead of saving it right away. Use **Share → Save Image** (or long-press the image).
- **Open menu / QR sheet:** the page behind an open drawer or sheet is locked with `overflow: hidden`. iOS Safari can still move the page slightly; closing the layer restores the exact position and focus.
- **Text length:** a QR code holds at most 2,331 bytes (Level M) or up to 2,953 bytes (Level L fallback) in UTF-8. A Thai character takes 3 bytes. If the text is longer, the app shows a warning.
- **Browser support:** modern mid-2022+ baseline (Chrome 105+, Safari 16+, Firefox 121+). Uses native modern Web APIs (`Element.prototype.closest`, CSS custom properties, Service Worker API, safe-area insets). No legacy polyfills or build steps required. Focus rings use `color-mix()` where available and fall back to a solid tint elsewhere; `dvh` has a `vh` fallback.
- The generated QR code is always black on white with a white border (quiet zone) so it scans as reliably as possible. It does not change with the theme.
- Everything is processed in the browser. What you type is never sent to any server. Every network request the app makes goes to its own site: the Service Worker downloads the app shell when it installs or updates, and tapping the version button reads `js/version.js`. Nothing is sent anywhere else.
- **Brand title & static labels:** `QR & PromptPay` stays in English for both `<h1>` and `<title>` in EN and TH. `manifest.json` (`name`, `short_name`, `lang`) and `apple-mobile-web-app-title` are static English. On very slow connections, visible HTML strings may briefly appear in English until `app.js` runs and applies Thai translations.
- **iOS status bar style:** iOS standalone PWAs read `apple-mobile-web-app-status-bar-style` only at app launch, so switching between light and dark themes updates it for the browser metadata but cannot restyle an already-open standalone status bar.
- **Install splash and system title bar (Android):** the colours in `manifest.json` are fixed (the default light background and the blue accent), so the install splash and the system title bar do not follow a dark theme. The page's own `theme-color` meta tag is updated before first paint to follow the selected theme.
- On Android the home-screen label may be shortened if the launcher limits the length of `QR & PromptPay`.

## Updates

### v2.4 (2026-12-30)

- **PromptPay financial correctness & docs:**
  - Rejected leading-zero thousands-grouped amounts (`0,500`, `0,001`, `0,250`, `00,500`, `0,500.00`, `0.500,50`, `000,000.50`, `0,000`) by requiring a non-zero leading digit (`^[1-9]\d{0,2}`) on all three thousands-separator regexes in `parseAmount()`.
  - Clarified `+66` explicit-`+` normalization applies on paste/drop/autofill or Generate (digits-only keystroke filter) and removed the erroneous landline claim in the Destination rules table (9-digit Thai landlines are not accepted).
- **Service Worker & update reliability:**
  - Scoped Cache-First navigation handling in `sw.js` strictly to the registration scope root and `index.html`, letting nested paths pass through to network.
  - Removed the duplicate `'./'` entry from `APP_SHELL`.
  - Fixed three `activateNewVersion()` update races: checking `reg.active` on uncontrolled/hard-reloaded tabs, waiting for `reg.update()` and verifying worker version before sending `SKIP_WAITING` to avoid activating a stale waiting worker, and avoiding premature abort when a superseded `installing` worker becomes `redundant`.
  - Mapped `AbortError` update fetch timeouts to `ver.failed` instead of `ver.offline`.
- **Accessibility, keyboard UX, layout & i18n:**
  - Fixed Settings drawer radio groups to handle `change` (Firefox/Safari arrow keys), arrow `keydown` + `click` (Chromium arrow browsing without closing), pointer/Space click (including already-selected option), and `Enter` confirmation.
  - Moved desktop `#popover` `focusout` listener onto `.qr-wrap` so `Shift+Tab` out of `#qrBtn` closes the popover.
  - Added `width: max-content` to `.toast` so mobile toasts expand up to `min(92vw, 420px)` instead of shrinking to `50vw`.
  - Removed `visibility: hidden` from `.toast`, cleared `#toast` `textContent` after fade-out, and reset duplicate visible messages so screen readers re-announce them.
  - Stored `{ key, params }` state for `#toast` and `#status` so `renderDynamic()` re-translates active toasts (including sticky update toasts) and download status on EN/TH switches.
  - Saved and restored `window.scrollY` across `openLayer()` / `closeLayer()` using `focus({ preventScroll: true })` (with fallback) and zero inline styles.
- **Robustness & testing:**
  - Guarded `!ctx` in `drawQr()` and wrapped `drawQr()` and `canvas.toDataURL()` inside `showQr()`'s `try/catch` (with guarded `canvas.toBlob`).
  - Added zero-dependency Node.js regression test suites under `test/` (`test-promptpay.js`, `test-sw-update.js`, `test-ui-logic.js`), excluded from `sw.js` `APP_SHELL`.

### v2.3 (2026-12-27)

- **PromptPay safety & correctness:**
  - Removed the keystroke `+66 → 0` rewrite that could mutate an in-progress 13-digit `66…` national ID or 15-digit e-Wallet ID at key 11. International `+66` (explicit `+`), bare `66` (11 digits) and `0066` (13 digits matching `[2-9]\d{8}`) now normalise only on paste/drop, explicit `+`, or Generate time (no blur rewrite; no mod-11 collision guard).
  - Replaced eager keystroke amount filtering/truncation with a non-destructive filter and strict `parseAmount()` on Generate. Fixes typed `1,000` turning into `1.00`, `00000005` becoming a static QR, and silent truncation of `12345678`, `1.999`, `1.2.3`, `1..2`, `-5`, `1,000,50` and `1,2345`; accepts `5.` → `5.00`.
- **Privacy:**
  - `qr-generator-pp-target` is now persisted **only on Generate** (and update reload), never on keystrokes — preventing partial `0`-prefixed or `66`-prefixed national IDs from leaking into `localStorage`. Stored target is cleared when the input is empty or 11–14 digits. Invalid amounts are not persisted or restored.
- **Service Worker & update flow:**
  - Switched navigations to **cache-first** from precached `./index.html` and removed the unused write-only bare navigation cache entry, preventing mixed HTML/JS/CSS versions on releases.
  - Guarded `#versionBtn` and wrapped `initDom()` in `try/catch` so a DOM mismatch never blocks Service Worker registration.
  - Added `GET_VERSION` message query so a second tab whose controller was already updated reloads immediately instead of timing out after 12 seconds; tracked armed workers in an array to eliminate duplicate `SKIP_WAITING` posts/listeners.
  - Scope-namespaced `CACHE_NAME` and purge filter via `self.registration.scope` so sibling deployments on a shared `github.io` origin never delete each other's caches.
  - Anchored the version-probe regex to `^\s*self\.APP_VERSION\s*=`.
- **Accessibility, UI & i18n:**
  - Darkened light-theme `--border` from `#94a3b8` to `#64748b` (4.76:1 against `#ffffff`, passing WCAG 1.4.11).
  - Used `outline: 2px solid transparent` on focused inputs so Windows High Contrast / `forced-colors` shows a focus ring.
  - Simplified `#popover` ARIA (removed 1-item `role="menu"`/`menuitem`), closed it when focus tabs out, and added `role="status" aria-live="polite"` to `#ppTargetInfo`.
  - Gated the mobile `#sheetShare` button in PromptPay mode on `navigator.canShare({ files })`.
  - Fixed `onViewportChange()` baseline width tracking so gradual resizes over 80 px close open layers; refreshed `#qrHint` on `(pointer: coarse)` changes.
  - Kept brand English `QR & PromptPay` for both `<h1>` and `<title>` in Thai mode.
  - Added pre-paint `meta[name="theme-color"]` update (with updated CSP SHA-256 hash) to avoid dark-theme chrome flash.
  - Guarded `data-i18n-attr` parsing against malformed entries without `:`.
- **Documentation:** aligned `README.md` release checklist, theme how-to, saved-data wording, amount rules, `2937`/`2939` upstream e-Wallet vector note, `dist/qrcode.js` provenance, and iOS status-bar limitation.

### v2.2 (2026-11-12)

- **Updates:**
  - The update flow now waits up to **12 seconds** and polls the Service Worker state, so a worker that finishes installing between checks is not missed. An already-installed worker is activated immediately, and an install failure is reported ("The update did not finish") instead of hanging.
  - If caching the app shell fails during install, the partial cache is deleted and the page is told, so the next attempt starts clean.
- **Layout and accessibility:**
  - A resize no longer closes the settings drawer or QR sheet on every URL-bar movement; only a width change of more than 80 px (rotation, split view) does, and focus returns to the button that opened it. The page behind an open layer no longer scrolls.
  - The "Remember this text" checkbox is a full 44 px touch target, and the QR button now reports its open/closed state (`aria-expanded`).
  - The PromptPay warning is a polite live region, so screen readers announce it.
  - Focus rings have a solid-colour fallback for browsers without `color-mix()`.
- **Privacy and storage:**
  - A single warning is shown per session when the browser refuses `localStorage`, instead of failing silently.
  - An invalid or retired theme value left in storage is deleted instead of being reused.
- **Security:** the CSP now also restricts `base-uri` and `form-action` to the app itself.
- **Documentation:** corrected the network, manifest-colour and browser-support claims; added the shared-origin storage note; recorded the vendored library's source and checksum.

### v2.1 (2026-10-27)

- **Service Worker & Caching:**
  - Added cache-busting query strings (`?v=${self.APP_VERSION}`) on shell asset installation to bypass edge CDN caching.
  - Implemented Network-First navigation with offline cache fallback, so the HTML updates on the next open while offline support stays intact (JS/CSS change only with a version bump).
  - Removed unconditional `skipWaiting()` during install; activation now cleanly transitions on update reload without race conditions.
- **PromptPay & Input Processing:**
  - Added smart decimal comma disambiguation in amount input (distinguishes European decimal commas like `12,50` from thousands separators like `1,500`).
  - Added strict amount validation rejecting sub-satang values (e.g. `0.001`) and multiple decimals.
  - Added automatic normalization for pasted international Thai mobile numbers (`+66` / `66` 11-digit numbers auto-convert to standard domestic `0` format).
  - Fixed stale QR display: modifying input values now immediately hides the outdated QR code.
- **Privacy & Security:**
  - Added opt-in toggle (`#textRemember`) for Text mode storage; default is opt-out to prevent data retention on shared devices.
  - Implemented strict Content Security Policy (CSP) meta tag with SHA-256 hash for inline pre-paint script.
  - Converted QR download/share Blob generation to synchronous in-memory base64 decoding, removing network `fetch()` and CSP network constraints.
- **Accessibility & UX:**
  - Added modal dialog semantics (`role="dialog"`, `aria-modal="true"`) to settings drawer.
  - Added live region announcement (`role="status"`, `aria-live="polite"`) to PromptPay target warning banner.
  - Added horizontal safe-area insets (`env(safe-area-inset-*)`) for landscape displays and notched devices.
  - Dynamic iOS status bar style adjustment (`black-translucent` vs `default`) matching selected theme.
  - Dynamic document title and meta description updates when switching language (EN / TH).
- **Engineering & Standards:**
  - Added comprehensive `AGENTS.md` specifying architecture constraints, ES5 syntax enforcement, and EMVCo tag sequence compliance.
  - Restored full MIT License file for vendored `qrcode.js`.

## License

The app code is free to use. The `js/vendor/qrcode.js` library is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), Copyright © Kazuhiko Arase, under the MIT License. The PromptPay payload follows [kittinan/php-promptpay-qr](https://github.com/kittinan/php-promptpay-qr), itself inspired by [dtinth/promptpay-qr](https://github.com/dtinth/promptpay-qr).

Vendored copy: npm package [`qrcode-generator`](https://www.npmjs.com/package/qrcode-generator) **2.0.4**, file `dist/qrcode.js` (MIT; license text copied from the upstream GitHub repo, as the npm tarball ships no LICENSE file). SHA-256 of the vendored file: `79ec86f82856005b1c887905cfccfcfbec3821ca61c7fd5a952faa5f778f791c`. Treat it as read-only: to upgrade, diff the new npm tarball's `dist/qrcode.js` against this file and replace it wholesale — never hand-edit it.
