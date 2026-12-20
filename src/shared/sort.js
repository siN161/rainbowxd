// Classification and ordering of posters. Pure functions: same input, same output.
import { rgbToOklab, oklabToOklch, oklabToRgb, rgbToHsv, labDistance, rgbToHex } from './color.js';
import { readClusters, readAccent } from './features.js';

export const DEFAULT_SETTINGS = Object.freeze({
  /**
   * OKLCH hue (degrees) where the colour sequence starts. With `reverse` on, 115 gives
   * yellow, orange, red, pink, purple, blue, green: it follows on from the white
   * posters and leads into the dark ones.
   */
  startHue: 115,
  /** Number of hue bands; inside a band posters run by lightness. 0 = plain hue order. */
  steps: 16,
  /** Share of coloured area from which a poster counts as colourful. */
  minColor: 0.3,
  /**
   * How much white a poster needs, compared with its colour, to count as a white poster
   * (0-1). White share / (white share + colour share); pale colours count less than vivid ones.
   */
  whiteBackground: 0.35,
  /** Same as minColor, but for posters that are mostly dark. */
  darkMinColor: 0.3,
  /**
   * HSV saturation from which an area counts as coloured (0.25 in boxdsort.py). Lower it
   * and pale tints such as cream or haze count as colour instead of white or grey.
   */
  minSaturation: 0.25,
  /**
   * HSV value from which an area counts as coloured (0.18 in boxdsort.py). Lower it and
   * very dark blues or reds count as colour instead of black.
   */
  minValue: 0.1,
  /** Where black, white and grey posters go: 'start', 'end' or 'split' (light first, dark last). */
  neutrals: 'split',
  /**
   * 'light': white posters first; 'dark': black posters first. With neutrals 'split' the
   * whole list is mirrored, otherwise only the order inside the neutral block changes.
   */
  neutralOrder: 'light',
  /** Run through the hues downwards (yellow to red) instead of upwards (yellow to green). */
  reverse: true,
  /**
   * Black, white and grey posters with a small splash of colour (a pink title, a red coat)
   * are put together by that colour, next to the colourful posters.
   */
  accents: true,
  /** Size of the neighbourhood that may be rearranged for smoother transitions. 0 = off. */
  smoothing: 8,
  /** Posters per row in the grid the list is shown in. 0 = unknown. */
  columns: 5,
  /** Also match posters with the ones above and below them. Needs columns. */
  gridAware: false,
});

/** Fixed limits for single colour areas. */
export const LIMITS = Object.freeze({
  minChroma: 0.015, // OKLCH chroma below which an area has no colour; HSV saturation is noise near black
  lightLightness: 0.82, // OKLab lightness from which an uncoloured area is "white"
  minWhiteShare: 0.18, // below this share of white a poster is never a "white poster"
  whiteOverDark: 0.6, // white must be at least this multiple of the dark area
  fullChroma: 0.12, // OKLCH chroma from which a colour counts fully against the white
  fullPastelChroma: 0.04, // the same for pastels (light, and not skin-toned)
  pastelLightness: 0.5,
  skinHue: [15, 80], // OKLCH hue range of faces, sepia and paper
  pastelSaturationFactor: 0.7, // a pastel needs only this much of the saturation limit
  pureLightness: 0.9, // clean white: at least this light ...
  pureChroma: 0.015, // ... and this free of tint
  whiteChroma: 0.03, // above this an area that light is a pastel, not white
  tintChroma: 0.01, // from here a white area has a recognisable tint
  darkLightness: 0.35, // OKLab lightness below which an area is "dark"
  darkPosterShare: 0.5, // dark area from which a poster is treated as a dark poster
  familyHue: 35, // colour areas this close in hue (degrees) count as one colour family
  familyChroma: 0.1, // chroma from which a colour area counts fully when picking the family
  accentShare: 0.012, // share of clearly coloured pixels from which a neutral poster has an accent colour
  blackLightness: 0.22, // neutral posters darker than this on average are "black", not grey
  splitLightness: 0.6, // neutral posters lighter than this go to the front in 'split' mode
});

/** What a poster can be pinned to by hand. */
/** Colours a poster can be pinned to, with the OKLCH hue (degrees) at the middle of each. */
export const HUE_PINS = Object.freeze({ yellow: 100, orange: 62, red: 27, pink: 350, purple: 305, blue: 255, green: 150 });
export const PINS = Object.freeze(['light', 'colour', 'dark', ...Object.keys(HUE_PINS).map((name) => `hue:${name}`)]);

