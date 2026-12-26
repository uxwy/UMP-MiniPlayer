# UMP MiniPlayer

A small browser extension that gives you one compact player for everything playing in your browser. Click the toolbar icon, see what's playing, and control it without switching tabs. The card's colors come from the artwork itself.

**Works with:** YouTube, YouTube Music, Spotify Web Player, and SoundCloud.  
**Tested in:** Chrome, Edge, Brave, and Firefox.

See the [changelog](CHANGELOG.md) for what's new.

## Preview

The player opens in a **Compact view** for quick playback controls, and expands via the `•••` button to show album artwork, a wider progress bar with timestamps, and a like button.

### Firefox
<sub>Firefox renders the extension popup with native rounded window corners.</sub>

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="screenshots/player_card_1.png" alt="Firefox Compact View" width="320"><br>
      <sub><b>Compact view</b></sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="screenshots/player_card_2.png" alt="Firefox Expanded View" width="320"><br>
      <sub><b>Expanded view</b></sub>
    </td>
  </tr>
</table>

### Chrome & Chromium
<sub>Chromium browsers enforce sharp rectangular corners on extension popups.</sub>

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="screenshots/player_card_3.png" alt="Chrome Compact View" width="320"><br>
      <sub><b>Compact view</b></sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="screenshots/player_card_4.png" alt="Chrome Expanded View" width="320"><br>
      <sub><b>Expanded view</b></sub>
    </td>
  </tr>
</table>

## Features
- **Full playback controls:** Previous, rewind 10s, play/pause, forward 10s, next, and a clickable progress bar.
- **Adaptive artwork styling:** Muted, dark background tinted directly from the cover art with feathered edges—always readable.
- **Smooth animations:** Soft crossfades between tracks and smooth open/expand transitions (respects system reduced-motion settings).
- **Expanded view (`•••`):** Adds elapsed/total time and a like button for Spotify, YouTube, YouTube Music, and SoundCloud (shown only when supported).
- **Hover volume:** Speaker icon reveals a slim volume slider and mute toggle.
- **Multi-source switching:** Small indicator dots with a sliding marker let you switch when multiple tabs are playing.
- **Smart state & honest controls:** Opens on whatever is currently playing (or where you left off), and disables buttons when a site doesn't support them (it won't pretend).
- **Light on resources:** Uses event listeners instead of polling inside your tabs.

<div align="center">
  <table>
    <tr>
      <td align="center" valign="top">
        <img src="screenshots/multi-source-compact.png" alt="Multi-source Compact View" width="320">
      </td>
      <td align="center" valign="top">
        <img src="screenshots/multi-source-expanded.png" alt="Multi-source Expanded View" width="320">
      </td>
    </tr>
  </table>
  <sub><b>Multi-source switching:</b> indicator dots in the top-right let you switch between active media tabs in both views.</sub>
</div>




## Install

Firefox users can install directly from Firefox Add-ons. For Chrome, Edge, and Brave, manual installation takes about a minute.

### Chrome, Edge, Brave (and other Chromium browsers v111+)
1. Download this repository (**Code → Download ZIP**) and extract it somewhere permanent.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that **directly contains `manifest.json`** (the root folder, not `firefox/` or `src/`).
4. Reload any YouTube, Spotify, or SoundCloud tabs that were already open.

> **Note:** Keep the extracted folder where it is, as the browser reads the extension directly from it. To update later, replace the files, click the reload icon on the extension card, and refresh your media tabs.

### Firefox (v140+)
**[Install from Firefox Add-ons](https://addons.mozilla.org/addon/ump-miniplayer/)**: click **Add to Firefox**, then allow permissions for the sites you use. Updates happen automatically.

If media isn't detected, open `about:addons` → **UMP MiniPlayer** → **Permissions**, ensure access is enabled for YouTube, Spotify, and SoundCloud, and reload those tabs. If the icon is hidden, pin it from the toolbar's puzzle-piece (Extensions) menu.

## Known limitations
- **Site changes can break things:** Spotify, SoundCloud, and YouTube Music are read from the page's own structure, which can change without warning. If a title, artwork, or button stops working, please [open an issue](../../issues) with the site name and what you see.
- **Spotify and SoundCloud seeking:** Scrubbing goes through the site's own progress bar and is verified afterwards. If a site ignores it, the seek controls switch themselves off.
- **Previous / Next behavior:** Only enabled where the site offers it. On a standalone YouTube video, *Next* plays the top "Up next" suggestion.
- **Window shape and closing:** The browser controls the popup's corners and closes it automatically when you click away, so the close fade animation only plays when pressing `Esc`.
- Not affiliated with or endorsed by YouTube, Google, Spotify, or SoundCloud.

## Privacy
The extension runs entirely locally on your computer. It sends no data anywhere and uses no accounts, analytics, or external servers. It reads playback state from your open tabs and fetches cover art from the sites' own image servers solely to sample colors. The only data saved is in your browser's temporary session storage, which clears automatically when you close the browser.

## Contributing
Bug reports and pull requests are welcome—especially when a site layout changes and breaks a control. Developer notes (code structure, adding a site, building the Firefox version) are available in [DEVELOPING.md](DEVELOPING.md).

## License
[MIT](LICENSE). You're free to use, modify, and share this code—including commercially—as long as you keep the copyright notice and credit the original author, **uxwy**.
