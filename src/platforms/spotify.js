/**
 * Spotify Web Player (open.spotify.com) adapter.
 *
 * Spotify is the least friendly site: audio is DRM-protected, the media
 * element is not reliably reachable, and the page is a React app. So this
 * adapter is DOM-driven: it reads the "now playing" bar and presses Spotify's
 * own buttons. Play/pause, previous and next click the real buttons.
 *
 * Seeking only works if a real media element is reachable; otherwise the
 * rewind/forward controls are reported as unsupported instead of faked.
 *
 * NOTE: selectors use Spotify's data-testid attributes from knowledge of the
 * site, not tested against the live page. Spotify changes these occasionally.
 */
(() => {
  const { util } = globalThis.UMP;

  const SEL = {
    bar: '[data-testid="now-playing-bar"]',
    widget: '[data-testid="now-playing-widget"]',
    title: '[data-testid="context-item-link"]',
    artists: '[data-testid="context-item-info-artist"]',
    play: '[data-testid="control-button-playpause"]',
    prev: '[data-testid="control-button-skip-back"]',
    next: '[data-testid="control-button-skip-forward"]',
    position: '[data-testid="playback-position"]',
    duration: '[data-testid="playback-duration"]',
    progress: '[data-testid="playback-progressbar"]',
    bar2: '[data-testid="progress-bar"]',
  };

  const q = (s) => document.querySelector(s);

  function click(selector) {
    const b = q(selector);
    if (!util.isUsable(b)) return false;
    b.click();
    return true;
  }

  /** Spotify serves 64px/300px covers in the bar; the 640px variant has a known URL form. */
  function upgradeCover(src) {
    return src ? src.replace(/ab67616d0000(?:4851|1e02)/, 'ab67616d0000b273') : null;
  }

  globalThis.UMP.register({
    id: 'spotify',
    label: 'Spotify',

    getMediaElement() {
      return document.querySelector('audio, video');
    },

    // Spotify owns its playback state, so seek through its own progress bar
    // rather than poking the media element underneath it.
    preferDomSeek: true,

    commands: {
      playPause: () => click(SEL.play),
      previous: () => click(SEL.prev),
      next: () => click(SEL.next),
      seekTo(seconds, duration) {
        const root = q(SEL.progress);
        if (!root || !duration) return false;
        const fraction = seconds / duration;
        const slider = root.querySelector('input[type="range"]');
        if (slider && util.setRange(slider, fraction)) return true;
        return util.clickAt(q(SEL.bar2) || root, fraction);
      },
    },

    // Narrow observer on the bar; the ticking timer is ignored.
    observe(onChange) {
      return util.watch(SEL.bar, onChange, { ignore: SEL.progress });
    },

    read() {
      const ms = navigator.mediaSession && navigator.mediaSession.metadata;
      const titleEl = q(SEL.title);
      const artistEls = Array.from(document.querySelectorAll(SEL.artists));

      const title = util.text(titleEl) || (ms && ms.title) || null;
      const artist = artistEls.map(util.text).filter(Boolean).join(', ') || (ms && ms.artist) || null;

      const img = q(`${SEL.widget} img`);
      const artwork = upgradeCover(img && img.src) || util.pickArtwork(ms && ms.artwork);

      let mediaId = null;
      if (titleEl && titleEl.getAttribute('href')) mediaId = titleEl.getAttribute('href');
      else if (title) mediaId = `${title}|${artist || ''}`;

      // Play/pause button label says what pressing it does: "Pause" => playing now.
      const label = (q(SEL.play) && q(SEL.play).getAttribute('aria-label')) || '';
      const playing = /pause/i.test(label) ? true : /play/i.test(label) ? false : undefined;

      const isAd = title === 'Advertisement';
      const duration = util.parseTime(util.text(q(SEL.duration)));

      return {
        seek: !isAd && !!q(SEL.progress) && !!duration,
        title,
        artist,
        artwork,
        mediaId,
        isAd,
        playing,
        currentTime: util.parseTime(util.text(q(SEL.position))),
        duration,
        controls: {
          previous: !isAd && util.isUsable(q(SEL.prev)),
          next: !isAd && util.isUsable(q(SEL.next)),
        },
      };
    },
  });
})();
