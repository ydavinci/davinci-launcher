'use strict';

/* ================================================================ helpers */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cssUrl = (u) => esc(`url('${String(u).replace(/['"()\\]/g, encodeURIComponent)}')`);

async function call(name, ...args) {
  try {
    return await window.slop.call(name, ...args);
  } catch (e) {
    const msg = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    toast(msg, 'error');
    throw e;
  }
}

function fmtBytes(b) {
  if (b == null) return '—';
  if (b < 1024) return `${b} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do {
    b /= 1024;
    i++;
  } while (b >= 1024 && i < u.length - 1);
  return `${b >= 100 ? b.toFixed(0) : b.toFixed(1)} ${u[i]}`;
}

function fmtTime(sec) {
  sec = Math.floor(sec || 0);
  if (sec < 60) return sec > 0 ? '<1m' : '0m';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function fmtClock(sec) {
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${m}:${s}` : `${m}:${s}`;
}

function fmtAgo(ts) {
  if (!ts) return 'Never';
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return 'Just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 86400 * 2) return 'Yesterday';
  if (d < 86400 * 30) return `${Math.floor(d / 86400)} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** For the middle of a sentence; month names keep their capital. */
const agoText = (ts) => fmtAgo(ts).replace(/^(Just|Yesterday|Never)/, (w) => w.toLowerCase());

const fmtDate = (ts) =>
  new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function hue(str) {
  let h = 0;
  for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

function toast(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.dataset.glass = 'thick';
  el.textContent = message;
  $('#toasts').appendChild(el);
  Glass.scan();
  setTimeout(
    () => leave(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px) scale(0.94)' }]),
    kind === 'error' ? 6000 : 3000
  );
}

/* ================================================================== icons */
const I = {
  stack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="9.5" width="17" height="11" rx="2.5"/><path d="M6 6.5h12M8.5 3.5h7"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 20v-6M12 20V4M19 20v-9"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 12.5 4.3 4.3 8.7-9.3"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 6 6 6-6 6"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>',
  starFill: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A9.7 9.7 0 0 1 12 5c5 0 8.5 4.5 9.5 7a12 12 0 0 1-2.6 3.8M6.5 6.6C4.6 7.9 3.2 9.9 2.5 12c1 2.5 4.5 7 9.5 7 1.9 0 3.6-.6 5-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m20.5 16-5-5-9 8.5"/></svg>',
  wide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="12" rx="2"/><path d="m2.8 14.5 5-4.5 4 3.5 3-2.5 6.4 5M8.5 20h7"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/></svg>',
  disk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 14.5h17"/><circle cx="16.5" cy="17" r=".5" fill="currentColor"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 3.5h11l3.5 3.5v11.5a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z"/><path d="M8 3.5v5h7v-5M7.5 20.5v-6h9v6"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  rocket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 19l2.5-5.5M14.5 3.5c3 0 6 3 6 6L13 17l-6-6z"/><circle cx="15" cy="9" r="1.5"/><path d="M7 11H4l3-4h4M13 17v3l4-3v-4"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7M9 7V4.5h6V7"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/></svg>',
  restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4v4.5h4.5"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/></svg>',
};

/* ================================================================== state */
const S = {
  settings: { libraryFolders: [], excluded: [] },
  games: [],
  running: {},
  scanning: false,
  busy: { sizes: 0, covers: 0, info: 0 },
  pending: [],
  collections: [],
  history: [],
  steamAccounts: [],
  filter: { status: '', genre: '' },
  range: 'week',
  allStale: false,
  view: 'all',
  search: '',
  sort: localStorage.getItem('sort') || 'name',
  cardW: Number(localStorage.getItem('cardW')) || 176,
  selected: null,
  detail: null, // { id, saves, backups, loadingSaves, loadingBackups }
};

const byId = (id) => S.games.find((g) => g.id === id);

const VIEWS = {
  all: { label: 'All games', icon: I.grid, filter: (g) => !g.hidden && !g.missing },
  favorites: { label: 'Favorites', icon: I.star, filter: (g) => g.favorite && !g.hidden && !g.missing },
  recent: { label: 'Recently played', icon: I.clock, filter: (g) => g.lastPlayed && !g.hidden && !g.missing },
  hidden: { label: 'Hidden', icon: I.eyeOff, filter: (g) => g.hidden && !g.missing },
  missing: { label: 'Missing', icon: I.alert, filter: (g) => g.missing },
};

// Pages that are not a grid of games.
const PAGES = {
  stats: { label: 'Stats', icon: I.chart, html: () => statsHtml() },
  storage: { label: 'Storage', icon: I.disk, html: () => storageHtml() },
};

/** Any view by name, including collections ("c:<id>"). */
function viewOf(k) {
  if (VIEWS[k]) return VIEWS[k];
  const c = k.startsWith('c:') && S.collections.find((x) => `c:${x.id}` === k);
  if (!c) return VIEWS.all;
  return { label: c.name, icon: I.stack, filter: (g) => !g.hidden && !g.missing && (g.collections || []).includes(c.id) };
}

const SORTS = {
  name: { label: 'Name', fn: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) },
  recent: { label: 'Last played', fn: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) },
  playtime: { label: 'Playtime', fn: (a, b) => (b.playtime || 0) - (a.playtime || 0) },
  size: { label: 'Size', fn: (a, b) => (b.size || 0) - (a.size || 0) },
  added: { label: 'Recently added', fn: (a, b) => (b.addedAt || 0) - (a.addedAt || 0) },
};

function liveSeconds(g) {
  const start = S.running[g.id];
  return (g.playtime || 0) + (start ? (Date.now() - start) / 1000 : 0);
}

function visibleGames() {
  const q = S.search.trim().toLowerCase();
  let list = S.games.filter(viewOf(S.view).filter);
  if (S.filter.status) list = list.filter((g) => (S.filter.status === 'none' ? !g.status : g.status === S.filter.status));
  if (S.filter.genre) list = list.filter((g) => g.info?.genres.includes(S.filter.genre));
  if (q) list = list.filter((g) => g.name.toLowerCase().includes(q));
  const sort = S.view === 'recent' ? SORTS.recent : SORTS[S.sort];
  return list.sort((a, b) => sort.fn(a, b) || SORTS.name.fn(a, b));
}

/* ================================================================ render */
const lib = $('#library');
const det = $('#detail');
const playing = (g) => !!S.running[g.id];

function coverHtml(g, extra = '') {
  const h = hue(g.name);
  const art = g.coverUrl
    ? `<img class="art" src="${esc(g.coverUrl)}" alt="" draggable="false" decoding="async">`
    : `<div class="placeholder" style="--h:${h}">
         ${g.iconUrl ? `<img src="${esc(g.iconUrl)}" alt="" draggable="false">` : ''}
         <div class="ph-title">${esc(g.name)}</div>
       </div>`;
  return `<div class="cover">${art}<i class="shine"></i>${extra}</div>`;
}

/** The game the library opens on: running now, else last played, else newest. */
function spotlightGame() {
  const list = S.games.filter(VIEWS.all.filter);
  return (
    list.find(playing) ||
    list.filter((g) => g.lastPlayed).sort(SORTS.recent.fn)[0] ||
    list.filter((g) => g.heroUrl).sort(SORTS.added.fn)[0] ||
    list[0] ||
    null
  );
}

function statusText() {
  if (S.scanning) return 'Scanning library';
  if (S.busy.covers > 0) return `Fetching artwork, ${S.busy.covers} left`;
  if (S.busy.info > 0) return `Loading game info, ${S.busy.info} left`;
  if (S.busy.sizes > 0) return `Measuring sizes, ${S.busy.sizes} left`;
  return '';
}

function renderSidebar() {
  const counts = Object.fromEntries(Object.entries(VIEWS).map(([k, v]) => [k, S.games.filter(v.filter).length]));
  const active = S.games.filter((g) => !g.missing);
  const totalSize = active.reduce((n, g) => n + (g.size || 0), 0);
  const totalTime = active.reduce((n, g) => n + liveSeconds(g), 0);
  const nav = Object.entries(VIEWS)
    .filter(([k]) => (k === 'missing' || k === 'hidden' ? counts[k] > 0 || S.view === k : true))
    .map(
      ([k, v]) => `<button class="nav-item ${S.view === k ? 'active' : ''}" data-view="${k}" data-key="nav-${k}" ${S.view === k ? 'aria-current="page"' : ''}>
        ${v.icon}<span>${v.label}</span><span class="count">${counts[k] || ''}</span></button>`
    )
    .join('');
  const item = (k, v, count = '') => `<button class="nav-item ${S.view === k ? 'active' : ''}" data-view="${k}" data-key="nav-${k}" ${S.view === k ? 'aria-current="page"' : ''}>
        ${v.icon}<span class="clip">${esc(v.label)}</span><span class="count">${count}</span></button>`;
  const pages = Object.entries(PAGES).map(([k, v]) => item(k, v)).join('');
  const cols = S.collections
    .map((c) => item(`c:${c.id}`, viewOf(`c:${c.id}`), S.games.filter(viewOf(`c:${c.id}`).filter).length || ''))
    .join('');
  const libs = S.settings.libraryFolders
    .map(
      (l) => `<div class="lib-item" title="${esc(l)}" data-key="lib-${esc(l)}">${I.folder}
        <span class="lib-name">${esc(l.split(/[\\/]/).filter(Boolean).pop() || l)}</span>
        <button class="mini" data-open-lib="${esc(l)}" title="Open folder" aria-label="Open folder">${I.ext}</button>
        <button class="mini" data-remove-lib="${esc(l)}" title="Remove library folder" aria-label="Remove library folder">${I.x}</button></div>`
    )
    .join('');
  const steamCount = S.games.filter((g) => g.steam && !g.missing).length;
  const steamRow =
    S.steamFound && S.settings.steamGames
      ? `<div class="lib-item" data-key="steam">${I.grid}<span class="lib-name">Steam</span><span class="count">${steamCount || ''}</span></div>`
      : '';
  const status = statusText();
  morph(
    $('#sidebar'),
    `<div class="brand" data-key="brand">
      <svg viewBox="0 -1.6 24 24" aria-hidden="true"><path d="M5 19.2h8.6a3.9 3.9 0 0 0 0-7.8h-3.2a3.9 3.9 0 0 1 0-7.8h3" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M14.4.7v5.8l5.2-2.9z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
      <span>Slop</span></div>
    <nav data-key="nav"><i class="nav-lens" data-key="lens"></i>${nav}${pages}
    <div class="nav-label" data-key="col-label"><span>Collections</span>
      <button class="mini show" data-act="new-collection" title="New collection" aria-label="New collection">${I.plus}</button></div>
    ${cols || '<div class="lib-none" data-key="col-none">Group games your way</div>'}
    <div class="nav-label" data-key="lib-label"><span>Folders</span>
      <button class="mini show" data-act="add-lib" title="Add library folder" aria-label="Add library folder">${I.plus}</button></div>
    <div class="libs" data-key="libs">${steamRow}${libs || (steamRow ? '' : '<div class="lib-none" data-key="none">No folders yet</div>')}</div></nav>
    <div class="sidebar-foot" data-key="foot">
      ${status ? `<div class="status" data-key="status"><span class="spinner"></span>${esc(status)}</div>` : ''}
      <div class="totals" data-key="totals"><span><b data-live-total>${fmtTime(totalTime)}</b> played</span><span><b>${fmtBytes(totalSize)}</b> on disk</span></div>
      <button class="nav-item" data-act="settings" data-key="settings">${I.gear}<span>Settings</span></button>
    </div>`
  );
  moveLens();
}

/** Slides the selection behind the active sidebar item, stretching as it travels. */
let lensY = null;
function moveLens() {
  const lens = $('.nav-lens');
  const target = $('#sidebar nav .active');
  if (!lens || !target) return;
  const y = target.offsetTop;
  if (y === lensY) return;
  const from = lensY;
  lensY = y;
  lens.style.height = `${target.offsetHeight}px`;
  lens.style.transform = `translateY(${y}px)`;
  if (from === null || reducedMotion.matches) return;
  const stretch = 1 + Math.min(Math.abs(y - from) / 160, 0.45);
  lens.animate(
    [
      { transform: `translateY(${from}px)`, easing: 'cubic-bezier(0.4, 0, 0.7, 1)' },
      { transform: `translateY(${(from + y) / 2}px) scale(0.96, ${stretch})`, offset: 0.32, easing: EASE_OUT },
      { transform: `translateY(${y}px)` },
    ],
    { duration: 460 }
  );
}

function renderToolbar() {
  const bar = $('#toolbar');
  if (S.selected) {
    morph(bar, `<button class="orb" data-key="back" data-act="back" data-glass="thin" data-lit title="Back to library" aria-label="Back to library">${I.back}</button>`);
  } else if (PAGES[S.view] || (!S.settings.libraryFolders.length && !S.games.length)) {
    morph(bar, '');
  } else {
    const p = ((S.cardW - 130) / 130) * 100;
    const sort =
      S.view === 'recent'
        ? ''
        : `<select class="select bare" data-key="sort" data-input="sort" aria-label="Sort by">${Object.entries(SORTS)
            .map(([k, v]) => `<option value="${k}" ${S.sort === k ? 'selected' : ''}>${v.label}</option>`)
            .join('')}</select>`;
    morph(
      bar,
      `<span class="spacer" data-key="spacer"></span>
      <label class="capsule search" data-key="search-box" data-glass="thin" data-lit>${I.search}
        <input data-input="search" id="search" placeholder="Search" aria-label="Search games" autocomplete="off" spellcheck="false" value="${esc(S.search)}"></label>
      <div class="capsule" data-key="tools" data-glass="thin" data-lit>
        ${sort}
        <input type="range" class="slider" data-key="cardw" min="130" max="260" step="2" value="${S.cardW}" style="--p:${p}%" data-input="cardW" title="Cover size" aria-label="Cover size">
        <button class="bare-btn ${S.scanning ? 'spinning' : ''}" data-key="rescan" data-act="rescan" title="Rescan library" aria-label="Rescan library">${I.refresh}</button>
      </div>
      <button class="orb" data-key="add" data-act="add-game" data-glass="thin" data-lit title="Add a game from anywhere" aria-label="Add game">${I.plus}</button>`
    );
  }
}

function spotHtml(g) {
  const bits = [
    playing(g) ? 'Playing now' : g.lastPlayed ? `Last played ${agoText(g.lastPlayed)}` : 'Ready to play',
    g.playtime ? `${fmtTime(g.playtime)} in total` : null,
    g.size != null ? fmtBytes(g.size) : null,
  ].filter(Boolean);
  return `<section class="spot ${g.heroUrl ? '' : 'plain'}" data-key="spot">
    ${g.heroUrl ? `<div class="spot-art" data-key="art-${g.id}" style="background-image:${cssUrl(g.heroUrl)}"></div>` : ''}
    <div class="spot-body" data-key="body-${g.id}">
      <h1>${esc(g.name)}</h1>
      <p>${bits.map(esc).join('<span class="sep"></span>')}</p>
      <div class="actions">${playButton(g)}
        <button class="pill" data-open="${g.id}" data-glass="thin" data-lit>Details</button></div>
    </div></section>`;
}

function playButton(g) {
  if (S.pending.includes(g.id))
    return `<button class="pill waiting" data-key="wait" data-play="${g.id}" data-glass="thin" title="Steam is starting the game. Click to try again."><span class="spinner"></span>Starting in Steam</button>`;
  return playing(g)
    ? `<div class="pill live" data-key="live">${I.clock}<span data-live-clock="${S.running[g.id]}">${fmtClock((Date.now() - S.running[g.id]) / 1000)}</span></div>`
    : `<button class="pill play" data-key="play" data-play="${g.id}" data-lit ${g.missing ? 'disabled' : ''}>${I.play}Play</button>`;
}

/** Narrow the current view by progress and genre. */
function filterHtml() {
  const pool = S.games.filter(viewOf(S.view).filter);
  const genres = [...new Set(pool.flatMap((g) => g.info?.genres || []))].sort();
  if (S.filter.genre && !genres.includes(S.filter.genre)) genres.push(S.filter.genre);
  const select = (key, label, any, options, value) =>
    `<select class="select ${value ? 'set' : ''}" data-key="f-${key}" data-input="f-${key}" aria-label="${label}"><option value="">${any}</option>${options
      .map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`)
      .join('')}</select>`;
  const own = S.view.startsWith('c:') && S.collections.some((c) => `c:${c.id}` === S.view);
  return `<div class="filters" data-key="filters">
    ${S.filter.status || S.filter.genre ? '<button class="chip" data-key="f-clear" data-act="clear-filters">Clear</button>' : ''}
    ${pool.length ? select('status', 'Progress', 'Any progress', [...Object.entries(STATUS), ['none', 'Not marked']], S.filter.status) : ''}
    ${genres.length ? select('genre', 'Genre', 'Any genre', genres.map((x) => [x, x]), S.filter.genre) : ''}
    ${own ? `<button class="chip" data-key="c-ren" data-act="rename-collection">Rename</button><button class="chip" data-key="c-del" data-act="delete-collection">Delete</button>` : ''}</div>`;
}

function renderGrid() {
  document.documentElement.style.setProperty('--card-w', `${S.cardW}px`);
  if (!S.settings.libraryFolders.length && !S.games.length) {
    morph(
      lib,
      `<div class="empty" data-key="empty"><div class="empty-inner">
      <div class="fan" aria-hidden="true"><i></i><i></i><i></i></div>
      <h1>Bring your games together</h1>
      <p>Pick the folder where your games live. Each subfolder becomes a game, with its playtime, size, saves and cover art tracked here.</p>
      <div class="actions">
        <button class="pill play" data-act="add-lib" data-lit>${I.folder}Choose games folder</button>
        <button class="pill" data-act="add-game" data-glass="thin" data-lit>Add a single game</button>
      </div></div></div>`
    );
    return;
  }
  if (PAGES[S.view]) return morph(lib, PAGES[S.view].html());
  const view = viewOf(S.view);
  const list = visibleGames();
  const filtered = S.filter.status || S.filter.genre;
  const spot = S.view === 'all' && !S.search.trim() && !filtered ? spotlightGame() : null;
  const cards = list
    .map((g) => {
      const live = playing(g);
      const sub = live
        ? '<span class="live-text">Playing now</span>'
        : g.missing
          ? 'Folder not found'
          : [g.playtime ? fmtTime(g.playtime) : 'Not played', g.size != null ? fmtBytes(g.size) : null].filter(Boolean).join(' · ');
      const extra = `${g.status === 'done' ? `<span class="done" data-key="done" title="Finished">${I.check}</span>` : ''}${g.favorite ? `<span class="fav" data-key="fav">${I.starFill}</span>` : ''}
        ${!g.missing && !live ? `<button class="card-play" data-key="play" data-play="${g.id}" title="Play" aria-label="Play ${esc(g.name)}" tabindex="-1">${I.play}</button>` : ''}`;
      return `<div class="card ${g.missing ? 'missing' : ''} ${live ? 'is-live' : ''}" data-open="${g.id}" data-key="g-${g.id}" tabindex="0" role="button" aria-label="${esc(g.name)}">
        <div class="poster" data-tilt>${coverHtml(g, extra)}</div>
        <div class="card-title" title="${esc(g.name)}">${esc(g.name)}</div><div class="card-sub">${sub}</div>
      </div>`;
    })
    .join('');
  const empty = S.search.trim()
    ? `Nothing in ${esc(view.label.toLowerCase())} matches “${esc(S.search.trim())}”.`
    : filtered
      ? 'No game fits these filters.'
    : S.scanning
      ? 'Looking through your folders…'
      : { favorites: 'Open a game and tap the star to keep it here.', recent: 'Games you play show up here.', all: 'No games found. Each game needs its own subfolder with an .exe inside.' }[S.view] || (S.view.startsWith('c:') ? 'Right-click a game and choose Collections to put it in here.' : 'Nothing here.');
  morph(
    lib,
    `${spot ? spotHtml(spot) : ''}
    <header class="page-head ${spot ? 'under-spot' : ''}" data-key="head">${spot ? `<h2>${view.label}</h2>` : `<h1>${esc(view.label)}</h1>`}${filterHtml()}</header>
    ${list.length ? `<div class="grid" data-key="grid">${cards}</div>` : `<div class="nothing" data-key="nothing">${empty}</div>`}`
  );
}

function savesHtml(g, d) {
  if (g.savePath) {
    const backups = !d.backups
      ? `<div class="cell quiet" data-key="b-load"><span class="spinner"></span>Loading backups</div>`
      : !d.backups.length
        ? `<div class="cell quiet" data-key="b-none">No backups yet.${S.settings.autoBackupOnExit ? ' One is made after each play session.' : ''}</div>`
        : d.backups
            .map(
              (b) => `<div class="cell" data-key="b-${esc(b.name)}"><div class="grow"><div class="t">${esc(fmtDate(b.created))}</div>
          <div class="s">${fmtBytes(b.size)}${b.label !== 'manual' ? `, ${esc(b.label.replace('-', ' '))}` : ''}</div></div>
          <button class="chip" data-restore="${esc(b.name)}">Restore</button>
          <button class="mini show" data-del-backup="${esc(b.name)}" title="Delete backup" aria-label="Delete backup">${I.trash}</button></div>`
            )
            .join('');
    return `<div class="cells" data-key="save-path">
        <div class="cell"><div class="grow"><div class="t">Save folder</div><div class="s path">${esc(g.savePath)}</div></div>
          <button class="mini show" data-act="open-save" title="Open save folder" aria-label="Open save folder">${I.ext}</button>
          <button class="mini show" data-act="unset-save" title="Forget this folder" aria-label="Forget this folder">${I.x}</button></div>
        <div class="cell tools"><button class="chip tinted" data-act="backup">Back up now</button>
          <button class="chip" data-act="pick-save">Change folder</button>
          <button class="chip" data-act="open-backups">Show backups</button></div>
      </div>
      <h3 data-key="b-head">Backups</h3>
      <div class="cells" data-key="backups">${backups}</div>`;
  }
  const found = d.loadingSaves
    ? `<div class="cell quiet" data-key="s-load"><span class="spinner"></span>Looking in Saved Games, Documents and AppData</div>`
    : d.saves && d.saves.length
      ? d.saves
          .map(
            (s, i) => `<div class="cell" data-key="s-${esc(s.path)}"><div class="grow"><div class="t clip" title="${esc(s.path)}">${esc(s.path.split(/[\\/]/).slice(-2).join('\\'))}</div>
          <div class="s">${esc(s.where)}, ${fmtBytes(s.size)}${s.modified ? `, changed ${agoText(s.modified)}` : ''}</div></div>
          <button class="chip tinted" data-use-save="${i}">Use</button></div>`
          )
          .join('')
      : `<div class="cell quiet" data-key="s-none">No save folder found automatically.</div>`;
  return `<p class="hint" data-key="s-hint">Choose where this game keeps its saves to back them up and restore them.</p>
    <div class="cells" data-key="found">${found}
      <div class="cell tools" data-key="s-tools"><button class="chip" data-act="pick-save">Choose folder</button>
        <button class="chip" data-act="detect-saves">Search again</button></div></div>`;
}

function renderDetail() {
  const g = byId(S.selected);
  if (!g) {
    S.selected = null;
    S.detail = null;
    return render();
  }
  const d = S.detail && S.detail.id === g.id ? S.detail : (S.detail = { id: g.id });
  const exeOptions = [...new Set([g.exe, ...(g.exeCandidates || [])].filter(Boolean))];
  const relExe = (p) => (g.manual ? p.split('\\').pop() : p.toLowerCase().startsWith(g.folder.toLowerCase() + '\\') ? p.slice(g.folder.length + 1) : p);
  // An uploaded clip or GIF replaces the still background.
  const isClip = /\.(mp4|webm)$/i.test(g.heroMotionUrl || '');
  const clip = isClip ? g.heroMotionUrl : null;
  const still = !isClip && g.heroMotionUrl ? g.heroMotionUrl : g.heroUrl;
  const hero = clip || still;
  const direct = !g.steam || g.via === 'exe';
  const manage = (act, icon, label, cls = '') => `<button class="cell link ${cls}" data-act="${act}" data-key="m-${act}">${icon}<span class="grow">${label}</span>${I.chev}</button>`;

  morph(
    det,
    `<article class="detail" data-key="d-${g.id}">
 ${hero ? `<div class="hero" data-key="hero" ${still ? `style="background-image:${cssUrl(still)}"` : ''}>${clip ? `<video class="back-clip" data-key="clip-${esc(clip)}" src="${esc(clip)}" muted loop autoplay playsinline></video>` : ''}</div>` : ''}
    <div class="detail-body ${hero ? '' : 'plain'}" data-key="body">
      <header class="detail-head">
        <div class="detail-cover" id="cover-drop">${coverHtml(g)}
          <button class="cover-edit" data-act="cover">${I.image}Change cover</button></div>
        <div class="detail-info">
          <h1>${esc(g.name)}</h1>
          <div class="actions">
            ${playButton(g)}
            <button class="orb ${g.favorite ? 'on' : ''}" data-key="fav" data-act="fav" data-glass="thin" data-lit aria-pressed="${!!g.favorite}" title="${g.favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-label="Favorite">${g.favorite ? I.starFill : I.star}</button>
            <button class="orb" data-key="folder" data-act="open-folder" data-glass="thin" data-lit title="Open game folder" aria-label="Open game folder">${I.folder}</button>
          </div>
          <dl class="facts">
            <div><dt>Playtime</dt><dd data-live-play>${fmtTime(liveSeconds(g))}</dd></div>
            <div><dt>Last played</dt><dd>${playing(g) ? 'Now' : fmtAgo(g.lastPlayed)}</dd></div>
            ${g.sessions ? `<div><dt>Sessions</dt><dd>${g.sessions}</dd></div>` : ''}
            <div><dt>Size</dt><dd>${fmtBytes(g.size)}</dd></div>
          </dl>
        </div>
      </header>

      <div class="groups">
        <div class="stack s-info">
          ${aboutHtml(g)}
          <section class="group" data-key="saves"><h2>Saves</h2>${savesHtml(g, d)}</section>
        </div>
        <div class="stack s-launch">
          <section class="group" data-key="launch"><h2>Launch</h2>
            <div class="cells">
              ${
                g.steam
                  ? `<div class="cell" data-key="via"><label class="t grow" for="via">Start with</label>
                <select class="select" id="via" data-input="via"><option value="steam" ${direct ? '' : 'selected'}>Steam</option><option value="exe" ${direct ? 'selected' : ''}>The program directly</option></select></div>`
                  : ''
              }
              <div class="cell" data-key="exe" ${direct ? '' : 'hidden'}><label class="t" for="exe">Program</label>
                <select class="select grow" id="exe" data-input="exe">${exeOptions
                  .map((p) => `<option value="${esc(p)}" ${p === g.exe ? 'selected' : ''}>${esc(relExe(p))}</option>`)
                  .join('')}</select>
                <button class="chip" data-act="browse-exe">Browse</button></div>
              <div class="cell"><label class="t" for="args">Arguments</label>
                <input class="line-input grow" id="args" data-input="args" placeholder="-windowed" spellcheck="false" value="${esc(g.args || '')}"></div>
              <div class="cell"><div class="grow"><div class="t">Location</div><div class="s path">${esc(g.manual ? g.exe : g.folder)}</div></div></div>
            </div>
          </section>
        </div>
        <div class="stack s-manage">
        ${organizeHtml(g)}
        <section class="group" data-key="manage"><h2>Manage</h2>
            <div class="cells">
              ${g.info ? manage('store', I.ext, 'Open store page') : ''}
              ${manage('rename', I.pen, 'Rename')}
              ${manage('cover', I.image, 'Change cover')}
              ${manage('hero', I.wide, 'Change background')}
              ${manage('info', I.info, g.info ? 'Refresh game info' : 'Look up game info')}
              ${manage('size', I.disk, 'Measure size again')}
              ${manage('hide', I.eyeOff, g.hidden ? 'Show in library' : 'Hide from library')}
            </div>
            <div class="cells">
              ${manage('remove', I.minus, 'Remove from library')}
              ${g.steam ? manage('uninstall', I.trash, 'Uninstall in Steam', 'danger') : !g.manual ? manage('delete', I.trash, 'Delete from disk', 'danger') : ''}
            </div>
        </section></div>
      </div>
    </div>
  </article>`
  );
}

/** Floating capsule for the game that is running right now. */
function renderDock() {
  const dock = $('#dock');
  const live = S.games.filter(playing);
  // Not needed while the page or the spotlight already shows the running game.
  const spot = !S.selected && S.view === 'all' && !S.search.trim() && lib.scrollTop < 260 ? spotlightGame()?.id : null;
  const g = live.find((x) => x.id !== S.selected && x.id !== spot);
  if (!g) {
    const old = dock.firstElementChild;
    if (old)
      leave(old, [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(24px) scale(0.9)' },
      ]);
    return;
  }
  if (dock.firstElementChild?._leaving) dock.replaceChildren();
  morph(
    dock,
    `<button class="dock" data-key="dock" data-open="${g.id}" data-glass="thick" data-lit>
      ${g.coverUrl || g.iconUrl ? `<img src="${esc(g.coverUrl || g.iconUrl)}" alt="">` : ''}
      <span class="dock-name">${esc(g.name)}</span>
      <span class="dock-time" data-live-clock="${S.running[g.id]}">${fmtClock((Date.now() - S.running[g.id]) / 1000)}</span>
      ${live.length > 1 ? `<span class="dock-more">+${live.length - 1}</span>` : ''}</button>`
  );
}

function render() {
  lib.hidden = !!S.selected;
  det.hidden = !S.selected;
  renderSidebar();
  renderToolbar();
  if (S.selected) renderDetail();
  else renderGrid();
  renderDock();
  const g = byId(S.selected) || spotlightGame();
  Ambient.set(g ? g.heroUrl || g.coverUrl : null);
  Glass.scan();
  Preview.sync();
  updateEdge();
  moveThumb(false);
}

function updateEdge() {
  $('#scroll-edge').classList.toggle('on', (S.selected ? det : lib).scrollTop > 24);
}

/** Scroll indicator: shows while scrolling, can be dragged. */
const thumb = $('#thumb');
const TRACK = { top: 60, bottom: 14 };
let thumbTimer = null;
function moveThumb(show) {
  const p = S.selected ? det : lib;
  const track = innerHeight - TRACK.top - TRACK.bottom;
  const range = p.scrollHeight - p.clientHeight;
  thumb.hidden = range < 2;
  if (thumb.hidden) return;
  const h = Math.max(44, (track * p.clientHeight) / p.scrollHeight);
  thumb.style.height = `${h}px`;
  thumb.style.transform = `translateY(${TRACK.top + (track - h) * (p.scrollTop / range)}px)`;
  if (!show) return;
  thumb.classList.add('on');
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => thumb.classList.remove('on'), 900);
}
thumb.addEventListener('pointerdown', (e) => {
  const p = S.selected ? det : lib;
  const y0 = e.clientY;
  const s0 = p.scrollTop;
  const k = (p.scrollHeight - p.clientHeight) / (innerHeight - TRACK.top - TRACK.bottom - thumb.offsetHeight);
  thumb.setPointerCapture(e.pointerId);
  thumb.classList.add('drag');
  const move = (ev) => (p.scrollTop = s0 + (ev.clientY - y0) * k);
  thumb.addEventListener('pointermove', move);
  thumb.addEventListener(
    'lostpointercapture',
    () => {
      thumb.classList.remove('drag');
      thumb.removeEventListener('pointermove', move);
    },
    { once: true }
  );
});
for (const p of [lib, det]) {
  p.addEventListener(
    'scroll',
    () => {
      updateEdge();
      moveThumb(true);
      if (Object.keys(S.running).length) {
        renderDock();
        Glass.scan();
      }
    },
    { passive: true }
  );
}
window.addEventListener('resize', () => moveThumb(false));

