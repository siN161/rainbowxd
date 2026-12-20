import test from 'node:test';
import assert from 'node:assert/strict';
import { featuresFromAreas } from '../src/shared/features.js';
import { oklabToRgb } from '../src/shared/color.js';
import {
  DEFAULT_SETTINGS, HUE_PINS, normaliseSettings, describePoster, sortPosters, smoothSequence, sequenceCost,
} from '../src/shared/sort.js';

const WHITE = [255, 255, 255], BLACK = [8, 8, 8], RED = [215, 25, 25], GREY = [128, 128, 128];
const flat = (rgb) => featuresFromAreas([{ rgb, share: 1 }]);
const mix = (...parts) => featuresFromAreas(parts.map(([rgb, share, weight]) => ({ rgb, share, weight })));
/** A fully saturated poster of a given OKLCH hue. */
const hueColour = (hue, L = 0.65, C = 0.15) =>
  oklabToRgb(L, C * Math.cos((hue * Math.PI) / 180), C * Math.sin((hue * Math.PI) / 180));
const ids = (n) => Array.from({ length: n }, (_, i) => `f${i}`);
const plain = { smoothing: 0, steps: 0, neutrals: 'end', reverse: false };

test('white poster with 35 % red is neutral and light', () => {
  const d = describePoster(mix([WHITE, 0.65], [RED, 0.35]), DEFAULT_SETTINGS);
  assert.equal(d.group, 'neutral');
  assert.equal(d.tone, 'light');
});

test('a red motif in the centre does not pull a white poster into the colours', () => {
  // 35 % of the area, but 70 % of the centre-weighted share.
  const d = describePoster(mix([WHITE, 0.65, 0.3], [RED, 0.35, 0.7]), DEFAULT_SETTINGS);
  assert.equal(d.group, 'neutral');
});

test('a white background beats pale colours such as skin tones, but not vivid colour', () => {
  const SKIN = [205, 165, 145], WHITE_SHARE = 0.26;
  // Measured on real posters: about a quarter white, the rest faces and clothes.
  assert.equal(describePoster(mix([WHITE, WHITE_SHARE], [SKIN, 0.5], [BLACK, 0.24]), DEFAULT_SETTINGS).tone, 'light');
  assert.equal(describePoster(mix([WHITE, WHITE_SHARE], [RED, 0.5], [BLACK, 0.24]), DEFAULT_SETTINGS).group, 'colour');
  // Nor does a white title or face on a dark poster; there the dark threshold decides.
  const darkWithWhite = describePoster(mix([BLACK, 0.65], [WHITE, 0.2], [RED, 0.15]), normaliseSettings({ darkMinColor: 0.1 }));
  assert.equal(darkWithWhite.tone, 'dark');
  assert.equal(darkWithWhite.group, 'colour');
  // A small white title on a colourful poster never makes it a white poster.
  assert.equal(describePoster(mix([WHITE, 0.1], [SKIN, 0.9]), DEFAULT_SETTINGS).tone, 'mid');
});

test('clouds in a blue sky are not a white background', () => {
  // Cluster colours measured on a real poster: bluish white clouds, pale sky, green bus.
  const sky = mix([[230, 238, 246], 0.34], [[184, 215, 236], 0.24], [[83, 129, 119], 0.21], [[156, 179, 191], 0.15], [[36, 54, 49], 0.06]);
  const d = describePoster(sky, DEFAULT_SETTINGS);
  assert.equal(d.group, 'colour');
  assert.ok(d.hue > 160 && d.hue < 260, `hue ${d.hue}`);
  // The same amount of neutral white beside faces stays a white poster.
  assert.equal(describePoster(mix([WHITE, 0.34], [[205, 165, 145], 0.45], [BLACK, 0.21]), DEFAULT_SETTINGS).tone, 'light');
});

test('the white background threshold is adjustable', () => {
  const poster = mix([WHITE, 0.65], [RED, 0.35]);
  assert.equal(describePoster(poster, normaliseSettings({ whiteBackground: 0.7 })).group, 'colour');
  assert.equal(describePoster(poster, normaliseSettings({ whiteBackground: 0.6 })).group, 'neutral');
});

