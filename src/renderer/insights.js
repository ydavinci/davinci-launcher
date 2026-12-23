'use strict';
/** Stats, storage and the year in review. Pure functions of the state in app.js. */

const DAY = 86400e3;
const RANGES = { week: 'Week', month: 'Month', year: 'Year' };
const dayStart = (t) => new Date(t).setHours(0, 0, 0, 0);
const addDays = (t, n) => {
  const d = new Date(t);
  d.setDate(d.getDate() + n); // by calendar, so clock changes do not shift days
  return d.getTime();
};
const fmtHours = (sec) => (sec >= 36000 ? `${Math.round(sec / 3600).toLocaleString()}h` : fmtTime(sec));
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Every known session, including the one being played right now. */
function sessions() {
  const live = Object.entries(S.running).map(([g, s]) => ({ g, n: byId(g)?.name, s, e: Date.now() }));
  return [...S.history, ...live];
}

/** Seconds played between two moments, per game id. Sessions are cut at the edges. */
function playedBetween(list, a, b) {
  const out = new Map();
  for (const x of list) {
    const sec = (Math.min(x.e, b) - Math.max(x.s, a)) / 1000;
    if (sec > 0) out.set(x.g, (out.get(x.g) || 0) + sec);
  }
  return out;
}
const sum = (m) => [...m.values()].reduce((n, v) => n + v, 0);
const nameOf = (id) => byId(id)?.name || S.history.findLast((x) => x.g === id)?.n || 'Removed game';

function buckets(range) {
  const now = new Date();
  if (range === 'year') {
    return Array.from({ length: 12 }, (_, m) => {
      const d = new Date(now.getFullYear(), m, 1);
      return {
        a: d.getTime(),
        b: new Date(now.getFullYear(), m + 1, 1).getTime(),
        label: d.toLocaleDateString('en', { month: 'short' }),
        long: d.toLocaleDateString('en', { month: 'long', year: 'numeric' }),
      };
    });
  }
  const n = range === 'week' ? 7 : 30;
  const today = dayStart(now);
  return Array.from({ length: n }, (_, i) => {
    const a = addDays(today, i - n + 1);
    const d = new Date(a);
    return {
      a,
      b: addDays(a, 1),
      label: range === 'week' ? d.toLocaleDateString('en', { weekday: 'short' }) : (n - 1 - i) % 7 === 0 ? d.toLocaleDateString('en', { day: 'numeric', month: 'short' }) : '',
      long: d.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' }),
    };
  });
}

function niceMax(sec) {
  const min = sec / 60;
  const steps = [10, 20, 30, 60, 120, 180, 240, 360, 480, 600, 720, 960, 1200, 1440];
  const hit = steps.find((s) => s >= min);
  return (hit || Math.ceil(min / 1200) * 1200) * 60;
}
const fmtAxis = (sec) => (sec === 0 ? '0' : sec < 3600 || sec % 3600 ? (sec < 3600 ? `${sec / 60}m` : `${sec / 3600}h`) : `${sec / 3600}h`);

function chartHtml(range, list) {
  const cols = buckets(range).map((b) => ({ ...b, by: playedBetween(list, b.a, b.b) }));
  const values = cols.map((c) => sum(c.by));
  const max = niceMax(Math.max(...values));
  const bars = cols
    .map((c, i) => {
      const v = values[i];
      const top = [...c.by].sort((x, y) => y[1] - x[1]).slice(0, 3);
      const side = i < cols.length * 0.15 ? 'at-start' : i > cols.length * 0.85 ? 'at-end' : '';
      return `<div class="col ${side}" data-key="c-${c.a}" tabindex="${v ? 0 : -1}" role="img" aria-label="${esc(c.long)}: ${v ? fmtTime(v) : 'nothing played'}">
        <i class="bar" style="height:${((v / max) * 100).toFixed(2)}%"></i>
        ${v ? `<div class="tip"><b>${fmtTime(v)}</b><span>${esc(c.long)}</span>${top.map(([id, s]) => `<span class="tip-row"><span>${esc(nameOf(id))}</span><span>${fmtTime(s)}</span></span>`).join('')}</div>` : ''}
        <span class="x-label">${c.label}</span></div>`;
    })
    .join('');
  return `<div class="chart" data-key="chart-${range}">
    <div class="grid-lines" aria-hidden="true">${[max, max / 2, 0].map((t) => `<div><span>${fmtAxis(t)}</span></div>`).join('')}</div>
    <div class="cols n-${cols.length}">${bars}</div></div>`;
}