/* ============================================================ detail data */
async function loadDetailData(id, { saves = true, backups = true } = {}) {
  const g = byId(id);
  if (!g) return;
  const d = S.detail && S.detail.id === id ? S.detail : (S.detail = { id });
  if (backups && g.savePath) {
    call('listBackups', id).then((b) => {
      if (S.detail?.id === id) {
        d.backups = b;
        render();
      }
    }, () => {});
  }
  if (saves && !g.savePath) {
    d.loadingSaves = true;
    render();
    try {
      d.saves = await call('detectSaves', id);
    } catch {
      d.saves = [];
    }
    d.loadingSaves = false;
    if (S.detail?.id === id) render();
  }
}

/* ============================================================= navigation
 * Opening a game carries its cover from the grid to the page, and back. */
let libScroll = 0;
const cardCover = (id) => lib.querySelector(`.card[data-open="${CSS.escape(id)}"] .cover`);
const onScreen = (n) => {
  const r = n.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight;
};

function openDetail(id) {
  if (S.selected === id || !byId(id)) return;
  Preview.stop();
  const src = S.selected ? null : cardCover(id);
  if (!S.selected) libScroll = lib.scrollTop;
  if (src && onScreen(src)) src.style.viewTransitionName = 'cover';
  viewTransition('in', () => {
    if (src) src.style.viewTransitionName = '';
    S.selected = id;
    S.detail = { id };
    render();
    det.scrollTop = 0;
    loadDetailData(id);
  });
}

