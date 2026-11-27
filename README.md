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

## Contributing
Bug reports and fixes are welcome, especially when a site changes and something stops working.
Developer notes (code structure, adding a site, building the Firefox version) are in
[DEVELOPING.md](DEVELOPING.md).

## License
[MIT](LICENSE). You're free to use, modify and share this code, including commercially, as long as you keep the
copyright notice and credit the original author, **uxwy**.
