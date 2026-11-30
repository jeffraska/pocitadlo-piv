# Počítadlo piv

Read `HANDOFF.md` first — it describes the app, data model, code map, past decisions and how to deploy.

- Static site, no build: `index.html` (all HTML/CSS/JS), `manifest.webmanifest`, `sw.js`, icons.
- UI text is Czech; keep correct Czech plurals (`piv(n)`) and decimal commas (`dec()`).
- No `alert/confirm/prompt` — use the in-page sheets and `tapTwice`.
- After changing any cached file, bump `CACHE` in `sw.js`, then commit and push (GitHub Pages serves `main` / root).
