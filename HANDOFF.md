# Počítadlo piv — handoff

A mobile-first beer counter for one evening at the pub, built in a Claude chat and handed over to
continue in Claude Code. Everything here is a static site: no build step, no dependencies, no backend.

- **Language of the UI:** Czech (the owner is Czech). Code comments are in English.
- **Owner's GitHub Pages target:** public repo `pocitadlo-piv`, Pages from `main` / root →
  `https://<username>.github.io/pocitadlo-piv/`
- **Also published (older, separate copy):** a public claude.ai artifact "Počítadlo piv"
  (`https://claude.ai/artifact/37ha3j7VS1a1ky4Br2DCzJ`). It uses an `icons/` sub-folder layout and
  cannot be installed as a PWA (sandboxed frame). GitHub Pages is now the main home.

## Files

| File | What it is |
|---|---|
| `index.html` | Markup only (all screens and dialogs) + the `<script>` tags in load order. |
| `css/style.css` | All styles. |
| `js/version.js` | **`BUILD = { v, date }` — bump on every change** (see Deploying). Shown in Více / start screen; also the service worker's cache name. |
| `js/*.js` | The app, split by area (see Code map). Plain scripts, **not modules**: they share globals and run in the order of the `<script>` tags, so top-level code may only use things from the same or earlier files. |
| `manifest.webmanifest` | PWA manifest (name, colours, icons, `display: standalone`). |
| `sw.js` | Service worker: page, `css/` and `js/` network-first (they always update together) with cached fallback; icons, manifest and QR libraries cache-first. Cache name = `pocitadlo-piv-v<BUILD.v>` via `importScripts('js/version.js')`; a new file must be added to `APP`/`FILES`. |
| `jsqr.js` | jsQR 1.4.0 (Apache-2.0), minified with esbuild, global `jsQR`. QR decoder for the in-app scanner where `BarcodeDetector` is missing (iPhone); loaded on demand. |
| `worker/` | Cloudflare Worker + D1 that stores the table's encrypted summaries (`index.js`, `schema.sql`, `wrangler.toml`). **Not** part of the Pages site; deployed separately with wrangler (see below). |
| `qrcode.js` | qrcode-generator 2.0.4 (MIT), global `qrcode`. Loaded on demand for the invite QR code. |
| `icon.svg` | Source icon (foamy beer mug on dark brown). Also used as the favicon. |
| `icon-32/180/192/512.png`, `maskable-512.png` | Rendered from `icon.svg` (`rsvg-convert -w N -h N icon.svg -o icon-N.png`). Full-bleed background, so it also works as maskable. |

Icons, manifest, `sw.js` and the QR libraries sit at the repo root; the app's own code is in `css/` and `js/` (split from one
2 600-line `index.html` in 2026-12).

## What the app does

**Layout:** the session screen is split into tabs with a bottom nav (`#tabs`, `showTab()`; panes are
`#mainView .pane[data-pane]`): **Teď** = counter ring, main buttons, current beer, table card, toilet, pub rule,
"Ukončit sezení" · **Statistiky** = stat tiles + all graphs · **Piva** = beer list, add earlier / delete last,
edit arrival · **Více** = menu (share with wife, table with friends, history, settings, install)
+ "Smazat sezení". The start screen keeps only the two start buttons plus a small Stůl / 📷 Skenovat / Historie row.
Keep the Teď tab short — new features go to the other tabs unless they're needed while drinking.

**Back button / gesture (Android):** each open dialog (`.modal`) gets a history entry via a `MutationObserver`
on the dialogs' `class`; Back closes the topmost one through `CLOSERS[id]` (scanner also stops the camera,
history detail goes back to the list first). Closing with the dialog's own button drops the entry with
`history.go(-n)` (popstate ignored via `ignorePops`). A tab other than Teď has one entry too, so Back goes to
Teď before leaving the app. **New dialogs must use `class="modal"` and get an entry in `CLOSERS`.**

- **Session flow:** start screen → "🚶 Dorazil jsem, čekám na pivo" (arrived, waiting) or
  "🍺 Už mám pivo" (already have one), with an editable start time.
