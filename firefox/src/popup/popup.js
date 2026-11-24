(function (chrome) {
/**
 * Popup UI. Knows nothing about any website: it renders the normalized state
 * the background hands it, and sends commands back.
 *
 * Visual changes (new track / new source) are applied as ONE coordinated swap:
 * preload the artwork, then change colors + artwork + text together, so the
 * card never shows a background that doesn't match its picture.
 */

const SKIP_SECONDS = 10;
const WAIT_FOR_PALETTE_MS = 700;
const REFRESH_MS = 2000;
const NEUTRAL = { c1: '#1d1e22', c2: '#2a2c33' };
const EMPTY_TITLE = 'Nothing playing';
const EMPTY_HINT = 'Start playing something in any tab';

const $ = (id) => document.getElementById(id);
const card = $('card');
const textEl = $('text');
const titleEl = $('title');
const artistEl = $('artist');
const sourceEl = $('source');
const dotsEl = $('dots');
const controlsEl = $('controls');
const progressEl = $('progress');
const barEl = $('bar');
const playPath = $('playPath');
const layers = [$('artA'), $('artB')];

const PLAY_D = 'M8 5v14l11-7z';
const PAUSE_D = 'M7 5h4v14H7zM13 5h4v14h-4z';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let data = { activeId: null, sessions: [] };
const shown = { tabId: null, artwork: undefined, title: null, artist: null, source: null, palette: null };
let frontLayer = 0;
let swapToken = 0;
let waitTimer = null;
let firstPaintDone = false;
let anchor = null; // { p: position, playing, seekable }
let tickTimer = null;
let dotsSignature = '';

// ---- Helpers --------------------------------------------------------------

function activeSession() {
  if (!data.sessions.length) return null;
  return data.sessions.find((s) => s.tabId === data.activeId) || data.sessions[0];
}

function currentTime(p, playing) {
  if (!playing) return p.currentTime;
  const t = p.currentTime + ((Date.now() - p.at) / 1000) * p.rate;
  return p.duration != null ? Math.min(t, p.duration) : t;
}

function preload(url) {
  return new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(resolve, 1200); // never hold the UI hostage to a slow image
    img.onload = img.onerror = () => { clearTimeout(t); resolve(); };
    img.src = url;
  });
}

function finishFirstPaint() {
  if (firstPaintDone) return;
  firstPaintDone = true;
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.remove('no-trans')));
}

// ---- Visual pieces --------------------------------------------------------

function applyPalette(p) {
  const pal = p || NEUTRAL;
  const key = pal.c1 + pal.c2;
  if (shown.palette === key) return;
  shown.palette = key;
  card.style.setProperty('--c1', pal.c1);
  card.style.setProperty('--c2', pal.c2);
}

for (const img of layers) img.addEventListener('error', () => img.classList.remove('on'));

function showArt(url) {
  if (url === shown.artwork) return;
  shown.artwork = url;
  const prev = layers[frontLayer];
  const next = layers[1 - frontLayer];
  if (!url) {
    prev.classList.remove('on');
    return;
  }
  next.src = url;
  next.classList.add('on');
  prev.classList.remove('on');
  frontLayer = 1 - frontLayer;
}

function setText(s, instant) {
  const title = s ? s.title || 'Unknown title' : EMPTY_TITLE;
  const artist = s ? s.artist || '' : EMPTY_HINT;
  const source = s ? s.sourceLabel : '';
  if (title === shown.title && artist === shown.artist && source === shown.source) return;

  const apply = () => {
    titleEl.textContent = title;
    titleEl.title = title;
    artistEl.textContent = artist;
    sourceEl.textContent = source;
    shown.title = title;
    shown.artist = artist;
    shown.source = source;
  };

  if (instant || reduceMotion || shown.title === null) {
    apply();
    return;
  }
  // Brief fade so a new title doesn't snap in.
  textEl.classList.add('fading');
  setTimeout(() => {
    apply();
    textEl.classList.remove('fading');
  }, 110);
}

function applyControls(s) {
  const c = s ? s.controls : {};
  const set = (action, enabled) => {
    controlsEl.querySelector(`[data-action="${action}"]`).disabled = !enabled;
  };
  set('previous', !!c.previous);
  set('rewind', !!c.seek);
  set('playPause', !!c.playPause);
  set('forward', !!c.seek);
  set('next', !!c.next);
  playPath.setAttribute('d', s && s.playing ? PAUSE_D : PLAY_D);
  card.dataset.playing = s && s.playing ? 'true' : 'false';
}

