(function (chrome) {
'use strict';
// ---- palette.js (merged for Firefox) ----
/**
 * Artwork -> muted background palette.
 *
 * Runs in the service worker (OffscreenCanvas), so the popup opens with the
 * colors already known. Fetching from here is allowed cross-origin because the
 * manifest grants host permissions for the image CDNs.
 *
 * Method: shrink the image to 32x32, bucket pixels by hue weighted by how
 * colorful they are (so a red cover with a big black border is still "red"),
 * take the strongest hue as the identity, then *mute* it: low saturation and
 * a fixed dark lightness band so white text always stays readable.
 */

const SIZE = 32;
const BUCKETS = 12;

const NEUTRAL = { c1: '#1d1e22', c2: '#2a2c33' };

async function extractPalette(url) {
  const res = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob, {
    resizeWidth: SIZE,
    resizeHeight: SIZE,
    resizeQuality: 'medium',
  });
  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(SIZE, SIZE);
  } else {
    canvas = document.createElement('canvas'); // event pages are real documents
    canvas.width = canvas.height = SIZE;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return paletteFromPixels(ctx.getImageData(0, 0, SIZE, SIZE).data);
}

// ---- Pure functions (unit-testable) ---------------------------------------

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hslToHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const to = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const hueDistance = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

function paletteFromPixels(data) {
  const buckets = Array.from({ length: BUCKETS }, () => ({ w: 0, x: 0, y: 0, s: 0, l: 0 }));
  let count = 0;
  let sumL = 0;
  let sumChroma = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    count++;
    sumL += l;
    if (l < 0.07 || l > 0.96) continue; // near-black / near-white carry no identity
    const w = s * (1 - Math.abs(2 * l - 1)); // how colorful this pixel really is
    if (w < 0.02) continue;
    const b = buckets[Math.floor((h / 360) * BUCKETS) % BUCKETS];
    const rad = (h * Math.PI) / 180;
    b.w += w;
    b.x += Math.cos(rad) * w;
    b.y += Math.sin(rad) * w;
    b.s += s * w;
    b.l += l * w;
    sumChroma += w;
  }

  if (count === 0) return { ...NEUTRAL };
  const avgL = sumL / count;

  // Essentially grayscale artwork: a quiet cool gray whose depth follows the image.
  if (sumChroma / count < 0.03) {
    const l1 = clamp(0.12 + avgL * 0.12, 0.14, 0.22);
    return { c1: hslToHex(220, 0.06, l1), c2: hslToHex(220, 0.06, l1 + 0.06) };
  }

  const ranked = buckets
    .map((b) => ({
      ...b,
      hue: ((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360,
      sat: b.w ? b.s / b.w : 0,
      light: b.w ? b.l / b.w : 0,
    }))
    .filter((b) => b.w > 0)
    .sort((a, b) => b.w - a.w);

  const top = ranked[0];
  const l1 = clamp(0.14 + top.light * 0.12, 0.15, 0.23);
  const s1 = clamp(top.sat * 0.45, 0.1, 0.34);

  // Second tone: another strong, clearly different hue if there is one,
  // otherwise a gentle shift of the first so the background still has depth.
  const second = ranked.find((b) => b !== top && b.w >= top.w * 0.3 && hueDistance(b.hue, top.hue) >= 35);
  const h2 = second ? second.hue : (top.hue + 10) % 360;
  const s2 = second ? clamp(second.sat * 0.45, 0.08, 0.34) : s1 * 0.85;

  return {
    c1: hslToHex(top.hue, s1, l1),
    c2: hslToHex(h2, s2, l1 + 0.07),
  };
}

// ---- background.js ----
/**
 * Background service worker: the session registry.
 *
 * Holds one entry per tab that reports media. MV3 service workers get
 * terminated when idle, so the registry is mirrored in chrome.storage.session
 * (in-memory, cleared on browser exit) and reloaded lazily.
 *
 * Active-session policy ("avoid unpredictable switching"):
 *   0. a source the user picked in the popup stays selected until it ends, or
 *      until a *different* source starts playing (that is a new interaction);
 *   1. otherwise keep the current active session while it is still playing;
 *   2. otherwise prefer a playing session, most recently started first;
 *   3. otherwise the most recently active (paused) session.
 */


const SESSIONS_KEY = 'ump.sessions';
const ACTIVE_KEY = 'ump.activeId';
const PIN_KEY = 'ump.pinnedId';
const VIEWED_KEY = 'ump.viewedId';
const PALETTE_CACHE_MAX = 40;

let sessions = {};
let activeId = null;
let pinnedId = null;
let viewedId = null; // the source the popup last showed: "where the user left"

const paletteCache = new Map(); // artwork url -> palette
const extracting = new Set(); // urls being extracted right now

const ready = (async () => {
  const stored = await chrome.storage.session.get([SESSIONS_KEY, ACTIVE_KEY, PIN_KEY, VIEWED_KEY]);
  sessions = stored[SESSIONS_KEY] || {};
  activeId = stored[ACTIVE_KEY] ?? null;
  pinnedId = stored[PIN_KEY] ?? null;
  viewedId = stored[VIEWED_KEY] ?? null;
})();

function persist() {
  return chrome.storage.session.set({
    [SESSIONS_KEY]: sessions,
    [ACTIVE_KEY]: activeId,
    [PIN_KEY]: pinnedId,
    [VIEWED_KEY]: viewedId,
  });
}

/**
 * Which source should the popup show when it opens?
 *  - something is playing  -> a playing source (the one you were on if it is
 *    playing, else the current one if playing, else the most recently started);
 *  - nothing is playing    -> exactly where you left off.
 */
function applyOpenPolicy() {
  const playing = Object.values(sessions).filter((s) => s.playing);

  if (playing.length) {
    const isPlaying = (id) => id != null && sessions[id] && sessions[id].playing;
    let pick = null;
    if (isPlaying(viewedId)) pick = viewedId;
    else if (isPlaying(activeId)) pick = activeId;
    else pick = playing.sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0))[0].tabId;
    pinnedId = null;
    activeId = pick;
  } else if (viewedId != null && sessions[viewedId]) {
    activeId = viewedId;
    pinnedId = viewedId; // hold it there while nothing plays
  } else {
    pinnedId = null;
    activeId = chooseActive();
  }
  return persist();
}

