const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { scanLibrary, scanGame } = require('../src/scanner');
const { tempDir, put } = require('./helpers');

test('picks the game, not its uninstaller, crash handler or redistributables', async (t) => {
  const lib = tempDir(t);
  const exe = put(path.join(lib, 'Hollow Knight', 'hollow_knight.exe'), 60000);
  put(path.join(lib, 'Hollow Knight', 'unins000.exe'), 300000);
  put(path.join(lib, 'Hollow Knight', 'UnityCrashHandler64.exe'), 300000);
  put(path.join(lib, 'Hollow Knight', '_CommonRedist', 'vcredist_x64.exe'), 300000);
  const [game, ...rest] = await scanLibrary(lib);
  assert.equal(rest.length, 0);
  assert.equal(game.name, 'Hollow Knight');
  assert.equal(game.exe, exe);
  assert.deepEqual(game.candidates, [exe]);
});

test('folders with nothing to start are not games', async (t) => {
  const lib = tempDir(t);
  put(path.join(lib, 'Wallpapers', 'one.png'), 10);
  assert.deepEqual(await scanLibrary(lib), []);
  assert.equal(await scanGame(path.join(lib, 'Wallpapers')), null);
});
