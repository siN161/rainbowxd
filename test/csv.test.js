import test from 'node:test';
import assert from 'node:assert/strict';
import { buildImportCsv, csvField, csvFileNames, IMPORT_SIZE_LIMIT } from '../src/shared/csv.js';

test('quotes only where needed', () => {
  assert.equal(csvField('Skyfall'), 'Skyfall');
  assert.equal(csvField('Me, Myself & Irene'), '"Me, Myself & Irene"');
  assert.equal(csvField('The "Burbs"'), '"The ""Burbs"""');
  assert.equal(csvField(undefined), '');
});

test('keeps the order and writes the Letterboxd header', () => {
  const [csv, ...rest] = buildImportCsv([
    { uri: 'https://boxd.it/17Fc', title: 'Skyfall', year: '2012' },
    { uri: 'https://boxd.it/1alk', title: 'Casino Royale', year: '2006' },
    { uri: 'https://boxd.it/x', title: 'No Year', year: '' },
  ]);
  assert.equal(rest.length, 0);
  assert.equal(csv, 'LetterboxdURI,Title,Year\nhttps://boxd.it/17Fc,Skyfall,2012\nhttps://boxd.it/1alk,Casino Royale,2006\nhttps://boxd.it/x,No Year,\n');
});

test('splits files that would exceed 1 MB, without losing or reordering rows', () => {
  const entries = Array.from({ length: 30000 }, (_, i) => ({
    uri: `https://boxd.it/${i}`, title: `Ünïcödé title number ${i} `.repeat(2), year: '1999',
  }));
  const files = buildImportCsv(entries);
  assert.ok(files.length > 1);
  const rows = [];
  for (const file of files) {
    assert.ok(new TextEncoder().encode(file).length <= IMPORT_SIZE_LIMIT);
    assert.ok(IMPORT_SIZE_LIMIT < 1024 * 1024);
    const lines = file.trimEnd().split('\n');
    assert.equal(lines[0], 'LetterboxdURI,Title,Year');
    rows.push(...lines.slice(1));
  }
  assert.equal(rows.length, entries.length);
  assert.ok(rows[0].startsWith('https://boxd.it/0,'));
  assert.ok(rows.at(-1).startsWith('https://boxd.it/29999,'));
});

test('an empty list still gives one valid file', () => {
  assert.deepEqual(buildImportCsv([]), ['LetterboxdURI,Title,Year\n']);
});

test('file names', () => {
  assert.deepEqual(csvFileNames('my list/ä', 1), ['my-list.csv']);
  assert.deepEqual(csvFileNames('a', 2), ['a-part1.csv', 'a-part2.csv']);
  assert.deepEqual(csvFileNames('///', 1), ['list.csv']);
});
