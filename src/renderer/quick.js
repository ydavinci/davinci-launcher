'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const HELP = 'Enter to play, Ctrl + Enter for details, Esc to close';
const MAX = 5;

let state = { games: [], running: {} };
let hits = [];
let at = 0;

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f™®©'’:.,!]/g, '').toLowerCase();

/** Higher is better, 0 is no match. "re5" finds Resident Evil 5. */
function score(name, q) {
  const n = plain(name);
  if (n.startsWith(q)) return 100;
  const words = n.split(/[\s-]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 80;
  if (words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').startsWith(q.replace(/\s/g, ''))) return 60;
  if (q.split(/\s+/).every((part) => n.includes(part))) return 50;
  let i = 0;
  for (const c of n) if (c === q[i]) i++;
  return q.length > 2 && i === q.length ? 10 : 0;
}

function ago(ts) {
  if (!ts) return 'Not played';
  const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400e3 + 0.5);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 30 ? `${d} days ago` : new Date(ts).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}

function draw(keep) {
  const q = plain($('#q').value.trim());
  const pool = state.games.filter((g) => !g.missing && !g.hidden);
  hits = (q ? pool.map((g) => ({ g, s: score(g.name, q) })).filter((x) => x.s) : pool.map((g) => ({ g, s: 1 })))
    .sort((a, b) => b.s - a.s || (b.g.lastPlayed || 0) - (a.g.lastPlayed || 0) || a.g.name.localeCompare(b.g.name))
    .slice(0, MAX)
    .map((x) => x.g);
  at = keep ? Math.min(at, Math.max(0, hits.length - 1)) : 0;
  $('#list').innerHTML = hits
    .map((g, i) => {
      const live = state.running[g.id];
      const pic = g.coverUrl || g.iconUrl;
      return `<button class="q-item ${live ? 'live' : ''}" id="o${i}" role="option" tabindex="-1" data-i="${i}" aria-selected="${i === at}">
        ${pic ? `<img src="${esc(pic)}" alt="">` : '<span class="blank"></span>'}
        <span class="q-name">${esc(g.name)}</span><span class="q-sub">${live ? 'Playing now' : ago(g.lastPlayed)}</span></button>`;
    })
    .join('');
  say(hits.length ? HELP : pool.length ? 'No game matches that.' : 'Your library is empty.');
  $('#q').setAttribute('aria-activedescendant', `o${at}`);
}

function say(text, error = false) {
  $('#foot').textContent = text;
  $('#foot').classList.toggle('error', error);
}

function select(i) {
  if (!hits.length) return;
  at = (i + hits.length) % hits.length;
  document.querySelectorAll('.q-item').forEach((n, k) => n.setAttribute('aria-selected', k === at));
  $('#q').setAttribute('aria-activedescendant', `o${at}`);
}

async function run(details) {
  const g = hits[at];
  if (!g) return;
  if (details || state.running[g.id]) return window.slop.call('showMain', g.id);
  say(`Starting ${g.name}`);
  try {
    await window.slop.call('launch', g.id);
    window.slop.call('hideQuick');
  } catch (e) {
    say(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
  }
}

$('#q').addEventListener('input', () => draw());
document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') select(at + 1);
  else if (e.key === 'ArrowUp') select(at - 1);
  else if (e.key === 'Enter') run(e.ctrlKey);
  else if (e.key === 'Escape') window.slop.call('hideQuick');
  else if (e.key !== 'Tab') return;
  e.preventDefault();
});
$('#list').addEventListener('pointermove', (e) => {
  const b = e.target.closest('[data-i]');
  if (b && Number(b.dataset.i) !== at) select(Number(b.dataset.i));
});
$('#list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  if (!b) return;
  select(Number(b.dataset.i));
  run(e.ctrlKey);
});

window.slop.onState((s) => {
  state = s;
  draw(true);
});
window.slop.onQuick((on) => {
  $('#panel').classList.remove('in');
  if (!on) return;
  $('#q').value = '';
  draw();
  $('#q').focus();
  void $('#panel').offsetWidth;
  $('#panel').classList.add('in');
});
window.slop.call('getState').then((s) => {
  state = s;
  draw();
});
