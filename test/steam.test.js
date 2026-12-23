const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const steam = require('../src/steam');
const { tempDir, put } = require('./helpers');

const ID64 = (id) => String(76561197960265728n + BigInt(id));
const manifest = (appid, name, dir, flags = 4) =>
  `"AppState"\n{\n\t"appid"\t\t"${appid}"\n\t"name"\t\t"${name}"\n\t"StateFlags"\t\t"${flags}"\n\t"installdir"\t\t"${dir}"\n}\n`;
const playtime = (apps) =>
  `"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { ${Object.entries(apps)
    .map(([id, [min, last]]) => `"${id}" { "LastPlayed" "${last}" "Playtime" "${min}" }`)
    .join(' ')} } } } } }`;

/** A made-up Steam install: two library folders and two accounts. */
function fakeSteam(t) {
  const root = path.join(tempDir(t), 'Steam');
  const second = path.join(tempDir(t), 'SteamLibrary');
  const esc = (p) => p.replace(/\\/g, '\\\\');
  put(path.join(root, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders" { "0" { "path" "${esc(root)}" } "1" { "path" "${esc(second)}" } }`);
  put(path.join(root, 'steamapps', 'appmanifest_10.acf'), manifest(10, 'First Game', 'First'));
  put(path.join(root, 'steamapps', 'appmanifest_20.acf'), manifest(20, 'Proton 9.0', 'Proton 9.0'));
  put(path.join(root, 'steamapps', 'appmanifest_30.acf'), manifest(30, 'Still Downloading', 'Later', 1026));
  put(path.join(second, 'steamapps', 'appmanifest_40.acf'), manifest(40, 'Second Game', 'Second'));
  put(path.join(root, 'config', 'loginusers.vdf'), `"users" { "${ID64(1)}" { "PersonaName" "One" "MostRecent" "1" } "${ID64(2)}" { "PersonaName" "Two" "MostRecent" "0" } }`);
  put(path.join(root, 'userdata', '1', 'config', 'localconfig.vdf'), playtime({ 10: [90, 1700000000] }));
  put(path.join(root, 'userdata', '2', 'config', 'localconfig.vdf'), playtime({ 10: [30, 1710000000], 40: [60, 1720000000] }));
  return { root, second };
}

test('parseVdf reads nested blocks, escapes and comments', () => {
  const v = steam.parseVdf('"A"\n{\n // note\n "Path" "C:\\\\Games" \n "B" { "c" "say \\"hi\\"" }\n}');
  assert.deepEqual(v, { a: { path: 'C:\\Games', b: { c: 'say "hi"' } } });
});

test('finds installed games in every library folder', async (t) => {
  const { root, second } = fakeSteam(t);
  const { apps } = await steam.load('auto', root);
  const games = [...apps.values()].filter((a) => a.game);
  assert.deepEqual(games.map((a) => a.appid), [10, 40]); // no Proton, no unfinished download
  assert.equal(apps.get(steam.key(path.join(second, 'steamapps', 'common', 'Second'))).name, 'Second Game');
});

test('counts the signed-in account, a chosen one, or all', async (t) => {
  const { root } = fakeSteam(t);
  const auto = await steam.load('auto', root);
  assert.deepEqual(auto.playtime, { 10: { sec: 5400, last: 1700000000000 } });
  assert.equal(auto.lastByAnyone[40], 1720000000000); // still known to be played by someone
  assert.equal((await steam.load('2', root)).playtime[10].sec, 1800);
  const all = await steam.load('all', root);
  assert.deepEqual(all.playtime[10], { sec: 7200, last: 1710000000000 });
});
