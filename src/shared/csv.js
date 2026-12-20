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