function closeDetail(view) {
  const id = S.selected;
  let dst = null;
  viewTransition('out', () => {
    S.selected = null;
    S.detail = null;
    if (view) {
      S.view = view;
      S.filter = { status: '', genre: '' };
      if (view === 'storage') loadDrives();
    }
    render();
    lib.scrollTop = view ? 0 : libScroll;
    dst = id && cardCover(id);
    if (dst && onScreen(dst)) dst.style.viewTransitionName = 'cover';
  }).then(() => {
    if (dst) dst.style.viewTransitionName = '';
  });
}

function showView(view) {
  if (S.selected) return closeDetail(view);
  if (S.view === view) return lib.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  if (view === 'storage') loadDrives();
  S.filter = { status: '', genre: '' };
  flip(lib, '.card', () => {
    S.view = view;
    render();
    lib.scrollTop = 0;
  });
}

/* =================================================================== menu */
let closeMenu = null;
function openMenu(x, y, items) {
  closeMenu?.();
  const back = document.activeElement;
  const m = document.createElement('div');
  m.className = 'menu';
  m.dataset.glass = 'thick';
  m.setAttribute('role', 'menu');
  m.innerHTML = items
    .map((it, i) => (it ? `<button role="menuitem" class="${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon}<span>${esc(it.label)}</span></button>` : '<hr>'))
    .join('');
  document.body.appendChild(m);
  const left = Math.min(x, innerWidth - m.offsetWidth - 12);
  const top = Math.min(y, innerHeight - m.offsetHeight - 12);
  m.style.left = `${left}px`;
  m.style.top = `${top}px`;
  m.style.transformOrigin = `${x - left}px ${y - top}px`;
  Glass.scan();
  const buttons = [...m.querySelectorAll('button')];
  const onDown = (e) => {
    if (m.contains(e.target)) return;
    // The click that dismisses the menu must not also press what is under it.
    const swallow = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    if (e.button === 0) {
      document.addEventListener('click', swallow, { capture: true, once: true });
      document.addEventListener('pointerup', () => setTimeout(() => document.removeEventListener('click', swallow, true)), { once: true });
    }
    closeMenu?.();
  };
  const onKey = (e) => {
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') buttons[(i + 1) % buttons.length].focus();
    else if (e.key === 'ArrowUp') buttons[(i - 1 + buttons.length) % buttons.length].focus();
    else if (e.key === 'Escape' || e.key === 'Tab') closeMenu?.();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onBlur = () => closeMenu?.();
  closeMenu = () => {
    closeMenu = null;
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', onBlur);
    lib.removeEventListener('scroll', onBlur);
    leave(m, [{ opacity: 1 }, { opacity: 0, transform: 'scale(0.96)' }], 130);
    if (back && back.isConnected) back.focus({ preventScroll: true });
  };
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onBlur);
  lib.addEventListener('scroll', onBlur, { passive: true });
  m.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    e.stopPropagation();
    if (!b) return;
    closeMenu?.();
    Promise.resolve(items[Number(b.dataset.i)].run()).catch(() => {});
  });
  buttons[0]?.focus({ preventScroll: true });
}

