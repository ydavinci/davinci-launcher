/** Save-file detection and backup/restore. */
const fsp = require('fs').promises;
const path = require('path');
const os = require('os');
const { nameSimilarity, folderSize, newestMtime, stamp, exists } = require('./util');

const IN_GAME_SAVE_DIR = /^(save|saves|savegames?|savedata|saved|userdata|profiles?)$/i;

// Folders in AppData etc. that are never a specific game's saves.
const NOISE =
  /^(microsoft|windows|temp|packages|google|mozilla|nvidia( corporation)?|amd|intel|adobe|apple|programs|discord|steam|epic games|unity|unrealengine|crashdumps|d3dscache|connecteddevicesplatform|comms|virtualstore|npm|pip|electron|code|python|jetbrains|claude|anthropic)$/i;

function roots(documentsDir) {
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return [
    { dir: path.join(home, 'Saved Games'), depth: 2, label: 'Saved Games' },
    { dir: path.join(documentsDir, 'My Games'), depth: 2, label: 'Documents\\My Games' },
    { dir: documentsDir, depth: 1, label: 'Documents' },
    { dir: roaming, depth: 2, label: 'AppData\\Roaming' },
    { dir: local, depth: 2, label: 'AppData\\Local' },
    { dir: path.join(home, 'AppData', 'LocalLow'), depth: 2, label: 'AppData\\LocalLow' },
    { dir: path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Documents'), depth: 2, label: 'Public Documents' },
  ];
}

async function subdirs(dir) {
  try {
    return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** Candidate save folders for a game, best guess first. */
async function detect(game, documentsDir) {
  const names = [game.name, path.basename(game.folder)];
  if (game.exe) names.push(path.basename(game.exe, path.extname(game.exe)).replace(/-?(win64|shipping|x64)/gi, ''));
  const matches = (n) => !NOISE.test(n) && names.some((x) => nameSimilarity(n, x) >= 0.8);

  const hits = new Map();
  const add = (p, where, conf) => {
    const key = p.toLowerCase();
    if (!hits.has(key) || hits.get(key).conf < conf) hits.set(key, { path: p, where, conf });
  };

  for (const r of roots(documentsDir)) {
    for (const a of await subdirs(r.dir)) {
      const pa = path.join(r.dir, a);
      if (matches(a)) add(pa, r.label, 2);
      if (r.depth >= 2 && !NOISE.test(a)) {
        for (const b of await subdirs(pa)) if (matches(b)) add(path.join(pa, b), r.label, 2);
      }
    }
  }

  // Saves kept inside the game folder itself.
  const stack = [{ dir: game.folder, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    for (const s of await subdirs(dir)) {
      const p = path.join(dir, s);
      if (IN_GAME_SAVE_DIR.test(s)) add(p, 'Game folder', 1);
      else if (depth < 2) stack.push({ dir: p, depth: depth + 1 });
    }
  }

  const list = await Promise.all(
    [...hits.values()].map(async (h) => ({
      ...h,
      size: await folderSize(h.path),
      modified: await newestMtime(h.path),
    }))
  );
  return list
    .filter((h) => h.size > 0)
    .sort((a, b) => b.conf - a.conf || (b.modified || 0) - (a.modified || 0));
}

function safeName(name) {
  if (!name || path.basename(name) !== name || name === '.' || name === '..') throw new Error('Invalid backup name');
  return name;
}

async function listBackups(backupRoot, gameId) {
  const dir = path.join(backupRoot, gameId);
  const names = await subdirs(dir);
  const list = await Promise.all(
    names.map(async (name) => {
      const p = path.join(dir, name);
      const st = await fsp.stat(p).catch(() => null);
      const [, label = 'manual'] = name.match(/^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d(?:_(.+))?$/) || [];
      return { name, path: p, created: st ? st.birthtimeMs || st.mtimeMs : 0, size: await folderSize(p), label };
    })
  );
  return list.sort((a, b) => b.created - a.created);
}

async function backup(backupRoot, game, label = 'manual', keep = 20) {
  if (!game.savePath || !(await exists(game.savePath))) throw new Error('Save folder not found – set it first.');
  const dir = path.join(backupRoot, game.id);
  const name = stamp() + (label && label !== 'manual' ? `_${label}` : '');
  await fsp.cp(game.savePath, path.join(dir, name), { recursive: true, force: true });
  // Prune automatic backups beyond the limit; manual ones are only removed by the user.
  const all = await listBackups(backupRoot, game.id);
  const auto = all.filter((b) => b.label !== 'manual');
  for (const b of auto.slice(keep)) await fsp.rm(b.path, { recursive: true, force: true });
  return name;
}

async function restore(backupRoot, game, name) {
  const src = path.join(backupRoot, game.id, safeName(name));
  if (!(await exists(src))) throw new Error('Backup not found');
  if (!game.savePath) throw new Error('No save folder set');
  // Snapshot the current saves first, so a restore can always be undone.
  if (await exists(game.savePath)) await backup(backupRoot, game, 'before-restore');
  await fsp.rm(game.savePath, { recursive: true, force: true });
  await fsp.cp(src, game.savePath, { recursive: true, force: true });
}

async function remove(backupRoot, gameId, name) {
  await fsp.rm(path.join(backupRoot, gameId, safeName(name)), { recursive: true, force: true });
}

module.exports = { detect, listBackups, backup, restore, remove };
