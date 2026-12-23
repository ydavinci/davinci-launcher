const fsp = require('fs').promises;
const path = require('path');

/** Lowercase alphanumerics only, used for fuzzy name comparison. */
function norm(s) {
  return String(s || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Sørensen–Dice coefficient over character bigrams (0..1). */
function dice(a, b) {
  a = norm(a);
  b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const n = grams.get(g);
    if (n) {
      hits++;
      grams.set(g, n - 1);
    }
  }
  return (2 * hits) / (a.length + b.length - 2);
}

/** "Grand Theft Auto V" -> "gtav" */
function acronym(s) {
  return String(s || '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => (/^\d+$/.test(w) ? w : w[0]))
    .join('')
    .toLowerCase();
}

/** How well two names refer to the same thing (0..1). */
function nameSimilarity(a, b) {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return 0.85;
  if (acronym(a).length >= 3 && (acronym(a) === nb || acronym(b) === na)) return 0.8;
  return dice(na, nb);
}

const SCENE_TAGS =
  /[-\s]+(codex|plaza|skidrow|reloaded|cpy|empress|flt|dodi|fitgirl|elamigos|tenoke|rune|razor1911|hoodlum|repack|portable|multi\d*|x64|x86|win64|win32|goty|gog)\b/gi;

/** Turn a folder name like "Hollow_Knight.v1.5.78-GOG [Repack]" into "Hollow Knight". */
function cleanName(folderName) {
  let n = String(folderName);
  n = n.replace(/[\[({][^\])}]*[\])}]/g, ' ');
  n = n.replace(/_+/g, ' ');
  n = n.replace(/(^|[\s.\-])(v|ver|version)\s?\d+(\.\d+)*[a-z]?\b/gi, ' ');
  n = n.replace(/(^|[\s.\-])\d+(\.\d+){2,}\b/g, ' '); // bare "1.4.0.0"
  n = n.replace(/(^|[\s.\-])build\s?\d+(\.\d+)*\b/gi, ' ');
  n = n.replace(/\.+/g, ' ');
  n = n.replace(SCENE_TAGS, ' ');
  n = n.replace(/\s+-\s*$/, '');
  n = n.replace(/\s+/g, ' ').trim();
  return n || String(folderName);
}

/** Total size in bytes of every file below `dir` (symlinks are not followed). */
async function folderSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    await Promise.all(
      entries.map(async (e) => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) {
          try {
            // Await first: `total += await …` reads total before waiting, so files
            // measured at the same time would overwrite each other's additions.
            const { size } = await fsp.stat(p);
            total += size;
          } catch {
            /* unreadable file */
          }
        }
      })
    );
  }
  return total;
}

/** Newest modification time of any file below `dir` (bounded walk). */
async function newestMtime(dir, limit = 2000) {
  let newest = 0;
  let seen = 0;
  const stack = [dir];
  while (stack.length && seen < limit) {
    const d = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) {
        seen++;
        try {
          const m = (await fsp.stat(p)).mtimeMs;
          if (m > newest) newest = m;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return newest || null;
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

/** Split a command line into arguments, honouring double quotes. */
function parseArgs(str) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(str || '')))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  norm,
  dice,
  acronym,
  nameSimilarity,
  cleanName,
  folderSize,
  newestMtime,
  stamp,
  parseArgs,
  isInside,
  exists,
};
