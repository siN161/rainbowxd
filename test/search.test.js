import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalise, searchFilms } from '../src/shared/search.js';

const films = [
  { title: 'The Batman', year: '2022' },
  { title: 'Batman Begins', year: '2005' },
  { title: 'Amélie', year: '2001' },
  { title: 'WALL·E', year: '2008' },
  { title: 'The Dark Knight', year: '2008' },
  { title: 'Batman', year: '1989' },
];
const titles = (result) => result.matches.map((film) => film.title);

test('normalise ignores case, accents and punctuation', () => {
  assert.equal(normalise('  Amélie! '), 'amelie');
  assert.equal(normalise('WALL·E'), 'wall e');
  assert.equal(normalise('Fußball'), 'fussball');
  assert.equal(normalise(null), '');
});

test('an empty query finds nothing', () => {
  assert.deepEqual(searchFilms(films, '   '), { matches: [], total: 0 });
});

test('titles that start with the query come first, then list order', () => {
  assert.deepEqual(titles(searchFilms(films, 'batman')), ['Batman Begins', 'Batman', 'The Batman']);
});

test('finds by year, and by title and year together', () => {
  assert.deepEqual(titles(searchFilms(films, '2008')), ['WALL·E', 'The Dark Knight']);
  assert.deepEqual(titles(searchFilms(films, 'batman 1989')), ['Batman']);
});

test('accents and punctuation in the query do not matter', () => {
  assert.deepEqual(titles(searchFilms(films, 'amelie')), ['Amélie']);
  assert.deepEqual(titles(searchFilms(films, 'wall-e')), ['WALL·E']);
});

test('the limit cuts the matches but not the total', () => {
  const result = searchFilms(films, 'batman', 2);
  assert.equal(result.matches.length, 2);
  assert.equal(result.total, 3);
});