document.addEventListener('contextmenu', (e) => {
  const col = e.target.closest?.('[data-view^="c:"]')?.dataset.view.slice(2);
  if (col) {
    e.preventDefault();
    return openMenu(e.clientX, e.clientY, [
      { icon: I.pen, label: 'Rename', run: () => renameCollection(col) },
      { icon: I.trash, label: 'Delete collection', danger: true, run: () => deleteCollection(col) },
    ]);
  }
  const card = e.target.closest?.('.card');
  if (!card) return;
  e.preventDefault();
  const g = byId(card.dataset.open);
  if (!g) return;
  openMenu(
    e.clientX,
    e.clientY,
    [
      !g.missing && !playing(g) && { icon: I.play, label: 'Play', run: () => play(g.id) },
      { icon: I.info, label: 'Open', run: () => openDetail(g.id) },
      null,
      { icon: g.favorite ? I.starFill : I.star, label: g.favorite ? 'Remove from favorites' : 'Add to favorites', run: () => call('updateGame', g.id, { favorite: !g.favorite }) },
      { icon: I.stack, label: 'Collections', run: () => collectionsModal(g.id) },
      { icon: I.check, label: g.status === 'done' ? 'Mark as not finished' : 'Mark as finished', run: () => call('updateGame', g.id, { status: g.status === 'done' ? null : 'done' }) },
      { icon: I.image, label: 'Change cover', run: () => artPicker(g.id, 'cover') },
      { icon: I.wide, label: 'Change background', run: () => artPicker(g.id, 'hero') },
      !g.missing && { icon: I.folder, label: 'Open game folder', run: () => call('openFolder', g.id) },
      null,
      { icon: I.eyeOff, label: g.hidden ? 'Show in library' : 'Hide from library', run: () => call('updateGame', g.id, { hidden: !g.hidden }) },
    ].filter((x) => x !== false)
  );
});