function chooseActive() {
  if (pinnedId != null && sessions[pinnedId]) return pinnedId;
  pinnedId = null;

  const current = activeId != null ? sessions[activeId] : null;
  if (current && current.playing) return activeId;

  const list = Object.values(sessions);
  if (list.length === 0) return null;

  list.sort((a, b) => {
    if (a.playing !== b.playing) return a.playing ? -1 : 1;
    return (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0);
  });
  return list[0].tabId;
}

function signature(s) {
  return s
    ? JSON.stringify([s.title, s.artist, s.artwork, s.mediaId, s.isAd, s.playing, s.position.duration, s.controls])
    : null;
}

// ---- Palette --------------------------------------------------------------

function rememberPalette(url, palette) {
  paletteCache.set(url, palette);
  if (paletteCache.size > PALETTE_CACHE_MAX) paletteCache.delete(paletteCache.keys().next().value);
}

function extractFor(url) {
  if (extracting.has(url)) return;
  extracting.add(url);

  extractPalette(url)
    .then((palette) => {
      rememberPalette(url, palette);
      return palette;
    })
    // Unreadable artwork: show a neutral background instead of waiting forever.
    .catch(() => ({ ...NEUTRAL, fallback: true }))
    .then(async (palette) => {
      extracting.delete(url);
      await ready;
      let touched = false;
      for (const s of Object.values(sessions)) {
        if (s.artwork === url && !s.palette) {
          s.palette = palette;
          touched = true;
        }
      }
      if (touched) await persist();
    });
}