function tick() {
  if (!anchor || !anchor.p.duration) {
    barEl.style.setProperty('--p', 0);
    return;
  }
  const t = currentTime(anchor.p, anchor.playing);
  barEl.style.setProperty('--p', Math.min(1, Math.max(0, t / anchor.p.duration)).toFixed(4));
}

function applyProgress(s) {
  anchor = s && s.position ? { p: s.position, playing: s.playing, seekable: !!s.controls.seek } : null;
  progressEl.classList.toggle('seekable', !!(anchor && anchor.seekable && anchor.p.duration));
  tick();
  // The timer only runs while something is actually playing.
  const needTimer = !!(anchor && anchor.playing && anchor.p.duration);
  if (needTimer && !tickTimer) tickTimer = setInterval(tick, 250);
  if (!needTimer && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

// Source switcher. The dots are built once per set of sources and then left
// alone; a white pill slides to the active one. Its two edges move with a
// small delay between them, so it stretches toward where you clicked and then
// settles, instead of just jumping.
const DOT_SIZE = 7;
const DOT_STEP = 20; // distance between dot centers (13px of clear space between dots)
const PILL_WIDTH = 18;
let pillEl = null;
let pillIndex = null;

function placePill(index, animate) {
  const n = data.sessions.length;
  const left = index * DOT_STEP;
  const right = (n - 1) * DOT_STEP - index * DOT_STEP;
  if (!animate) {
    pillEl.style.transition = 'none';
    pillEl.style.left = `${left}px`;
    pillEl.style.right = `${right}px`;
    void pillEl.offsetWidth; // apply without animating
    pillEl.style.transition = '';
  } else {
    // The edge facing the destination leads; the other follows 60ms later.
    const forward = index > pillIndex;
    pillEl.style.transitionDelay = forward ? '60ms, 0ms' : '0ms, 60ms'; // left, right
    pillEl.style.left = `${left}px`;
    pillEl.style.right = `${right}px`;
  }
  pillIndex = index;
}

function renderDots() {
  const list = data.sessions;
  const ids = list.map((s) => s.tabId).join(',');

  if (list.length < 2) {
    dotsEl.hidden = true;
    if (dotsSignature) {
      dotsEl.replaceChildren();
      dotsSignature = '';
      pillEl = null;
      pillIndex = null;
    }
    return;
  }
  dotsEl.hidden = false;

  // Rebuild only when the set of sources changes, never when the active one does.
  if (ids !== dotsSignature) {
    dotsSignature = ids;
    dotsEl.replaceChildren();
    dotsEl.style.width = `${(list.length - 1) * DOT_STEP + PILL_WIDTH}px`;

    list.forEach((s, i) => {
      const dot = document.createElement('button');
      dot.className = 'dot';
      dot.style.left = `${i * DOT_STEP + (PILL_WIDTH - DOT_SIZE) / 2}px`;
      dot.addEventListener('click', () => setActive(s.tabId));
      dotsEl.append(dot);
    });

    pillEl = document.createElement('i');
    pillEl.className = 'pill';
    dotsEl.append(pillEl);
    pillIndex = null;
  }

  // Titles can change without the set of sources changing.
  const dots = dotsEl.querySelectorAll('.dot');
  list.forEach((s, i) => {
    const label = `${s.sourceLabel}: ${s.title || 'Unknown title'}`;
    dots[i].title = label;
    dots[i].setAttribute('aria-label', label);
    dots[i].setAttribute('aria-current', s.tabId === data.activeId ? 'true' : 'false');
  });

  const active = Math.max(0, list.findIndex((s) => s.tabId === data.activeId));
  if (pillIndex === null) placePill(active, false);
  else if (active !== pillIndex) placePill(active, !reduceMotion);
}

// ---- The coordinated swap -------------------------------------------------

async function swap(s) {
  const token = ++swapToken;
  if (s.artwork && s.artwork !== shown.artwork) await preload(s.artwork);
  if (token !== swapToken) return; // a newer swap superseded this one

  if (shown.tabId !== s.tabId) {
    // Remember what we're showing, so the popup reopens here when nothing is playing.
    chrome.runtime.sendMessage({ type: 'ump:viewing', tabId: s.tabId }).catch(() => {});
  }
  shown.tabId = s.tabId;
  applyPalette(s.palette);
  showArt(s.artwork || null);
  setText(s, !firstPaintDone);
  finishFirstPaint();
}

function cancelWait() {
  if (waitTimer) {
    clearTimeout(waitTimer);
    waitTimer = null;
  }
}

function render() {
  const s = activeSession();
  renderDots();

  if (!s) {
    cancelWait();
    swapToken++;
    shown.tabId = null;
    card.dataset.empty = 'true';
    applyPalette(null);
    showArt(null);
    setText(null, !firstPaintDone);
    applyControls(null);
    applyProgress(null);
    finishFirstPaint();
    return;
  }

  card.dataset.empty = 'false';
  applyControls(s);
  applyProgress(s);

  const visualChange = s.tabId !== shown.tabId || (s.artwork || null) !== shown.artwork;
  if (visualChange) {
    // Artwork changed but its colors aren't ready yet: hold the old look briefly,
    // then swap everything together (or fall back to neutral).
    if (s.artwork && !s.palette) {
      if (!waitTimer) {
        waitTimer = setTimeout(() => {
          waitTimer = null;
          const cur = activeSession();
          if (cur) swap(cur);
        }, WAIT_FOR_PALETTE_MS);
      }
      return;
    }
    cancelWait();
    swap(s);
  } else {
    // Same media: only metadata/state changed, so no artwork or color animation.
    setText(s);
    if (s.palette) applyPalette(s.palette);
  }
}

// ---- Talking to the background -------------------------------------------

// `open` is true once, when the popup starts: the background then decides which
// source to show first (the playing one, else where you left off).
async function load(refresh, open = false) {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'ump:getSessions', refresh, open });
    if (res) {
      data = res;
      render();
    }
  } catch (_) {
    // Service worker was starting up; the next change or refresh will retry.
  }
}

