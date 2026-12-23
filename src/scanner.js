const fsp = require('fs').promises;
const path = require('path');
const { norm, nameSimilarity, acronym, cleanName } = require('./util');

const LAUNCHABLE = new Set(['.exe', '.lnk']);

// Folders that never contain the game's main executable.
const SKIP_DIRS =
  /^(_commonredist|commonredist|redist|redistributables?|directx|dxsetup|vcredist|__installer|installers?|prerequisites?|_?support|dotnet|physx|monobleedingedge|crashreport(client)?|node_modules|\.git|\$recycle\.bin|engine|easyanticheat|battleye|tools?|docs?|manuals?|soundtrack|ost|artbook|extras?)$/i;

// Executables that are definitely not the game.
const HARD_EXCLUDE =
  /(unins\d*|uninstall|^setup|installer|redist|vc_?redist|dxsetup|dxwebsetup|directx|dotnet|ndp\d|crashhandler|crashreport|crashpad|bugreport|errorreport|ue4prereq|ue5prereq|prereq|eac_?setup|easyanticheat|battleye|be_service|cefsharp|cef_?process|subprocess|unitycrashhandler|notification_helper|vc_?runtime|oalinst|physx|^7z|unrar|winrar|^python|^java|^node$|quicksfv|dxcpl|dowser|touchup|cleanup)/i;

const SOFT_PENALTIES = [
  [/launcher/i, 12],
  [/(config|settings|setup)/i, 25],
  [/(server|dedicated)/i, 25],
  [/(editor|sdk|modtool|devkit)/i, 20],
  [/benchmark/i, 20],
  [/(update|patch)/i, 25],
  [/(helper|service|agent|reporter|overlay)/i, 25],
];

async function walk(dir, depth, maxDepth, out) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const subdirs = [];
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth < maxDepth && !SKIP_DIRS.test(e.name)) subdirs.push(p);
    } else if (e.isFile() && LAUNCHABLE.has(path.extname(e.name).toLowerCase())) {
      const base = path.basename(e.name, path.extname(e.name));
      if (HARD_EXCLUDE.test(base)) continue;
      let size = 0;
      try {
        size = (await fsp.stat(p)).size;
      } catch {
        /* ignore */
      }
      out.push({ path: p, base, size, depth, ext: path.extname(e.name).toLowerCase() });
    }
  }
  for (const s of subdirs) await walk(s, depth + 1, maxDepth, out);
}

function scoreExe(exe, gameName, folderName) {
  const base = exe.base.replace(/-?(win64|win32|shipping|x64|x86|dx11|dx12|vulkan)\b/gi, '');
  let s = exe.ext === '.lnk' ? 30 : Math.log10(exe.size + 1) * 6;
  const sim = Math.max(nameSimilarity(base, gameName), nameSimilarity(base, folderName));
  if (sim >= 1) s += 60;
  else s += sim * 45;
  if (acronym(gameName).length >= 3 && norm(base) === acronym(gameName)) s += 30;
  s -= exe.depth * 8;
  for (const [re, pen] of SOFT_PENALTIES) if (re.test(exe.base)) s -= pen;
  if (/shipping/i.test(exe.base)) s += 4;
  return s;
}

/** Find every launchable file inside one game folder, best guess first. */
async function findExecutables(folder, name) {
  const found = [];
  await walk(folder, 0, 4, found);
  const folderName = path.basename(folder);
  return found
    .map((e) => ({ ...e, score: scoreExe(e, name, folderName) }))
    .sort((a, b) => b.score - a.score);
}

/** One folder as a game, or null when nothing in it can be started. */
async function scanGame(folder) {
  const name = cleanName(path.basename(folder));
  const exes = await findExecutables(folder, name);
  if (!exes.length) return null;
  return { folder, name, exe: exes[0].path, candidates: exes.slice(0, 12).map((x) => x.path) };
}

/** Each immediate subfolder of a library folder is treated as one game. */
async function scanLibrary(libraryFolder) {
  const entries = await fsp.readdir(libraryFolder, { withFileTypes: true });
  const games = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name.startsWith('$')) continue;
    const found = await scanGame(path.join(libraryFolder, e.name));
    if (found) games.push(found);
  }
  return games;
}

module.exports = { scanLibrary, scanGame, findExecutables };
