// Search in the titles and years of one list. Pure functions, no page access.

/** Lower case, without accents and punctuation: "Amélie" and "amelie" are the same. */
export function normalise(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Films whose title and year contain every word of the query. Films whose title starts
 * with the query come first; otherwise the list order is kept.
 * @param {{title: string, year: string}[]} films in list order
 * @returns {{matches: object[], total: number}} at most `limit` matches, and how many there are
 */
export function searchFilms(films, query, limit = 8) {
  const wanted = normalise(query);
  if (!wanted) return { matches: [], total: 0 };
  const words = wanted.split(' ');
  const first = [], rest = [];
  for (const film of films) {
    const title = normalise(film.title);
    const text = `${title} ${film.year ?? ''}`;
    if (!words.every((word) => text.includes(word))) continue;
    (title.startsWith(wanted) ? first : rest).push(film);
  }
  const all = [...first, ...rest];
  return { matches: all.slice(0, limit), total: all.length };
}