const hueDistance = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
/** The pin colour a hue is closest to. */
function nearestHuePin(hue) {
  let best = null;
  for (const name in HUE_PINS) if (best === null || hueDistance(hue, HUE_PINS[name]) < hueDistance(hue, HUE_PINS[best])) best = name;
  return best;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Fills in missing settings and forces every value into its valid range. */
export function normaliseSettings(settings = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  return {
    startHue: ((num(s.startHue, DEFAULT_SETTINGS.startHue) % 360) + 360) % 360,
    steps: clamp(Math.round(num(s.steps, 0)), 0, 36),
    minColor: clamp(num(s.minColor, DEFAULT_SETTINGS.minColor), 0, 1),
    whiteBackground: clamp(num(s.whiteBackground, DEFAULT_SETTINGS.whiteBackground), 0, 1),
    darkMinColor: clamp(num(s.darkMinColor, DEFAULT_SETTINGS.darkMinColor), 0, 1),
    minSaturation: clamp(num(s.minSaturation, DEFAULT_SETTINGS.minSaturation), 0.03, 0.6),
    minValue: clamp(num(s.minValue, DEFAULT_SETTINGS.minValue), 0.03, 0.5),
    neutrals: ['start', 'end', 'split'].includes(s.neutrals) ? s.neutrals : DEFAULT_SETTINGS.neutrals,
    neutralOrder: s.neutralOrder === 'dark' ? 'dark' : 'light',
    reverse: Boolean(s.reverse),
    accents: Boolean(s.accents),
    smoothing: clamp(Math.round(num(s.smoothing, DEFAULT_SETTINGS.smoothing)), 0, 24),
    columns: clamp(Math.round(num(s.columns, DEFAULT_SETTINGS.columns)), 0, 60),
    gridAware: Boolean(s.gridAware),
  };
}

/**
 * Decides whether a poster is colourful or neutral and which colour stands for it.
 * All area checks use the plain area. The centre weighting only picks the dominant colour,
 * otherwise a bright motif in the middle would pull a white poster back into the colours.
 * `pin` overrules the decision: 'light' (white block), 'dark' (black block), 'colour',
 * or 'hue:<name>' for one of HUE_PINS (colourful, and of that colour).
 */
export function describePoster(features, settings = DEFAULT_SETTINGS, pin = null) {
  const clusters = readClusters(features).map((c) => {
    const lab = rgbToOklab(...c.rgb);
    const [L, chroma, hue] = oklabToOklch(...lab);
    const [, sat, val] = rgbToHsv(...c.rgb);
    // Light, pale orange and brown are mostly faces and paper. Light, pale blue or green
    // is sky, water or haze and reads as a colour much sooner.
    const pastel = L >= LIMITS.pastelLightness && !(hue >= LIMITS.skinHue[0] && hue <= LIMITS.skinHue[1]);
    const neededSaturation = settings.minSaturation * (pastel ? LIMITS.pastelSaturationFactor : 1);
    const coloured = sat >= neededSaturation && val >= settings.minValue && chroma >= LIMITS.minChroma;
    return {
      ...c, lab, L, chroma, hue, coloured, pastel,
      light: !coloured && L >= LIMITS.lightLightness && chroma <= LIMITS.whiteChroma,
      dark: L < LIMITS.darkLightness, // whether or not it still shows a colour
    };
  });

  let candidates = clusters.filter((c) => c.coloured);
  const pinName = typeof pin === 'string' && pin.startsWith('hue:') && pin.slice(4) in HUE_PINS ? pin.slice(4) : null;
  let colourShare = 0, lightShare = 0, whiteShare = 0, pureShare = 0, darkShare = 0, vividShare = 0, total = 0;
  const mean = [0, 0, 0];
  for (const c of clusters) {
    total += c.area;
    if (c.dark) darkShare += c.area;
    if (c.L >= LIMITS.pureLightness && c.chroma <= LIMITS.pureChroma) pureShare += c.area;
    if (c.light) {
      lightShare += c.area;
      // White that leans towards a colour of the poster belongs to that colour: clouds
      // in a blue sky are sky, not a white background.
      const tinted = c.chroma >= LIMITS.tintChroma && candidates.some((k) =>
        k.area >= 0.1 && Math.abs(((k.hue - c.hue + 540) % 360) - 180) <= 40);
      whiteShare += c.area * (tinted ? 0.5 : 1);
    } else if (c.coloured) {
      colourShare += c.area;
      // Skin tones and dull colours do not stand up to a white background, pastels do.
      vividShare += c.area * Math.min(1, c.chroma / (c.pastel ? LIMITS.fullPastelChroma : LIMITS.fullChroma));
    }
    for (let i = 0; i < 3; i++) mean[i] += c.lab[i] * c.area;
  }
  total ||= 1;
  for (let i = 0; i < 3; i++) mean[i] /= total;
  colourShare /= total; lightShare /= total; whiteShare /= total; pureShare /= total; darkShare /= total; vividShare /= total;

  // White only counts as the background if there is enough of it and it is not
  // just a title or a face on a mostly dark poster.
  const whiteBackground = lightShare >= LIMITS.minWhiteShare && lightShare >= LIMITS.whiteOverDark * darkShare;
  const whiteness = whiteBackground ? whiteShare / (whiteShare + vividShare) : 0;
  let tone = whiteness >= settings.whiteBackground ? 'light'
    : darkShare >= LIMITS.darkPosterShare ? 'dark' : 'mid';
  const needed = tone === 'dark' ? settings.darkMinColor : settings.minColor;
  let colourful = tone !== 'light' && candidates.length > 0 && colourShare >= needed;
  if (pin === 'light' || pin === 'dark') {
    tone = pin;
    colourful = false;
  } else if (pinName) {
    colourful = true;
    if (tone === 'light') tone = 'mid';
  } else if (pin === 'colour') {
    // Pinned as colourful: take whatever colour there is, however faint.
    if (!candidates.length) candidates = clusters.filter((c) => c.chroma > 0.002);
    colourful = candidates.length > 0;
    if (tone === 'light') tone = 'mid';
  }

  const base = { tone, pin, lightness: mean[0], mean, shares: { colour: colourShare, light: lightShare, dark: darkShare }, whiteness,
    // How clearly a poster is "white background": clean white counts, colour and dark areas count against it.
    whitePurity: pureShare - 0.6 * colourShare - 0.4 * darkShare,
  };
  if (!colourful) {
    const spot = readAccent(features);
    // Pinned to white or black means: treat it as plain, whatever colour it shows.
    if (spot.share >= LIMITS.accentShare && !pin) base.accent = nearestHuePin(spot.hue);
    return { ...base, group: 'neutral', hue: 0, chroma: 0, lab: mean, swatch: rgbToHex(...oklabToRgb(...mean)) };
  }

  // The colour of a poster is its largest colour family, not its most vivid spot:
  // areas of a similar hue are added up, and each counts by its size. Vividness only
  // counts up to a point, so a small glowing accent does not outvote a blue poster.
  const strength = (c) => (0.5 * c.area + 0.5 * c.weight) * Math.min(1, c.chroma / LIMITS.familyChroma) + 1e-9;
  const hueGap = (a, b) => Math.abs(((a.hue - b.hue + 540) % 360) - 180);
  let family = [], best = -1;
  if (pinName) {
    // Pinned to a colour: go by the areas of the poster that have this colour, so it
    // sits with the matching shade. Without any, it goes to the middle of the colour.
    family = clusters.filter((c) => c.chroma >= LIMITS.tintChroma && nearestHuePin(c.hue) === pinName);
    best = family.reduce((sum, c) => sum + strength(c), 0);
    if (!family.length) {
      const hue = HUE_PINS[pinName], angle = (hue * Math.PI) / 180;
      const lab = [clamp(mean[0], 0.35, 0.75), 0.1 * Math.cos(angle), 0.1 * Math.sin(angle)];
      return { ...base, group: 'colour', hue, chroma: 0.1, lab, swatch: rgbToHex(...oklabToRgb(...lab)) };
    }
  }
  for (const centre of pinName ? [] : candidates) {
    const members = candidates.filter((c) => hueGap(c, centre) <= LIMITS.familyHue);
    const score = members.reduce((sum, c) => sum + strength(c), 0);
    if (score > best + 1e-12) { best = score; family = members; }
  }
  let x = 0, y = 0;
  const lab = [0, 0, 0];
  for (const c of family) {
    const w = strength(c) / best;
    x += Math.cos((c.hue * Math.PI) / 180) * w;
    y += Math.sin((c.hue * Math.PI) / 180) * w;
    for (let i = 0; i < 3; i++) lab[i] += c.lab[i] * w;
  }
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { ...base, group: 'colour', hue, chroma: Math.hypot(lab[1], lab[2]), lab, swatch: rgbToHex(...oklabToRgb(...lab)) };
}

/** How different two posters look: dominant colour first, overall impression second. */
export function posterDistance(p, q) {
  return labDistance(p.lab, q.lab) + 0.5 * labDistance(p.mean, q.mean);
}

const WRAP_WEIGHT = 0.25; // last poster of a row and first of the next are not really neighbours
const VERTICAL_WEIGHT = 0.8;

/**
 * Sum of the differences between neighbouring posters. With `columns` the posters
 * directly below count too. `offset` is the grid position of the first entry.
 */
export function sequenceCost(seq, distance, { columns = 0, offset = 0 } = {}) {
  let cost = 0;
  for (let p = 0; p + 1 < seq.length; p++) {
    const wraps = columns > 0 && (offset + p + 1) % columns === 0;
    cost += (wraps ? WRAP_WEIGHT : 1) * distance(seq[p], seq[p + 1]);
  }
  if (columns > 0) {
    for (let p = 0; p + columns < seq.length; p++) cost += VERTICAL_WEIGHT * distance(seq[p], seq[p + columns]);
  }
  return cost;
}

/**
 * Makes neighbours more alike by reversing short runs (2-opt in a window). No entry
 * moves further than twice the window from where it started, so the overall
 * progression of the sequence stays intact.
 */
export function smoothSequence(seq, distance, { window = 8, columns = 0, offset = 0, passes = 6 } = {}) {
  const n = seq.length;
  if (n < 3 || window < 2) return seq.slice();
  const order = seq.slice();
  const home = new Map(seq.map((id, i) => [id, i]));
  const maxShift = window * 2;
  const edge = (p, q) => distance(order[p], order[q]);
  const localCost = (i, j) => {
    let cost = 0;
    for (let p = Math.max(0, i - 1); p <= Math.min(n - 2, j); p++) {
      const wraps = columns > 0 && (offset + p + 1) % columns === 0;
      cost += (wraps ? WRAP_WEIGHT : 1) * edge(p, p + 1);
    }
    if (columns > 0) {
      for (let p = Math.max(0, i - columns); p <= Math.min(n - 1 - columns, j); p++) {
        cost += VERTICAL_WEIGHT * edge(p, p + columns);
      }
    }
    return cost;
  };
  const reverse = (i, j) => {
    for (; i < j; i++, j--) [order[i], order[j]] = [order[j], order[i]];
  };

  for (let pass = 0; pass < passes; pass++) {
    let improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < Math.min(n, i + window); j++) {
        let allowed = true;
        for (let p = i; p <= j && allowed; p++) {
          allowed = Math.abs(i + j - p - home.get(order[p])) <= maxShift;
        }
        if (!allowed) continue;
        const before = localCost(i, j);
        reverse(i, j);
        if (localCost(i, j) < before - 1e-9) improved = true;
        else reverse(i, j);
      }
    }
    if (!improved) break;
  }
  return order;
}

