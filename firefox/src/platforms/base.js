/**
 * Shared platform helpers + adapter registry.
 *
 * Content scripts cannot use ES modules, so everything hangs off one
 * namespace (globalThis.UMP) inside the content script's isolated world.
 *
 * ADAPTER CONTRACT (one adapter is loaded per site):
 *
 *   {
 *     id, label,
 *     getMediaElement(): HTMLMediaElement | null
 *         The element that carries the media, if the site exposes one.
 *     read(media): {
 *         title, artist, artwork, mediaId, isAd,
 *         controls: { previous, next },          // availability, read from the site's own buttons
 *         // Optional overrides, for sites whose media element is missing or
 *         // unreliable. Anything left undefined falls back to the media element.
 *         playing, currentTime, duration, seek
 *     }
 *     commands?: { previous(), next(), playPause(), seekTo(seconds, duration) } // each returns true if it acted
 *     preferDomSeek?: boolean     // use commands.seekTo even if a media element exists
 *     pageEvents?: string[]       // document events meaning "track may have changed"
 *     observe?(onChange): dispose // narrowly scoped MutationObserver for DOM-driven sites
 *   }
 *
 * The generic content script adds the rest and sends one normalized state.
 * The UI never sees platform internals.
 */
(() => {
  const UMP = (globalThis.UMP = globalThis.UMP || {});

  UMP.register = (adapter) => {
    UMP.adapter = adapter;
  };

  UMP.util = {
    /** Pick the largest image from a MediaImage[] (Media Session artwork). */
    pickArtwork(list) {
      if (!Array.isArray(list) || list.length === 0) return null;
      let best = null;
      let bestArea = -1;
      for (const img of list) {
        if (!img || !img.src) continue;
        const m = /^(\d+)x(\d+)/.exec(img.sizes || '');
        const area = m ? Number(m[1]) * Number(m[2]) : 0;
        if (area > bestArea) {
          best = img.src;
          bestArea = area;
        }
      }
      return best;
    },

    /** True if the element exists, is shown, and is not disabled. */
    isUsable(el) {
      if (!el) return false;
      if (el.disabled || el.hasAttribute('disabled')) return false;
      if (el.getAttribute('aria-disabled') === 'true') return false;
      if (el.classList && el.classList.contains('disabled')) return false;
      return getComputedStyle(el).display !== 'none';
    },

    text(el) {
      return el ? (el.textContent || '').trim() : '';
    },

    /** "3:07" / "1:02:03" -> seconds, or undefined if it isn't a time. */
    parseTime(str) {
      if (!str) return undefined;
      const parts = str.trim().split(':').map(Number);
      if (!parts.length || parts.some((n) => !Number.isFinite(n))) return undefined;
      return parts.reduce((acc, n) => acc * 60 + n, 0);
    },

    /**
     * Seek a slider-style <input type="range"> to a fraction of its range, the way
     * a user would. React-style pages ignore a plain `input.value = x`, so we use the
     * native setter and fire the events the page listens for.
     */
    setRange(input, fraction) {
      const min = Number(input.min) || 0;
      const max = Number(input.max);
      if (!Number.isFinite(max) || max <= min) return false;
      const value = Math.round(min + (max - min) * Math.min(1, Math.max(0, fraction)));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, String(value));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },

    /** Click a custom progress bar at a fraction of its width (press, move, release). */
    clickAt(el, fraction) {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (!r.width) return false;
      const x = r.left + r.width * Math.min(1, Math.max(0, fraction));
      const y = r.top + r.height / 2;
      const fire = (type, buttons) => {
        const init = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0, buttons };
        const Ctor = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
        let ev;
        try {
          ev = new Ctor(type, init);
        } catch (_) {
          // Some browsers reject a `view` from another scope; it isn't needed for dispatch.
          const { view, ...rest } = init;
          ev = new Ctor(type, rest);
        }
        el.dispatchEvent(ev);
      };
      fire('pointerdown', 1);
      fire('mousedown', 1);
      fire('pointermove', 1);
      fire('mousemove', 1);
      fire('pointerup', 0);
      fire('mouseup', 0);
      fire('click', 0);
      return true;
    },

    /** Element a MutationRecord happened in (text nodes -> their parent). */
    mutationElement(rec) {
      const t = rec.target;
      return t.nodeType === 1 ? t : t.parentElement;
    },

    /**
     * Watch a subtree for DOM changes without waking up on noise.
     * The root may not exist yet (single-page apps), so we look for it a
     * bounded number of times and then give up. `ignore` is a selector for
     * regions that change constantly (e.g. a progress timer).
     */
    watch(rootSelector, onChange, { ignore, attributes } = {}) {
      let observer = null;
      let retry = null;

      const attach = () => {
        const root = document.querySelector(rootSelector);
        if (!root) return false;
        observer = new MutationObserver((records) => {
          for (const rec of records) {
            const el = UMP.util.mutationElement(rec);
            if (ignore && el && el.closest(ignore)) continue;
            onChange();
            return;
          }
        });
        observer.observe(root, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: attributes || ['aria-label', 'src', 'href', 'class', 'aria-disabled', 'disabled'],
        });
        return true;
      };

      if (!attach()) {
        let tries = 0;
        retry = setInterval(() => {
          if (attach() || ++tries >= 30) {
            clearInterval(retry);
            retry = null;
            if (observer) onChange();
          }
        }, 2000);
      }

      return () => {
        if (observer) observer.disconnect();
        if (retry) clearInterval(retry);
      };
    },
  };
})();
