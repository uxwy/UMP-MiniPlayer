/**
 * Generic content script (isolated world). Platform-agnostic.
 *
 * Event driven, no polling:
 *  - media events are caught with ONE capture listener on `document`
 *    (media events don't bubble, but they do capture), so it keeps working
 *    when a site swaps or recreates its <video>/<audio> element;
 *  - the adapter may name extra page events (e.g. YouTube's SPA navigation);
 *  - DOM-driven adapters (Spotify, SoundCloud) may supply one narrowly scoped
 *    MutationObserver through adapter.observe();
 *  - one delayed re-read after a track change, because sites update their
 *    metadata a moment after the media element changes.
 *
 * currentTime is NOT streamed. We send an anchor {currentTime, rate, at} on
 * state changes and the popup interpolates, which keeps message traffic tiny.
 */
((chrome) => {
  const adapter = globalThis.UMP && globalThis.UMP.adapter;
  if (!adapter) return;

  const MEDIA_EVENTS = [
    'play', 'pause', 'ended', 'loadstart', 'loadedmetadata',
    'durationchange', 'seeked', 'ratechange', 'emptied',
  ];
  const SEEK_LIKE = new Set(['play', 'pause', 'seeked', 'ratechange', 'ended']);
  const DEBOUNCE_MS = 120;
  const SETTLE_MS = 900;
  const COMMAND_SETTLE_MS = 150;
  const DOM_SEEK_SETTLE_MS = 700; // button/bar-driven sites update the UI a beat later
  const SEEK_TOLERANCE_S = 4;
  const SEEK_FAILURES_BEFORE_DISABLE = 2;

  // Seeking through a site's own progress bar can't be verified in advance, so we
  // verify it afterwards. If it keeps not working, stop offering it.
  let seekFailures = 0;
  const seekDisabled = () => seekFailures >= SEEK_FAILURES_BEFORE_DISABLE;

  let lastSignature = null;
  let reported = false;
  let flushTimer = null;
  let settleTimer = null;

  const hasSource = (m) => !!(m && (m.currentSrc || m.src || m.srcObject));

  function liveMedia() {
    const m = adapter.getMediaElement ? adapter.getMediaElement() : null;
    return hasSource(m) ? m : null;
  }

  function snapshot() {
    const media = liveMedia();
    const info = adapter.read(media) || {};
    if (!info.title && !info.mediaId) return null;

    const ms = navigator.mediaSession;
    // Adapter-supplied values win; otherwise use the media element.
    const duration =
      info.duration ?? (media && Number.isFinite(media.duration) ? media.duration : null);
    const currentTime = info.currentTime ?? (media ? media.currentTime : 0);
    let playing = info.playing;
    if (playing === undefined) {
      playing = media ? !media.paused && !media.ended : !!(ms && ms.playbackState === 'playing');
    }
    const domSeek = !!(adapter.commands && adapter.commands.seekTo) && (!media || adapter.preferDomSeek);
    const canSeek =
      !info.isAd &&
      !(domSeek && seekDisabled()) &&
      (info.seek ?? (!!media && Number.isFinite(media.duration) && media.seekable.length > 0));

    return {
      source: adapter.id,
      sourceLabel: adapter.label,
      title: info.title || null,
      artist: info.artist || null,
      artwork: info.artwork || null,
      mediaId: info.mediaId || null,
      isAd: !!info.isAd,
      playing: !!playing,
      position: {
        currentTime,
        duration,
        rate: (media && media.playbackRate) || 1,
        at: Date.now(),
      },
      controls: {
        playPause: true,
        seek: !!canSeek,
        previous: !!(info.controls && info.controls.previous),
        next: !!(info.controls && info.controls.next),
      },
    };
  }

  function signature(s) {
    // Everything except the moving position anchor.
    return JSON.stringify([
      s.title, s.artist, s.artwork, s.mediaId, s.isAd, s.playing,
      s.position.duration, s.controls,
    ]);
  }

  function send(message) {
    try {
      chrome.runtime.sendMessage(message).catch(() => {});
    } catch (_) {
      // Extension was reloaded; this orphaned script just goes quiet.
    }
  }

  function flush(force) {
    flushTimer = null;
    const s = snapshot();
    if (!s) {
      if (reported) {
        reported = false;
        lastSignature = null;
        send({ type: 'ump:gone' });
      }
      return;
    }
    const sig = signature(s);
    if (!force && sig === lastSignature) return;
    lastSignature = sig;
    reported = true;
    send({ type: 'ump:update', state: s });
  }

  function schedule(force) {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => flush(force), DEBOUNCE_MS);
  }

  function scheduleSettle() {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => flush(false), SETTLE_MS);
  }

  function onMediaEvent(e) {
    // Ignore other media elements on the page (previews, hidden players).
    if (e.target !== (adapter.getMediaElement && adapter.getMediaElement())) return;
    schedule(SEEK_LIKE.has(e.type));
    if (e.type === 'loadstart' || e.type === 'loadedmetadata' || e.type === 'emptied') {
      scheduleSettle();
    }
  }

  for (const type of MEDIA_EVENTS) document.addEventListener(type, onMediaEvent, true);

  for (const type of adapter.pageEvents || []) {
    document.addEventListener(type, () => {
      schedule(false);
      scheduleSettle();
    });
  }

  const disposeObserver = adapter.observe ? adapter.observe(() => schedule(false)) : null;

  // Tab closing or navigating away: tell the background so it drops the session.
  addEventListener('pagehide', () => {
    if (disposeObserver) disposeObserver();
    send({ type: 'ump:gone' });
  });
  // Restored from the back/forward cache: announce ourselves again.
  addEventListener('pageshow', (e) => { if (e.persisted) schedule(true); });

  // ---- Commands -----------------------------------------------------------
  // Only act when the source really supports the action; never fake it.
  async function runCommand({ action, value }) {
    const media = liveMedia();
    const info = adapter.read(media) || {};
    const commands = adapter.commands || {};

    switch (action) {
      case 'playPause': {
        // Prefer the site's own button when the adapter has one, so the site's
        // internal state stays in sync with what we do.
        if (commands.playPause && commands.playPause()) return true;
        if (!media) return false;
        if (media.paused) await media.play();
        else media.pause();
        return true;
      }

      case 'seekBy':
      case 'seekTo': {
        if (info.isAd || !Number.isFinite(value)) return false;
        const duration =
          info.duration ?? (media && Number.isFinite(media.duration) ? media.duration : null);
        if (!duration) return false;
        const now = info.currentTime ?? (media ? media.currentTime : 0);
        const target = Math.min(Math.max(0, action === 'seekBy' ? now + value : value), duration);

        // Sites without a usable media element (or that own their playback state)
        // are sought through their own progress bar, and verified afterwards.
        if (commands.seekTo && (!media || adapter.preferDomSeek)) {
          if (seekDisabled() || !commands.seekTo(target, duration)) return false;
          return { ok: true, verifyTarget: target };
        }

        if (media && Number.isFinite(media.duration) && media.seekable.length > 0) {
          media.currentTime = target;
          return true;
        }
        return false;
      }

      case 'previous':
      case 'next': {
        const supported = info.controls && info.controls[action];
        return !!(supported && commands[action] && commands[action]());
      }

      default:
        return false;
    }
  }

  /** After a bar-driven seek: did the position really move there? */
  function verifySeek(target) {
    const s = snapshot();
    if (!s) return false;
    const moved = Math.abs(s.position.currentTime - target) <= SEEK_TOLERANCE_S;
    seekFailures = moved ? 0 : seekFailures + 1;
    return moved;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'ump:getState') {
      sendResponse({ state: snapshot() });
      return;
    }
    if (msg.type === 'ump:command') {
      runCommand(msg)
        .catch(() => false) // e.g. play() blocked by the browser
        .then((result) => {
          const ok = typeof result === 'object' ? result.ok : !!result;
          const verifyTarget = typeof result === 'object' ? result.verifyTarget : undefined;
          // Button/bar-driven sites update a beat later; let the page settle first.
          const wait = verifyTarget !== undefined ? DOM_SEEK_SETTLE_MS : ok ? COMMAND_SETTLE_MS : 0;
          setTimeout(() => {
            const worked = verifyTarget !== undefined ? verifySeek(verifyTarget) : ok;
            sendResponse({ ok: worked, state: snapshot() });
          }, wait);
        });
      return true; // async response
    }
  });

  // Media may already be playing when we are injected.
  schedule(true);
})((globalThis.browser || globalThis.chrome));