/**
 * What the sorting goes by for one poster, as a colour (OKLab): its hue, or its grey if
 * it is a neutral poster. Lined up in list order these make the gradient the
 * list is meant to follow.
 */
export function guideColour(d) {
  const angle = ((d.group === 'colour' ? d.hue : HUE_PINS[d.accent] ?? 0) * Math.PI) / 180;
  // Colourful posters: the pure hue at one fixed lightness, so the strip reads as a rainbow
  // however dark the posters are.
  if (d.group === 'colour') return [0.7, 0.15 * Math.cos(angle), 0.15 * Math.sin(angle)];
  // Neutral posters: their grey, with a tint for those sorted by an accent colour.
  const L = clamp(d.lightness, 0.12, 0.97);
  const chroma = d.accent ? 0.05 * Math.min(1, L / 0.45, (1 - L) / 0.2) : 0;
  return [L, chroma * Math.cos(angle), chroma * Math.sin(angle)];
}

/**
 * @param {{id: string, features: number[]|null, pin?: string}[]} items  in original list order
 * @returns {{order: string[], info: Record<string, {group: string, swatch?: string, guide?: number[]}>,
 *            counts: {colour: number, neutral: number, missing: number}}}
 */
export function sortPosters(items, rawSettings) {
  const settings = normaliseSettings(rawSettings);
  const described = new Map();
  const colour = [], neutral = [], missing = [];
  for (const item of items) {
    if (!item.features || !item.features.length) { missing.push(item.id); continue; }
    const d = describePoster(item.features, settings, PINS.includes(item.pin) ? item.pin : null);
    described.set(item.id, d);
    (d.group === 'colour' ? colour : neutral).push(item.id);
  }
  const get = (id) => described.get(id);
  const position = new Map(items.map((item, i) => [item.id, i]));
  const tie = (a, b) => position.get(a) - position.get(b);

  // Distance from the start hue, counted upwards or (reversed) downwards around the colour wheel.
  const shifted = (id) => ((settings.reverse ? -1 : 1) * (get(id).hue - settings.startHue) + 360) % 360;
  if (settings.steps > 0) {
    const band = (id) => Math.min(settings.steps - 1, Math.floor((shifted(id) / 360) * settings.steps));
    colour.sort((a, b) => {
      const ba = band(a), bb = band(b);
      if (ba !== bb) return ba - bb;
      const byLight = get(b).lightness - get(a).lightness; // light to dark
      return (ba % 2 === 0 ? byLight : -byLight) || tie(a, b);
    });
  } else {
    colour.sort((a, b) => shifted(a) - shifted(b) || tie(a, b));
  }

  // In 'split' mode "black first" is the exact mirror image of "white first": the list
  // is built white first and turned around at the end.
  const mirror = settings.neutrals === 'split' && settings.neutralOrder === 'dark';
  const lightFirst = settings.neutralOrder === 'light' || mirror;
  neutral.sort((a, b) => (lightFirst ? 1 : -1) * (get(b).lightness - get(a).lightness) || tie(a, b));

  // Neutral posters with an accent colour: one run per colour, in the order of the colours.
  const hasAccent = (id) => settings.accents && Boolean(get(id).accent);
  const accentKey = (id) => ((settings.reverse ? -1 : 1) * (HUE_PINS[get(id).accent] - settings.startHue) + 360) % 360;
  const byAccent = (list) => list.filter(hasAccent).sort((a, b) =>
    accentKey(a) - accentKey(b) || get(b).lightness - get(a).lightness || tie(a, b));
  const plainOnes = (list) => list.filter((id) => !hasAccent(id));
  const plainBlocks = new Set(); // only these are smoothed; an accent run stays as sorted

  let blocks;
  const keep = (block) => { plainBlocks.add(block); return block; };
  if (settings.neutrals === 'start') blocks = [keep(plainOnes(neutral)), byAccent(neutral), keep(colour)];
  else if (settings.neutrals === 'split') {
    // White-background posters belong with the light ones even when a dark figure lowers their average.
    const isLight = (id) => get(id).pin !== 'dark'
      && (get(id).tone === 'light' || get(id).lightness >= LIMITS.splitLightness);
    // The light block runs from clean white backgrounds to grey, beige and busier
    // posters, so that it fades into the colours instead of stopping abruptly.
    const light = neutral.filter(isLight).sort((a, b) =>
      (lightFirst ? 1 : -1) * (get(b).whitePurity - get(a).whitePurity || get(b).lightness - get(a).lightness) || tie(a, b));
    const rest = neutral.filter((id) => !isLight(id));
    // Grey posters follow the colours, solid black ones close the list. The dark posters
    // with an accent sit between the two, so the black ones among them stay near the end.
    const isBlack = (id) => get(id).lightness < LIMITS.blackLightness;
    const grey = plainOnes(rest).filter((id) => !isBlack(id)), black = plainOnes(rest).filter(isBlack);
    // plain white, white with accents, colours, plain grey, dark with accents, plain black
    blocks = [keep(plainOnes(light)), byAccent(light), keep(colour), keep(grey), byAccent(rest), keep(black)];
    if (!lightFirst) blocks.reverse();
  } else blocks = [keep(colour), byAccent(neutral), keep(plainOnes(neutral))];

  if (settings.smoothing >= 2) {
    const cache = new Map();
    const distance = (a, b) => {
      const key = a < b ? a + '|' + b : b + '|' + a;
      let d = cache.get(key);
      if (d === undefined) cache.set(key, (d = posterDistance(get(a), get(b))));
      return d;
    };
    const columns = settings.gridAware ? settings.columns : 0;
    let offset = 0;
    blocks = blocks.map((block) => {
      if (!plainBlocks.has(block)) { offset += block.length; return block; }
      // In a short block the window would span everything and undo the hue order.
      const window = Math.min(settings.smoothing, Math.floor(block.length / 4));
      const out = smoothSequence(block, distance, { window, columns, offset });
      offset += block.length;
      return out;
    });
  }

  const info = {};
  for (const [id, d] of described) info[id] = { group: d.group, swatch: d.swatch, guide: guideColour(d) };
  for (const id of missing) info[id] = { group: 'missing' };
  return {
    order: [...(mirror ? blocks.flat().reverse() : blocks.flat()), ...missing],
    info,
    counts: { colour: colour.length, neutral: neutral.length, missing: missing.length },
  };
}