/* ================================================================= modals */
function modal(html, { wide = false, onClose } = {}) {
  const root = $('#modal-root');
  const back = document.activeElement;
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" tabindex="-1" data-glass="thick">${html}</div>`;
  const box = ov.firstElementChild;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    box.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.95)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
    leave(ov, [{ backgroundColor: getComputedStyle(ov).backgroundColor }, { backgroundColor: 'transparent' }], 180);
    if (back && back.isConnected) back.focus({ preventScroll: true });
    onClose && onClose();
  };
  const onKey = (e) => {
    if (root.lastElementChild !== ov) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      // Keep keyboard focus inside the dialog.
      const f = [...box.querySelectorAll('button, input, select, a[href]')].filter((n) => !n.disabled && n.offsetParent);
      if (!f.length) return;
      const edge = e.shiftKey ? f[0] : f[f.length - 1];
      if (document.activeElement === edge || !box.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? f[f.length - 1] : f[0]).focus();
      }
    }
  };
  document.addEventListener('keydown', onKey, true);
  ov.addEventListener('mousedown', (e) => e.target === ov && close());
  ov.addEventListener('click', (e) => e.target.closest('[data-close]') && close());
  root.appendChild(ov);
  Glass.scan();
  box.focus({ preventScroll: true });
  return { el: ov, close };
}

/** Not as `onkeydown = (e) => e.key === 'Enter' && …`: returning false there blocks every other key. */
function onEnter(input, run) {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') run();
  });
}

