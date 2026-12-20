// Colour features of one poster: its accent colour, and k-means clusters with their share of the image.
import { rgbToOklab, oklabToRgb } from './color.js';

/** Bump when the stored feature format or the analysis changes; old cache entries are then ignored. */
export const FEATURE_VERSION = 3;
export const THUMB_WIDTH = 40;
export const THUMB_HEIGHT = 60;
/** Share of each side that is cut off before analysis (borders, rating boxes). */
export const EDGE_CROP = 0.04;
export const CLUSTERS = 5;
/** Numbers per cluster in the flat feature array: r, g, b, area, centre-weighted share. */
export const STRIDE = 5;
const SCALE = 1000;
/** Numbers in front of the clusters: hue (degrees), share, chroma and lightness (0-1000) of the accent colour. */
export const HEADER = 4;
/**
 * A pixel counts towards the accent colour from this OKLCH chroma on, unless it is nearly
 * black. Pale pink or blue already reads as a colour on a black-and-white poster. Orange
 * and brown must be much stronger: at low chroma they are skin and old paper.
 */
export const ACCENT_CHROMA = 0.065;
export const ACCENT_CHROMA_WARM = 0.12;
const WARM_HUES = [15, 95];
const ACCENT_MIN_LIGHTNESS = 0.3;
const ACCENT_BINS = 24;

/**
 * The accent colour: the most common hue among the clearly coloured pixels. The clusters
 * swallow a small coloured title or a piece of clothing on a black-and-white poster;
 * this finds it.
 * @param {Float32Array} lab  OKLab values, three per pixel
 * @returns {number[]} hue (degrees), share of the image, chroma, lightness (the last three 0-1000)
 */
export function findAccent(lab, n) {
  const strength = new Float64Array(ACCENT_BINS);
  const bin = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const a = lab[i * 3 + 1], b = lab[i * 3 + 2], chroma = Math.hypot(a, b);
    if (chroma < ACCENT_CHROMA || lab[i * 3] < ACCENT_MIN_LIGHTNESS) continue;
    const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    if (chroma < ACCENT_CHROMA_WARM && hue >= WARM_HUES[0] && hue <= WARM_HUES[1]) continue;
    bin[i] = Math.min(ACCENT_BINS - 1, Math.floor((hue / 360) * ACCENT_BINS));
    strength[bin[i]] += chroma;
  }
  let peak = -1, best = 0;
  for (let k = 0; k < ACCENT_BINS; k++) {
    const sum = strength[(k + ACCENT_BINS - 1) % ACCENT_BINS] + strength[k] + strength[(k + 1) % ACCENT_BINS];
    if (sum > best) { best = sum; peak = k; }
  }
  if (peak < 0) return [0, 0, 0, 0];
  let count = 0, L = 0, a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    if (bin[i] < 0) continue;
    const off = (bin[i] - peak + ACCENT_BINS) % ACCENT_BINS;
    if (off > 1 && off < ACCENT_BINS - 1) continue;
    count++; L += lab[i * 3]; a += lab[i * 3 + 1]; b += lab[i * 3 + 2];
  }
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return [Math.round(hue) % 360, Math.round((count / n) * SCALE), Math.round((Math.hypot(a, b) / count) * SCALE), Math.round((L / count) * SCALE)];
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Weight of a pixel for picking the dominant colour: the middle of a poster
 * carries the motif, the edges carry borders and credits.
 */
export function centreWeight(x, y, w, h) {
  const dx = (x + 0.5) / w - 0.5, dy = (y + 0.5) / h - 0.5;
  return 0.35 + 0.65 * Math.exp(-(dx * dx + dy * dy) / (2 * 0.3 * 0.3));
}

/**
 * @param {Uint8Array|Uint8ClampedArray|number[]} rgb  w*h*3 bytes, row by row
 * @returns {number[]} flat array: HEADER numbers for the accent colour (see findAccent), then
 *   STRIDE numbers per cluster, largest area first: r, g, b (0-255), area share and
 *   centre-weighted share (both 0-1000).
 */