test('black poster with 20 % red: the dark threshold decides', () => {
  const poster = mix([BLACK, 0.8], [RED, 0.2]);
  assert.equal(describePoster(poster, DEFAULT_SETTINGS).tone, 'dark');
  assert.equal(describePoster(poster, normaliseSettings({ darkMinColor: 0.3 })).group, 'neutral');
  assert.equal(describePoster(poster, normaliseSettings({ darkMinColor: 0.15 })).group, 'colour');
  // The threshold for other posters has no say here.
  assert.equal(describePoster(poster, normaliseSettings({ darkMinColor: 0.3, minColor: 0.05 })).group, 'neutral');
});

test('a mid-toned poster uses the general colour threshold', () => {
  const poster = mix([GREY, 0.8], [RED, 0.2]);
  assert.equal(describePoster(poster, normaliseSettings({ minColor: 0.3, darkMinColor: 0.05 })).group, 'neutral');
  assert.equal(describePoster(poster, normaliseSettings({ minColor: 0.15 })).group, 'colour');
});

test('fully red poster is colourful with a red hue', () => {
  const d = describePoster(flat(RED), DEFAULT_SETTINGS);
  assert.equal(d.group, 'colour');
  assert.ok(d.hue > 15 && d.hue < 40, `hue ${d.hue}`);
  assert.equal(d.swatch, '#d71919');
});

test('black, white and grey posters are neutral; very dark colour does not count', () => {
  for (const rgb of [BLACK, WHITE, GREY, [20, 3, 3]]) assert.equal(describePoster(flat(rgb), DEFAULT_SETTINGS).group, 'neutral');
});

test('how dark and how pale a colour may be is adjustable', () => {
  const NAVY = [11, 21, 27], CREAM = [246, 239, 218]; // measured on real posters
  assert.equal(describePoster(flat(NAVY), DEFAULT_SETTINGS).group, 'colour');
  assert.equal(describePoster(flat(NAVY), normaliseSettings({ minValue: 0.18 })).group, 'neutral');
  assert.equal(describePoster(flat(CREAM), DEFAULT_SETTINGS).tone, 'light');
  const cream = describePoster(flat(CREAM), normaliseSettings({ minSaturation: 0.08 }));
  assert.equal(cream.group, 'colour');
  assert.ok(cream.hue > 70 && cream.hue < 115, `hue ${cream.hue}`);
  // Near black, saturation is only noise and never makes a colour.
  assert.equal(describePoster(flat([2, 1, 6]), normaliseSettings({ minValue: 0.03 })).group, 'neutral');
});

test('the dominant colour is picked by centre weight, not by area alone', () => {
  const blue = hueColour(264), orange = hueColour(60);
  const d = describePoster(mix([blue, 0.55, 0.3], [orange, 0.45, 0.7]), DEFAULT_SETTINGS);
  assert.ok(Math.abs(d.hue - 60) < 8, `hue ${d.hue}`);
});

test('a small glowing accent does not outvote the main colour of a poster', () => {
  const dullBlue = hueColour(250, 0.45, 0.07), fire = hueColour(55, 0.75, 0.18);
  const d = describePoster(mix([dullBlue, 0.7, 0.7], [fire, 0.1, 0.1], [BLACK, 0.2, 0.2]), DEFAULT_SETTINGS);
  assert.ok(Math.abs(d.hue - 250) < 8, `hue ${d.hue}`);
  // Two shades of one colour count together against a single other colour.
  const two = describePoster(mix([hueColour(20), 0.3], [hueColour(40), 0.3], [hueColour(250), 0.4]), DEFAULT_SETTINGS);
  assert.ok(two.hue > 15 && two.hue < 45, `hue ${two.hue}`);
});

test('a pin overrules how a poster is classified', () => {
  const whiteWithRed = mix([WHITE, 0.65], [RED, 0.35]);
  assert.equal(describePoster(whiteWithRed, DEFAULT_SETTINGS, 'colour').group, 'colour');
  assert.equal(describePoster(flat(RED), DEFAULT_SETTINGS, 'light').tone, 'light');
  assert.equal(describePoster(flat(RED), DEFAULT_SETTINGS, 'dark').group, 'neutral');
  assert.equal(describePoster(flat(GREY), DEFAULT_SETTINGS, 'colour').group, 'neutral'); // no colour at all to go by

  const items = [
    { id: 'white', features: flat(WHITE) }, { id: 'red', features: flat(RED) },
    { id: 'black', features: flat(BLACK) }, { id: 'pinned', features: flat(RED) },
  ];
  const at = (pin) => sortPosters(items.map((i) => (i.id === 'pinned' ? { ...i, pin } : i)),
    { smoothing: 0, steps: 0 }).order.indexOf('pinned');
  const plainOrder = sortPosters(items, { smoothing: 0, steps: 0 }).order;
  assert.deepEqual(plainOrder.filter((id) => id !== 'pinned'), ['white', 'red', 'black']);
  assert.ok(at('light') <= 1, 'pinned white sits in the white block');
  assert.ok(at('dark') >= 2, 'pinned black sits in the black block');
  assert.equal(sortPosters(items.map((i) => ({ ...i, pin: 'nonsense' })), {}).counts.colour, 2);
});

