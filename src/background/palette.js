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

export const NEUTRAL = { c1: '#1d1e22', c2: '#2a2c33' };

export async function extractPalette(url) {
  const res = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob, {
    resizeWidth: SIZE,
    resizeHeight: SIZE,
    resizeQuality: 'medium',
  });
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return paletteFromPixels(ctx.getImageData(0, 0, SIZE, SIZE).data);
}

// ---- Pure functions (unit-testable) ---------------------------------------

export function rgbToHsl(r, g, b) {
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

export function hslToHex(h, s, l) {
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

export function paletteFromPixels(data) {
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