function promptModal(title, value, okLabel = 'Save') {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(
      `<div class="modal-head"><h3>${esc(title)}</h3><button class="mini show" data-close aria-label="Close">${I.x}</button></div>
       <div class="modal-body"><input class="field" id="prompt-input" value="${esc(value)}"></div>
       <div class="modal-foot"><button class="chip big" data-close>Cancel</button><button class="chip big solid" id="prompt-ok">${esc(okLabel)}</button></div>`,
      { onClose: () => !done && resolve(null) }
    );
    const input = $('#prompt-input', m.el);
    input.focus();
    input.select();
    const ok = () => {
      done = true;
      resolve(input.value);
      m.close();
    };
    $('#prompt-ok', m.el).onclick = ok;
    onEnter(input, ok);
  });
}

function confirmModal(title, body, okLabel = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(
      `<div class="modal-head"><h3>${esc(title)}</h3></div>
       <div class="modal-body" style="color:var(--text-2)">${body}</div>
       <div class="modal-foot"><button class="chip big" data-close>Cancel</button><button class="chip big ${danger ? 'danger' : 'solid'}" id="c-ok">${esc(okLabel)}</button></div>`,
      { onClose: () => !done && resolve(false) }
    );
    $('#c-ok', m.el).onclick = () => {
      done = true;
      resolve(true);
      m.close();
    };
  });
}

/** A moving cover rests on its first frame, so hovering simply sets it in motion. */
async function makeStill(id, url) {
  try {
    await call('saveStill', id, await Preview.still(url));
  } catch {
    toast('The animation is set, but its first frame could not be read.', 'error');
  }
}
async function finishUpload(id, result) {
  if (typeof result === 'string') await makeStill(id, result);
  return !!result;
}

/** What differs between choosing a cover and choosing a background. */
const PICKERS = {
  cover: {
    title: 'Cover for',
    drop: 'Drop an image here, or upload your own. Portrait images around 600×900 look best. GIF, MP4 and WebM files become a moving cover.',
    remove: 'Remove cover',
    done: 'Cover updated',
    more: 'styles',
    has: (g) => g.coverUrl,
    moving: (g) => g.motionUrl,
    api: { search: 'searchCovers', set: 'setCoverOption', upload: 'uploadCover', freeze: 'clearMotion', clear: 'clearCover' },
  },
  hero: {
    title: 'Background for',
    drop: 'Drop an image here, or upload your own. Wide images from 1920 pixels look best. GIF, MP4 and WebM files become a moving background.',
    remove: 'Remove background',
    done: 'Background updated',
    more: 'artwork',
    has: (g) => g.heroUrl || g.heroMotionUrl,
    moving: (g) => g.heroMotionUrl,
    api: { search: 'searchHeroes', set: 'setHeroOption', upload: 'uploadHero', freeze: 'clearHeroMotion', clear: 'clearHero' },
  },
};

function artPicker(id, kind) {
  const g = byId(id);
  const p = PICKERS[kind];
  const m = modal(
    `<div class="modal-head"><h3 class="clip">${p.title} ${esc(g.name)}</h3><button class="mini show" data-close aria-label="Close">${I.x}</button></div>
     <div class="modal-body">
       <div class="row"><div class="field-search">${I.search}<input class="field" id="cv-q" value="${esc(g.name)}"></div>
         <button class="chip big solid" id="cv-go">Search</button></div>
       <div class="dropzone" id="cv-drop">${I.upload.replace('<svg', '<svg width="22" height="22"')}
         <div class="grow">${p.drop}</div>
         <button class="chip" id="cv-up">Upload image</button>
         ${p.moving(g) ? '<button class="chip" id="cv-still">Stop moving</button>' : ''}
         ${p.has(g) ? `<button class="chip" id="cv-clear">${p.remove}</button>` : ''}
       </div>
       <div id="cv-results"></div>
     </div>
     <div class="modal-foot" style="justify-content:space-between">
       <span style="font-size:12px;color:var(--text-3)">Results from the Steam store${
         S.settings.steamGridDbKey ? ' and SteamGridDB' : ` · add a SteamGridDB key in Settings for more ${p.more} and non‑Steam games`
       }.</span>
       <button class="chip big" data-close>Close</button></div>`,
    { wide: true }
  );
  const results = $('#cv-results', m.el);
  let options = [];
  const search = async () => {
    const q = $('#cv-q', m.el).value.trim();
    if (!q) return;
    results.innerHTML = `<div class="cell quiet"><span class="spinner"></span>Searching…</div>`;
    let r;
    try {
      r = await call(p.api.search, q);
    } catch {
      results.innerHTML = '';
      return;
    }
    options = r.results;
    results.innerHTML =
      (r.errors.length ? `<div class="hint" style="margin-top:12px">${esc(r.errors.join(' · '))}</div>` : '') +
      (options.length
        ? `<div class="picker-grid picks-${kind}">${options
            .map(
              (o, i) => `<button class="pick" data-pick="${i}"><div class="cover">${
                /\.webm(\?|$)/.test(o.thumb)
                  ? `<video src="${esc(o.thumb)}" muted loop autoplay playsinline></video>`
                  : `<img src="${esc(o.thumb)}" ${o.fallbackThumb ? `data-fallback="${esc(o.fallbackThumb)}"` : ''} alt="" loading="lazy">`
              }</div>
              <div class="pick-t" title="${esc(o.title)}">${esc(o.title)}</div><div class="pick-s">${o.source === 'steam' ? 'Steam' : 'SteamGridDB'}${o.motion ? ', moving' : ''}${o.screenshot ? ', screenshot' : ''}</div></button>`
            )
            .join('')}</div>`
        : `<div class="hint" style="margin-top:16px">No results. Try a shorter or different name, or upload an image.</div>`);
    results.querySelectorAll('img[data-fallback]').forEach((img) => {
      img.addEventListener('error', () => {
        // No portrait art on Steam for this one – show the store capsule instead.
        if (img.dataset.fallback) {
          img.src = img.dataset.fallback;
          img.style.objectFit = 'contain';
          img.dataset.fallback = '';
        }
      });
    });
  };
  results.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    b.classList.add('busy');
    try {
      const url = await call(p.api.set, id, options[Number(b.dataset.pick)]);
      if (typeof url === 'string') await makeStill(id, url);
      toast(p.done);
      m.close();
    } catch {
      b.classList.remove('busy');
    }
  });
  $('#cv-go', m.el).onclick = search;
  onEnter($('#cv-q', m.el), search);
  $('#cv-up', m.el).onclick = async () => {
    if (await call(p.api.upload, id).then((r) => finishUpload(id, r))) m.close();
  };
  const freeze = $('#cv-still', m.el);
  if (freeze)
    freeze.onclick = async () => {
      await call(p.api.freeze, id);
      m.close();
    };
  const clear = $('#cv-clear', m.el);
  if (clear)
    clear.onclick = async () => {
      await call(p.api.clear, id);
      m.close();
    };
  const dz = $('#cv-drop', m.el);
  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('over');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', async (e) => {
    e.preventDefault();
    dz.classList.remove('over');
    const f = e.dataTransfer.files[0];
    if (f && (await call(p.api.upload, id, window.slop.pathForFile(f)).then((r) => finishUpload(id, r)))) m.close();
  });
  search();
}