export function extractFeatures(rgb, w = THUMB_WIDTH, h = THUMB_HEIGHT, k = CLUSTERS) {
  const n = w * h;
  if (rgb.length < n * 3) throw new Error('pixel data too short');
  const lab = new Float32Array(n * 3);
  const weight = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [L, a, b] = rgbToOklab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    lab[i * 3] = L; lab[i * 3 + 1] = a; lab[i * 3 + 2] = b;
    weight[i] = centreWeight(i % w, (i / w) | 0, w, h);
  }

  // k-means++ start with a fixed seed, so the same poster always gives the same result.
  const rand = mulberry32(12345);
  const centres = [];
  const minDist = new Float32Array(n).fill(Infinity);
  let pick = Math.floor(rand() * n);
  for (let c = 0; c < k; c++) {
    centres.push([lab[pick * 3], lab[pick * 3 + 1], lab[pick * 3 + 2]]);
    let total = 0;
    for (let i = 0; i < n; i++) {
      const d = (lab[i * 3] - centres[c][0]) ** 2 + (lab[i * 3 + 1] - centres[c][1]) ** 2 +
        (lab[i * 3 + 2] - centres[c][2]) ** 2;
      if (d < minDist[i]) minDist[i] = d;
      total += minDist[i];
    }
    if (total < 1e-9) break; // fewer distinct colours than clusters
    let target = rand() * total;
    pick = n - 1;
    for (let i = 0; i < n; i++) {
      target -= minDist[i];
      if (target <= 0) { pick = i; break; }
    }
  }

  const label = new Uint8Array(n);
  const kk = centres.length;
  for (let iter = 0; iter < 16; iter++) {
    let changed = iter === 0;
    for (let i = 0; i < n; i++) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < kk; c++) {
        const d = (lab[i * 3] - centres[c][0]) ** 2 + (lab[i * 3 + 1] - centres[c][1]) ** 2 +
          (lab[i * 3 + 2] - centres[c][2]) ** 2;
        if (d < bestD) { bestD = d; best = c; }
      }
      if (label[i] !== best) { label[i] = best; changed = true; }
    }
    if (!changed) break;
    const sum = Array.from({ length: kk }, () => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const s = sum[label[i]];
      s[0] += lab[i * 3]; s[1] += lab[i * 3 + 1]; s[2] += lab[i * 3 + 2]; s[3]++;
    }
    for (let c = 0; c < kk; c++) {
      if (sum[c][3]) centres[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
    }
  }

  const area = new Float64Array(kk), weighted = new Float64Array(kk);
  let weightTotal = 0;
  for (let i = 0; i < n; i++) {
    area[label[i]]++;
    weighted[label[i]] += weight[i];
    weightTotal += weight[i];
  }
  const clusters = [];
  for (let c = 0; c < kk; c++) {
    if (!area[c]) continue;
    clusters.push([
      ...oklabToRgb(...centres[c]),
      Math.round((area[c] / n) * SCALE),
      Math.round((weighted[c] / weightTotal) * SCALE),
    ]);
  }
  clusters.sort((p, q) => q[3] - p[3]);
  return [...findAccent(lab, n), ...clusters.flat()];
}

/** Flat feature array back to objects with shares as fractions. */
export function readClusters(features) {
  const out = [];
  for (let i = HEADER; i + STRIDE <= features.length; i += STRIDE) {
    out.push({
      rgb: [features[i], features[i + 1], features[i + 2]],
      area: features[i + 3] / SCALE,
      weight: features[i + 4] / SCALE,
    });
  }
  return out;
}

/** The accent colour of a feature array; `share` is 0 if the poster has none. */
export function readAccent(features) {
  const [hue = 0, share = 0, chroma = 0, lightness = 0] = features;
  return { hue, share: share / SCALE, chroma: chroma / SCALE, lightness: lightness / SCALE };
}

/**
 * Feature array for a synthetic poster made of flat colour areas. Used by tests and demos.
 * @param {{hue: number, share: number, chroma?: number, lightness?: number}} [accent]
 */
export function featuresFromAreas(areas, accent = null) {
  const header = accent
    ? [accent.hue, accent.share * SCALE, (accent.chroma ?? 0.18) * SCALE, (accent.lightness ?? 0.65) * SCALE].map(Math.round)
    : [0, 0, 0, 0];
  return [...header, ...areas
    .slice()
    .sort((p, q) => q.share - p.share)
    .flatMap(({ rgb, share, weight = share }) => [...rgb, Math.round(share * SCALE), Math.round(weight * SCALE)])];
}
