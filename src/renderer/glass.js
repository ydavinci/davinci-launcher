'use strict';
/**
 * Liquid glass: real edge refraction for any element with [data-glass].
 *
 * For each distinct size we ray-trace a convex glass bezel into a displacement
 * map (red = x offset, green = y offset) and feed it to an SVG filter that is
 * used as the element's backdrop-filter. The middle of the pane stays flat; only
 * the rim bends what is behind it, the way a thick piece of glass does.
 *
 * data-glass="thin"   small floating controls: clear, strong bend
 * data-glass="thick"  sidebars, menus: frosted so text stays readable
 */
const Glass = (() => {
  const RECIPES = {
    thin: { bezel: 17, depth: 58, blur: 1.6, saturate: 1.6 },
    thick: { bezel: 30, depth: 96, blur: 11, saturate: 1.7 },
  };
  const NS = 'http://www.w3.org/2000/svg';
  const cache = new Map(); // key -> { node, users }
  const bound = new Map(); // element -> key
  let enabled = localStorage.getItem('glass') !== 'off';
  let defs;
  let seq = 0;

  function host() {
    if (defs) return defs;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    defs = document.createElementNS(NS, 'defs');
    svg.appendChild(defs);
    document.body.appendChild(svg);
    return defs;
  }

  /** How far a ray is bent at each point across the bezel, 0..1, edge to flat. */
  const PROFILE = (() => {
    const N = 128;
    const ior = 1.5;
    const h = (t) => Math.pow(1 - Math.pow(1 - t, 4), 0.25);
    const raw = [];
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N;
      const e = 0.002;
      const slope = (h(Math.min(1, t + e)) - h(Math.max(0, t - e))) / (2 * e);
      const a = Math.atan(slope);
      raw.push(Math.tan(a - Math.asin(Math.sin(a) / ior)) * (0.35 + h(t)));
    }
    const max = Math.max(...raw);
    return raw.map((v) => v / max);
  })();

  function displacementMap(w, h, r, bezel) {
    const k = w * h > 60000 ? 0.5 : 1; // big panes do not need full resolution
    const W = Math.max(1, Math.round(w * k));
    const H = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H);
    const px = img.data;
    const hx = w / 2;
    const hy = h / 2;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = (x + 0.5) / k - hx;
        const dy = (y + 0.5) / k - hy;
        const qx = Math.abs(dx) - (hx - r);
        const qy = Math.abs(dy) - (hy - r);
        let nx = 0;
        let ny = 0;
        let d;
        if (qx > 0 && qy > 0) {
          const l = Math.hypot(qx, qy) || 1;
          d = r - l;
          nx = qx / l;
          ny = qy / l;
        } else if (qx > qy) {
          d = r - qx;
          nx = 1;
        } else {
          d = r - qy;
          ny = 1;
        }
        let f = 0;
        if (d < bezel) f = PROFILE[Math.max(0, Math.min(127, Math.floor((d / bezel) * 128)))];
        const i = (y * W + x) * 4;
        // Sample from further inside the pane: offsets point at the centre.
        px[i] = 128 - Math.sign(dx) * nx * f * 127;
        px[i + 1] = 128 - Math.sign(dy) * ny * f * 127;
        px[i + 2] = 128;
        px[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  function el(name, attrs) {
    const n = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  }

  function build(id, w, h, r, recipe) {
    const bezel = Math.min(recipe.bezel, w / 2, h / 2);
    const f = el('filter', {
      id,
      x: 0,
      y: 0,
      width: w,
      height: h,
      filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse',
      'color-interpolation-filters': 'sRGB',
    });
    f.append(
      el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: recipe.blur, edgeMode: 'duplicate', result: 'soft' }),
      el('feImage', { href: displacementMap(w, h, r, bezel), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }),
      el('feDisplacementMap', { in: 'soft', in2: 'map', scale: recipe.depth, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }),
      el('feColorMatrix', { in: 'bent', type: 'saturate', values: recipe.saturate })
    );
    return f;
  }

  function release(node) {
    const key = bound.get(node);
    if (!key) return;
    bound.delete(node);
    const c = cache.get(key);
    if (c) c.users--;
  }

  /** Unused maps are kept for a while: the same controls come back with every page change. */
  function trim() {
    if (cache.size <= 48) return;
    for (const [key, c] of cache) {
      if (c.users > 0) continue;
      c.node.remove();
      cache.delete(key);
      if (cache.size <= 32) return;
    }
  }

  function apply(node) {
    const w = Math.round(node.offsetWidth);
    const h = Math.round(node.offsetHeight);
    if (!w || !h) return;
    const kind = node.dataset.glass in RECIPES ? node.dataset.glass : 'thin';
    if (!enabled) {
      release(node);
      node.style.backdropFilter = 'none';
      return;
    }
    const r = Math.min(parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0, w / 2, h / 2);
    const key = `${kind}:${w}x${h}:${r}`;
    if (bound.get(node) === key) return;
    let c = cache.get(key);
    if (!c) {
      const id = `glass-${++seq}`;
      c = { id, node: build(id, w, h, r, RECIPES[kind]), users: 0 };
      host().appendChild(c.node);
      cache.set(key, c);
      trim();
    }
    c.users++;
    release(node);
    bound.set(node, key);
    node.style.backdropFilter = `url(#${c.id})`;
  }

  const queued = new Set();
  const ro = new ResizeObserver((entries) => {
    if (!queued.size) {
      requestAnimationFrame(() => {
        for (const n of queued) if (n.isConnected) apply(n);
        queued.clear();
      });
    }
    for (const e of entries) queued.add(e.target);
  });

  /** Pick up new glass elements and let go of removed ones. */
  function scan() {
    for (const n of [...bound.keys()]) {
      if (!n.isConnected) {
        ro.unobserve(n);
        release(n);
      }
    }
    for (const n of document.querySelectorAll('[data-glass]')) {
      if (n._glass) continue;
      n._glass = true;
      apply(n);
      ro.observe(n);
    }
  }

  /** Glass is the app's own setting: Windows' transparency switch is often off for unrelated reasons. */
  function setEnabled(on) {
    enabled = on;
    localStorage.setItem('glass', on ? 'on' : 'off');
    document.documentElement.classList.toggle('solid', !on);
    document.querySelectorAll('[data-glass]').forEach(apply);
  }
  document.documentElement.classList.toggle('solid', !enabled);

  return { scan, setEnabled, isEnabled: () => enabled };
})();
