/** Game descriptions, genres, screenshots and preview clips from Steam's public store API. */
const { nameSimilarity } = require('./util');
const covers = require('./covers');

class RateLimited extends Error {}

const decode = (s) =>
  String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const https = (u) => (typeof u === 'string' && covers.allowedUrl(u) ? u : null);

/** Steam keeps a six second silent loop next to every trailer's stream files. */
function previewClip(movies) {
  const m = (movies || []).find((x) => x.highlight) || (movies || [])[0];
  const src = m && [m.hls_h264, m.dash_h264, m.dash_av1].find((u) => typeof u === 'string');
  if (!src) return null;
  return https(`${src.split('?')[0].replace(/\/[^/]*$/, '')}/microtrailer.webm`);
}

/** @returns the info object, or null when Steam has no store page for the app */
async function fetchInfo(appid) {
  const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${Number(appid)}&l=english&cc=US`, {
    headers: { 'User-Agent': 'DavinciLauncher/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 429 || res.status === 403) throw new RateLimited();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const entry = (await res.json())?.[appid];
  if (!entry) throw new RateLimited(); // Steam answers "null" when it is throttling
  const d = entry.success && entry.data;
  if (!d) return null;
  const traits = (d.categories || []).map((c) => c.description);
  const has = (re) => traits.some((t) => re.test(t));
  return {
    appid: Number(appid),
    title: d.name,
    description: decode(d.short_description),
    genres: (d.genres || []).map((g) => decode(g.description)),
    developers: (d.developers || []).map(decode),
    publishers: (d.publishers || []).map(decode),
    release: d.release_date?.date || null,
    metacritic: d.metacritic?.score || null,
    modes: [has(/single-player/i) && 'Single-player', has(/co-op/i) && 'Co-op', has(/multi-player|pvp|mmo/i) && 'Multiplayer', has(/controller/i) && 'Controller'].filter(Boolean),
    screenshots: (d.screenshots || [])
      .slice(0, 12)
      .map((s) => ({ thumb: https(s.path_thumbnail), full: https(s.path_full) }))
      .filter((s) => s.thumb && s.full),
    clip: previewClip(d.movies),
    at: Date.now(),
  };
}

/** Store id for a game that did not come from Steam; only when the name clearly matches. */
async function findAppid(name) {
  const hit = await covers.autoMatch(name, '');
  return hit && hit.appid && nameSimilarity(hit.title, name) >= 0.85 ? hit.appid : null;
}

module.exports = { fetchInfo, findAppid, RateLimited };