function settingsModal() {
  const s = S.settings;
  const m = modal(
    `<div class="modal-head"><h3>Settings</h3><button class="mini show" data-close aria-label="Close">${I.x}</button></div>
     <div class="modal-body">
       <div class="setting"><div class="grow"><div class="t">Liquid glass</div>
         <div class="s">Clear, light-bending panels and buttons. Turn off for solid surfaces.</div></div>
         <input type="checkbox" class="switch" id="st-glass" aria-label="Liquid glass" ${Glass.isEnabled() ? 'checked' : ''}></div>
       <div class="setting"><div class="grow"><div class="t">Moving covers</div>
         <div class="s">Rest the pointer on a game to see a short silent clip, streamed from its Steam store page. Animations you upload yourself always play.</div></div>
         <input type="checkbox" class="switch" id="st-previews" aria-label="Moving covers" ${s.previews ? 'checked' : ''}></div>
       <div class="setting"><div class="grow"><div class="t">Quick launch shortcut</div>
         <div class="s">Opens a small search from anywhere, even while the launcher is hidden.</div></div>
         <button class="chip" id="st-hotkey"></button></div>
       <div class="setting"><div class="grow"><div class="t">Keep running next to the clock</div>
         <div class="s">Closing the window hides it. Quit from the tray icon. Needed for quick launch and for counting play time.</div></div>
         <input type="checkbox" class="switch" id="st-tray" aria-label="Keep running next to the clock" ${s.closeToTray ? 'checked' : ''}></div>
       ${
         S.packaged
           ? `<div class="setting"><div class="grow"><div class="t">Start with Windows</div>
         <div class="s">Starts hidden, next to the clock.</div></div>
         <input type="checkbox" class="switch" id="st-login" aria-label="Start with Windows" ${s.autostart ? 'checked' : ''}></div>`
           : ''
       }
       ${
         S.steamFound
           ? `<div class="setting"><div class="grow"><div class="t">Steam games</div>
         <div class="s">Show every game installed in Steam, with no folder to pick.</div></div>
         <input type="checkbox" class="switch" id="st-steamgames" aria-label="Steam games" ${s.steamGames ? 'checked' : ''}></div>`
           : ''
       }
       ${
         S.steamAccounts.length > 1
           ? `<div class="setting"><div class="grow"><div class="t">Steam play time</div>
         <div class="s">Several accounts have used Steam on this PC. Choose whose play time counts.</div></div>
         <select class="select" id="st-steam" aria-label="Steam account"><option value="auto">Signed-in account</option>${S.steamAccounts
           .map((a) => `<option value="${a.id}" ${s.steamAccount === a.id ? 'selected' : ''}>${esc(a.name)}</option>`)
           .join('')}<option value="all" ${s.steamAccount === 'all' ? 'selected' : ''}>All accounts together</option></select></div>`
           : ''
       }
       <div class="setting"><div class="grow"><div class="t">Look up games online</div>
         <div class="s">Get missing covers, descriptions, genres and screenshots from the Steam store. No account needed. Only the game's name or Steam number is sent.</div></div>
         <input type="checkbox" class="switch" id="st-fetch" ${s.autoFetchCovers ? 'checked' : ''}></div>
       <div class="setting"><div class="grow"><div class="t">SteamGridDB API key (optional)</div>
         <div class="s">Adds thousands of community covers and backgrounds, including games that aren't on Steam. Get a free key at <a class="link" id="st-sgdb">steamgriddb.com → Preferences → API</a>.</div>
         <div class="row" style="margin-top:10px"><input class="field" id="st-key" type="password" placeholder="Paste key" value="${esc(s.steamGridDbKey)}"></div></div></div>
       <div class="setting"><div class="grow"><div class="t">Back up saves after playing</div>
         <div class="s">After each session longer than 30 seconds, copy the game's save folder (when one is set). Keeps the newest automatic backups; manual backups are never removed.</div>
         <div class="row" style="margin-top:10px;max-width:240px"><span style="font-size:12.5px;color:var(--text-2)">Keep</span>
           <input class="field" id="st-max" type="number" min="1" max="100" value="${s.maxAutoBackups}" style="width:80px;flex:none"><span style="font-size:12.5px;color:var(--text-2)">per game</span></div></div>
         <input type="checkbox" class="switch" id="st-auto" ${s.autoBackupOnExit ? 'checked' : ''}></div>
       ${
         s.excluded.length
           ? `<div class="setting"><div class="grow"><div class="t">Removed from library</div>
         <div class="s">These folders are skipped when scanning.</div><div class="cells" style="margin-top:12px">${s.excluded
           .map(
             (f) => `<div class="cell"><div class="grow"><div class="t path">${esc(f)}</div></div>
               <button class="chip" data-unexclude="${esc(f)}">Restore</button></div>`
           )
           .join('')}</div></div></div>`
           : ''
       }
       <div class="setting"><div class="grow"><div class="t">Data folder</div>
         <div class="s">Library, playtime, covers and save backups are stored here.</div></div>
         <button class="chip" id="st-data">${I.ext}Open</button></div>
       <div class="setting"><div class="grow"><div class="t">Retry missing covers</div>
         <div class="s">Look up artwork again for every game that has none.</div></div>
         <button class="chip" id="st-refetch">${I.refresh}Retry</button></div>
     </div>
     <div class="modal-foot"><button class="chip big solid" id="st-save">Done</button></div>`
  );
  const hk = $('#st-hotkey', m.el);
  const keysText = (k) => (k ? k.replace('Control', 'Ctrl').split('+').join(' + ') : 'Off');
  hk.textContent = keysText(s.hotkey);
  hk.onclick = () => {
    if (hk.dataset.rec) return;
    hk.dataset.rec = '1';
    hk.textContent = 'Press keys, Esc for off';
    const done = async (value) => {
      document.removeEventListener('keydown', onKey, true);
      delete hk.dataset.rec;
      try {
        if (value !== undefined) await call('setSettings', { hotkey: value });
        hk.textContent = keysText(value === undefined ? S.settings.hotkey : value);
      } catch {
        hk.textContent = keysText(S.settings.hotkey);
      }
    };
    const onKey = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return done('');
      const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
      const key = /^Key[A-Z]$/.test(e.code) ? e.code[3] : /^Digit\d$/.test(e.code) ? e.code[5] : /^F\d+$/.test(e.code) || e.code === 'Space' ? e.code : null;
      if (key && (mods.some((x) => x !== 'Shift') || /^F\d+$/.test(key))) done([...mods, key].join('+'));
    };
    window.addEventListener('blur', () => hk.dataset.rec && done(), { once: true });
    document.addEventListener('keydown', onKey, true);
  };
  $('#st-sgdb', m.el).onclick = () => call('openExternal', 'https://www.steamgriddb.com/profile/preferences/api');
  $('#st-glass', m.el).onchange = (e) => Glass.setEnabled(e.target.checked);
  $('#st-data', m.el).onclick = () => call('openDataFolder');
  $('#st-refetch', m.el).onclick = () => {
    call('refetchMissingCovers');
    toast('Looking up missing covers');
  };
  m.el.querySelectorAll('[data-unexclude]').forEach((b) => {
    b.onclick = async () => {
      b.closest('.cell').remove();
      await call('restoreExcluded', b.dataset.unexclude);
    };
  });
  $('#st-save', m.el).onclick = async () => {
    await call('setSettings', {
      previews: $('#st-previews', m.el).checked,
      closeToTray: $('#st-tray', m.el).checked,
      ...($('#st-login', m.el) && { autostart: $('#st-login', m.el).checked }),
      ...($('#st-steamgames', m.el) && { steamGames: $('#st-steamgames', m.el).checked }),
      ...($('#st-steam', m.el) && { steamAccount: $('#st-steam', m.el).value }),
      autoFetchCovers: $('#st-fetch', m.el).checked,
      autoBackupOnExit: $('#st-auto', m.el).checked,
      steamGridDbKey: $('#st-key', m.el).value,
      maxAutoBackups: $('#st-max', m.el).value,
    });
    m.close();
  };
}

/* ============================================================ cover drop */
const dropZone = (e) => (e.target instanceof Element ? e.target.closest('#cover-drop') : null);
document.addEventListener('dragover', (e) => {
  const z = $('#cover-drop');
  if (z) z.classList.toggle('drop', dropZone(e) === z);
});
document.addEventListener('drop', async (e) => {
  const z = dropZone(e);
  $('#cover-drop')?.classList.remove('drop');
  const f = z && e.dataTransfer.files[0];
  if (!f || !S.selected) return;
  try {
    const id = S.selected;
    await finishUpload(id, await call('uploadCover', id, window.slop.pathForFile(f)));
    toast('Cover updated');
  } catch {
    /* toast shown */
  }
});
// Dropping a file anywhere else must never navigate the window.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

/* ================================================================ actions */
async function play(id) {
  const g = byId(id);
  try {
    const via = await call('launch', id);
    toast(via === 'steam' ? `Starting ${g.name} in Steam` : `Launching ${g.name}`);
  } catch {
    /* toast shown */
  }
}

