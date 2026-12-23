const test = require('node:test');
const assert = require('node:assert/strict');
const covers = require('../src/covers');

const ASSETS = 'https://shared.steamstatic.com/store_item_assets/';

/** Answers requests from a list of [part of the address, JSON or status code]. */
function fakeNet(t, routes) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    asked.push({ url: String(url), auth: opts?.headers?.Authorization });
    const hit = routes.find(([part]) => String(url).includes(part));
    if (!hit || typeof hit[1] === 'number') return { ok: false, status: hit ? hit[1] : 404 };
    return { ok: true, status: 200, json: async () => hit[1] };
  });
  return asked;
}

const STEAM = [
  ['storesearch', { items: [{ type: 'app', id: 2, name: 'Hades II' }, { type: 'app', id: 1, name: 'Hades' }, { type: 'app', id: 3, name: 'Hades Soundtrack' }] }],
  [
    'GetItems',
    {
      response: {
        store_items: [
          { appid: 1, assets: { asset_url_format: 'steam/apps/1/${FILENAME}?t=5', library_hero: 'hero.jpg', library_hero_2x: 'hero_2x.jpg' }, screenshots: { all_ages_screenshots: [{ filename: 'steam/apps/1/ss_a.jpg?t=5' }] } },
          { appid: 2, assets: { asset_url_format: 'steam/apps/2/${FILENAME}?t=6', library_hero: 'hero.jpg' }, screenshots: { all_ages_screenshots: [{ filename: 'steam/apps/2/ss_b.jpg?t=6' }] } },
          { appid: 3, assets: { asset_url_format: 'steam/apps/3/${FILENAME}?t=7' } },
        ],
      },
    },
  ],
];

test('background search lists artwork first, then screenshots of the best match', async (t) => {
  const asked = fakeNet(t, STEAM);
  const { results, errors } = await covers.searchHeroes('Hades', '');
  assert.deepEqual(errors, []);
  assert.deepEqual(results.map((r) => [r.title, !!r.screenshot]), [['Hades II', false], ['Hades', false], ['Hades', true]]);
  assert.deepEqual(results[1].urls, [`${ASSETS}steam/apps/1/hero_2x.jpg?t=5`, `${ASSETS}steam/apps/1/hero.jpg?t=5`]);
  assert.equal(results[2].thumb, `${ASSETS}steam/apps/1/ss_a.600x338.jpg?t=5`);
  assert.equal(results[2].urls[0], `${ASSETS}steam/apps/1/ss_a.1920x1080.jpg?t=5`);
  assert.ok(results.every((r) => [r.thumb, ...r.urls].every(covers.allowedUrl)));
  assert.ok(!asked.some((a) => a.url.includes('steamgriddb'))); // no key, no request
});

test('background search adds still and moving art from SteamGridDB', async (t) => {
  const asked = fakeNet(t, [
    ['storesearch', 503],
    ['autocomplete', { data: [{ id: 7, name: 'Hades' }] }],
    ['types=static', { data: [{ url: 'https://cdn2.steamgriddb.com/hero/a.png', thumb: 'https://cdn2.steamgriddb.com/hero_thumb/a.jpg' }] }],
    ['types=animated', { data: [{ url: 'https://cdn2.steamgriddb.com/hero/b.webp', thumb: 'https://cdn2.steamgriddb.com/hero_thumb/b.webm' }] }],
  ]);
  const { results, errors } = await covers.searchHeroes('Hades', 'KEY');
  assert.deepEqual(results.map((r) => [r.source, r.motion]), [['steamgriddb', false], ['steamgriddb', true]]);
  assert.equal(errors.length, 1); // Steam is down, the rest still shows
  const art = asked.filter((a) => a.url.includes('/game/7'));
  assert.ok(art.length === 2 && art.every((a) => a.url.includes('/heroes/game/7?types=') && a.auth === 'Bearer KEY'));
});