test('a colour pin decides which colour a poster counts as', () => {
  const blue = hueColour(262), orange = hueColour(55);
  const both = mix([blue, 0.6], [orange, 0.4]);
  assert.ok(Math.abs(describePoster(both, DEFAULT_SETTINGS).hue - 262) < 8);
  // the poster's own shade of the pinned colour is used, not the middle of the colour
  assert.ok(Math.abs(describePoster(both, DEFAULT_SETTINGS, 'hue:orange').hue - 55) < 4);
  // no such colour on the poster: the middle of the colour, also for a white or grey poster
  const red = describePoster(flat(GREY), DEFAULT_SETTINGS, 'hue:red');
  assert.equal(red.group, 'colour');
  assert.equal(red.hue, HUE_PINS.red);
  assert.equal(describePoster(mix([WHITE, 0.8], [blue, 0.2]), DEFAULT_SETTINGS, 'hue:blue').group, 'colour');
  // in the list it lands among the posters of that colour
  const items = [20, 60, 110, 150, 262, 320].map((h) => ({ id: `h${h}`, features: flat(hueColour(h)) }));
  items.push({ id: 'pinned', features: both, pin: 'hue:orange' });
  const { order } = sortPosters(items, { ...plain, startHue: 0 });
  assert.equal(order[order.indexOf('pinned') + 1], 'h60');
  assert.equal(describePoster(both, DEFAULT_SETTINGS, 'hue:nonsense').pin, 'hue:nonsense'); // unknown: ignored
  assert.ok(Math.abs(describePoster(both, DEFAULT_SETTINGS, 'hue:nonsense').hue - 262) < 8);
});

test('colourful posters run through the hues from the start hue', () => {
  const hues = [200, 20, 320, 110, 260, 60, 350, 150];
  const items = hues.map((h, i) => ({ id: `h${h}`, features: flat(hueColour(h)) }));
  const order = (settings) => sortPosters(items, { ...plain, ...settings }).order.map((id) => Number(id.slice(1)));
  assert.deepEqual(order({ startHue: 0 }), [20, 60, 110, 150, 200, 260, 320, 350]);
  assert.deepEqual(order({ startHue: 345 }), [350, 20, 60, 110, 150, 200, 260, 320]);
  assert.deepEqual(order({ startHue: 100 }), [110, 150, 200, 260, 320, 350, 20, 60]);
  assert.deepEqual(order({ startHue: 0, reverse: true }), [350, 320, 260, 200, 150, 110, 60, 20]);
});

