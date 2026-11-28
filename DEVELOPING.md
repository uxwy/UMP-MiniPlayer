# Developing UMP MiniPlayer

Notes for anyone who wants to understand, change or extend the code.

## How it works
```
site adapter --> content.js --> background.js <-- popup.js
(one per site)   (events)       (sessions,        (only
                                 colors)           renders)
```
- **Platform adapters** (`src/platforms/`) are the only code that knows about a specific site.
- **`content.js`** is generic: it listens for media events, builds one normalized state and sends it.
- **`background.js`** keeps one session per tab, chooses which to show, and extracts the artwork palette.
- **The popup** never touches site specifics. It only renders the normalized state.

Normalized state:
```js
{
  source, sourceLabel, title, artist, artwork, mediaId,
  isAd, playing, tabId, palette: { c1, c2 },
  position: { currentTime, duration, rate, at },
  controls: { playPause, seek, previous, next }
}
```

## Adding a site
1. Add `src/platforms/yoursite.js`. Follow the contract at the top of `src/platforms/base.js`.
2. Add a `content_scripts` entry for it in `manifest.json`.
3. Add its URL (and its image host) to `host_permissions`.
4. Rebuild the Firefox version (see below).

Nothing in the popup or background needs to change.

## The Firefox version
Firefox runs the background code differently from Chrome (as an event page rather than a service worker) and
uses its own `browser` API, so the `firefox/` folder is **generated** from the main source:

```
python3 tools/build_firefox.py      (Windows: py tools/build_firefox.py)
```

Edit the code in `src/`, then rebuild. Don't edit files inside `firefox/` by hand, because a rebuild
overwrites them. The add-on ID and minimum Firefox version live in `tools/firefox_settings.json`.
It needs Python 3.8+ and nothing else, and the output is identical every time. Full details are in
[BUILD_FIREFOX.md](BUILD_FIREFOX.md).

## Testing your changes
**Chrome, Edge, Brave:** open `chrome://extensions` (or `edge://extensions`, `brave://extensions`), turn on
**Developer mode**, click **Load unpacked** and select the main folder (the one with `manifest.json`).
After each change, press the reload icon on the extension's card and reload your media tabs.

**Firefox:**
1. Rebuild first, so `firefox/` matches your changes.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `firefox/manifest.json`.
4. Make sure the add-on is allowed on the YouTube, Spotify and SoundCloud sites
   (`about:addons` → UMP MiniPlayer → Permissions), then reload your media tabs.

Firefox removes temporary add-ons when it closes, so you have to load it again next time.

## Layout
```
manifest.json                   Chrome / Edge / Brave manifest
icons/                          toolbar icons
src/platforms/                  one adapter per site + shared helpers (base.js)
src/content/content.js          generic detection and commands
src/background/background.js    sessions, which source to show
src/background/palette.js       artwork -> muted palette
src/popup/                      the player card
firefox/                        generated Firefox version (see above)
tools/build_firefox.py          builds firefox/ from src/
tools/firefox_settings.json     Firefox add-on ID and minimum version
BUILD_FIREFOX.md                build instructions for add-on reviewers
docs/screenshots/               README images
```

## Contributing
Keep the UI independent of any one site: site-specific code belongs in an adapter.
When you change the main code, rebuild `firefox/` and include it in the same commit.
