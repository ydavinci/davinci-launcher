/**
 * Reads what the local Steam client already knows: which folder belongs to
 * which app, and how long each account has played it. Read-only; nothing in
 * Steam's own files is ever changed.
 */
const fsp = require('fs').promises;
const path = require('path');
const { execFile } = require('child_process');

const STEAM64_BASE = 76561197960265728n;

/** Valve's KeyValues text format -> nested objects with lowercase keys. */
function parseVdf(text) {
  const root = {};
  const stack = [root];
  let key = null;
  const re = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[2] === '{') {
      const o = {};
      if (key !== null) stack[stack.length - 1][key] = o;
      stack.push(o);
      key = null;
    } else if (m[2] === '}') {
      if (stack.length > 1) stack.pop();
      key = null;
    } else if (m[1] !== undefined) {
      const s = m[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
      if (key === null) key = s.toLowerCase();
      else {
        stack[stack.length - 1][key] = s;
        key = null;
      }
    }
  }
  return root;
}

const readVdf = async (file) => parseVdf(await fsp.readFile(file, 'utf8'));

function steamPath() {
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 5000 }, (err, out) => {
      const m = !err && out.match(/SteamPath\s+REG_SZ\s+(.+)/);
      resolve(m ? path.resolve(m[1].trim()) : null);
    });
  });
}

const key = (p) => path.resolve(p).toLowerCase();

async function readApps(root) {
  const apps = new Map();
  let libs = [root];
  try {
    const v = await readVdf(path.join(root, 'steamapps', 'libraryfolders.vdf'));
    libs = Object.values(v.libraryfolders || {})
      .map((l) => l && l.path)
      .filter(Boolean);
  } catch {
    /* fall back to the main library */
  }
  for (const lib of libs) {
    const dir = path.join(lib, 'steamapps');
    let files;
    try {
      files = (await fsp.readdir(dir)).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      try {
        const a = (await readVdf(path.join(dir, f))).appstate;
        if (!a || !a.appid || !a.installdir) continue;
        const folder = path.join(dir, 'common', a.installdir);
        apps.set(key(folder), {
          appid: Number(a.appid),
          name: a.name || a.installdir,
          folder,
          // Bit 4: completely installed. Shared runtimes are listed like games but are not.
          game: !!(Number(a.stateflags) & 4) && !/^(proton\b|steam linux runtime|steamworks common)/i.test(a.name || ''),
        });
      } catch {
        /* half-written manifest, picked up next time */
      }
    }
  }
  return apps;
}

async function readAccounts(root) {
  try {
    const v = await readVdf(path.join(root, 'config', 'loginusers.vdf'));
    return Object.entries(v.users || {}).map(([id64, u]) => ({
      id: String(BigInt(id64) - STEAM64_BASE),
      name: u.personaname || u.accountname || id64,
      recent: u.mostrecent === '1',
      at: Number(u.timestamp) || 0,
    }));
  } catch {
    return [];
  }
}

/** appid -> { sec, last } for one account. */
async function readPlaytime(root, accountId) {
  const out = {};
  try {
    const v = await readVdf(path.join(root, 'userdata', accountId, 'config', 'localconfig.vdf'));
    const apps = v.userlocalconfigstore?.software?.valve?.steam?.apps || {};
    for (const [appid, a] of Object.entries(apps)) {
      if (a && typeof a === 'object' && (a.playtime || a.lastplayed)) out[appid] = { sec: (Number(a.playtime) || 0) * 60, last: (Number(a.lastplayed) || 0) * 1000 };
    }
  } catch {
    /* account never used on this PC */
  }
  return out;
}

/**
 * @param {string} account 'auto' (whoever is signed in), 'all', or an account id
 * @param {string} [root] Steam's folder, looked up in the registry when left out
 * @returns null when Steam is not installed
 */
async function load(account = 'auto', root = null) {
  root ||= await steamPath();
  if (!root) return null;
  const [apps, accounts] = await Promise.all([readApps(root), readAccounts(root)]);
  const current = accounts.find((a) => a.recent) || [...accounts].sort((a, b) => b.at - a.at)[0];
  const use = account === 'all' ? accounts : [accounts.find((a) => a.id === account) || current].filter(Boolean);
  const playtime = {};
  const lastByAnyone = {}; // so a game a sibling plays is never called unplayed
  for (const a of accounts) {
    for (const [appid, p] of Object.entries(await readPlaytime(root, a.id))) {
      lastByAnyone[appid] = Math.max(lastByAnyone[appid] || 0, p.last);
      if (!use.includes(a)) continue;
      const t = (playtime[appid] ||= { sec: 0, last: 0 });
      t.sec += p.sec;
      t.last = Math.max(t.last, p.last);
    }
  }
  return { root, apps, accounts: accounts.map(({ id, name }) => ({ id, name })), current: current?.id || null, source: use.map((a) => a.id).join('+'), playtime, lastByAnyone };
}

module.exports = { load, parseVdf, key };
