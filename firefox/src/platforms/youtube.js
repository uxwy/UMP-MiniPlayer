/**
 * YouTube (www.youtube.com) adapter.
 *
 * Strategy: Media Session first (title/artist are set by YouTube itself), DOM
 * as fallback. Prev/next availability is read from the player's own buttons so
 * we never claim a control that YouTube is not offering.
 *
 * Artwork: YouTube's hqdefault thumbnails carry black letterbox bars, so for
 * normal videos we use the bar-free mqdefault. Square cover art (auto-generated
 * "Topic" tracks) comes through Media Session and is used as-is.
 */
(() => {
  const { util } = globalThis.UMP;

  function getVideoId() {
    const u = new URL(location.href);
    if (u.pathname === '/watch') return u.searchParams.get('v');
    const m = /^\/(?:shorts|live|embed)\/([\w-]{6,})/.exec(u.pathname);
    return m ? m[1] : null;
  }

  function isAd() {
    const player = document.querySelector('#movie_player');
    return !!player && player.classList.contains('ad-showing');
  }

  function click(selector) {
    const b = document.querySelector(selector);
    if (!util.isUsable(b)) return false;
    b.click();
    return true;
  }

  /**
   * The top "Up next" suggestion. On a single video the player has no Next
   * button, but YouTube's own autoplay goes to this same video, so it is the
   * real "next" for that case.
   */
  function upNextLink() {
    const scope =
      document.querySelector('ytd-watch-next-secondary-results-renderer') ||
      document.querySelector('#secondary');
    return scope ? scope.querySelector('a[href^="/watch"]') : null;
  }

  function next() {
    if (click('.ytp-next-button')) return true; // playlist / mix: the player's own button
    const link = upNextLink();
    if (!link) return false;
    link.click();
    return true;
  }

  globalThis.UMP.register({
    id: 'youtube',
    label: 'YouTube',

    // SPA navigation event fired by YouTube when the watch page swaps content.
    pageEvents: ['yt-navigate-finish'],

    getMediaElement() {
      return (
        document.querySelector('#movie_player video.html5-main-video') ||
        document.querySelector('video')
      );
    },

    commands: {
      previous: () => click('.ytp-prev-button'),
      next,
    },

    read() {
      const ms = navigator.mediaSession && navigator.mediaSession.metadata;
      const mediaId = getVideoId();

      const title =
        (ms && ms.title) ||
        util.text(document.querySelector('ytd-watch-metadata h1')) ||
        document.title.replace(/ - YouTube$/, '') ||
        null;

      const artist =
        (ms && ms.artist) ||
        util.text(document.querySelector('ytd-watch-metadata #owner ytd-channel-name a')) ||
        null;

      const msArt = util.pickArtwork(ms && ms.artwork);
      const isVideoThumb = !msArt || /ytimg\.com\/vi/.test(msArt);
      const artwork =
        !isVideoThumb ? msArt : mediaId ? `https://i.ytimg.com/vi/${mediaId}/mqdefault.jpg` : msArt;

      const ad = isAd();

      return {
        title: ad ? 'Advertisement' : title,
        artist: ad ? null : artist,
        artwork: ad ? null : artwork,
        mediaId,
        isAd: ad,
        controls: {
          previous: !ad && util.isUsable(document.querySelector('.ytp-prev-button')),
          next:
            !ad &&
            (util.isUsable(document.querySelector('.ytp-next-button')) || !!upNextLink()),
        },
      };
    },
  });
})();
