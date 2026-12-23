const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const Store = require('./store');
const scanner = require('./scanner');
const covers = require('./covers');
const saves = require('./saves');
const Tracker = require('./tracker');
const steam = require('./steam');
const gameInfo = require('./info');
const Desktop = require('./desktop');
const formerly = require('./formerly');
const { folderSize, parseArgs, isInside, exists, cleanName } = require('./util');

protocol.registerSchemesAsPrivileged([
  { scheme: 'slopimg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

app.setAppUserModelId('com.slop.launcher'); // same id as the installed shortcut, needed for notifications

let tookOver;
try {
  tookOver = formerly.takeOver(app.getPath('userData'));
} catch (e) {
  tookOver = e;
}
if (tookOver === 'running' || tookOver instanceof Error) {
  // Starting anyway would begin with an empty library, so stop here instead.
  dialog.showErrorBox(
    'Your library could not be moved yet',
    tookOver === 'running'
      ? 'Slop Launcher is the new name of Davinci Launcher. Quit Davinci Launcher from its icon next to the clock, then start Slop Launcher again.'
      : `Slop Launcher takes over the library from Davinci Launcher. Nothing was lost. Restart your PC and try again.\n\n${tookOver.message}`
  );
  app.exit(1);
}
if (!app.requestSingleInstanceLock()) app.quit();

const DEFAULTS = {
  version: 1,
  settings: {
    libraryFolders: [],
    excluded: [],
    autoFetchCovers: true,
    steamGridDbKey: '',
    autoBackupOnExit: true,
    maxAutoBackups: 10,
    previews: true,
    steamGames: true,
    steamAccount: 'auto',
    closeToTray: true,
    autostart: false,
    hotkey: 'Control+Shift+Space',
  },
  games: {},
  archived: {},
  collections: [], // { id, name }
  history: [], // { g: game id, n: name, s: start, e: end, est?: from Steam's totals }
};

let win;
let store;
let paths;
const tracker = new Tracker();
let scanning = false;
let busy = { sizes: 0, covers: 0, info: 0 };
let steamAccounts = [];
let steamRoot = null;
let steamInstalled = ''; // which apps the last scan saw, to notice new installs
let desktop;

const gid = (p) => crypto.createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 16);

/* ------------------------------------------------------------------ state */

/**
 * Steam counts every session itself, so its total wins. What we tracked since
 * Steam last updated its file is added on top until the file catches up.
 */
function totalPlaytime(g) {
  const own = g.playtime || 0;
  if (!g.steam || g.steam.sec == null) return own;
  return Math.max(own, g.steam.sec + Math.max(0, own - (g.steam.ownAt || 0)));
}

function publicGame(g) {
  return {
    ...g,
    playtime: totalPlaytime(g),
    lastByAnyone: Math.max(g.lastPlayed || 0, g.steam?.anyLast || 0) || null,
    lastPlayed: Math.max(g.lastPlayed || 0, g.steam?.last || 0) || null,
    motionUrl: g.motion ? `slopimg://motion/${encodeURIComponent(g.motion)}` : null,
    heroMotionUrl: g.heroMotion ? `slopimg://motion/${encodeURIComponent(g.heroMotion)}` : null,
    coverUrl: g.cover ? `slopimg://covers/${encodeURIComponent(g.cover)}` : null,
    heroUrl: g.hero ? `slopimg://heroes/${encodeURIComponent(g.hero)}` : null,
    iconUrl: g.icon ? `slopimg://icons/${encodeURIComponent(g.icon)}` : null,
  };
}

function snapshot() {
  return {
    settings: store.data.settings,
    games: Object.values(store.data.games).map(publicGame),
    running: tracker.running(),
    pending: tracker.pending(),
    collections: store.data.collections,
    history: store.data.history,
    steamAccounts,
    steamFound: !!steamRoot,
    packaged: app.isPackaged,
    hotkeyActive: !!desktop?.hotkey,
    scanning,
    busy,
    dataDir: paths.root,
  };
}

let notifyTimer = null;
function notify() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    const state = snapshot();
    for (const w of [win, desktop?.quick]) if (w && !w.isDestroyed()) w.webContents.send('state', state);
  }, 80);
}

function toast(message, kind = 'info') {
  if (win && !win.isDestroyed()) win.webContents.send('toast', { message, kind });
}

function game(id) {
  const g = store.data.games[id];
  if (!g) throw new Error('Game not found');
  return g;
}