- **While drinking:** "✓ Dopito → další pivo" (finish + start next) and "✓ Dopito, nové zatím nemám"
  (finish, go on a break). **On a break:** "🍺 Mám nové pivo" / "Mám ho už dřív… nastavit čas".
- **Big counter** with a ring = progress of the current beer vs. the average beer time (red when slower).
- **Stat tiles with 270° gauges:** avg per beer, beers/hour, session time, avg break, time with / without beer (%),
  fastest, slowest. Each gauge has a "z …" (out of …) scale note.
- **Small beer (0,3 l):** "Je to malé / Je to velké" switch on the current-beer card; "Malé pivo (0,3 l)" checkbox when
  adding or editing a beer. The next beer keeps the size of the previous one. Counts, pace, pub rule and beer times
  count pieces; the counter label and share text show litres and "z toho N malá"; the ‰ estimate uses 0,6× the
  alcohol for a small beer. Not sent to the table.
- **Toilet counter** ("💧 +1 Čůrání"): count, time since last, "rozčůráno po pivu #N", avg interval,
  beers per visit; add earlier / remove last. Toilet visits do **not** stop the beer timer (owner's explicit wish).
- **Pub rule gauge (hospodské pravidlo):** `hours in pub × 2 + 1 = beers`. Target grows continuously;
  within ±0,5 beer = "platí" (green), behind = orange, ahead = blue. Shows when the next beer is "due":
  exactly by the rule, `arrival + beers / 2 h` (the ±0,5 tolerance is only for the colour; it used to be
  `(beers − 0,5) / 2`, which showed every deadline 15 min early — a user reported it).
  After the session ends it shows a final verdict instead of advice. (It was briefly implemented the
  other way round — `beers × 2 + 1 = hours` — the owner corrected it.)
- **End session** ("⏹ Ukončit sezení"): sheet with end time + checkbox "count the beer in hand as finished"
  (default ticked). Everything freezes at the end time (`nowT()`); resume / edit end time / start new session.
- **Graphs (hand-drawn SVG, no libraries):**
  1. "Kdy vystřízlivím 🥴" — estimated ‰ over time (Widmark), solid = so far, dashed = projection with slow
     elimination 0,10 ‰/h, faint line = 0,15 ‰/h; "now" marker, green 0 ‰ point. Uses real time even after
     the session ended. Settings sheet (⚙️): weight, sex, beer strength (10°/11°/12°/14°), stored in
     `localStorage['beerCounter.settings']`. Must keep the warning: rough estimate, 0,0 ‰ is the legal limit
     for driving in CZ, never use it to decide about driving.
  2. "Průběh sezení" — timeline: beers (amber, numbered), no-beer gaps (grey-brown), toilet dots (blue). Tap for tooltips.
  3. "Čas na pivo" — bar per beer + dashed average; current beer as a dimmer "teď" bar.
- **Beer list ("Piva")** at the bottom: **newest first** (owner reverted an oldest-first change), with every
  wait/break row ("čekání na první pivo", "pauza", "pauza do konce"), the beer in hand, Edit / Remove per beer.
- **Corrections:** every change shows a toast with **ZPĚT** (undo, snapshot-based); "Smazat poslední" (removes the beer
  in hand first, if any — it used to delete the last finished one, so the beer in hand looked like it "became" it);
  edit any beer's start/finish; add a past beer; edit arrival / current-beer start / end time.
- **Share with wife** ("📤 Poslat manželce"): editable Czech summary text → system share only
  (WhatsApp / SMS / e-mail / copy buttons removed on purpose); "Sdílet jako obrázek" draws a tall report card on a canvas (count ring, status line,
  10 stat tiles, toilet card, per-beer bars, timeline) and shares it, or shows it for long-press saving.
- **History (📚 Historie a statistiky):** "🍺 Uložit a začít nové sezení" moves the ended session into the
  history (undoable). The history sheet shows all-time tiles (beers total / per session, record, fastest beer,
  avg per beer, best pace for sessions ≥ 1 h, avg / total time, pub rule met X× of N, toilet), a "beers per
  session" bar chart (last 30, amber = rule met), and a list grouped by month (newest first). Tap a session →
  detail (stats, timeline, beers) with "Smazat z historie" (tapTwice + undo). An ended but not yet saved
  current session is shown as "aktuální". "Smazat sezení" still deletes without saving.
- **Table with friends (👥 Stůl s přáteli):** an encrypted mailbox on **ntfy.sh** (free public pub/sub, no account).
  "Vytvořit stůl" makes a random table id + password; invite link `…/#stul=<id>.<password>` (the `#` part never
  reaches a server), shown as QR code and link text with the system share button only (no WhatsApp / copy). Opening the link shows a join sheet (name).
  - Topic `https://ntfy.sh/pocitadlo-piv-<id>`. Each message is `v1.<iv>.<ciphertext>` — AES-GCM with a key from
    PBKDF2(password, salt `pocitadlo-piv/<id>`, 100 000 × SHA-256). ntfy.sh only sees scrambled text.
  - Payload = small summary from `myShare()` + `uid` (random per phone, `beerCounter.uid`): name, count, current
    beer start, session start/end, last finish, toilet count. `{ uid, left: true }` when leaving.
  - Receiving: one `EventSource` on `/sse?since=12h` (then `since=<last id>` on reconnect). ntfy.sh keeps messages
    12 h, so a phone that opens the app sees everyone's latest state even if their phones were locked — this is
    why it replaced Trystero (WebRTC needed both phones awake at once; iPhones freeze web apps in background).
  - Sending: changes grouped for 1,5 s; flushed on `visibilitychange` hidden / `pagehide`; one re-send on every
    app start and when coming back after > 15 min. No timers in the background.
  - **Limits (ntfy.sh anonymous, checked 2026-12):** 250 messages / day **per IP** (people on one pub Wi-Fi share
    it), 12 h retention, 4 kB per message. HTTP 429 is shown in the card status.
  - Card "U stolu" (Teď tab or start screen): leaderboard, what each person is doing, pace (after 15 min),
    pub-rule badge, "zpráva před X min" when data is older than 5 min (dimmed after 45 min). Others' data is
    validated and HTML-escaped; cached in `beerCounter.roomPeers`.
  - Payload also carries `avg` and `fast` (average / fastest beer, ms); older clients don't send them.
  - **Table stats:** summary line under the card list (total, per head, how many drinking now) and
    "📊 Statistiky stolu" sheet (`renderTableStats`): total, per head, most beers, best pace (≥ 15 min),
    fastest beer, slowest average, table pace, longest in pub, pub rule met X of N, toilet total + most;
    horizontal bars of beers per person coloured by pub-rule state. Live-updates while open.
  - **Permanent store (Cloudflare):** `STORE` = `https://pocitadlo-piv.jeffraska.workers.dev` (Worker `worker/index.js`
    + D1 database `pocitadlo-piv`). Every send goes to ntfy.sh **and** `PUT /t/<table>/<uid>` (same encrypted text);
    leaving = `DELETE`. The app loads `GET /t/<table>` on start, on return to the app and every 30 s while open, so a
    full ntfy.sh limit or its 12 h memory doesn't matter any more. A phone's row can only be changed with its secret
    `X-Key` (`beerCounter.wkey`, only a hash is stored). Limits against abuse (the address is public): 120 requests /
    min per IP (rate-limit binding), 40 new rows / day per IP, 60 people per table, ~6 kB per row, browsers only from
    `ORIGINS` (GitHub Pages + localhost:8765 for testing); a daily cron deletes rows not updated for 30 days.
    On the free plan a used-up limit only makes requests fail until the next day — no bill. **Personal history is
    not stored there on purpose** (owner decided, 2026-12). Setting `STORE = ''` switches back to ntfy.sh only.
  - Testing locally: app on `localhost:PORT`, invite link on `127.0.0.1:PORT` (different storage = different
    person). Closing a test tab kills it harder than locking a phone — wait ~2 s after a tap before closing.
- **Live read-only sharing for the wife: removed on purpose** (owner found it useless, 2026-12). It existed
  briefly as a separate `#sleduj=` ntfy channel with a viewer screen; don't bring it back unless asked.
- **Export / Import: removed on purpose** (owner's request, 2026-12). There is no backup or transfer of data
  between browsers / phones any more; don't bring it back unless asked.
- **In-app QR scanner (📷):** start screen row and the table sheet. Camera via `getUserMedia` (back camera),
  decoded with the browser's `BarcodeDetector` when it supports `qr_code` (Android Chrome), else the bundled
  `jsqr.js` (iPhone). Only invite links (`#stul=…`) are accepted; then the normal join sheet opens. Camera stops
  on success, close, or when the app goes to the background. Why it exists: on iPhone a QR scanned with the
  Camera app always opens in Safari, whose storage is separate from the home-screen app — so the join sheet
  in Safari tells iPhone users to open the app and scan there instead.
- **Opening links in the installed app:** manifest has `id`, `handle_links: "preferred"` and
  `launch_handler.client_mode: ["navigate-existing", "auto"]`. Android Chrome (installed WebAPK) usually opens
  in-scope links — including scanned invite links — in the app; iOS has no way to do this.
- **PWA:** installable when served over https (GitHub Pages). Own "📲 Nainstalovat" button appears on
  `beforeinstallprompt`. iPhone: Safari → Sdílet → Přidat na plochu.

## Data model

```js
// localStorage['beerCounter.v2']
state = {
  active: true,          // a session exists (false = start screen)
  start: ms | null,      // arrival time (may be before the first beer)
  cur: ms | null,        // start of the beer in hand; null = no beer in hand (break / waiting)
  end: ms | null,        // session ended at (stats freeze here); null = running
  curSm: true | undefined,     // the beer in hand is small (0,3 l)
  beers: [{ s: ms, e: ms, sm?: true }],   // finished beers (sort with sorted()); sm = small 0,3 l
  pees: [ms],            // toilet visits
}
```

```js
// localStorage['beerCounter.history'] — finished sessions, oldest first
archive = [{ start: ms, end: ms, beers: [{ s, e }], pees: [ms] }]
```

- Table: `beerCounter.room` = `{ id, key }`, `beerCounter.name`, `beerCounter.uid`, `beerCounter.roomPeers` = `{ uid: summary + seen }`.
- Undo snapshots (`snapshot()`) hold `{ state, archive }`.
- `beerCounter.v1` (old: list of finish times) is migrated on load. Sessions saved without `start` get
  `start = first beer start` on load.
- Each browser / origin has its own storage — moving between the local file, the artifact and GitHub Pages
  is not possible (export / import was removed).

## Code map (`js/`, in load order)

`version.js` → `core.js` (state, helpers, gauges, pub rule, settings, alcohol) → `render.js` (main screen, list, tabs)
→ `charts.js` → `actions.js` (validation, undo toast, tapTwice, time editor, beer + toilet actions) → `share.js`
(share text/picture, saveFile, settings sheet) → `history.js` → `table.js` (ntfy.sh + Cloudflare store, table stats,
scanner) → `app.js` (end/resume, Back button, version/update check, PWA, startup). In detail:

`load/save` → time helpers (`fmt`, `clock` (cs-CZ), `toHM`, **`fromHM`**, `pl`/`piv` Czech plurals, `dec`
decimal comma) → `sessionStart`, `isEnded`, `nowT` → gauges (`setGauge`) → pub rule (`ruleCheck`, `hm`) →
settings + `bacModel` (Widmark) → `render()` (runs every second) → `renderList()` → `renderCharts()`
(+ `renderSober()`; every 15 s and on change) → validation (`checkBeer`, `checkCurStart`, `checkPee`) →
toast/undo (`act(msg, fn)` snapshots state first) → `tapTwice` confirmation → time sheet (`openTimeModal`,
`resolveModalTimes`, day hints) → actions → toilet → share (`sessionStats`, `shareSummary`, `drawReportCard`)
→ `saveFile` → history (`archiveCurrent`, `sessSummary`, `renderHistory`, `renderHistDetail`) → table (`seal`/`unseal`, `roomConnect` (SSE), `publish`/`roomPush`, `myShare`, `renderTable`, `openRoomSheet`, `checkInviteLink`, scanner `openScanner`/`scanFrame`/`onScanned`) → end/resume → PWA (service worker registration, install button).

## Decisions & gotchas (learned the hard way)

- **No `alert/confirm/prompt`.** Mobile file viewers and sandboxed frames block them silently. Use `tapTwice`
  (button turns red "Jistě?", second tap within 3 s) and in-page sheets.
- **Time inputs are minute-precision, and the day is inferred** in `fromHM(hm, ref)`: today, unless that is
  > 6 h after `ref` (→ yesterday) or ≥ 18 h before it (→ tomorrow). A start time is resolved relative to its
  finish time. "This minute" means exactly `Date.now()`. A day hint ("Dnes / Včera …", red when not today or in
  the future) is shown under every time field. (A past beer once landed on yesterday — that was the bug.)
- **Web Share must be called directly from the tap** — the report image is pre-rendered when the share sheet
  opens, otherwise the browser refuses. Fallback: show the image for long-press save.
- `saveFile()` uses the claude.ai `downloads` capability when present (artifact hosting), otherwise a
  normal `<a download>`. On GitHub Pages it is the normal path.
- Czech grammar: `piv(n)` → 1 pivo / 2–4 piva / 5+ piv; after a decimal number always "piva".
- Colours: amber `#f5a623` = beer, `#857049` = without beer, `#7cc4e8` = toilet, red `#e5533d` = over/slow,
  green `#6cc070` = OK. Dark brown UI (`--bg #1a1206`, `--card #2a1e0c`).
- Removed on purpose — don't bring back unless asked: "Beers over time" cumulative chart,
  "Hardcore statistiky" (funny comparison tiles; owner called them bullshit), beer price setting.

## Testing

There is no test suite in the repo. During development every change was checked in headless Chrome with
Playwright (`python3` + `playwright`, `locale='cs-CZ'`, `timezone_id='Europe/Prague'`): seed
`localStorage['beerCounter.v2']` with a session, reload, click through, assert texts, collect `pageerror`s,
and screenshot at 375 px width. Worth adding as `tests/` if the app keeps growing. Key scenarios:
waiting → first beer → break → next beer; end with/without counting the beer in hand; resume; add past beer
(including around midnight); share text; report image draws in all states;
PWA served from a sub-path (`/pocitadlo-piv/`) — manifest OK, service worker active, works offline.

## Deploying (GitHub Pages)

```powershell
git init -b main; git add .; git commit -m "Počítadlo piv"
gh repo create pocitadlo-piv --public --source . --push
gh api -X POST repos/{owner}/pocitadlo-piv/pages -f "source[branch]=main" -f "source[path]=/"
```

For later updates: change files, **bump `BUILD.v` and set `BUILD.date` in `js/version.js`**, commit, push. Installed
apps load the new page and scripts on next online launch (network-first); an open app offers "🔄 Aktualizovat na
verzi N" in Více / on the start screen (it fetches the deployed `js/version.js` on start and every 10 min on return).

### Worker (Cloudflare)

```powershell
cd worker
npx wrangler@4 login                         # once, opens the browser
npx wrangler@4 deploy                        # after changing index.js / wrangler.toml
npx wrangler@4 d1 execute pocitadlo-piv --remote --file schema.sql   # schema (already done)
npx wrangler@4 dev --port 8787               # local test; set STORE to http://127.0.0.1:8787 meanwhile
```

Local dev first needs `npx wrangler@4 d1 execute pocitadlo-piv --local --file schema.sql`. Changing the app's site
address means updating `ORIGINS` in `wrangler.toml` and redeploying.

## Ideas the owner may ask for next

- Optional sync of the hosted claude.ai artifact with the GitHub version (or retire the artifact).