// ---- Registry -------------------------------------------------------------

async function handleUpdate(tabId, state, { quiet = false } = {}) {
  const prev = sessions[tabId];
  const now = Date.now();
  const changed = signature(prev) !== signature(state);

  // A different source starting to play is a new interaction: drop a stale pin.
  if (!quiet && state.playing && !(prev && prev.playing) && pinnedId !== null && pinnedId !== tabId) {
    pinnedId = null;
  }

  // Keep the palette while the artwork is unchanged, so nothing flashes.
  let palette = prev && prev.artwork === state.artwork ? prev.palette : undefined;
  if (!palette && state.artwork) palette = paletteCache.get(state.artwork);

  sessions[tabId] = {
    ...state,
    tabId,
    updatedAt: now,
    // Becomes "recent" the moment it starts playing.
    lastPlayedAt: state.playing && !(prev && prev.playing) ? now : (prev ? prev.lastPlayedAt : now),
    palette,
  };
  if (state.artwork && !palette) extractFor(state.artwork);

  activeId = chooseActive();
  // A quiet refresh with nothing new skips the write, so the popup isn't redrawn for nothing.
  if (!quiet || changed) await persist();
}

async function handleGone(tabId) {
  if (!(tabId in sessions)) return;
  delete sessions[tabId];
  if (pinnedId === tabId) pinnedId = null;
  if (viewedId === tabId) viewedId = null;
  activeId = chooseActive();
  await persist();
}

/** Ask every known tab for a fresh snapshot (used while the popup is open). */
async function refreshAll() {
  await Promise.all(
    Object.keys(sessions).map(async (key) => {
      const tabId = Number(key);
      try {
        const res = await chrome.tabs.sendMessage(tabId, { type: 'ump:getState' });
        if (res && res.state) await handleUpdate(tabId, res.state, { quiet: true });
      } catch (_) {
        await handleGone(tabId); // tab closed or script no longer there
      }
    }),
  );
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await ready;
    const tabId = sender.tab ? sender.tab.id : null;

    switch (msg && msg.type) {
      case 'ump:update':
        if (tabId != null) await handleUpdate(tabId, msg.state);
        sendResponse({ ok: true });
        break;

      case 'ump:gone':
        if (tabId != null) await handleGone(tabId);
        sendResponse({ ok: true });
        break;

      case 'ump:command': {
        // Routed to the source tab; the user never has to open it.
        try {
          const res = await chrome.tabs.sendMessage(msg.tabId, {
            type: 'ump:command', action: msg.action, value: msg.value,
          });
          if (res && res.state) await handleUpdate(msg.tabId, res.state);
          sendResponse({ ok: !!(res && res.ok) });
        } catch (_) {
          await handleGone(msg.tabId);
          sendResponse({ ok: false });
        }
        break;
      }

      case 'ump:setActive':
        if (sessions[msg.tabId]) {
          pinnedId = msg.tabId;
          activeId = msg.tabId;
          viewedId = msg.tabId;
          await persist();
        }
        sendResponse({ ok: true });
        break;

      case 'ump:viewing':
        // The popup tells us what it is showing, so next time it can reopen there.
        if (sessions[msg.tabId] && viewedId !== msg.tabId) {
          viewedId = msg.tabId;
          await persist();
        }
        sendResponse({ ok: true });
        break;

      case 'ump:getSessions':
        if (msg.refresh) await refreshAll(); // fresh play states first...
        if (msg.open) await applyOpenPolicy(); // ...so the opening choice is based on them
        sendResponse({ activeId, sessions: Object.values(sessions) });
        break;

      default:
        sendResponse({ ok: false, error: 'unknown message' });
    }
  })();
  return true; // async response
});

chrome.tabs.onRemoved.addListener((tabId) => {
  ready.then(() => handleGone(tabId));
});

})((globalThis.browser || globalThis.chrome));