function newGame({ id, name, folder, exe, library, manual = false }) {
  const old = store.data.archived[id];
  if (old) {
    delete store.data.archived[id];
    return { ...old, folder, library, manual, missing: false };
  }
  return {
    id,
    name,
    folder,
    exe,
    exeCandidates: [],
    exeUserSet: false,
    args: '',
    library,
    manual,
    favorite: false,
    hidden: false,
    missing: false,
    playtime: 0,
    sessions: 0,
    lastPlayed: null,
    addedAt: Date.now(),
    size: null,
    sizeAt: null,
    cover: null,
    coverSource: null,
    hero: null,
    heroSet: false, // chosen by the user, so a new cover leaves it alone
    icon: null,
    savePath: null,
    autoCoverTried: false,
    collections: [],
    status: null,
    motion: null,
    heroMotion: null,
    info: null,
    infoTried: false,
    steam: null,
    via: 'steam',
  };
}

/* ------------------------------------------------------- background jobs */

function queue() {
  let chain = Promise.resolve();
  return (fn) => (chain = chain.then(fn).catch((e) => console.error(e)));
}
const sizeQueue = queue();
const coverQueue = queue();

function queueSize(id) {
  busy.sizes++;
  notify();
  sizeQueue(async () => {
    try {
      const g = store.data.games[id];
      if (!g || g.missing) return;
      g.size = await folderSize(g.manual ? path.dirname(g.exe) : g.folder);
      g.sizeAt = Date.now();
      g.installedAt = (await fsp.stat(g.folder)).birthtimeMs;
      store.save();
    } finally {
      busy.sizes--;
      notify();
    }
  });
}

async function extractIcon(g) {
  if (!g.exe || !(await exists(g.exe))) return;
  try {
    const img = await app.getFileIcon(g.exe, { size: 'large' });
    if (img.isEmpty()) return;
    const file = `${g.id}.png`;
    await fsp.writeFile(path.join(paths.icons, file), img.toPNG());
    g.icon = file;
  } catch {
    /* no icon */
  }
}

async function removeImage(dir, file) {
  if (file) await fsp.rm(path.join(dir, file), { force: true }).catch(() => {});
}

async function setCoverFromFile(g, file, source) {
  const ext = path.extname(file).toLowerCase() || '.png';
  const name = `${g.id}-${Date.now()}${ext}`;
  await fsp.copyFile(file, path.join(paths.covers, name));
  await removeImage(paths.covers, g.cover);
  g.cover = name;
  g.coverSource = source;
}

/** Moving backgrounds only ever come from the user. */
const ownHero = (g) => g.heroSet || !!g.heroMotion;

async function applyRemoteCover(g, option) {
  const file = await covers.download(option.urls || [], paths.covers, g.id);
  if (!file) return false;
  await removeImage(paths.covers, g.cover);
  g.cover = file;
  g.coverSource = option.source;
  if (option.heroUrls && option.heroUrls.length && !ownHero(g)) {
    const hero = await covers.download(option.heroUrls, paths.heroes, g.id);
    if (hero) {
      await removeImage(paths.heroes, g.hero);
      g.hero = hero;
    }
  }
  return true;
}

function queueArtwork(id) {
  busy.covers++;
  notify();
  coverQueue(async () => {
    try {
      const g = store.data.games[id];
      if (!g || g.missing) return;
      if (!g.icon) await extractIcon(g);
      if (g.cover || g.autoCoverTried) return;
      const local = await covers.findLocalImage(g.manual ? path.dirname(g.exe) : g.folder);
      if (local) {
        await setCoverFromFile(g, local, 'local');
        g.autoCoverTried = true;
        return;
      }
      if (!store.data.settings.autoFetchCovers) return;
      try {
        const match = g.steam ? await covers.forApp(g.steam.appid) : await covers.autoMatch(g.name, store.data.settings.steamGridDbKey);
        g.autoCoverTried = true; // only mark as tried once the lookup actually succeeded
        const done = match && (await applyRemoteCover(g, match));
        if (!done && g.steam && steamRoot) {
          const kept = await covers.fromSteamCache(steamRoot, g.steam.appid);
          if (kept.cover) await setCoverFromFile(g, kept.cover, 'steam');
          if (kept.hero && !g.hero && !ownHero(g)) {
            const name = `${g.id}-${Date.now()}.jpg`;
            await fsp.copyFile(kept.hero, path.join(paths.heroes, name));
            g.hero = name;
          }
        }
      } catch {
        /* offline – try again next scan */
      }
    } finally {
      store.save();
      busy.covers--;
      notify();
    }
  });
}

const infoQueue = queue();
let infoPausedUntil = 0;
const INFO_MAX_AGE = 45 * 86400e3;

