'use strict';
/**
 * Moving covers. Resting on a cover plays its own animation if it has one,
 * otherwise the short silent clip from the game's store page. Only one plays
 * at a time, and nothing plays while the launcher is in the background.
 */
const Preview = (() => {
  const DWELL = 380;
  let host = null; // .cover the pointer rests on
  let node = null; // the playing <video>/<img>
  let timer = null;

  function source(g) {
    if (g.motionUrl) return g.motionUrl;
    return S.settings.previews ? g.info?.clip || null : null;
  }

  function stop() {
    clearTimeout(timer);
    host = null;
    if (!node) return;
    const old = node;
    node = null;
    old.classList.remove('on');
    setTimeout(() => {
      if (old.pause) {
        old.pause();
        old.removeAttribute('src');
        old.load(); // lets go of the download
      }
      old.remove();
    }, 260);
  }

  function element(url) {
    if (!/\.(mp4|webm)(\?|$)/i.test(url)) {
      const img = document.createElement('img');
      img.alt = '';
      img.onload = () => img.classList.add('on');
      img.src = url;
      return img;
    }
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.disablePictureInPicture = true;
    v.onloadeddata = () => v.classList.add('on'); // first frame is ready
    v.src = url;
    v.play().catch(() => {});
    return v;
  }

  function start(cover, g) {
    const url = source(g);
    if (!url || !cover.isConnected || !inFront()) return;
    node = element(url);
    node.classList.add('motion');
    node._keep = true;
    cover.insertBefore(node, cover.querySelector('.shine'));
  }

  const inFront = () => document.hasFocus() && !document.hidden && !reducedMotion.matches;

  function arm(cover) {
    host = cover;
    timer = setTimeout(() => {
      const g = byId(cover.closest('.card')?.dataset.open || S.selected);
      if (g && !g.missing && host === cover) start(cover, g);
    }, DWELL);
  }

  function over(e) {
    const t = e.target instanceof Element ? e.target : null;
    const card = t && t.closest('.card, .detail-cover');
    const cover = card && card.querySelector('.cover');
    if (cover === host) return;
    stop();
    if (cover && inFront()) arm(cover);
  }

  document.addEventListener('pointerover', over, { passive: true });
  document.documentElement.addEventListener('pointerleave', stop);
  document.addEventListener('scroll', stop, { passive: true, capture: true });

  // Backgrounds with a clip pause whenever the launcher is not in front.
  function sync() {
    const active = inFront();
    for (const v of document.querySelectorAll('video.back-clip')) {
      if (active && v.paused) v.play().catch(() => {});
      else if (!active) v.pause();
    }
    if (!active) stop();
  }
  window.addEventListener('focus', () => {
    sync();
    // The pointer may already rest on a cover when the launcher comes back.
    const cover = document.querySelector('.card:hover .cover, .detail-cover:hover .cover');
    if (cover && !host && inFront()) arm(cover);
  });
  window.addEventListener('blur', sync);
  document.addEventListener('visibilitychange', sync);

  /** First frame that is not black, as a JPEG data URL, for the resting cover. */
  async function still(url) {
    const draw = (el, w, h) => {
      const k = Math.min(1, 900 / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(el, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4 * 97) sum += d[i] + d[i + 1] + d[i + 2];
      return { data: c.toDataURL('image/jpeg', 0.92), light: sum / (d.length / (4 * 97)) / 3 };
    };
    const once = (el, ok) =>
      new Promise((resolve, reject) => {
        el.addEventListener(ok, resolve, { once: true });
        el.addEventListener('error', () => reject(new Error('Could not read that animation')), { once: true });
      });
    if (!/\.(mp4|webm)$/i.test(url)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const ready = once(img, 'load');
      img.src = url;
      await ready;
      return draw(img, img.naturalWidth, img.naturalHeight).data;
    }
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.preload = 'auto';
    const ready = once(v, 'loadeddata');
    v.src = url;
    await ready;
    let best = draw(v, v.videoWidth, v.videoHeight);
    for (const t of [0.7, 1.6, 3]) {
      if (best.light > 14 || !(t < v.duration)) break;
      const seeked = once(v, 'seeked');
      v.currentTime = t;
      await seeked;
      best = draw(v, v.videoWidth, v.videoHeight);
    }
    v.removeAttribute('src');
    v.load();
    return best.data;
  }

  return { stop, sync, still };
})();