const ACTIONS = {
  'add-lib': () => call('addLibraryFolder'),
  'add-game': async () => {
    const id = await call('addGameManually');
    if (id) setTimeout(() => byId(id) && openDetail(id), 150);
  },
  rescan: () => call('rescan'),
  settings: () => settingsModal(),
  back: () => closeDetail(),
  review: () => openReview(),
  'all-stale': () => {
    S.allStale = !S.allStale;
    render();
  },
  'clear-filters': () => {
    S.filter = { status: '', genre: '' };
    flip(lib, '.card', render);
  },
  collections: () => collectionsModal(S.selected),
  'new-collection': async () => {
    const name = await promptModal('New collection', '', 'Create');
    if (name && name.trim()) {
      const id = await call('createCollection', name);
      Object.assign(S, await call('getState'));
      showView(`c:${id}`);
    }
  },
  'rename-collection': () => renameCollection(S.view.slice(2)),
  'delete-collection': () => deleteCollection(S.view.slice(2)),
  store: () => call('openStorePage', S.selected),
  info: () => {
    call('refreshInfo', S.selected);
    toast('Looking up game info');
  },
  uninstall: () => call('uninstallSteam', S.selected),
  fav: () => call('updateGame', S.selected, { favorite: !byId(S.selected).favorite }),
  hide: () => call('updateGame', S.selected, { hidden: !byId(S.selected).hidden }),
  'open-folder': () => call('openFolder', S.selected),
  cover: () => artPicker(S.selected, 'cover'),
  hero: () => artPicker(S.selected, 'hero'),
  size: () => {
    call('refreshSize', S.selected);
    toast('Measuring folder size');
  },
  'browse-exe': () => call('setExe', S.selected, null),
  rename: async () => {
    const g = byId(S.selected);
    const name = await promptModal('Rename game', g.name);
    if (name && name.trim()) call('updateGame', g.id, { name: name.trim() });
  },
  remove: async () => {
    const g = byId(S.selected);
    const ok = await confirmModal(
      'Remove from library',
      `<p style="margin:0">“${esc(g.name)}” will no longer be shown. No files are deleted, and its playtime is remembered if you add it back${
        g.manual ? '' : ' (Settings → Removed from library)'
      }.</p>`,
      'Remove'
    );
    if (!ok) return;
    await call('removeFromLibrary', g.id);
    ACTIONS.back();
  },
  delete: async () => {
    const id = S.selected;
    if (await call('deleteGame', id)) {
      toast('Moved to the Recycle Bin');
      ACTIONS.back();
    }
  },
  'pick-save': async () => {
    if (await call('setSavePath', S.selected)) loadDetailData(S.selected, { saves: false });
  },
  'unset-save': async () => {
    await call('setSavePath', S.selected, null);
    loadDetailData(S.selected);
  },
  'open-save': () => call('openPath', byId(S.selected).savePath),
  'detect-saves': () => loadDetailData(S.selected, { backups: false }),
  'open-backups': () => call('openBackups', S.selected),
  backup: async () => {
    await call('backupSaves', S.selected);
    toast('Saves backed up');
    loadDetailData(S.selected, { saves: false });
  },
};

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, [data-open], [data-view]');
  if (!t || t.closest('.overlay')) return;
  const d = t.dataset;
  try {
    if (d.play) {
      e.stopPropagation();
      return play(d.play);
    }
    if (d.act && ACTIONS[d.act]) return await ACTIONS[d.act]();
    if (d.view) return showView(d.view);
    if (d.range) {
      S.range = d.range;
      return render();
    }
    if (d.status) {
      const g = byId(S.selected);
      return await call('updateGame', g.id, { status: g.status === d.status ? null : d.status });
    }
    if (d.shot !== undefined) return openShots(byId(S.selected), Number(d.shot));
    if (d.uninstall) return await call('uninstallSteam', d.uninstall);
    if (d.delete) {
      if (await call('deleteGame', d.delete)) {
        toast('Moved to the Recycle Bin');
        loadDrives();
      }
      return;
    }
    if (d.openLib) return call('openPath', d.openLib);
    if (d.removeLib) {
      const ok = await confirmModal(
        'Remove library folder',
        `<p style="margin:0">Stop tracking games in <span class="path">${esc(d.removeLib)}</span>? Nothing on disk is deleted, and playtime is remembered if you add it again.</p>`,
        'Remove'
      );
      if (ok) call('removeLibraryFolder', d.removeLib);
      return;
    }
    if (d.useSave !== undefined) {
      const s = S.detail.saves[Number(d.useSave)];
      await call('setSavePath', S.selected, s.path);
      return loadDetailData(S.selected, { saves: false });
    }
    if (d.restore) {
      if (await call('restoreBackup', S.selected, d.restore)) {
        toast('Saves restored');
        loadDetailData(S.selected, { saves: false });
      }
      return;
    }
    if (d.delBackup) {
      const ok = await confirmModal('Delete backup', '<p style="margin:0">This backup will be permanently deleted.</p>', 'Delete', true);
      if (ok) {
        await call('deleteBackup', S.selected, d.delBackup);
        loadDetailData(S.selected, { saves: false });
      }
      return;
    }
    if (d.open) return openDetail(d.open);
  } catch {
    /* errors are toasted in call() */
  }
});

document.addEventListener('keydown', (e) => {
  const card = e.target.closest && e.target.closest('[data-open]');
  if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openDetail(card.dataset.open);
  }
  if (e.key === 'Escape' && S.selected && !$('.overlay, .menu')) ACTIONS.back();
  if (e.ctrlKey && e.key.toLowerCase() === 'f' && !S.selected) {
    e.preventDefault();
    $('#search')?.focus();
  }
});

document.addEventListener('input', (e) => {
  const k = e.target.dataset.input;
  if (k === 'search') {
    S.search = e.target.value;
    flip(lib, '.card', render);
  } else if (k === 'cardW') {
    S.cardW = Number(e.target.value);
    localStorage.setItem('cardW', S.cardW);
    e.target.style.setProperty('--p', `${((S.cardW - 130) / 130) * 100}%`);
    document.documentElement.style.setProperty('--card-w', `${S.cardW}px`);
  }
});

document.addEventListener('change', (e) => {
  const k = e.target.dataset.input;
  if (k === 'sort') {
    S.sort = e.target.value;
    localStorage.setItem('sort', S.sort);
    flip(lib, '.card', render);
  } else if (k === 'f-status' || k === 'f-genre') {
    S.filter[k.slice(2)] = e.target.value;
    flip(lib, '.card', render);
  } else if (k === 'via') call('updateGame', S.selected, { via: e.target.value }).catch(() => {});
  else if (k === 'exe') call('setExe', S.selected, e.target.value).catch(() => {});
  else if (k === 'args') call('updateGame', S.selected, { args: e.target.value }).catch(() => {});
});

/* ================================================================ wiring */
function applyState(s) {
  const prevSave = S.selected && byId(S.selected)?.savePath;
  Object.assign(S, s);
  render();
  // Save folder changed elsewhere (e.g. auto-backup finished) – refresh lists.
  const g = S.selected && byId(S.selected);
  if (g && g.savePath !== prevSave) loadDetailData(g.id, { saves: !g.savePath });
}

window.slop.onState(applyState);
window.slop.onOpen((id) => {
  $('#modal-root').replaceChildren();
  openDetail(id);
});
window.slop.onToast((t) => {
  toast(t.message, t.kind);
  if (S.selected && /Backed up/.test(t.message)) loadDetailData(S.selected, { saves: false });
});

// Live counters while something is running.
setInterval(() => {
  if (!Object.keys(S.running).length) return;
  for (const c of document.querySelectorAll('[data-live-clock]')) c.textContent = fmtClock((Date.now() - Number(c.dataset.liveClock)) / 1000);
  const g = S.selected && byId(S.selected);
  const p = $('[data-live-play]');
  if (g && p && S.running[g.id]) p.textContent = fmtTime(liveSeconds(g));
  const total = $('[data-live-total]');
  if (total) total.textContent = fmtTime(S.games.filter((x) => !x.missing).reduce((n, x) => n + liveSeconds(x), 0));
}, 1000);

call('getState').then(applyState);