function queueInfo(id) {
  const g0 = store.data.games[id];
  if (!g0 || !store.data.settings.autoFetchCovers || Date.now() < infoPausedUntil) return;
  if (g0.infoTried && !(g0.info && Date.now() - g0.info.at > INFO_MAX_AGE)) return;
  busy.info++;
  infoQueue(async () => {
    try {
      const g = store.data.games[id];
      if (!g || g.missing || Date.now() < infoPausedUntil) return;
      const appid = g.steam?.appid || g.info?.appid || (await gameInfo.findAppid(g.name));
      const info = appid ? await gameInfo.fetchInfo(appid) : null;
      if (info) g.info = info;
      g.infoTried = true;
      store.save();
      await new Promise((r) => setTimeout(r, 1300)); // Steam allows about 200 lookups per 5 minutes
    } catch (e) {
      // Throttled: leave the rest for later instead of hammering the store.
      if (e instanceof gameInfo.RateLimited) infoPausedUntil = Date.now() + 5 * 60e3;
    } finally {
      busy.info--;
      notify();
    }
  });
}

/* ---------------------------------------------------------------- steam */

function addHistory(g, start, end, est) {
  store.data.history.push({ g: g.id, n: g.name, s: Math.round(start), e: Math.round(end), ...(est ? { est: true } : {}) });
}

/** Match games to Steam apps and take over names and play time. */
async function loadSteam() {
  const data = await steam.load(store.data.settings.steamAccount).catch((e) => (console.error('Steam:', e), null));
  steamAccounts = data?.accounts || [];
  steamRoot = data?.root || null;
  return data;
}
const appList = (data) => (data ? [...data.apps].filter(([, a]) => a.game).map(([k]) => k).sort().join('|') : '');

async function syncSteam(data) {
  data ||= await loadSteam();
  if (!data) return;
  let changed = false;
  for (const g of Object.values(store.data.games)) {
    const hit = !g.manual && data.apps.get(steam.key(g.folder));
    if (!hit) {
      if (g.steam && !g.missing && !(await exists(g.folder))) g.missing = changed = true; // uninstalled in Steam
      continue;
    }
    const before = g.steam;
    if (before && tracker.isRunning(g.id)) continue; // our own count is still open, settle up afterwards
    changed = true;
    if (!before || before.appid !== hit.appid) {
      g.infoTried = false;
      g.autoCoverTried = false;
    }
    if (!g.nameSet && g.name === cleanName(path.basename(g.folder))) g.name = hit.name;
    const p = data.playtime[hit.appid] || { sec: 0, last: 0 };
    const own = g.playtime || 0;
    const same = before && before.appid === hit.appid && before.source === data.source;
    g.steam = { appid: hit.appid, source: data.source, sec: p.sec, last: p.last, anyLast: data.lastByAnyone[hit.appid] || 0, ownAt: same ? before.ownAt : own };
    if (same && p.sec > before.sec) {
      // Played through Steam while we were not looking: log what we did not track ourselves.
      const extra = p.sec - before.sec - Math.max(0, own - (before.ownAt || 0));
      if (extra > 120 && extra < 86400 && p.last) addHistory(g, p.last - extra * 1000, p.last, true);
      g.steam.ownAt = own;
    }
  }
  if (changed) {
    store.save();
    notify();
  }
  // Something was installed or removed in Steam since the last scan.
  if (!scanning && store.data.settings.steamGames && appList(data) !== steamInstalled) rescan();
}

/* ------------------------------------------------------------- scanning */

let scanAgain = false;
/** @param force measure every size again, even if that just happened */
async function rescan(force = false) {
  if (scanning) {
    scanAgain = true; // e.g. a folder added while the first scan still runs
    return;
  }
  scanning = true;
  notify();
  try {
    const s = store.data;
    const excluded = new Set(s.settings.excluded.map((x) => path.resolve(x).toLowerCase()));
    const seen = new Set();
    const take = (f, lib, fromSteam) => {
      if (excluded.has(path.resolve(f.folder).toLowerCase())) return;
      const id = gid(f.folder);
      seen.add(id);
      let g = s.games[id];
      if (!g) g = s.games[id] = newGame({ id, name: f.name, folder: f.folder, exe: f.exe, library: lib });
      g.missing = false;
      g.library = lib;
      g.fromSteam = fromSteam;
      g.exeCandidates = f.candidates;
      if (!g.exeUserSet || !g.exe || !fs.existsSync(g.exe)) g.exe = f.exe;
    };
    for (const lib of s.settings.libraryFolders) {
      let found;
      try {
        found = await scanner.scanLibrary(lib);
      } catch {
        toast(`Library folder not reachable: ${lib}`, 'error');
        continue;
      }
      for (const f of found) take(f, lib, false);
    }
    // Installed Steam games come in by themselves, no folder needed.
    const data = await loadSteam();
    steamInstalled = appList(data);
    if (data && s.settings.steamGames) {
      for (const a of data.apps.values()) {
        if (!a.game || seen.has(gid(a.folder)) || excluded.has(steam.key(a.folder))) continue;
        const f = await scanner.scanGame(a.folder);
        if (f) take(f, path.dirname(a.folder), true);
      }
    }
    for (const g of Object.values(s.games)) {
      if (g.fromSteam && !seen.has(g.id)) {
        // Uninstalled, or Steam games switched off: remembered in case it returns.
        s.archived[g.id] = g;
        delete s.games[g.id];
      } else if (g.manual) g.missing = !fs.existsSync(g.exe);
      else if (!seen.has(g.id)) g.missing = true;
    }
    await syncSteam(data);
    store.save();
    notify();
    for (const g of Object.values(s.games)) {
      if (g.missing) continue;
      if (force || g.size == null || Date.now() - (g.sizeAt || 0) > 10 * 60e3) queueSize(g.id);
      queueArtwork(g.id);
      queueInfo(g.id);
    }
  } finally {
    scanning = false;
    notify();
    if (scanAgain) {
      scanAgain = false;
      rescan(force);
    }
  }
}

