/**
 * Cover art sources, in priority order:
 *  1. An image the user uploads / drops onto the game (always wins).
 *  2. An image shipped inside the game folder (cover.jpg, folder.png, ...).
 *  3. Steam's public store search (no account or key needed) – portrait
 *     library capsule + hero banner.
 *  4. SteamGridDB, if the user pastes their own free API key in Settings
 *     (covers non-Steam games, many alternative styles).
 *  5. Fallback: a generated tile with the executable's icon.
 */
const fsp = require('fs').promises;
const path = require('path');
const { nameSimilarity } = require('./util');

const UA = 'SlopLauncher/1.0';
const MOTION_EXT = /\.(gif|webp|mp4|webm)$/i;
const IMG_EXT = /\.(jpe?g|png|webp|bmp|gif)$/i;
const LOCAL_NAMES = ['cover', 'folder', 'poster', 'boxart', 'box', 'front', 'grid', 'capsule', 'banner', 'header'];

const ALLOWED_HOSTS = [/(^|\.)steamstatic\.com$/, /(^|\.)steampowered\.com$/, /(^|\.)akamaihd\.net$/, /(^|\.)steamgriddb\.com$/];

function allowedUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && ALLOWED_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

async function findLocalImage(folder) {
  let entries;
  try {
    entries = await fsp.readdir(folder, { withFileTypes: true });
  } catch {
    return null;
  }
  const imgs = entries.filter((e) => e.isFile() && IMG_EXT.test(e.name));
  for (const want of LOCAL_NAMES) {
    const hit = imgs.find((e) => path.basename(e.name, path.extname(e.name)).toLowerCase() === want);
    if (hit) return path.join(folder, hit.name);
  }
  return null;
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  return res.json();
}

const ASSETS = 'https://shared.steamstatic.com/store_item_assets/';

function steamUrls(appid) {
  return {
    urls: [
      `https://shared.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900_2x.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    ],
    heroUrls: [
      `https://shared.steamstatic.com/store_item_assets/steam/apps/${appid}/library_hero.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_hero.jpg`,
    ],
  };
}

/**
 * Newer store pages keep their art under hashed paths that cannot be guessed.
 * Steam's public item lookup knows them. @returns Map appid -> { urls, heroUrls }
 */