test('neutral posters form their own block by lightness; posters without image come last', () => {
  const items = [
    { id: 'none', features: null },
    { id: 'grey', features: flat(GREY) },
    { id: 'red', features: flat(RED) },
    { id: 'black', features: flat(BLACK) },
    { id: 'white', features: flat(WHITE) },
    { id: 'green', features: flat(hueColour(145)) },
  ];
  const sort = (settings) => sortPosters(items, { ...plain, startHue: 0, ...settings });
  assert.deepEqual(sort({}).order, ['red', 'green', 'white', 'grey', 'black', 'none']);
  assert.deepEqual(sort({ neutrals: 'start' }).order, ['white', 'grey', 'black', 'red', 'green', 'none']);
  assert.deepEqual(sort({ neutralOrder: 'dark' }).order, ['red', 'green', 'black', 'grey', 'white', 'none']);
  assert.deepEqual(sort({ neutrals: 'split' }).order, ['white', 'red', 'green', 'grey', 'black', 'none']);
  // "Black first" mirrors the whole split list; posters without image still come last.
  assert.deepEqual(sort({ neutrals: 'split', neutralOrder: 'dark' }).order, ['black', 'grey', 'green', 'red', 'white', 'none']);
  const result = sort({});
  assert.deepEqual(result.counts, { colour: 2, neutral: 3, missing: 1 });
  assert.equal(result.info.none.group, 'missing');
  assert.equal(result.info.red.group, 'colour');
  assert.match(result.info.grey.swatch, /^#[0-9a-f]{6}$/);
});

test('hue steps: lightness inside a band, direction alternates from band to band', () => {
  const items = [];
  for (const hue of [10, 100]) {
    for (const L of [0.5, 0.8, 0.65]) items.push({ id: `${hue}-${L}`, features: flat(hueColour(hue, L, 0.1)) });
  }
  const { order } = sortPosters(items, { ...plain, startHue: 0, steps: 4 });
  assert.deepEqual(order, ['10-0.8', '10-0.65', '10-0.5', '100-0.5', '100-0.65', '100-0.8']);
});

test('sorting is deterministic and keeps every entry exactly once', () => {
  let seed = 42;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const items = ids(200).map((id) => ({
    id,
    features: rand() < 0.05 ? null : mix(
      [[rand() * 255 | 0, rand() * 255 | 0, rand() * 255 | 0], 0.6],
      [[rand() * 255 | 0, rand() * 255 | 0, rand() * 255 | 0], 0.4]),
  }));
  for (const settings of [{}, { steps: 12 }, { columns: 10, gridAware: true }, { neutrals: 'split', reverse: true }]) {
    const a = sortPosters(items, settings), b = sortPosters(items, settings);
    assert.deepEqual(a.order, b.order);
    assert.deepEqual(a.order.slice().sort(), items.map((i) => i.id).sort());
  }
  const white = sortPosters(items, { neutrals: 'split', neutralOrder: 'light' });
  const black = sortPosters(items, { neutrals: 'split', neutralOrder: 'dark' });
  const placed = (r) => r.order.filter((id) => r.info[id].group !== 'missing');
  assert.deepEqual(placed(black), placed(white).reverse());
  // Equal posters keep their original order.
  const same = ids(5).map((id) => ({ id, features: flat(RED) }));
  assert.deepEqual(sortPosters(same, {}).order, ids(5));
});

test('smoothing lowers the neighbour distance and keeps the overall progression', () => {
  // A ramp where every second value is pushed far away: neighbours differ a lot.
  const value = new Map(ids(60).map((id, i) => [id, i + (i % 2 ? 6 : 0)]));
  const distance = (a, b) => Math.abs(value.get(a) - value.get(b));
  const before = ids(60);
  const after = smoothSequence(before, distance, { window: 8 });
  assert.ok(sequenceCost(after, distance) < sequenceCost(before, distance) * 0.6);
  assert.deepEqual(after.slice().sort(), before.slice().sort());
  after.forEach((id, pos) => assert.ok(Math.abs(pos - before.indexOf(id)) <= 16, `${id} moved too far`));
  assert.deepEqual(smoothSequence(before, distance, { window: 8 }), after);
  assert.deepEqual(smoothSequence(before, distance, { window: 0 }), before);
});

test('grid-aware smoothing also improves the match with the row above', () => {
  let seed = 3;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const point = new Map(ids(80).map((id, i) => [id, [i / 8 + rand() * 4, rand() * 10]]));
  const distance = (a, b) => Math.hypot(point.get(a)[0] - point.get(b)[0], point.get(a)[1] - point.get(b)[1]);
  const base = ids(80), grid = { columns: 8 };
  const flatResult = smoothSequence(base, distance, { window: 8 });
  const gridResult = smoothSequence(base, distance, { window: 8, ...grid });
  assert.ok(sequenceCost(gridResult, distance, grid) < sequenceCost(base, distance, grid));
  assert.ok(sequenceCost(gridResult, distance, grid) <= sequenceCost(flatResult, distance, grid));
});

test('default order: white, then yellow to red to blue to green, then dark', () => {
  const items = [
    { id: 'black', features: flat(BLACK) },
    { id: 'blue', features: flat(hueColour(264)) },
    { id: 'red', features: flat(hueColour(29)) },
    { id: 'green', features: flat(hueColour(145)) },
    { id: 'white', features: flat(WHITE) },
    { id: 'yellow', features: flat(hueColour(100, 0.85)) },
    { id: 'pink', features: flat(hueColour(350)) },
  ];
  assert.deepEqual(sortPosters(items, {}).order, ['white', 'yellow', 'red', 'pink', 'blue', 'green', 'black']);
});

test('the white block runs from clean white backgrounds to grey and beige ones', () => {
  const BEIGE = [226, 220, 205], HAZE = [198, 205, 196], SKIN = [205, 165, 145];
  const items = [
    { id: 'haze', features: flat(HAZE) }, // lighter on average than "faces", but no clean white
    { id: 'faces', features: mix([WHITE, 0.4], [SKIN, 0.3], [BLACK, 0.3]) },
    { id: 'beige', features: flat(BEIGE) },
    { id: 'clean', features: mix([WHITE, 0.85], [BLACK, 0.15]) },
    { id: 'yellow', features: flat(hueColour(100, 0.85)) },
  ];
  assert.deepEqual(sortPosters(items, { smoothing: 0 }).order, ['clean', 'faces', 'beige', 'haze', 'yellow']);
});

test('settings are forced into their valid range', () => {
  const s = normaliseSettings({ startHue: -30, steps: 999, minColor: 5, neutrals: 'x', smoothing: 'abc', columns: -4 });
  assert.equal(s.startHue, 330);
  assert.equal(s.steps, 36);
  assert.equal(s.minColor, 1);
  assert.equal(s.neutrals, DEFAULT_SETTINGS.neutrals);
  assert.equal(s.smoothing, DEFAULT_SETTINGS.smoothing);
  assert.equal(s.columns, 0);
  assert.deepEqual(normaliseSettings(), { ...DEFAULT_SETTINGS });
});

test('black-and-white posters with the same accent colour stand together, next to the colours', () => {
  const accent = (hue, share = 0.03) => ({ hue, share });
  const dark = [[BLACK, 0.9], [GREY, 0.1]].map(([rgb, share]) => ({ rgb, share }));
  const light = [[WHITE, 0.9], [GREY, 0.1]].map(([rgb, share]) => ({ rgb, share }));
  const items = [
    { id: 'dark-plain', features: featuresFromAreas(dark) },
    { id: 'dark-pink-1', features: featuresFromAreas(dark, accent(350)) },
    { id: 'dark-blue', features: featuresFromAreas(dark, accent(255)) },
    { id: 'light-pink', features: featuresFromAreas(light, accent(352)) },
    { id: 'dark-pink-2', features: featuresFromAreas(dark, accent(345)) },
    { id: 'light-plain', features: featuresFromAreas(light) },
    { id: 'dark-speck', features: featuresFromAreas(dark, accent(350, 0.004)) }, // too little to count
    { id: 'red', features: flat(RED) },
  ];
  const sorted = (settings) => sortPosters(items, { smoothing: 0, steps: 0, ...settings }).order;
  // white, white with accent, colours, dark with accents (red side first: pink, then blue), plain dark
  assert.deepEqual(sorted({}), ['light-plain', 'light-pink', 'red', 'dark-pink-1', 'dark-pink-2', 'dark-blue', 'dark-plain', 'dark-speck']);
  assert.deepEqual(sorted({ neutralOrder: 'dark' }), sorted({}).reverse());
  // switched off: by lightness only, in list order
  assert.deepEqual(sorted({ accents: false }), ['light-pink', 'light-plain', 'red', 'dark-plain', 'dark-pink-1', 'dark-blue', 'dark-pink-2', 'dark-speck']);
  // a poster pinned to black counts as plain black
  const pinned = sortPosters(items.map((i) => (i.id === 'dark-blue' ? { ...i, pin: 'dark' } : i)), { smoothing: 0, steps: 0 }).order;
  assert.ok(pinned.indexOf('dark-blue') > pinned.indexOf('dark-pink-2'));
  assert.equal(pinned.indexOf('dark-blue') > pinned.indexOf('dark-plain') - 2, true);
});

test('the guide colour follows hue and lightness, grey for neutral posters', () => {
  const items = [
    { id: 'white', features: flat(WHITE) }, { id: 'red', features: flat(RED) }, { id: 'black', features: flat(BLACK) },
  ];
  const { info } = sortPosters(items, {});
  const chroma = (id) => Math.hypot(info[id].guide[1], info[id].guide[2]);
  assert.ok(chroma('red') > 0.1);
  assert.equal(chroma('white'), 0);
  assert.equal(chroma('black'), 0);
  assert.ok(info.white.guide[0] > info.red.guide[0] && info.red.guide[0] > info.black.guide[0]);
  const hue = (Math.atan2(info.red.guide[2], info.red.guide[1]) * 180) / Math.PI;
  assert.ok(Math.abs(hue - describePoster(flat(RED), DEFAULT_SETTINGS).hue) < 1);
});