/* ------------------------------------------------------------- launching */

function trackFolders(g) {
  const folders = [g.manual ? path.dirname(g.exe) : g.folder];
  if (path.extname(g.exe).toLowerCase() === '.lnk') {
    try {
      const t = shell.readShortcutLink(g.exe).target;
      if (t) folders.push(path.dirname(t));
    } catch {
      /* ignore */
    }
  }
  return folders;
}

async function launch(id) {
  const g = game(id);
  // Still waiting for Steam? Then a second click simply tries again.
  if (tracker.isRunning(id) && !tracker.pending().includes(id)) throw new Error(`${g.name} is already running`);
  if (g.steam && g.via !== 'exe') {
    // Through Steam, so overlay, cloud saves and achievements work.
    const args = String(g.args || '').trim();
    await shell.openExternal(args ? `steam://run/${g.steam.appid}//${encodeURIComponent(args)}/` : `steam://rungameid/${g.steam.appid}`);
    tracker.start(id, trackFolders(g), null, true);
    notify();
    return 'steam';
  }
  if (!g.exe || !(await exists(g.exe))) throw new Error('Executable not found – pick one in the game details.');
  let child = null;
  if (path.extname(g.exe).toLowerCase() === '.exe') {
    try {
      child = spawn(g.exe, parseArgs(g.args), {
        cwd: path.dirname(g.exe),
        detached: true,
        stdio: 'ignore',
      });
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.unref();
    } catch {
      // e.g. the game requires admin rights – let the Windows shell handle the UAC prompt.
      child = null;
      const err = await shell.openPath(g.exe);
      if (err) throw new Error(err);
    }
  } else {
    const err = await shell.openPath(g.exe);
    if (err) throw new Error(err);
  }
  tracker.start(id, trackFolders(g), child);
  g.lastPlayed = Date.now();
  store.save();
  notify();
  return true;
}

tracker.on('change', notify);
tracker.on('ended', async (id, seconds, start) => {
  const g = store.data.games[id];
  if (!g) return;
  g.playtime = (g.playtime || 0) + seconds;
  g.sessions = (g.sessions || 0) + 1;
  g.lastPlayed = Date.now();
  if (seconds >= 60) addHistory(g, start, start + seconds * 1000);
  store.save();
  notify();
  if (store.data.settings.autoBackupOnExit && g.savePath && seconds > 30 && !app.isQuitting) {
    try {
      await saves.backup(paths.backups, g, 'auto', store.data.settings.maxAutoBackups);
      toast(`Backed up saves for ${g.name}`);
    } catch {
      /* save folder gone */
    }
  }
});

async function setMotion(g, field, file) {
  const name = `${g.id}-${field}-${Date.now()}${path.extname(file).toLowerCase()}`;
  await fsp.copyFile(file, path.join(paths.motion, name));
  await removeImage(paths.motion, g[field]);
  g[field] = name;
  store.save();
  notify();
}

/* -------------------------------------------------------------------- api */

const EDITABLE = new Set(['name', 'favorite', 'hidden', 'args', 'status', 'via']);

