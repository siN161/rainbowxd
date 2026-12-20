import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseListPage, parsePosterInfo, decodeEntities, isPosterUrl, PageChangedError } from '../src/shared/parse.js';
import { LIST_PATH, LIST_PAGE_PATH, POSTER_INFO_PATH, posterInfoPath } from '../src/shared/selectors.js';

const fixture = (name) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

test('first list page', () => {
  const page = parseListPage(fixture('list-page-1.html'));
  assert.equal(page.entries.length, 100);
  assert.deepEqual(page.entries[0], {
    uid: 'film:27809', lid: '1alk', entryId: 'filmListEntry:5067466258', index: 0,
    title: 'Casino Royale', year: '2006', filmPath: '/film/casino-royale-2006/',
    uri: 'https://boxd.it/1alk', hasPoster: true, posterAlt: '', posterKey: '23a6a64a',
  });
  assert.deepEqual(page.entries.map((e) => e.index), Array.from({ length: 100 }, (_, i) => i));
  assert.equal(new Set(page.entries.map((e) => e.uid)).size, 100);
  assert.ok(page.entries.every((e) => /^\d{4}$/.test(e.year) && e.title && !e.title.includes('&')
    || !e.title.includes('&amp;')));
  assert.match(page.nextPath, /\/list\/[^/]+\/page\/2\/$/);
  assert.equal(page.list.canUpdate, false);
  assert.match(page.list.editPath, /\/edit\/$/);
  assert.ok(page.list.name.length > 0);
});

test('second and last page continue the numbering; the last page has no next link', () => {
  const second = parseListPage(fixture('list-page-2.html'));
  assert.equal(second.entries[0].index, 100);
  assert.match(second.nextPath, /\/page\/3\/$/);
  const last = parseListPage(fixture('list-page-6-last.html'));
  assert.equal(last.entries.length, 82);
  assert.equal(last.entries.at(-1).index, 581);
  assert.equal(last.nextPath, null);
});

test('a watchlist or any other page is reported as changed, not read silently', () => {
  assert.throws(() => parseListPage(fixture('watchlist-page-1.html')), PageChangedError);
  assert.throws(() => parseListPage('<html><body>Just a moment...</body></html>'), PageChangedError);
});

test('entries that lost their poster data are reported', () => {
  const html = fixture('list-page-1.html').replaceAll('data-component-class="LazyPoster"', 'data-component-class="Other"');
  assert.throws(() => parseListPage(html), /without poster data/);
  const broken = fixture('list-page-1.html').replace(/data-postered-identifier='[^']*'/, "data-postered-identifier='oops'");
  assert.throws(() => parseListPage(broken), PageChangedError);
});

test('elements of the same class that are not list entries are ignored', () => {
  const html = fixture('list-page-1.html').replace('<ul class="poster-list -p125 -grid">',
    '<ul class="other"><li class="posteritem"><div class="poster"></div></li></ul><ul class="poster-list -p125 -grid">');
  assert.equal(parseListPage(html).entries.length, 100);
});

test('handles titles with special characters and missing years', () => {
  const html = `<section id="userpanel" data-list-name="A &amp; B" data-owner="me" data-can-update-list="true" data-edit-list-url="/me/list/a/edit/"></section>
    <li class="posteritem" data-object-id="filmListEntry:1"><div class="react-component" data-component-class="LazyPoster"
      data-item-name="Don&#039;t &gt; Look (Now) &amp; Then" data-item-link="/film/x-1/"
      data-postered-identifier='{&quot;lid&quot;:&quot;a1&quot;,&quot;uid&quot;:&quot;film:1&quot;}'
      data-resolvable-poster-path='{&quot;posteredBaseLink&quot;:&quot;/film/x-1/&quot;,&quot;hasDefaultPoster&quot;:false}' data-list-index="0"></div></li>`;
  const page = parseListPage(html);
  assert.equal(page.entries[0].title, "Don't > Look (Now) & Then");
  assert.equal(page.entries[0].year, '');
  assert.equal(page.entries[0].hasPoster, false);
  assert.deepEqual(page.list, { name: 'A & B', owner: 'me', canUpdate: true, editPath: '/me/list/a/edit/' });
});

