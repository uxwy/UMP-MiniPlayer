# UMP MiniPlayer

A small browser extension that gives you one compact player for everything playing in your browser.
Click the toolbar icon, see what's playing, and control it without switching tabs. The card's colors come
from the artwork itself.

**Works with:** YouTube, YouTube Music, Spotify Web Player and SoundCloud.

**Tested in:** Chrome, Edge, Brave and Firefox.

![UMP MiniPlayer](docs/screenshots/player.png)

## Features
- Previous, rewind 10s, play/pause, forward 10s, next, and a clickable progress bar
- Title, artist, source label and artwork, with long titles handled gracefully
- Background tinted from the artwork: muted, dark, always readable
- Artwork feathered into the card instead of sitting in a box
- Smooth transitions between tracks, soft open/close animation, respects reduced-motion settings
- Several sources at once: small dots switch between them, with a sliding marker
- Opens on whatever is playing; if nothing is, it reopens where you left off
- Controls are only enabled when the site really supports them (it won't pretend)
- Light on resources: no polling inside your tabs, only event listeners

![Multiple sources](docs/screenshots/multiple-sources.png)

## Install

This isn't on a browser store yet, so you install it by hand. It takes about a minute.

### Chrome, Edge, Brave (and other Chromium browsers)
1. Download this repository (**Code → Download ZIP**) and extract it somewhere permanent.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that **directly contains `manifest.json`**
   (the main folder, not `firefox/` and not `src/`).
4. Reload any YouTube, Spotify or SoundCloud tabs that were already open.

Don't delete the folder afterwards: the browser reads the extension from it.
To update, replace the files, press the reload icon on the extension's card, and reload your media tabs.
Needs a Chromium-based browser, version 111 or newer.

### Firefox (version 140 or newer)
The Firefox version lives in the **`firefox/`** folder.
1. Download this repository and extract it.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `firefox/manifest.json`.
4. Open the add-on's permissions (`about:addons` → UMP MiniPlayer → Permissions) and make sure it
   is allowed on the YouTube, Spotify and SoundCloud sites. Then reload your media tabs.

Firefox removes temporary add-ons when it closes, so you have to load it again next time.
A signed version that stays installed will be linked from the Releases page when it is available.

If the icon isn't visible in the toolbar, pin it from the puzzle-piece (Extensions) menu.

## Known limitations
- **Site changes can break things.** Spotify, SoundCloud and YouTube Music are read from the page's own
  structure, which those sites change without warning. If a title, artwork or button stops working,
  please [open an issue](../../issues) with the site name and what you see.
- **Spotify and SoundCloud seeking** goes through their own progress bars and is checked afterwards.
  If a site ignores it, the seek controls switch themselves off.
- **Previous/next** only works where the site offers it. On a single YouTube video, *Next* plays the top
  "Up next" suggestion.
- **Window shape and closing:** the browser owns the popup's corners and closes it when you click away,
  so the close fade only plays when you press Escape.
- Not affiliated with, or endorsed by, YouTube, Google, Spotify or SoundCloud.

## Privacy
The extension runs entirely on your computer. It sends nothing anywhere and has no accounts, analytics or
server. It reads what's playing from the pages you already have open, and downloads cover images from the
sites' own image servers to pick colors. The only thing it stores is the browser's temporary session storage,
which is cleared when you close the browser.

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

### Adding a site
1. Add `src/platforms/yoursite.js`. Follow the contract at the top of `src/platforms/base.js`.
2. Add a `content_scripts` entry for it in `manifest.json`.
3. Add its URL (and its image host) to `host_permissions`.
4. Rebuild the Firefox version (see below).

Nothing in the popup or background needs to change.

### The Firefox version
Firefox runs the background code differently from Chrome (as an event page rather than a service worker) and
uses its own `browser` API, so the `firefox/` folder is **generated** from the Chrome source:

```
python3 tools/build_firefox.py
```

Edit the code in `src/`, then rebuild. Don't edit files inside `firefox/` by hand, because a rebuild
overwrites them. The one exception is the add-on ID in `firefox/manifest.json`
(`browser_specific_settings.gecko.id`): set it once and rebuilds keep it.

### Layout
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
docs/screenshots/               README images
```

## Contributing
Bug reports and fixes are welcome, especially for site changes. Keep the UI independent of any one site:
site-specific code belongs in an adapter.

## License
[MIT](LICENSE). You're free to use, modify and share this code, including commercially, as long as you keep the
copyright notice and credit the original author, **uxwy**.
