import test from 'node:test';
import assert from 'node:assert/strict';
import { rgbToOklab, oklabToRgb, oklabToOklch, rgbToHsv, labDistance, rgbToHex } from '../src/shared/color.js';

const near = (actual, expected, eps = 0.002) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} is not within ${eps} of ${expected}`);

test('OKLab reference values', () => {
  const white = rgbToOklab(255, 255, 255);
  near(white[0], 1); near(white[1], 0); near(white[2], 0);
  const black = rgbToOklab(0, 0, 0);
  near(black[0], 0);
  // Published OKLab values for the sRGB primaries.
  const red = rgbToOklab(255, 0, 0);
  near(red[0], 0.628); near(red[1], 0.2249); near(red[2], 0.1258);
  const blue = rgbToOklab(0, 0, 255);
  near(blue[0], 0.452); near(blue[1], -0.0324); near(blue[2], -0.3115);
});

test('OKLab round trip returns the original colour', () => {
  for (const rgb of [[0, 0, 0], [255, 255, 255], [12, 200, 99], [250, 128, 3], [90, 90, 91]]) {
    assert.deepEqual(oklabToRgb(...rgbToOklab(...rgb)), rgb);
  }
});

test('OKLCH hues are ordered red, yellow, green, blue', () => {
  const hue = (r, g, b) => oklabToOklch(...rgbToOklab(r, g, b))[2];
  const hues = [hue(255, 0, 0), hue(255, 255, 0), hue(0, 255, 0), hue(0, 0, 255)];
  assert.deepEqual(hues.slice().sort((a, b) => a - b), hues);
  near(hues[0], 29.2, 0.5);
  near(hues[3], 264.1, 0.5);
  assert.ok(oklabToOklch(...rgbToOklab(128, 128, 128))[1] < 0.001, 'grey has no chroma');
});

test('HSV', () => {
  assert.deepEqual(rgbToHsv(255, 0, 0), [0, 1, 1]);
  assert.deepEqual(rgbToHsv(0, 0, 0), [0, 0, 0]);
  const [h, s, v] = rgbToHsv(0, 128, 255);
  near(h, 209.9, 0.1); near(s, 1); near(v, 1);
});

test('distance and hex', () => {
  assert.equal(labDistance([0.5, 0.1, 0.1], [0.5, 0.1, 0.1]), 0);
  assert.ok(labDistance(rgbToOklab(255, 0, 0), rgbToOklab(250, 10, 0)) < labDistance(rgbToOklab(255, 0, 0), rgbToOklab(0, 0, 255)));
  assert.equal(rgbToHex(255, 0, 16), '#ff0010');
});
