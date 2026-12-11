# Počítadlo piv

Read `HANDOFF.md` first — it describes the app, data model, code map, past decisions and how to deploy.

- Static site, no build: `index.html` (markup), `css/style.css`, `js/*.js` (plain scripts sharing globals, load order in `index.html`), `manifest.webmanifest`, `sw.js`, icons. `worker/` is the Cloudflare Worker (deployed separately).
- UI text is Czech; keep correct Czech plurals (`piv(n)`) and decimal commas (`dec()`).
- No `alert/confirm/prompt` — use the in-page sheets and `tapTwice`.
- After changing any app file, bump `BUILD.v` and set `BUILD.date` in `js/version.js` (also the service worker's cache name), then commit and push (GitHub Pages serves `main` / root). A new file also goes into `APP`/`FILES` in `sw.js`.