test('an empty list is not an error', () => {
  const page = parseListPage('<section id="userpanel" data-list-name="Empty" data-owner="me"></section>');
  assert.deepEqual(page.entries, []);
  assert.equal(page.nextPath, null);
});

test('poster answer', () => {
  const real = '{"url":"https://a.ltrbxd.com/resized/sm/upload/5j/ag/wy/k3/bwCC7klDpDcVtEXDK74vDzXLyeF-0-125-0-187-crop.jpg?v=3241094b0a","url2x":"https://a.ltrbxd.com/x.jpg","shouldObfuscate":false}';
  assert.match(parsePosterInfo(real), /^https:\/\/a\.ltrbxd\.com\/resized\/.*-0-125-0-187-crop\.jpg/);
  assert.equal(parsePosterInfo('{"url":"https://s.ltrbxd.com/static/img/empty-poster-125-AiuBHVCI.png"}'), null);
  assert.equal(parsePosterInfo('{}'), null);
  assert.throws(() => parsePosterInfo('<!DOCTYPE html>Just a moment'), PageChangedError);
  assert.throws(() => parsePosterInfo('{"url":"https://evil.example/x.jpg"}'), PageChangedError);
  assert.equal(isPosterUrl('https://a.ltrbxd.com.evil.example/x.jpg'), false);
});

test('URL patterns', () => {
  assert.deepEqual(LIST_PATH.exec('/someone/list/my-list/page/3/').slice(1, 3), ['someone', 'my-list']);
  assert.equal(LIST_PATH.test('/someone/watchlist/'), false);
  assert.ok(LIST_PAGE_PATH.test('/a/list/b/'));
  assert.ok(LIST_PAGE_PATH.test('/a/list/b/page/12/'));
  assert.equal(LIST_PAGE_PATH.test('/a/list/b/by/name/'), false);
  assert.equal(LIST_PAGE_PATH.test('/a/list/b/edit/'), false);
  assert.equal(posterInfoPath('/film/skyfall/', '3241094b'), '/film/skyfall/poster/std/125/?k=3241094b');
  assert.ok(POSTER_INFO_PATH.test(posterInfoPath('/film/skyfall/', '3241094b')));
  assert.ok(POSTER_INFO_PATH.test(posterInfoPath('/film/skyfall/', '')));
  assert.equal(POSTER_INFO_PATH.test('/settings/'), false);
  // a poster the list owner picked instead of the standard one
  assert.equal(posterInfoPath('/film/arrival-2016/', 'a24a4c7a', '248545'), '/film/arrival-2016/poster/std/248545/125/?k=a24a4c7a');
  assert.ok(POSTER_INFO_PATH.test(posterInfoPath('/film/arrival-2016/', 'a24a4c7a', '248545')));
  assert.equal(POSTER_INFO_PATH.test('/film/arrival-2016/poster/std/x/125/'), false);
});

test('entities', () => {
  assert.equal(decodeEntities('&quot;a&quot; &amp; &#39;b&#x27; &unknown;'), '"a" & \'b\' &unknown;');
});

test('reads the alternative poster the list owner picked', () => {
  const marker = "data-resolvable-poster-path='{";
  const html = fixture('list-page-1.html');
  const withAlt = (value) => html.replace(marker, `${marker}&quot;preferredAlternativePosterId&quot;:&quot;${value}&quot;,`);
  assert.equal(parseListPage(html).entries[0].posterAlt, '');
  const page = parseListPage(withAlt('248545'));
  assert.equal(page.entries[0].posterAlt, '248545');
  assert.equal(page.entries[1].posterAlt, '');
  assert.equal(parseListPage(withAlt('../x')).entries[0].posterAlt, ''); // only numbers are accepted
});
