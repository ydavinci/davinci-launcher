const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { cleanName, nameSimilarity, folderSize, parseArgs, isInside } = require('../src/util');
const { tempDir, put } = require('./helpers');

test('cleanName turns folder names into titles', () => {
  assert.equal(cleanName('Hollow_Knight.v1.5.78-GOG [Repack]'), 'Hollow Knight');
  assert.equal(cleanName('Stardew Valley'), 'Stardew Valley');
  assert.equal(cleanName('[]'), '[]'); // never empty
});

test('nameSimilarity recognises the same game, and only that', () => {
  assert.equal(nameSimilarity('Dead Cells', 'dead-cells'), 1);
  assert.ok(nameSimilarity('Grand Theft Auto V', 'gtav') >= 0.8);
  assert.ok(nameSimilarity('Celeste', 'Subnautica') < 0.3);
});

test('folderSize counts every file, also many in one folder', async (t) => {
  const dir = tempDir(t);
  for (let i = 0; i < 200; i++) put(path.join(dir, `f${i}.bin`), 1000);
  put(path.join(dir, 'a', 'b', 'deep.bin'), 5000);
  assert.equal(await folderSize(dir), 205000);
});

test('parseArgs keeps quoted arguments together', () => {
  assert.deepEqual(parseArgs('-windowed "C:\\My Games\\x.ini" -w 1280'), ['-windowed', 'C:\\My Games\\x.ini', '-w', '1280']);
});

test('isInside guards deleting: neither the folder itself nor its neighbours', () => {
  const lib = path.resolve('/games');
  assert.equal(isInside(path.join(lib, 'Hades'), lib), true);
  assert.equal(isInside(lib, lib), false);
  assert.equal(isInside(path.join(lib, '..', 'other'), lib), false);
  assert.equal(isInside(`${lib}-old`, lib), false);
});