const api = {
  getState: () => snapshot(),

  async addLibraryFolder() {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose a folder that contains your games',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return false;
    const dir = path.resolve(r.filePaths[0]);
    const libs = store.data.settings.libraryFolders;
    if (!libs.some((l) => l.toLowerCase() === dir.toLowerCase())) libs.push(dir);
    store.save();
    await rescan();
    return true;
  },

  async removeLibraryFolder(folder) {
    const s = store.data;
    s.settings.libraryFolders = s.settings.libraryFolders.filter((l) => l !== folder);
    for (const g of Object.values(s.games)) {
      if (!g.manual && g.library === folder) {
        s.archived[g.id] = g; // keep playtime etc. in case the folder is added again
        delete s.games[g.id];
      }
    }
    store.save();
    notify();
    rescan(); // Steam games inside that folder stay, Steam lists them itself
  },

  rescan: () => rescan(true),

  async addGameManually() {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose the game executable',
      properties: ['openFile'],
      filters: [{ name: 'Programs', extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const exe = r.filePaths[0];
    const id = gid(exe);
    const folder = path.dirname(exe);
    if (!store.data.games[id]) {
      const name = cleanName(path.basename(exe, path.extname(exe)));
      store.data.games[id] = newGame({ id, name, folder, exe, library: null, manual: true });
      store.data.games[id].exeUserSet = true;
    }
    store.save();
    queueSize(id);
    queueArtwork(id);
    queueInfo(id);
    notify();
    return id;
  },

  updateGame(id, patch) {
    const g = game(id);
    for (const [k, v] of Object.entries(patch || {})) if (EDITABLE.has(k)) g[k] = v;
    if (patch && 'name' in patch) g.nameSet = true;
    if (typeof g.name === 'string') g.name = g.name.trim() || cleanName(path.basename(g.folder));
    store.save();
    notify();
  },

  async setExe(id, exe) {
    const g = game(id);
    if (!exe) {
      const r = await dialog.showOpenDialog(win, {
        title: `Executable for ${g.name}`,
        defaultPath: g.folder,
        properties: ['openFile'],
        filters: [{ name: 'Programs', extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] }],
      });
      if (r.canceled || !r.filePaths[0]) return false;
      exe = r.filePaths[0];
    }
    if (!(await exists(exe))) throw new Error('File not found');
    g.exe = exe;
    g.exeUserSet = true;
    g.icon = null;
    await extractIcon(g);
    store.save();
    notify();
    return true;
  },

  launch: (id) => launch(id),

  openFolder(id) {
    const g = game(id);
    return shell.openPath(g.manual ? path.dirname(g.exe) : g.folder);
  },

  async openPath(p) {
    if (typeof p !== 'string' || !(await exists(p))) throw new Error('Folder not found');
    return shell.openPath(p);
  },

  openDataFolder: () => shell.openPath(paths.root),

  refreshSize(id) {
    queueSize(id);
  },

  uninstallSteam(id) {
    const g = game(id);
    if (!g.steam) throw new Error('Not a Steam game');
    if (tracker.isRunning(id)) throw new Error('Close the game before uninstalling it.');
    return shell.openExternal(`steam://uninstall/${g.steam.appid}`); // Steam asks for confirmation itself
  },

  openStorePage(id) {
    const appid = game(id).info?.appid || game(id).steam?.appid;
    if (appid) return shell.openExternal(`https://store.steampowered.com/app/${appid}`);
  },

  refreshInfo(id) {
    const g = game(id);
    g.infoTried = false;
    infoPausedUntil = 0;
    queueInfo(id);
    notify();
  },

  /** Free and total space of every drive that holds games. */
  async drives() {
    const roots = new Set(Object.values(store.data.games).filter((g) => !g.missing).map((g) => path.parse(g.folder).root.toUpperCase()));
    const out = [];
    for (const root of [...roots].sort()) {
      try {
        const s = await fsp.statfs(root);
        out.push({ root, total: s.blocks * s.bsize, free: s.bavail * s.bsize });
      } catch {
        /* drive unplugged */
      }
    }
    return out;
  },

  /* collections */
  createCollection(name, gameId) {
    name = String(name || '').trim().slice(0, 40);
    if (!name) throw new Error('Give the collection a name');
    const list = store.data.collections;
    let c = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!c) list.push((c = { id: crypto.randomUUID().slice(0, 8), name }));
    if (gameId) api.setInCollection(gameId, c.id, true);
    store.save();
    notify();
    return c.id;
  },

  renameCollection(id, name) {
    const c = store.data.collections.find((x) => x.id === id);
    name = String(name || '').trim().slice(0, 40);
    if (c && name) c.name = name;
    store.save();
    notify();
  },

  deleteCollection(id) {
    store.data.collections = store.data.collections.filter((c) => c.id !== id);
    for (const g of [...Object.values(store.data.games), ...Object.values(store.data.archived)]) {
      if (g.collections) g.collections = g.collections.filter((c) => c !== id);
    }
    store.save();
    notify();
  },

  setInCollection(gameId, id, on) {
    const g = game(gameId);
    if (!store.data.collections.some((c) => c.id === id)) return;
    const set = new Set(g.collections || []);
    if (on) set.add(id);
    else set.delete(id);
    g.collections = [...set];
    store.save();
    notify();
  },

  removeFromLibrary(id) {
    const g = game(id);
    if (!g.manual) store.data.settings.excluded.push(g.folder);
    store.data.archived[id] = g;
    delete store.data.games[id];
    store.save();
    notify();
  },

  restoreExcluded(folder) {
    store.data.settings.excluded = store.data.settings.excluded.filter((f) => f !== folder);
    store.save();
    return rescan();
  },

  async deleteGame(id) {
    const g = game(id);
    if (tracker.isRunning(id)) throw new Error('Close the game before deleting it.');
    if (g.steam) throw new Error('This game belongs to Steam. Uninstall it there so Steam knows it is gone.');
    if (g.manual || !g.library || !isInside(g.folder, g.library)) {
      throw new Error('Only games inside a library folder can be deleted from disk. Use "Remove from library" instead.');
    }
    const r = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Delete game',
      message: `Delete "${g.name}" from disk?`,
      detail:
        `This folder will be moved to the Recycle Bin:\n${g.folder}\n\n` +
        `${g.size ? `Size: ${(g.size / 1024 ** 3).toFixed(1)} GB. ` : ''}` +
        'If it is too large for the Recycle Bin, Windows may delete it permanently.\n\n' +
        'Your save backups made by Slop are kept.',
      buttons: ['Move to Recycle Bin', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (r.response !== 0) return false;
    await shell.trashItem(g.folder);
    await removeImage(paths.covers, g.cover);
    await removeImage(paths.heroes, g.hero);
    await removeImage(paths.icons, g.icon);
    await removeImage(paths.motion, g.motion);
    await removeImage(paths.motion, g.heroMotion);
    delete store.data.games[id];
    store.save();
    notify();
    return true;
  },

  /* covers */
  searchCovers: (query) => covers.search(String(query || '').trim(), store.data.settings.steamGridDbKey),

  async setCoverOption(id, option) {
    const g = game(id);
    const urls = (option.urls || []).filter(covers.allowedUrl);
    const heroUrls = (option.heroUrls || []).filter(covers.allowedUrl);
    if (!urls.length) throw new Error('Invalid image');
    if (option.motion) {
      const file = await covers.download(urls, paths.motion, g.id);
      if (!file) throw new Error('Could not download that image');
      await removeImage(paths.motion, g.motion);
      g.motion = file;
      store.save();
      notify();
      return `slopimg://motion/${encodeURIComponent(file)}`;
    }
    const ok = await applyRemoteCover(g, { source: option.source, urls, heroUrls });
    if (!ok) throw new Error('Could not download that image');
    await removeImage(paths.motion, g.motion);
    g.motion = null;
    store.save();
    notify();
    return true;
  },

  async uploadCover(id, file) {
    const g = game(id);
    if (!file) {
      const r = await dialog.showOpenDialog(win, {
        title: `Cover for ${g.name}`,
        properties: ['openFile'],
        filters: [{ name: 'Images and clips', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'mp4', 'webm'] }],
      });
      if (r.canceled || !r.filePaths[0]) return false;
      file = r.filePaths[0];
    }
    if (/\.(gif|mp4|webm)$/i.test(file) && (await exists(file))) return api.uploadMotion(id, file);
    if (!covers.IMG_EXT.test(file) || !(await exists(file))) throw new Error('Not an image file');
    await setCoverFromFile(g, file, 'upload');
    await removeImage(paths.motion, g.motion); // a new still replaces the old animation
    g.motion = null;
    store.save();
    notify();
    return true;
  },

  /* backgrounds */
  searchHeroes: (query) => covers.searchHeroes(String(query || '').trim(), store.data.settings.steamGridDbKey),

  async setHeroOption(id, option) {
    const g = game(id);
    const urls = (option.urls || []).filter(covers.allowedUrl);
    if (!urls.length) throw new Error('Invalid image');
    const file = await covers.download(urls, option.motion ? paths.motion : paths.heroes, option.motion ? `${g.id}-heroMotion` : g.id);
    if (!file) throw new Error('Could not download that image');
    await removeImage(paths.motion, g.heroMotion);
    g.heroMotion = option.motion ? file : null;
    if (!option.motion) {
      await removeImage(paths.heroes, g.hero);
      g.hero = file;
    }
    g.heroSet = true;
    store.save();
    notify();
    return true;
  },

  async uploadHero(id, file) {
    const g = game(id);
    if (!file) {
      const r = await dialog.showOpenDialog(win, {
        title: `Background for ${g.name}`,
        properties: ['openFile'],
        filters: [{ name: 'Images and clips', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'mp4', 'webm'] }],
      });
      if (r.canceled || !r.filePaths[0]) return false;
      file = r.filePaths[0];
    }
    const moving = /\.(gif|mp4|webm)$/i.test(file);
    if (!(moving || covers.IMG_EXT.test(file)) || !(await exists(file))) throw new Error('Not an image file');
    g.heroSet = true;
    if (moving) {
      await setMotion(g, 'heroMotion', file);
      return true;
    }
    const name = `${g.id}-${Date.now()}${path.extname(file).toLowerCase()}`;
    await fsp.copyFile(file, path.join(paths.heroes, name));
    await removeImage(paths.motion, g.heroMotion);
    g.heroMotion = null;
    await removeImage(paths.heroes, g.hero);
    g.hero = name;
    store.save();
    notify();
    return true;
  },

  async clearHero(id) {
    const g = game(id);
    await removeImage(paths.motion, g.heroMotion);
    await removeImage(paths.heroes, g.hero);
    g.heroMotion = null;
    g.hero = null;
    g.heroSet = true; // removed on purpose, so the next cover does not bring one back
    store.save();
    notify();
  },

  /** Animated cover: a GIF, WebP or short clip that plays on hover. */
  async uploadMotion(id, file) {
    const g = game(id);
    if (!file) {
      const r = await dialog.showOpenDialog(win, {
        title: `Animated cover for ${g.name}`,
        properties: ['openFile'],
        filters: [{ name: 'Animations', extensions: ['gif', 'webp', 'mp4', 'webm'] }],
      });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    if (!covers.MOTION_EXT.test(file) || !(await exists(file))) throw new Error('Use a GIF, WebP, MP4 or WebM file');
    await setMotion(g, 'motion', file);
    return `slopimg://motion/${encodeURIComponent(g.motion)}`;
  },

  async clearMotion(id) {
    const g = game(id);
    await removeImage(paths.motion, g.motion);
    g.motion = null;
    store.save();
    notify();
  },

  async clearHeroMotion(id) {
    const g = game(id);
    await removeImage(paths.motion, g.heroMotion);
    g.heroMotion = null;
    store.save();
    notify();
  },

  /** First frame of an animated cover, drawn by the window, as the resting image. */
  async saveStill(id, dataUrl) {
    const g = game(id);
    const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    if (!m || m[2].length > 12e6) throw new Error('Invalid image');
    const name = `${g.id}-${Date.now()}.${m[1] === 'png' ? 'png' : 'jpg'}`;
    await fsp.writeFile(path.join(paths.covers, name), Buffer.from(m[2], 'base64'));
    await removeImage(paths.covers, g.cover);
    g.cover = name;
    g.coverSource = 'upload';
    store.save();
    notify();
  },

  async clearCover(id) {
    const g = game(id);
    await removeImage(paths.motion, g.motion);
    g.motion = null;
    await removeImage(paths.covers, g.cover);
    g.cover = null;
    if (!ownHero(g)) {
      await removeImage(paths.heroes, g.hero);
      g.hero = null;
    }
    g.coverSource = null;
    g.autoCoverTried = true; // the user cleared it on purpose – don't re-fetch
    store.save();
    notify();
  },

  /* saves */
  detectSaves: (id) => saves.detect(game(id), app.getPath('documents')),
  listBackups: (id) => saves.listBackups(paths.backups, id),

  async setSavePath(id, p) {
    const g = game(id);
    if (p === undefined) {
      const r = await dialog.showOpenDialog(win, {
        title: `Save folder for ${g.name}`,
        defaultPath: g.savePath || app.getPath('documents'),
        properties: ['openDirectory'],
      });
      if (r.canceled || !r.filePaths[0]) return false;
      p = r.filePaths[0];
    }
    if (p !== null && !(await exists(p))) throw new Error('Folder not found');
    g.savePath = p;
    store.save();
    notify();
    return true;
  },

  backupSaves: (id) => saves.backup(paths.backups, game(id), 'manual'),

  async restoreBackup(id, name) {
    const g = game(id);
    if (tracker.isRunning(id)) throw new Error('Close the game before restoring saves.');
    const r = await dialog.showMessageBox(win, {
      type: 'question',
      title: 'Restore saves',
      message: `Restore the backup from ${name.slice(0, 16).replace('_', ' ')}?`,
      detail: `The current contents of\n${g.savePath}\nwill be replaced. A backup of them is made first, so you can undo this.`,
      buttons: ['Restore', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (r.response !== 0) return false;
    await saves.restore(paths.backups, g, name);
    return true;
  },

  deleteBackup: (id, name) => saves.remove(paths.backups, id, name),
  openBackups: async (id) => {
    const dir = path.join(paths.backups, id);
    await fsp.mkdir(dir, { recursive: true });
    return shell.openPath(dir);
  },

  /* settings */
  setSettings(patch) {
    const s = store.data.settings;
    if ('autoFetchCovers' in patch) s.autoFetchCovers = !!patch.autoFetchCovers;
    if ('autoBackupOnExit' in patch) s.autoBackupOnExit = !!patch.autoBackupOnExit;
    if ('steamGridDbKey' in patch) s.steamGridDbKey = String(patch.steamGridDbKey || '').trim();
    if ('maxAutoBackups' in patch) s.maxAutoBackups = Math.max(1, Math.min(100, Number(patch.maxAutoBackups) || 10));
    if ('previews' in patch) s.previews = !!patch.previews;
    if ('closeToTray' in patch) s.closeToTray = !!patch.closeToTray;
    if ('autostart' in patch) {
      s.autostart = !!patch.autostart;
      desktop.setAutostart(s.autostart);
    }
    if ('hotkey' in patch && patch.hotkey !== s.hotkey) {
      const next = String(patch.hotkey || '');
      if (!desktop.setHotkey(next)) {
        desktop.setHotkey(s.hotkey);
        notify();
        throw new Error(`${next.replace(/\+/g, ' + ')} is already used by another program.`);
      }
      s.hotkey = next;
    }
    if ('steamGames' in patch && !!patch.steamGames !== s.steamGames) {
      s.steamGames = !!patch.steamGames;
      rescan();
    }
    if ('steamAccount' in patch && patch.steamAccount !== s.steamAccount) {
      s.steamAccount = String(patch.steamAccount || 'auto');
      syncSteam();
    }
    store.save();
    notify();
  },

  /* quick launch */
  hideQuick: () => desktop.hideQuick(),
  showMain: (id) => {
    desktop.hideQuick();
    openMain();
    if (id) win.webContents.send('open', id);
  },

  async refetchMissingCovers() {
    for (const g of Object.values(store.data.games)) {
      if (!g.cover) {
        g.autoCoverTried = false;
        queueArtwork(g.id);
      }
    }
  },

  openExternal(url) {
    if (/^https:\/\/(www\.)?steamgriddb\.com\//.test(url)) shell.openExternal(url);
  },
};

ipcMain.handle('api', async (e, name, ...args) => {
  const trusted = [win, desktop?.quick].some((w) => w && !w.isDestroyed() && e.senderFrame === w.webContents.mainFrame);
  if (!trusted) throw new Error('Forbidden');
  if (!Object.prototype.hasOwnProperty.call(api, name)) throw new Error(`Unknown call ${name}`);
  return api[name](...args);
});

/* ------------------------------------------------------------------- app */

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0d0d10',
    title: 'Slop Launcher',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: 'rgba(0, 0, 0, 0)', symbolColor: '#ffffff', height: 40 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) win.show();
  });
  win.on('close', (e) => {
    if (app.isQuitting || !store.data.settings.closeToTray) return;
    e.preventDefault();
    win.hide();
    if (!store.data.settings.trayHintShown) {
      store.data.settings.trayHintShown = true;
      store.save();
      new Notification({ title: 'Slop is still running', body: 'Find it next to the clock. You can turn this off in Settings.' }).show();
    }
  });
  win.on('query-session-end', () => (app.isQuitting = true)); // Windows is shutting down
  win.on('closed', () => app.quit());
  let synced = Date.now();
  win.on('focus', () => {
    // Pick up play time from sessions started in Steam itself.
    if (Date.now() - synced < 30e3) return;
    synced = Date.now();
    syncSteam();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function openMain() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
app.on('second-instance', openMain);

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const root = app.getPath('userData');
  paths = {
    root,
    covers: path.join(root, 'covers'),
    heroes: path.join(root, 'heroes'),
    icons: path.join(root, 'icons'),
    motion: path.join(root, 'motion'),
    backups: path.join(root, 'save-backups'),
  };
  for (const p of Object.values(paths)) fs.mkdirSync(p, { recursive: true });
  store = new Store(path.join(root, 'library.json'), DEFAULTS);

  protocol.handle('slopimg', async (req) => {
    const u = new URL(req.url);
    const base = { covers: paths.covers, heroes: paths.heroes, icons: paths.icons, motion: paths.motion }[u.hostname];
    const file = path.basename(decodeURIComponent(u.pathname));
    if (!base || !file) return new Response('Not found', { status: 404 });
    try {
      const range = req.headers.get('range'); // clips are read in pieces
      const res = await net.fetch(pathToFileURL(path.join(base, file)).toString(), range ? { headers: { range } } : undefined);
      // The renderer reads pixels to tint the interface, which needs CORS approval.
      const headers = new Headers(res.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(res.body, { status: res.status, headers });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  desktop = new Desktop({
    open: openMain,
    recent: () =>
      Object.values(store.data.games)
        .map(publicGame)
        .filter((g) => g.lastPlayed && !g.hidden && !g.missing)
        .sort((a, b) => b.lastPlayed - a.lastPlayed)
        .slice(0, 5),
    launch: (id) => launch(id).catch((e) => dialog.showErrorBox('Could not start the game', e.message)),
  });
  createWindow();
  desktop.createTray();
  desktop.setHotkey(store.data.settings.hotkey);
  if (tookOver === 'moved' && app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: false, name: formerly.OLD_ID });
    desktop.setAutostart(store.data.settings.autostart);
  }
  rescan();
});

app.on('before-quit', () => {
  app.isQuitting = true;
  desktop?.destroy();
  tracker.finalizeAll();
  store?.flush();
});

app.on('window-all-closed', () => app.quit());
