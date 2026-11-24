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

import { extractPalette, NEUTRAL } from './palette.js';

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