const thumbHtml = (g) =>
  g?.coverUrl
    ? `<img class="thumbnail" src="${esc(g.coverUrl)}" alt="" loading="lazy" draggable="false">`
    : `<span class="thumbnail blank" style="--h:${hue(g ? g.name : 'x')}">${g?.iconUrl ? `<img src="${esc(g.iconUrl)}" alt="">` : ''}</span>`;

/** Ranked list with one bar per game. rows: { id, name, value, label, sub, action } */
function rankHtml(rows, key) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return `<div class="cells rank" data-key="${key}">${rows
    .map((r) => {
      const g = byId(r.id);
      return `<div class="cell rank-row" data-key="r-${r.id}">
        <button class="rank-open" ${g ? `data-open="${r.id}"` : 'disabled'}>${thumbHtml(g)}
          <span class="grow"><span class="rank-top"><span class="t clip">${esc(r.name)}</span><span class="rank-v">${r.label}</span></span>
            <span class="meter"><i style="width:${Math.max(1.2, (r.value / max) * 100).toFixed(2)}%"></i></span>
            ${r.sub ? `<span class="s">${r.sub}</span>` : ''}</span></button>${r.action || ''}</div>`;
    })
    .join('')}</div>`;
}

const segHtml = (options, value, attr, label) =>
  `<div class="seg" role="group" aria-label="${label}">${Object.entries(options)
    .map(([k, v]) => `<button ${attr}="${k}" aria-pressed="${k === value}" class="${k === value ? 'on' : ''}">${v}</button>`)
    .join('')}</div>`;

