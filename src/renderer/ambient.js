'use strict';
/**
 * The room the glass sits in: a soft wash of the current game's artwork behind
 * the whole window, plus a tint colour taken from it for the controls.
 *
 * The blur is baked into a tiny canvas once and stretched, so nothing here
 * costs GPU time while the launcher is idle or a game is running.
 */
const Ambient = (() => {
  const W = 72;
  const H = 45;
  const NEUTRAL = { L: 0.86, C: 0.0, h: 0 };
  let current = null;
  const ready = new Map(); // url -> { canvas, tint }, so known artwork shows at once

  function toOklab(r, g, b) {
    const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    r = lin(r);
    g = lin(g);
    b = lin(b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459269 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }

  /** Strongest hue in the artwork, lifted to a lightness dark text can sit on. */
  function tintOf(data) {
    const bins = Array.from({ length: 24 }, () => [0, 0, 0]);
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [L, a, b] = toOklab(data[i], data[i + 1], data[i + 2]);
      const C = Math.hypot(a, b);
      total++;
      if (C < 0.035 || L < 0.18) continue;
      const h = (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1;
      const bin = bins[Math.floor(h * 24) % 24];
      const w = C * C * L;
      bin[0] += w;
      bin[1] += a * w;
      bin[2] += b * w;
    }
    const best = bins.reduce((m, x) => (x[0] > m[0] ? x : m));
    if (best[0] / total < 0.00004) return NEUTRAL;
    const a = best[1] / best[0];
    const b = best[2] / best[0];
    return { L: 0.83, C: Math.max(0.05, Math.min(0.13, Math.hypot(a, b) * 1.05)), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
  }

  function setTint({ L, C, h }) {
    const s = document.documentElement.style;
    s.setProperty('--tint', `oklch(${L} ${C.toFixed(3)} ${h.toFixed(1)})`);
    s.setProperty('--wash', `oklch(0.24 ${Math.min(C, 0.05).toFixed(3)} ${h.toFixed(1)})`);
  }

  /** @param fade not during a page change, which fades the whole window already */
  function show(canvas, fade) {
    const root = document.getElementById('ambient');
    canvas.getAnimations().forEach((a) => a.cancel());
    if (!fade) return root.replaceChildren(canvas);
    const old = [...root.children].filter((n) => n !== canvas);
    root.appendChild(canvas);
    const done = () => old.forEach((o) => o.remove());
    canvas
      .animate([{ opacity: 0 }, { opacity: 1 }], { duration: reducedMotion.matches ? 200 : 900, easing: 'ease-out' })
      .finished.then(done, done);
  }

  function set(url) {
    if (url === current) return;
    current = url;
    if (!url) {
      setTint(NEUTRAL);
      document.getElementById('ambient').replaceChildren();
      return;
    }
    const known = ready.get(url);
    if (known) {
      setTint(known.tint);
      show(known.canvas, !activeTransition);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (current !== url) return;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const k = Math.max(W / img.width, H / img.height);
      const dw = img.width * k;
      const dh = img.height * k;
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 3, dw, dh);
      let tint = NEUTRAL;
      try {
        tint = tintOf(ctx.getImageData(0, 0, W, H).data);
      } catch {
        /* pixels not readable */
      }
      setTint(tint);
      ctx.filter = 'blur(7px) saturate(1.5)';
      ctx.drawImage(c, -8, -8, W + 16, H + 16);
      ctx.filter = 'none';
      ready.set(url, { canvas: c, tint });
      if (ready.size > 60) ready.delete(ready.keys().next().value);
      show(c, true);
    };
    img.onerror = () => current === url && setTint(NEUTRAL);
    img.src = url;
  }

  return { set };
})();
