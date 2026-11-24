/**
 * YouTube Music (music.youtube.com) adapter.
 *
 * Same engine as YouTube: Media Session carries title/artist/artwork, the
 * <video> element carries time and state, and prev/next are the player bar's
 * own buttons.
 *
 * NOTE: selectors were written from knowledge of the site, not tested against
 * the live page. If a control stays greyed out, the selector is the first suspect.
 */
(() => {
  const { util } = globalThis.UMP;
  const BAR = 'ytmusic-player-bar';

  function click(selector) {
    const b = document.querySelector(selector);
    if (!util.isUsable(b)) return false;
    b.click();
    return true;
  }

  globalThis.UMP.register({
    id: 'youtubemusic',
    label: 'YouTube Music',

    pageEvents: ['yt-navigate-finish'],

    getMediaElement() {
      // Song and video modes use different elements; pick the one that has media.
      for (const el of document.querySelectorAll('video, audio')) {
        if (el.currentSrc || el.src || el.srcObject) return el;
      }
      return null;
    },

    commands: {
      previous: () => click(`${BAR} .previous-button`),
      next: () => click(`${BAR} .next-button`),
    },

    read() {
      const ms = navigator.mediaSession && navigator.mediaSession.metadata;
      const url = new URL(location.href);

      const title = (ms && ms.title) || util.text(document.querySelector(`${BAR} .title`)) || null;
      // The DOM byline reads "Artist • Album • Year"; only the first part is the artist.
      const artist =
        (ms && ms.artist) ||
        util.text(document.querySelector(`${BAR} .byline`)).split('•')[0].trim() ||
        null;
      const artwork =
        util.pickArtwork(ms && ms.artwork) ||
        (document.querySelector(`${BAR} img`) || {}).src ||
        null;

      const player = document.querySelector('#movie_player');
      const ad = !!player && player.classList.contains('ad-showing');

      return {
        title: ad ? 'Advertisement' : title,
        artist: ad ? null : artist,
        artwork: ad ? null : artwork,
        mediaId: url.searchParams.get('v'),
        isAd: ad,
        controls: {
          previous: !ad && util.isUsable(document.querySelector(`${BAR} .previous-button`)),
          next: !ad && util.isUsable(document.querySelector(`${BAR} .next-button`)),
        },
      };
    },
  });
})();