/* ================================================================== stats */
function statsHtml() {
  const list = sessions();
  const range = S.range;
  const span = buckets(range);
  const inRange = playedBetween(list, span[0].a, span.at(-1).b);
  const total = sum(inRange);
  const active = S.games.filter((g) => !g.missing);
  const allTime = active.map((g) => ({ g, sec: liveSeconds(g) })).filter((x) => x.sec >= 60).sort((a, b) => b.sec - a.sec);
  const everything = allTime.reduce((n, x) => n + x.sec, 0);
  const days = new Set(list.filter((x) => x.e > span[0].a).map((x) => dayStart(Math.max(x.s, span[0].a)))).size;
  const unplayed = active.filter((g) => !g.lastPlayed && !g.hidden).length;
  const since = S.history.length ? Math.min(...S.history.map((x) => x.s)) : null;
  const year = new Date().getFullYear();
  const review = reviewSlides(year);
  const wall = playedIn(year).filter((g) => g.coverUrl).slice(0, 5);

  return `<header class="page-head" data-key="head"><h1>Stats</h1></header>
  <div class="insights" data-key="stats">
    <dl class="facts big" data-key="facts">
      <div><dt>All time</dt><dd>${fmtHours(everything)}</dd></div>
      <div><dt>Games played</dt><dd>${allTime.length}</dd></div>
      <div><dt>Not played yet</dt><dd>${unplayed}</dd></div>
    </dl>
    ${
      review.length > 1
        ? `<button class="review-card" data-key="review" data-act="review" data-lit>
        <span class="grow"><span class="review-t">Your ${year}</span><span class="s">${plural(playedIn(year).length, 'game')} played this year. Look back at them.</span></span>
        <span class="review-wall" aria-hidden="true">${wall.map((g) => `<img src="${esc(g.coverUrl)}" alt="">`).join('')}</span></button>`
        : ''
    }
    <section class="group" data-key="time">
      <div class="group-head"><h2>Play time</h2>${segHtml(RANGES, range, 'data-range', 'Period')}</div>
      <div class="panel">
        ${
          total
            ? `<p class="panel-line"><b>${fmtTime(total)}</b> on ${plural(days, 'day')}, across ${plural(inRange.size, 'game')}</p>${chartHtml(range, list)}`
            : `<div class="panel-none">${since ? 'Nothing played in this period.' : 'Your day by day history starts now. Play something and it shows up here.'}</div>`
        }
      </div>
      ${
        total
          ? rankHtml(
              [...inRange].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, sec]) => ({ id, name: nameOf(id), value: sec, label: fmtTime(sec) })),
              `rank-${range}`
            )
          : ''
      }
    </section>
    ${
      allTime.length
        ? `<section class="group" data-key="all"><div class="group-head"><h2>Most played of all time</h2></div>
        ${rankHtml(allTime.slice(0, 10).map(({ g, sec }) => ({ id: g.id, name: g.name, value: sec, label: fmtHours(sec), sub: g.lastPlayed ? `Last played ${agoText(g.lastPlayed)}` : '' })), 'rank-all')}</section>`
        : ''
    }
    <p class="hint foot-note" data-key="note">Totals include the play time Steam has counted. Steam does not say on which days that was, so the chart only covers ${since ? `sessions since ${new Date(since).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'sessions from today on'}.</p>
  </div>`;
}

/* ================================================================ storage */
const STALE_DAYS = 180;
let drives = null;
async function loadDrives() {
  drives = await call('drives').catch(() => []);
  if (S.view === 'storage' && !S.selected) render();
}

function uninstallButton(g) {
  if (g.steam) return `<button class="chip" data-uninstall="${g.id}">Uninstall</button>`;
  if (!g.manual) return `<button class="chip" data-delete="${g.id}">Delete</button>`;
  return '';
}

function storageHtml() {
  const here = S.games.filter((g) => !g.missing && g.size != null);
  const total = here.reduce((n, g) => n + g.size, 0);
  const rootOf = (g) => g.folder.slice(0, 3).toUpperCase();
  const stale = here
    .filter((g) => g.size > 2 * 1024 ** 3 && !playing(g) && Date.now() - Math.max(g.lastByAnyone || 0, g.installedAt || g.addedAt || 0) > STALE_DAYS * DAY)
    .sort((a, b) => b.size - a.size);
  const staleSize = stale.reduce((n, g) => n + g.size, 0);
  const when = (g) => {
    if (g.lastByAnyone) return `Last played ${agoText(g.lastByAnyone)}${g.lastByAnyone > (g.lastPlayed || 0) ? ' on another Steam account' : ''}`;
    return `Not played${g.installedAt ? `, installed ${agoText(g.installedAt)}` : ''}`;
  };
  const key = (cls, label, v) => `<span class="key"><i class="${cls}"></i>${label} <b>${fmtBytes(v)}</b></span>`;

  const driveHtml = !drives
    ? '<div class="panel"><div class="panel-none"><span class="spinner"></span></div></div>'
    : drives
        .map((d) => {
          const games = here.filter((g) => rootOf(g) === d.root).reduce((n, g) => n + g.size, 0);
          const other = Math.max(0, d.total - d.free - games);
          const pct = (v) => `${((v / d.total) * 100).toFixed(2)}%`;
          const low = d.free / d.total < 0.1;
          return `<div class="panel drive" data-key="d-${esc(d.root)}">
          <div class="drive-top"><h3>Drive ${esc(d.root.slice(0, 2))}</h3><span class="${low ? 'low' : ''}">${low ? I.alert : ''}<b>${fmtBytes(d.free)}</b> free of ${fmtBytes(d.total)}</span></div>
          <div class="split" role="img" aria-label="Games ${fmtBytes(games)}, other files ${fmtBytes(other)}, free ${fmtBytes(d.free)}">
            <i class="k-games" style="width:${pct(games)}"></i><i class="k-other" style="width:${pct(other)}"></i></div>
          <div class="keys">${key('k-games', 'Games', games)}${key('k-other', 'Other files', other)}${key('k-free', 'Free', d.free)}</div></div>`;
        })
        .join('');

  return `<header class="page-head" data-key="head"><h1>Storage</h1></header>
  <div class="insights" data-key="storage">
    <section class="drives" data-key="drives">${driveHtml}</section>
    ${
      stale.length
        ? `<section class="group" data-key="stale"><div class="group-head"><h2>Large and not played lately</h2></div>
        <p class="hint">Installed for six months or more and not played in that time. Together they take ${fmtBytes(staleSize)}.</p>
        ${rankHtml(stale.slice(0, S.allStale ? 200 : 5).map((g) => ({ id: g.id, name: g.name, value: g.size, label: fmtBytes(g.size), sub: when(g), action: uninstallButton(g) })), 'rank-stale')}
        ${stale.length > 5 ? `<button class="chip more" data-act="all-stale">${S.allStale ? 'Show less' : `Show all ${stale.length}`}</button>` : ''}</section>`
        : ''
    }
    ${
      here.length
        ? `<section class="group" data-key="sizes"><div class="group-head"><h2>All games by size</h2><span class="aside">${fmtBytes(total)}</span></div>
        ${rankHtml([...here].sort((a, b) => b.size - a.size).map((g) => ({ id: g.id, name: g.name, value: g.size, label: fmtBytes(g.size), sub: when(g) })), 'rank-size')}</section>`
        : ''
    }
  </div>`;
}

/* ========================================================= year in review */
function playedIn(year) {
  const a = new Date(year, 0, 1).getTime();
  const b = new Date(year + 1, 0, 1).getTime();
  const logged = playedBetween(sessions(), a, b);
  return S.games
    .filter((g) => !g.hidden && ((g.lastPlayed >= a && g.lastPlayed < b) || logged.has(g.id)))
    .sort((x, y) => (logged.get(y.id) || 0) - (logged.get(x.id) || 0) || (y.lastPlayed || 0) - (x.lastPlayed || 0));
}

function reviewSlides(year) {
  const games = playedIn(year);
  if (!games.length) return [];
  const a = new Date(year, 0, 1).getTime();
  const b = new Date(year + 1, 0, 1).getTime();
  const list = sessions().filter((x) => x.e > a && x.s < b);
  const by = playedBetween(list, a, b);
  const total = sum(by);
  const slides = [{ kind: 'wall', games, title: `Your ${year}`, text: `You played ${plural(games.length, 'game')} from your library.` }];

  if (total > 3600) {
    const [topId, topSec] = [...by].sort((x, y) => y[1] - x[1])[0];
    slides.push({ kind: 'art', game: byId(topId), title: nameOf(topId), text: `Your game of the year, with ${fmtTime(topSec)}.` });
    const months = buckets('year').map((m) => ({ m, sec: sum(playedBetween(list, m.a, m.b)) }));
    const best = months.reduce((x, y) => (y.sec > x.sec ? y : x));
    const longest = list.reduce((x, y) => (y.e - y.s > x.e - x.s ? y : x));
    slides.push({
      kind: 'number',
      game: byId(longest.g),
      title: fmtTime(total),
      text: `recorded this year. ${best.m.long.split(' ')[0]} was your busiest month, and your longest session was ${fmtTime((longest.e - longest.s) / 1000)} of ${nameOf(longest.g)}.`,
    });
  }
  const loved = games.map((g) => ({ g, sec: liveSeconds(g) })).sort((x, y) => y.sec - x.sec)[0];
  if (loved.sec > 36000)
    slides.push({ kind: 'art', game: loved.g, title: loved.g.name, text: `Still going. Of everything you played this year, you have put the most time into this one: ${fmtHours(loved.sec)} so far.` });
  const genres = new Map();
  for (const g of games) for (const x of g.info?.genres || []) genres.set(x, (genres.get(x) || 0) + 1);
  const top = [...genres].filter(([n]) => !/^(indie|free to play|early access|utilities|animation & modeling)$/i.test(n)).sort((x, y) => y[1] - x[1])[0];
  if (top && top[1] > 1)
    slides.push({ kind: 'wall', games: games.filter((g) => g.info?.genres.includes(top[0])), title: top[0], text: `Your most played kind of game: ${top[1]} of ${games.length}.` });
  const oldest = games.filter((g) => /\d{4}$/.test(g.info?.release || '')).sort((x, y) => x.info.release.slice(-4) - y.info.release.slice(-4))[0];
  if (oldest && year - Number(oldest.info.release.slice(-4)) >= 5)
    slides.push({ kind: 'art', game: oldest, title: oldest.name, text: `The classic of your year, from ${oldest.info.release.slice(-4)}.` });
  return slides;
}

function openReview() {
  const year = new Date().getFullYear();
  const slides = reviewSlides(year);
  if (!slides.length) return;
  const back = document.activeElement;
  const el = document.createElement('div');
  el.className = 'overlay story';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `Your ${year}`);
  el.tabIndex = -1;
  el.innerHTML = `<div class="story-bars">${slides.map(() => '<i><b></b></i>').join('')}</div>
    <button class="orb story-x" data-close data-glass="thin" data-lit aria-label="Close">${I.x}</button>
    <div class="story-stage"></div>`;
  document.body.appendChild(el);
  Glass.scan();
  const stage = $('.story-stage', el);
  const bars = [...el.querySelectorAll('.story-bars b')];
  let i = -1;
  let anim = null;

  const slideHtml = (s) => {
    const art = s.game && (s.game.heroUrl || s.game.coverUrl);
    const wall = s.kind === 'wall' ? s.games.filter((g) => g.coverUrl).slice(0, 18) : [];
    return `<div class="slide ${s.kind}">
      ${art ? `<div class="slide-art" style="background-image:${cssUrl(art)}"></div>` : ''}
      ${wall.length ? `<div class="slide-wall" style="--n:${Math.min(6, Math.ceil(Math.sqrt(wall.length * 2)))}">${wall.map((g, n) => `<img src="${esc(g.coverUrl)}" alt="" style="--i:${n}">`).join('')}</div>` : ''}
      <div class="slide-text"><h2>${esc(s.title)}</h2><p>${esc(s.text)}</p></div></div>`;
  };
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    anim?.cancel();
    leave(el, [{ opacity: 1 }, { opacity: 0, transform: 'scale(1.02)' }], 240);
    if (back && back.isConnected) back.focus({ preventScroll: true });
  };
  const go = (n) => {
    if (n < 0) n = 0;
    if (n >= slides.length) return close();
    i = n;
    const old = stage.lastElementChild;
    stage.insertAdjacentHTML('beforeend', slideHtml(slides[i]));
    if (old) leave(old, [{ opacity: 1 }, { opacity: 0 }], 420);
    bars.forEach((b, k) => (b.style.width = k < i ? '100%' : '0'));
    anim?.cancel();
    if (reducedMotion.matches) {
      bars[i].style.width = '100%';
      return;
    }
    anim = bars[i].animate([{ width: '0%' }, { width: '100%' }], { duration: 6500, fill: 'forwards' });
    anim.onfinish = () => i < slides.length - 1 && go(i + 1);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || (e.key === ' ' && e.target === el)) go(i + 1);
    else if (e.key === 'ArrowLeft') go(i - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    go(e.clientX < innerWidth * 0.3 ? i - 1 : i + 1);
  });
  el.focus({ preventScroll: true });
  go(0);
}

/* ====================================================== game page: about */
const STATUS = { want: 'Want to play', active: 'In progress', done: 'Finished' };

function aboutHtml(g) {
  const x = g.info;
  if (!x) return '';
  const fact = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  const released = x.release && !Number.isNaN(Date.parse(x.release)) ? new Date(x.release).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' }) : x.release;
  const sameTeam = x.publishers.join() === x.developers.join();
  return `<section class="group about" data-key="about">
    ${x.screenshots.length ? `<div class="shots" data-key="shots">${x.screenshots.map((s, i) => `<button class="shot" data-shot="${i}" data-key="s${i}" aria-label="Screenshot ${i + 1}"><img src="${esc(s.thumb)}" alt="" loading="lazy" draggable="false"></button>`).join('')}</div>` : ''}
    ${x.description ? `<p class="blurb">${esc(x.description)}</p>` : ''}
    <dl class="about-facts">
      ${fact('Genre', x.genres.length ? x.genres.map(esc).join(', ') : '')}
      ${fact('Released', released ? esc(released) : '')}
      ${fact(sameTeam ? 'Made by' : 'Developer', x.developers.map(esc).join(', '))}
      ${sameTeam ? '' : fact('Publisher', x.publishers.map(esc).join(', '))}
      ${fact('Play', x.modes.map(esc).join(', '))}
      ${fact('Metacritic', x.metacritic)}
    </dl></section>`;
}

function organizeHtml(g) {
  const mine = S.collections.filter((c) => (g.collections || []).includes(c.id));
  return `<section class="group" data-key="organize"><h2>Organize</h2>
    ${segHtml(STATUS, g.status, 'data-status', 'Status')}
    <div class="tags">${mine.map((c) => `<button class="chip" data-view="c:${c.id}" data-key="t-${c.id}">${I.stack}${esc(c.name)}</button>`).join('')}
      <button class="chip tinted" data-act="collections" data-key="t-add">${I.plus}${mine.length ? 'Edit collections' : 'Add to a collection'}</button></div></section>`;
}

function openShots(g, i) {
  const shots = g.info.screenshots;
  const back = document.activeElement;
  const el = document.createElement('div');
  el.className = 'overlay lightbox';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `Screenshots of ${g.name}`);
  el.tabIndex = -1;
  el.innerHTML = `<button class="orb story-x" data-close data-glass="thin" data-lit aria-label="Close">${I.x}</button>
    <button class="orb shot-prev" data-step="-1" data-glass="thin" data-lit aria-label="Previous">${I.back}</button>
    <button class="orb shot-next" data-step="1" data-glass="thin" data-lit aria-label="Next">${I.back}</button>
    <div class="shot-count"></div>`;
  document.body.appendChild(el);
  Glass.scan();
  const img = new Image();
  img.className = 'shot-full';
  el.insertBefore(img, $('.shot-next', el));
  const show = (n) => {
    i = (n + shots.length) % shots.length;
    img.style.backgroundImage = `url("${shots[i].thumb}")`; // small one first, sharp one on top
    img.src = shots[i].full;
    $('.shot-count', el).textContent = `${i + 1} of ${shots.length}`;
    if (!reducedMotion.matches) img.animate([{ opacity: 0.3, transform: 'scale(0.985)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: EASE_OUT });
  };
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    leave(el, [{ opacity: 1 }, { opacity: 0 }], 200);
    if (back && back.isConnected) back.focus({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(i + 1);
    else if (e.key === 'ArrowLeft') show(i - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) show(i + Number(step.dataset.step));
    else if (e.target !== img) close();
  });
  el.focus({ preventScroll: true });
  show(i);
}

/* ============================================================ collections */
function collectionsModal(id) {
  const g = byId(id);
  const m = modal(
    `<div class="modal-head"><h3 class="clip">Collections for ${esc(g.name)}</h3><button class="mini show" data-close aria-label="Close">${I.x}</button></div>
     <div class="modal-body"><div id="cl-list"></div>
       <div class="row" style="margin-top:14px"><input class="field" id="cl-new" maxlength="40" placeholder="New collection, like Co-op or Horror" aria-label="New collection">
         <button class="chip big" id="cl-add">Create</button></div></div>
     <div class="modal-foot"><button class="chip big solid" data-close>Done</button></div>`
  );
  const list = $('#cl-list', m.el);
  const draw = () => {
    const mine = byId(id)?.collections || [];
    morph(
      list,
      S.collections.length
        ? `<div class="cells">${S.collections
            .map((c) => `<label class="cell" data-key="c-${c.id}"><span class="grow t">${esc(c.name)}</span><input type="checkbox" class="switch" data-col="${c.id}" ${mine.includes(c.id) ? 'checked' : ''}></label>`)
            .join('')}</div>`
        : '<p class="hint" style="margin:0 0 2px">No collections yet. Create your first one below.</p>'
    );
  };
  draw();
  list.addEventListener('change', (e) => call('setInCollection', id, e.target.dataset.col, e.target.checked).catch(() => {}));
  const input = $('#cl-new', m.el);
  const add = async () => {
    if (!input.value.trim()) return input.focus();
    await call('createCollection', input.value, id);
    input.value = '';
    Object.assign(S, await call('getState'));
    draw();
    for (const box of list.querySelectorAll('[data-col]')) box.checked = (byId(id)?.collections || []).includes(box.dataset.col);
  };
  $('#cl-add', m.el).onclick = () => add().catch(() => {});
  input.onkeydown = (e) => e.key === 'Enter' && add().catch(() => {});
  if (!S.collections.length) input.focus();
}

async function renameCollection(id) {
  const c = S.collections.find((x) => x.id === id);
  const name = await promptModal('Rename collection', c.name);
  if (name && name.trim()) call('renameCollection', id, name).catch(() => {});
}

async function deleteCollection(id) {
  const c = S.collections.find((x) => x.id === id);
  const ok = await confirmModal('Delete collection', `<p style="margin:0">Delete “${esc(c.name)}”? The games in it stay in your library.</p>`, 'Delete', true);
  if (!ok) return;
  if (S.view === `c:${id}`) showView('all');
  call('deleteCollection', id).catch(() => {});
}