async function steamAssets(appids, screenshots = false) {
  const out = new Map();
  if (!appids.length) return out;
  const input = { ids: appids.map((appid) => ({ appid })), context: { language: 'english', country_code: 'US' }, data_request: { include_assets: true, include_screenshots: screenshots } };
  const data = await getJson(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
  for (const it of data.response?.store_items || []) {
    const a = it.assets;
    if (!it.appid || !a?.asset_url_format) continue;
    const url = (f) => f && `${ASSETS}${a.asset_url_format.replace('${FILENAME}', f)}`;
    out.set(it.appid, {
      small: url(a.library_capsule),
      smallHero: url(a.library_hero),
      urls: [a.library_capsule_2x, a.library_capsule].map(url).filter(Boolean),
      heroUrls: [a.library_hero_2x, a.library_hero].map(url).filter(Boolean),
      screenshots: (it.screenshots?.all_ages_screenshots || []).map((s) => s.filename).filter(Boolean),
    });
  }
  return out;
}

function mergeUrls(appid, found) {
  const old = steamUrls(appid);
  return { urls: [...(found?.urls || []), ...old.urls], heroUrls: [...(found?.heroUrls || []), ...old.heroUrls] };
}

/** Art the Steam client already keeps on this PC. Small, so only used when the store has none. */
async function fromSteamCache(root, appid) {
  const dir = path.join(root, 'appcache', 'librarycache', String(appid));
  const files = await fsp.readdir(dir, { recursive: true }).catch(() => []);
  const pick = (re) => {
    const f = files.find((x) => re.test(path.basename(x)));
    return f ? path.join(dir, f) : null;
  };
  return { cover: pick(/^library_(600x900|capsule)\.jpg$/i), hero: pick(/^library_hero\.jpg$/i) };
}

async function steamItems(query) {
  const data = await getJson(
    `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&l=english&cc=US`
  );
  return (data.items || []).filter((it) => it.type === 'app' || !it.type);
}

async function steamSearch(query) {
  const items = await steamItems(query);
  const art = await steamAssets(items.map((it) => it.id)).catch(() => new Map());
  return items
    .map((it) => ({
      source: 'steam',
      title: it.name,
      appid: it.id,
      thumb: art.get(it.id)?.small || steamUrls(it.id).urls[1],
      fallbackThumb: it.tiny_image,
      ...mergeUrls(it.id, art.get(it.id)),
    }));
}

/** Wide artwork of every match, then screenshots of the game whose name fits best. */
async function steamHeroSearch(query) {
  const items = (await steamItems(query)).slice(0, 10);
  const art = await steamAssets(items.map((it) => it.id), true);
  const out = [];
  for (const it of items) {
    const a = art.get(it.id);
    if (a?.heroUrls.length) out.push({ source: 'steam', title: it.name, thumb: a.smallHero || a.heroUrls[0], urls: a.heroUrls });
  }
  const best = items
    .map((it) => ({ it, shots: art.get(it.id)?.screenshots || [], sim: nameSimilarity(it.name, query) }))
    .filter((x) => x.shots.length)
    .sort((a, b) => b.sim - a.sim)[0];
  for (const f of best ? best.shots.slice(0, 12) : []) {
    const size = (s) => ASSETS + f.replace(/\.jpg(?=\?|$)/, `.${s}.jpg`);
    out.push({ source: 'steam', title: best.it.name, screenshot: true, thumb: size('600x338'), urls: [size('1920x1080'), ASSETS + f] });
  }
  return out;
}

const SGDB_COVERS = 'grids';
const SGDB_HEROES = 'heroes';

async function sgdbSearch(query, key, maxGames = 2, types = 'static', kind = SGDB_COVERS) {
  if (!key) return [];
  const auth = { Authorization: `Bearer ${key}` };
  const found = await getJson(
    `https://www.steamgriddb.com/api/v2/search/autocomplete/${encodeURIComponent(query)}`,
    auth
  );
  const games = (found.data || []).slice(0, maxGames);
  const out = [];
  for (const g of games) {
    try {
      const grids = await getJson(
        `https://www.steamgriddb.com/api/v2/${kind}/game/${g.id}?${kind === SGDB_COVERS ? 'dimensions=600x900,342x482,660x930&' : ''}types=${types}`,
        auth
      );
      for (const gr of (grids.data || []).slice(0, 16)) {
        out.push({ source: 'steamgriddb', title: g.name, thumb: gr.thumb || gr.url, urls: [gr.url], heroUrls: [], motion: types === 'animated' });
      }
    } catch {
      /* skip this game */
    }
  }
  return out;
}

/** Everything the cover picker shows for a search term. */
async function search(query, key) {
  const results = [];
  const errors = [];
  await Promise.all([
    steamSearch(query).then((r) => results.push(...r.slice(0, 10)), (e) => errors.push(`Steam: ${e.message}`)),
    sgdbSearch(query, key).then((r) => results.push(...r), (e) => errors.push(`SteamGridDB: ${e.message}`)),
    sgdbSearch(query, key, 1, 'animated').then((r) => results.push(...r), () => {}),
  ]);
  results.sort((a, b) => (a.source === b.source ? 0 : a.source === 'steam' ? -1 : 1));
  return { results, errors };
}

/** Everything the background picker shows for a search term. */
async function searchHeroes(query, key) {
  const errors = [];
  const failed = (from) => (e) => {
    errors.push(`${from}: ${e.message}`);
    return [];
  };
  const [steam, still, moving] = await Promise.all([
    steamHeroSearch(query).catch(failed('Steam')),
    sgdbSearch(query, key, 2, 'static', SGDB_HEROES).catch(failed('SteamGridDB')),
    sgdbSearch(query, key, 1, 'animated', SGDB_HEROES).catch(() => []),
  ]);
  const shots = steam.filter((o) => o.screenshot);
  return { results: [...steam.filter((o) => !o.screenshot), ...still, ...moving, ...shots], errors };
}

/** Artwork for a game whose Steam id is known, no guessing by name. */
async function forApp(appid) {
  const art = await steamAssets([appid]).catch(() => new Map());
  return { source: 'steam', appid, ...mergeUrls(appid, art.get(appid)) };
}

/** Pick a cover automatically – only when the name match is confident. */
async function autoMatch(name, key) {
  const steam = await steamSearch(name);
  const best = steam
    .map((r) => ({ r, sim: nameSimilarity(r.title, name) }))
    .sort((a, b) => b.sim - a.sim)[0];
  if (best && best.sim >= 0.75) return best.r;
  if (key) {
    const grids = await sgdbSearch(name, key, 1).catch(() => []);
    if (grids.length && nameSimilarity(grids[0].title, name) >= 0.75) return grids[0];
  }
  return null;
}

/** Download the first URL that returns an image. Resolves to the saved filename, or null. */
async function download(urls, destDir, baseName) {
  await fsp.mkdir(destDir, { recursive: true });
  for (const u of urls) {
    if (!allowedUrl(u)) continue;
    try {
      const res = await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !type.startsWith('image/')) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1024) continue;
      const ext = type.includes('png') ? '.png' : type.includes('webp') ? '.webp' : '.jpg';
      const file = `${baseName}-${Date.now()}${ext}`;
      await fsp.writeFile(path.join(destDir, file), buf);
      return file;
    } catch {
      /* try next */
    }
  }
  return null;
}

module.exports = { findLocalImage, search, searchHeroes, forApp, fromSteamCache, autoMatch, download, allowedUrl, IMG_EXT, MOTION_EXT };