function command(s, action, value) {
  chrome.runtime.sendMessage({ type: 'ump:command', tabId: s.tabId, action, value }).catch(() => {});
}

function setActive(tabId) {
  data.activeId = tabId; // optimistic
  render();
  chrome.runtime.sendMessage({ type: 'ump:setActive', tabId }).catch(() => {});
}

// Optimistic updates so the controls feel instant; the real state follows.
function nudgeTime(s, newTime) {
  s.position = { ...s.position, currentTime: newTime, at: Date.now() };
  applyProgress(s);
}

controlsEl.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-action]');
  const s = activeSession();
  if (!b || b.disabled || !s) return;

  switch (b.dataset.action) {
    case 'playPause':
      command(s, 'playPause');
      s.playing = !s.playing;
      applyControls(s);
      applyProgress(s);
      break;
    case 'rewind':
    case 'forward': {
      const delta = b.dataset.action === 'rewind' ? -SKIP_SECONDS : SKIP_SECONDS;
      command(s, 'seekBy', delta);
      const t = currentTime(s.position, s.playing) + delta;
      nudgeTime(s, Math.min(Math.max(0, t), s.position.duration ?? t));
      break;
    }
    case 'previous':
    case 'next':
      command(s, b.dataset.action);
      break;
  }
});

progressEl.addEventListener('click', (e) => {
  const s = activeSession();
  if (!s || !anchor || !anchor.seekable || !anchor.p.duration) return;
  const r = progressEl.getBoundingClientRect();
  const fraction = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  const target = fraction * anchor.p.duration;
  command(s, 'seekTo', target);
  nudgeTime(s, target);
});

// ---- Closing --------------------------------------------------------------
// The browser closes the popup itself when you click away, and that can't be
// animated. Escape is ours, so that path gets the fade-out.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  card.classList.add('closing');
  setTimeout(() => window.close(), reduceMotion ? 0 : 140);
});

// ---- Start ----------------------------------------------------------------

// One opening call: fresh state from the tabs, then the "which source first" decision.
// (No separate instant paint from stored state: it could show the wrong source for a moment.)
load(true, true);

// Redraw as soon as the background stores a change (track switch, pause, palette ready...).
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'session') load(false);
});

// Only while the popup is open: re-check tabs (catches things sites don't announce,
// like prev/next buttons appearing) and re-anchor the progress clock.
setInterval(() => load(true), REFRESH_MS);

})((globalThis.browser || globalThis.chrome));
