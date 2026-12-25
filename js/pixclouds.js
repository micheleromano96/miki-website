/*
 * Nuvole in pixel art (meteo "nuvoloso").
 * Ogni nuvola è generata da un numero (seed) e da una larghezza: stessa coppia,
 * stessa nuvola, così nei file della scena si salvano solo i parametri.
 *
 * Toni dei pixel: 0 vuoto, 1 contorno, 2 ombra del fondo, 3 grigio chiaro, 4 bianco.
 * I colori veri li decide la scena (seguono la luce dell'ora).
 */
(function (global) {
  'use strict';

  const { rng } = global.PixUtil;

  function make(seed, width) {
    const rand = rng((seed | 0) * 9973 + 17);
    const W0 = Math.max(16, Math.round(width));
    const n = Math.max(3, Math.round(W0 / 16 + rand() * 1.5));
    const step = W0 / (n + 0.6);
    const base = Math.max(4, Math.round(step * 0.55)); // altezza della fascia di fondo
    // sbuffi: quelli centrali più grandi e più alti
    const puffs = [];
    let top = 1e9;
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n;
      const mid = 1 - Math.abs(u - 0.45) * 1.6;
      const r = step * (0.55 + 0.4 * Math.max(0, mid) + rand() * 0.2);
      const cx = (k + 0.8) * step + (rand() - 0.5) * step * 0.35;
      puffs.push({ cx, r, lift: r * (0.05 + 0.4 * Math.max(0, mid) + rand() * 0.25) });
    }
    // un secondo strato di sbuffi più bassi, davanti (le gobbe del fondo)
    for (let k = 0; k < n - 1; k++) {
      if (rand() < 0.35) continue;
      const r = step * (0.5 + rand() * 0.25);
      puffs.push({ cx: (k + 1.3) * step + (rand() - 0.5) * step * 0.5, r, lift: -r * 0.1, front: true });
    }
    // larghezza vera: dal bordo del primo sbuffo a quello dell'ultimo
    const minX = Math.min(...puffs.map((p) => p.cx - p.r));
    for (const p of puffs) p.cx += 1.5 - minX;
    const w = Math.ceil(Math.max(...puffs.map((p) => p.cx + p.r)) + 1.5);
    for (const p of puffs) top = Math.min(top, -p.lift - p.r);
    const h = Math.ceil(-top + base) + 3;
    const yb = h - 2; // ultima riga dentro la nuvola (fondo piatto)
    for (const p of puffs) p.cy = yb - base - p.lift + 1;
    // dietro → davanti: gli sbuffi più bassi coprono quelli più alti
    puffs.sort((a, b) => (a.front === b.front ? a.cy - b.cy : a.front ? 1 : -1));
    const left = Math.min(...puffs.map((p) => p.cx)), right = Math.max(...puffs.map((p) => p.cx));

    const owner = new Int16Array(w * h).fill(-1);
    for (let y = 0; y <= yb; y++)
      for (let x = 0; x < w; x++) {
        const px = x + 0.5, py = y + 0.5;
        let o = -1;
        puffs.forEach((p, k) => { if ((px - p.cx) ** 2 + (py - p.cy) ** 2 <= p.r * p.r) o = k; });
        // fascia di fondo tra il primo e l'ultimo sbuffo
        if (o < 0 && y > yb - base && px >= left && px <= right) o = puffs.length;
        owner[y * w + x] = o;
      }

    const data = new Uint8Array(w * h);
    const get = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : owner[y * w + x]);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const o = owner[i];
        if (o < 0) {
          if (get(x - 1, y) >= 0 || get(x + 1, y) >= 0 || get(x, y - 1) >= 0 || get(x, y + 1) >= 0) data[i] = 1;
          continue;
        }
        // fondo piatto in ombra (2 righe), con sopra una riga di grigio chiaro
        if (y >= yb - 1) { data[i] = 2; continue; }
        if (o === puffs.length || y >= yb - 2) { data[i] = 3; continue; }
        const p = puffs[o];
        const rx = (x + 0.5 - p.cx) / p.r, ry = (y + 0.5 - p.cy) / p.r;
        const d = Math.hypot(rx, ry);
        // giuntura: il bordo di uno sbuffo davanti a un altro
        const seam = [get(x - 1, y), get(x + 1, y), get(x, y - 1)].some((q) => q >= 0 && q !== o && q < o);
        // mezzaluna d'ombra in basso a destra di ogni sbuffo
        const shade = rx * 0.55 + ry * 0.85 > 0.35 && d > 0.55;
        data[i] = seam || shade ? 3 : 4;
      }
    return { w, h, data };
  }

  // disposizione di partenza: nuvole su tre file sfalsate, grandi in alto e più
  // piccole verso l'orizzonte (più lontane)
  const ROWS = [
    { y: [0.02, 0.14], w: [0.14, 0.2] },
    { y: [0.5, 0.64], w: [0.07, 0.1] },
    { y: [0.26, 0.4], w: [0.1, 0.14] },
  ];
  function layout(seed, W, H, HY, count) {
    const rand = rng((seed | 0) + 101);
    const n = count || 8;
    const items = [];
    for (let k = 0; k < n; k++) {
      const row = ROWS[k % 3];
      const between = ([p, q]) => p + rand() * (q - p);
      const wf = between(row.w);
      const x = (k + rand() * 0.6) / n;
      const yTop = Math.max(2, HY * between(row.y));
      items.push({ seed: Math.floor(rand() * 1e6), w: +wf.toFixed(3), x: +x.toFixed(3), y: +(yTop / H).toFixed(3) });
    }
    return items;
  }

  global.PixClouds = { make, layout };
})(window);
