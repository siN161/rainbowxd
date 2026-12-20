import test from 'node:test';
import assert from 'node:assert/strict';
import { readAccent, extractFeatures, readClusters, featuresFromAreas, THUMB_WIDTH as W, THUMB_HEIGHT as H } from '../src/shared/features.js';

/** Poster whose upper part has one colour and the rest another. */
function twoTone(top, bottom, topShare) {
  const px = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) px.set(Math.floor(i / W) < H * topShare ? top : bottom, i * 3);
  return px;
}

test('finds the flat colours of a poster and their area', () => {
  const clusters = readClusters(extractFeatures(twoTone([255, 255, 255], [200, 0, 0], 0.7)));
  assert.equal(clusters.length, 2);
  assert.deepEqual(clusters[0].rgb, [255, 255, 255]);
  assert.ok(Math.abs(clusters[0].area - 0.7) < 0.01);
  assert.deepEqual(clusters[1].rgb, [200, 0, 0]);
  assert.ok(Math.abs(clusters[0].area + clusters[1].area - 1) < 0.002);
});

test('the centre counts more than the edges for the weighted share only', () => {
  const px = new Uint8Array(W * H * 3).fill(255);
  for (let y = 20; y < 40; y++) for (let x = 10; x < 30; x++) px.set([0, 0, 220], (y * W + x) * 3);
  const blue = readClusters(extractFeatures(px)).find((c) => c.rgb[2] > 200 && c.rgb[0] < 50);
  assert.ok(Math.abs(blue.area - 400 / 2400) < 0.01);
  assert.ok(blue.weight > blue.area * 1.2, `weight ${blue.weight} vs area ${blue.area}`);
});

test('is deterministic', () => {
  const px = new Uint8Array(W * H * 3);
  let seed = 7;
  for (let i = 0; i < px.length; i++) px[i] = (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255;
  assert.deepEqual(extractFeatures(px), extractFeatures(px));
  assert.equal(extractFeatures(px).length, 4 + 25); // accent colour, then five clusters
});

test('rejects short pixel data', () => {
  assert.throws(() => extractFeatures(new Uint8Array(10)));
});

test('featuresFromAreas builds the same format', () => {
  const clusters = readClusters(featuresFromAreas([{ rgb: [1, 2, 3], share: 0.25 }, { rgb: [9, 9, 9], share: 0.75 }]));
  assert.deepEqual(clusters.map((c) => c.area), [0.75, 0.25]);
});

test('finds a small accent colour that the clusters swallow', () => {
  const px = new Uint8Array(W * H * 3); // black
  for (let i = 0; i < px.length; i += 3) px[i] = px[i + 1] = px[i + 2] = (i / 3) % 7 === 0 ? 235 : 12; // with white specks
  for (let y = 50; y < 53; y++) for (let x = 5; x < 25; x++) px.set([236, 72, 153], (y * W + x) * 3); // a pink title: 60 pixels
  const accent = readAccent(extractFeatures(px));
  assert.ok(Math.abs(accent.share - 60 / (W * H)) < 0.002, `share ${accent.share}`);
  assert.ok(accent.hue > 340 || accent.hue < 10, `hue ${accent.hue}`);
  assert.ok(accent.chroma > 0.15);
  // black and white only: no accent
  const plain = new Uint8Array(W * H * 3).fill(240);
  assert.equal(readAccent(extractFeatures(plain)).share, 0);
});
