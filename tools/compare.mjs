#!/usr/bin/env node
// Developer tool: sorts the dumped posters with given settings and reports how smooth the result is.
// Usage: compare.mjs <posters.json> <out-order.json> ['{"steps":12}']
import { readFileSync, writeFileSync } from 'node:fs';
import { extractFeatures } from '../src/shared/features.js';
import { sortPosters, describePoster, posterDistance, sequenceCost, normaliseSettings } from '../src/shared/sort.js';

const [, , input, output, json = '{}'] = process.argv;
const settings = normaliseSettings(JSON.parse(json));
const posters = JSON.parse(readFileSync(input, 'utf8'));
const t0 = performance.now();
const items = posters.map((p) => ({
  id: p.id,
  features: p.rgb ? extractFeatures(Buffer.from(p.rgb, 'base64')) : null,
}));
const t1 = performance.now();
const result = sortPosters(items, settings);
const t2 = performance.now();

const byId = new Map(posters.map((p) => [p.id, p]));
const feat = new Map(items.map((i) => [i.id, i.features]));
const desc = new Map(result.order.filter((id) => feat.get(id)).map((id) => [id, describePoster(feat.get(id), settings)]));
const seq = result.order.filter((id) => desc.has(id));
const dist = (a, b) => posterDistance(desc.get(a), desc.get(b));
const n = Math.max(1, seq.length - 1);
console.log(JSON.stringify({
  counts: result.counts,
  neighbourDistance: +(sequenceCost(seq, dist) / n).toFixed(4),
  gridCost: settings.columns ? +(sequenceCost(seq, dist, { columns: settings.columns }) / n).toFixed(4) : undefined,
  analyseMs: Math.round(t1 - t0), sortMs: Math.round(t2 - t1),
}));
writeFileSync(output, JSON.stringify(result.order.map((id) => ({
  id, title: byId.get(id).title, file: byId.get(id).file, ...result.info[id],
  tone: desc.get(id)?.tone, shares: desc.get(id)?.shares,
}))));
