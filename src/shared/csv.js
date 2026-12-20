// Letterboxd import files: "LetterboxdURI,Title,Year", row order is list order.

/** Letterboxd accepts at most 1 MB per import file; stay a little below. */
export const IMPORT_SIZE_LIMIT = 950_000;
const HEADER = 'LetterboxdURI,Title,Year\n';
const byteLength = (text) => new TextEncoder().encode(text).length;

export function csvField(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const csvRow = (entry) => [entry.uri, entry.title, entry.year].map(csvField).join(',') + '\n';

/**
 * @param {{uri: string, title: string, year: string}[]} entries in the wanted order
 * @returns {string[]} one or more complete CSV texts, each below the size limit
 */
export function buildImportCsv(entries, limit = IMPORT_SIZE_LIMIT) {
  const files = [];
  let current = HEADER, size = byteLength(HEADER), rows = 0;
  for (const entry of entries) {
    const row = csvRow(entry), rowSize = byteLength(row);
    if (rows > 0 && size + rowSize > limit) {
      files.push(current);
      current = HEADER; size = byteLength(HEADER); rows = 0;
    }
    current += row; size += rowSize; rows++;
  }
  files.push(current);
  return files;
}

/** File names for the parts: name.csv, or name-part1.csv, name-part2.csv, ... */
export function csvFileNames(baseName, count) {
  const safe = baseName.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'list';
  return Array.from({ length: count }, (_, i) => (count === 1 ? `${safe}.csv` : `${safe}-part${i + 1}.csv`));
}

/** Splits CSV text into rows of fields. Handles quotes, doubled quotes and line breaks inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

/**
 * Reads the films of a list file: one written by this extension, or a list export from
 * Letterboxd (which has a few lines about the list before the actual table).
 * @returns {{uri: string, title: string, year: string}[]|null} null if no film table was found
 */
export function readListCsv(text) {
  const rows = parseCsv(text);
  const key = (name) => name.toLowerCase().replace(/[^a-z]/g, '');
  for (let r = 0; r < rows.length; r++) {
    const names = rows[r].map(key);
    const uri = names.findIndex((n) => n === 'letterboxduri' || n === 'url' || n === 'uri');
    const title = names.findIndex((n) => n === 'title' || n === 'name');
    if (uri < 0 || title < 0 || names.includes('tags')) continue; // the line about the list itself has Tags
    const year = names.indexOf('year');
    return rows.slice(r + 1).map((row) => ({
      uri: (row[uri] ?? '').trim(), title: (row[title] ?? '').trim(), year: year < 0 ? '' : (row[year] ?? '').trim(),
    })).filter((film) => film.uri || film.title);
  }
  return null;
}

/**
 * Puts the entries of a list into the order of a file. Films are recognised by their
 * link, otherwise by title and year. A film that is in the list twice is matched twice.
 * @param {{uri: string, title: string, year: string}[]} films  from readListCsv
 * @param {{id: string, uri: string, title: string, year: string}[]} entries  the list
 * @returns {{order: string[], found: number, notInFile: number, notInList: number}}
 *          `order` holds every entry once; those missing from the file come last.
 */
export function orderFromFilms(films, entries) {
  const link = (uri) => uri.trim().replace(/^http:/, 'https:').replace(/\/+$/, '');
  const name = (film) => `${film.title.trim().toLowerCase()}|${String(film.year ?? '').trim()}`;
  const byLink = new Map(), byName = new Map();
  const push = (map, k, id) => (map.get(k) ?? map.set(k, []).get(k)).push(id);
  for (const entry of entries) {
    push(byLink, link(entry.uri), entry.id);
    push(byName, name(entry), entry.id);
  }
  const used = new Set(), order = [];
  let notInList = 0;
  for (const film of films) {
    const pool = [...(byLink.get(link(film.uri)) ?? []), ...(film.title ? byName.get(name(film)) ?? [] : [])];
    const id = pool.find((candidate) => !used.has(candidate));
    if (id === undefined) { notInList++; continue; }
    used.add(id);
    order.push(id);
  }
  const rest = entries.map((entry) => entry.id).filter((id) => !used.has(id));
  return { order: [...order, ...rest], found: order.length, notInFile: rest.length, notInList };
}
