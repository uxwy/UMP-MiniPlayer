/**
 * SoundCloud (soundcloud.com) adapter.
 *
 * SoundCloud plays through an HTML audio element, which gives us time, state
 * and seeking when it is reachable. Because the element may not be attached to
 * the page, state also falls back to the playback bar in the DOM, and
 * title/artist/artwork are read from that bar. Buttons are SoundCloud's own.
 *
 * NOTE: class names come from knowledge of the site, not tested against the
 * live page. SoundCloud's CSS classes are among the more stable of the four
 * sites, but check them first if something is missing.
 */
(() => {
  const { util } = globalThis.UMP;

  const SEL = {
    controls: '.playControls',
    play: '.playControls__play',
    prev: '.playControls__prev',
    next: '.playControls__next',
    titleLink: '.playbackSoundBadge__titleLink',
    artistLink: '.playbackSoundBadge__lightLink',
    avatar: '.playbackSoundBadge__avatar .sc-artwork, .playbackSoundBadge__avatar span',
    passed: '.playbackTimeline__timePassed span[aria-hidden="true"]',
    total: '.playbackTimeline__duration span[aria-hidden="true"]',
    timeline: '.playbackTimeline',
    scrub: '.playbackTimeline__progressWrapper',
  };

  const q = (s) => document.querySelector(s);

  function click(selector) {
    const b = q(selector);
    if (!util.isUsable(b)) return false;
    b.click();
    return true;
  }

  /** The bar shows a 50x50 cover; swap the size token for a 500x500 one. */
  function bigCover(url) {
    return url ? url.replace(/-t\d+x\d+(\.\w+)/, '-t500x500$1') : null;
  }

  function coverFromDom() {
    for (const el of document.querySelectorAll(SEL.avatar)) {
      const m = /url\(["']?([^"')]+)["']?\)/.exec(el.style && el.style.backgroundImage);
      if (m) return m[1];
    }
    return null;
  }

  globalThis.UMP.register({
    id: 'soundcloud',
    label: 'SoundCloud',

    getMediaElement() {
      return document.querySelector('audio');
    },

    commands: {
      playPause: () => click(SEL.play),
      previous: () => click(SEL.prev),
      next: () => click(SEL.next),
      // Only used when the audio element isn't reachable: click the timeline.
      seekTo(seconds, duration) {
        if (!duration) return false;
        return util.clickAt(q(SEL.scrub), seconds / duration);
      },
    },

    observe(onChange) {
      // Watch the bar, but not the per-second timeline.
      return util.watch('.playControls, .playbackSoundBadge', onChange, { ignore: SEL.timeline });
    },

    read(media) {
      const ms = navigator.mediaSession && navigator.mediaSession.metadata;
      const titleEl = q(SEL.titleLink);
      const duration = util.parseTime(util.text(q(SEL.total)));

      const domTitle =
        (titleEl && titleEl.getAttribute('title')) ||
        util.text(titleEl).replace(/^Current track:\s*/i, '');
      const title = domTitle || (ms && ms.title) || null;
      const artist = util.text(q(SEL.artistLink)) || (ms && ms.artist) || null;

      const artwork = bigCover(coverFromDom()) || util.pickArtwork(ms && ms.artwork);
      const href = titleEl && titleEl.getAttribute('href');

      const playBtn = q(SEL.play);
      const playing = playBtn ? playBtn.classList.contains('playing') : undefined;

      return {
        title,
        artist,
        artwork,
        mediaId: href || (title ? `${title}|${artist || ''}` : null),
        isAd: false,
        playing,
        // With a reachable audio element the generic path seeks it directly;
        // otherwise seeking goes through the timeline.
        seek: media ? undefined : !!q(SEL.scrub) && !!duration,
        currentTime: util.parseTime(util.text(q(SEL.passed))),
        duration,
        controls: {
          previous: util.isUsable(q(SEL.prev)),
          next: util.isUsable(q(SEL.next)),
        },
      };
    },
  });
})();
