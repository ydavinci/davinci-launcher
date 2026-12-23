'use strict';
/** DOM patching and motion helpers. */

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const SPRING =
  'linear(0, 0.0368, 0.1259, 0.2421, 0.3675, 0.4901, 0.6027, 0.7011, 0.7838, 0.851, 0.9037, 0.9437, 0.9729, 0.9932, 1.0065, 1.0145, 1.0186, 1.0199, 1.0194, 1.0177, 1.0154, 1.013, 1.0105, 1.0082, 1.0062, 1.0045, 1.0031, 1.0021, 1)';
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';

/* ----------------------------------------------------------------- morph
 * Updates existing DOM to match an HTML string instead of replacing it, so
 * hover states, running animations and loaded images survive every render.
 * Children are matched by data-key, then by position. */
const keyOf = (n) => (n.nodeType === 1 && (n.dataset.key || n.id)) || null;
const sameNode = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);
// _keep marks nodes that other scripts own (preview clips); renders leave them alone.
const isBlank = (n) => n._keep || n.nodeType === 8 || (n.nodeType === 3 && !n.nodeValue.trim());

function patchNode(a, b) {
  if (a.nodeType !== 1) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  for (const { name, value } of [...b.attributes]) {
    if (name === 'style' && a.hasAttribute('data-glass')) continue; // owned by glass.js
    if (a.getAttribute(name) !== value) {
      a.setAttribute(name, value);
      if (name === 'value' && a !== document.activeElement) a.value = value;
    }
  }
  for (const { name } of [...a.attributes]) {
    if (!b.hasAttribute(name) && name !== 'style') a.removeAttribute(name);
  }
  patchChildren(a, b);
  if (a.nodeName === 'SELECT' && a !== document.activeElement) {
    const sel = a.querySelector('option[selected]');
    if (sel && a.value !== sel.value) a.value = sel.value;
  }
}

function patchChildren(a, b) {
  const keyed = new Map();
  for (const c of a.childNodes) if (keyOf(c)) keyed.set(keyOf(c), c);
  const used = new Set();
  const wanted = new Set([...b.childNodes].map(keyOf).filter(Boolean));
  let cur = a.firstChild;
  for (const n of [...b.childNodes]) {
    if (isBlank(n)) continue;
    // Step over nodes that are going away: moving a node instead of leaving it
    // in place would drop keyboard focus and restart its animations.
    while (cur && (isBlank(cur) || (keyOf(cur) && !wanted.has(keyOf(cur))))) cur = cur.nextSibling;
    let m = null;
    const k = keyOf(n);
    if (k) m = keyed.get(k) || null;
    else {
      m = cur;
      while (m && (keyOf(m) || used.has(m) || isBlank(m))) m = m.nextSibling;
    }
    if (m && !used.has(m) && sameNode(m, n)) {
      if (m === cur) cur = cur.nextSibling;
      else a.insertBefore(m, cur);
      used.add(m);
      patchNode(m, n);
    } else {
      a.insertBefore(n, cur);
      used.add(n);
    }
  }
  for (const c of [...a.childNodes]) if (!used.has(c) && !c._keep) c.remove();
}

function morph(target, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  patchChildren(target, t.content);
}

/* ------------------------------------------------------------------ flip
 * Runs `update`, then glides every [data-key] child of `container` from its
 * old place to its new one. New arrivals scale in. */
function flip(container, selector, update) {
  if (reducedMotion.matches) return update();
  const before = new Map();
  for (const n of container.querySelectorAll(selector)) before.set(n.dataset.key, n.getBoundingClientRect());
  update();
  let fresh = 0;
  for (const n of container.querySelectorAll(selector)) {
    const now = n.getBoundingClientRect();
    if (now.top > innerHeight + 200 || now.bottom < -200) continue;
    const old = before.get(n.dataset.key);
    if (old) {
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      n.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 620, easing: SPRING });
    } else {
      n.animate(
        [
          { opacity: 0, transform: 'scale(0.86)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 520, easing: SPRING, delay: Math.min(fresh++ * 22, 260), fill: 'backwards' }
      );
    }
  }
}

/* ------------------------------------------------------- view transitions */
let activeTransition = null;
function viewTransition(kind, update) {
  if (activeTransition) activeTransition.skipTransition();
  if (!document.startViewTransition || reducedMotion.matches || document.hidden) {
    update();
    return Promise.resolve();
  }
  document.documentElement.dataset.nav = kind;
  const t = (activeTransition = document.startViewTransition(update));
  t.ready.catch(() => {});
  return t.finished
    .catch(() => {})
    .then(() => {
      if (activeTransition !== t) return;
      activeTransition = null;
      delete document.documentElement.dataset.nav;
    });
}

/* ------------------------------------------------------------- exit helper */
function leave(node, frames, duration = 200) {
  if (node._leaving) return;
  node._leaving = true;
  node.style.pointerEvents = 'none';
  if (reducedMotion.matches) frames = [{ opacity: 1 }, { opacity: 0 }];
  node.animate(frames, { duration, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }).finished.then(
    () => node.remove(),
    () => node.remove()
  );
}

/* ------------------------------------------------------- pointer lighting
 * Covers tilt toward the pointer and catch light; glass controls glow where
 * they are touched. Values are written as CSS variables on one element. */
(() => {
  let tilted = null;
  const reset = () => {
    if (!tilted) return;
    tilted.classList.remove('tilting');
    tilted.style.removeProperty('--rx');
    tilted.style.removeProperty('--ry');
    tilted = null;
  };
  document.addEventListener(
    'pointermove',
    (e) => {
      const t = e.target instanceof Element ? e.target : null;
      const lit = t && t.closest('[data-lit]');
      if (lit) {
        const r = lit.getBoundingClientRect();
        lit.style.setProperty('--mx', `${e.clientX - r.left}px`);
        lit.style.setProperty('--my', `${e.clientY - r.top}px`);
      }
      const poster = t && t.closest('[data-tilt]');
      if (poster !== tilted) reset();
      if (!poster || reducedMotion.matches) return;
      tilted = poster;
      const r = poster.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      poster.classList.add('tilting');
      poster.style.setProperty('--rx', `${(-y * 11).toFixed(2)}deg`);
      poster.style.setProperty('--ry', `${(x * 13).toFixed(2)}deg`);
      poster.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
      poster.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
    },
    { passive: true }
  );
  document.documentElement.addEventListener('pointerleave', reset);
  window.addEventListener('blur', reset);
})();
