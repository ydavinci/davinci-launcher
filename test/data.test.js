const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Store = require('../src/store');
const saves = require('../src/saves');
const { tempDir, put } = require('./helpers');

const DEFAULTS = { settings: { a: 1, b: 2 }, games: {} };

test('Store adds new settings to an older library and saves it', (t) => {
  const file = put(path.join(tempDir(t), 'library.json'), JSON.stringify({ settings: { a: 9 }, games: { x: {} } }));
  const s = new Store(file, DEFAULTS);
  assert.deepEqual(s.data, { settings: { a: 9, b: 2 }, games: { x: {} } });
  s.data.settings.b = 3;
  s.flush();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).settings.b, 3);
});

test('Store keeps a copy of a damaged library', (t) => {
  const dir = tempDir(t);
  const s = new Store(put(path.join(dir, 'library.json'), '{ broken'), DEFAULTS);
  assert.deepEqual(s.data, DEFAULTS);
  const copy = fs.readdirSync(dir).find((f) => f.includes('.corrupt-'));
  assert.equal(fs.readFileSync(path.join(dir, copy), 'utf8'), '{ broken');
});

test('restoring a save can be undone', async (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, 'backups');
  const game = { id: 'g1', savePath: path.join(dir, 'save') };
  const slot = put(path.join(game.savePath, 'slot1.sav'), 'old');
  const name = await saves.backup(root, game);
  put(slot, 'new');
  await saves.restore(root, game, name);
  assert.equal(fs.readFileSync(slot, 'utf8'), 'old');
  const undo = (await saves.listBackups(root, 'g1')).find((b) => b.label === 'before-restore');
  assert.equal(fs.readFileSync(path.join(undo.path, 'slot1.sav'), 'utf8'), 'new');
});

test('backup names cannot point outside the backup folder', async (t) => {
  const dir = tempDir(t);
  const outside = put(path.join(dir, 'keep', 'file.txt'), 'x');
  await assert.rejects(saves.remove(path.join(dir, 'backups'), 'g1', '..\\..\\keep'));
  assert.ok(fs.existsSync(outside));
});
