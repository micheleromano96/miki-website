/*
 * ColorCycler — motore di palette cycling su <canvas>.
 * Ispirato a canvascycle di Joseph Huckaby e alle opere di Mark Ferrari.
 *
 * Una "scena" è un'immagine indicizzata a 8 bit:
 *   { width, height, pixels: Uint8Array, palette: [[r,g,b], ...], cycles: [...] }
 * Ogni cycle ruota un intervallo di colori della palette:
 *   { low, high, rate, reverse }   rate = passi al secondo
 * La rotazione usa il "blend shift": i colori vengono interpolati
 * tra un passo e il successivo, così il movimento è fluido.
 */
(function (global) {
  'use strict';

  class ColorCycler {
    constructor(canvas, scene) {
      this.canvas = canvas;
      this.scene = scene;
      this.speed = 1;
      this.flash = 0;

      canvas.width = scene.width;
      canvas.height = scene.height;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.imageData = this.ctx.createImageData(scene.width, scene.height);
      this.out32 = new Uint32Array(this.imageData.data.buffer);

      // Palette di base (immutabile) e palette di lavoro.
      this.base = new Float32Array(256 * 3);
      scene.palette.forEach((c, i) => {
        this.base[i * 3] = c[0];
        this.base[i * 3 + 1] = c[1];
        this.base[i * 3 + 2] = c[2];
      });
      this.work = new Float32Array(this.base);
      this.pal32 = new Uint32Array(256);
    }

    updatePalette(t) {
      const base = this.base;
      const work = this.work;
      work.set(base);

      for (const c of this.scene.cycles) {
        const size = c.high - c.low + 1;
        let amount = ((t / 1000) * c.rate * this.speed) % size;
        if (c.reverse) amount = size - amount;
        const ia = Math.floor(amount);
        const f = amount - ia;
        for (let j = 0; j < size; j++) {
          const a = c.low + ((((j - ia) % size) + size) % size);
          const b = c.low + ((((j - ia - 1) % size) + size) % size);
          const d = (c.low + j) * 3;
          work[d] = base[a * 3] * (1 - f) + base[b * 3] * f;
          work[d + 1] = base[a * 3 + 1] * (1 - f) + base[b * 3 + 1] * f;
          work[d + 2] = base[a * 3 + 2] * (1 - f) + base[b * 3 + 2] * f;
        }
      }

      // lampo (temporale): tutta la palette schiarisce verso il bianco
      const fl = this.flash || 0;
      if (fl > 0) {
        for (let i = 0; i < 768; i += 3) {
          work[i] += (255 - work[i]) * fl;
          work[i + 1] += (250 - work[i + 1]) * fl;
          work[i + 2] += (245 - work[i + 2]) * fl;
        }
      }

      const pal32 = this.pal32;
      for (let i = 0; i < 256; i++) {
        pal32[i] =
          0xff000000 |
          ((work[i * 3 + 2] & 255) << 16) |
          ((work[i * 3 + 1] & 255) << 8) |
          (work[i * 3] & 255);
      }
    }

    render(t) {
      this.updatePalette(t);
      let px = this.scene.pixels;
      // elementi che si spostano (nuvole): disegnati su una copia dei pixel, a ogni fotogramma
      if (this.scene.overlay) {
        if (!this.buf || this.buf.length !== px.length) this.buf = new Uint8Array(px.length);
        this.buf.set(px);
        this.scene.overlay(t, this.buf, this.speed);
        px = this.buf;
      }
      const out = this.out32;
      const pal = this.pal32;
      for (let i = 0, n = px.length; i < n; i++) out[i] = pal[px[i]];
      this.ctx.putImageData(this.imageData, 0, 0);
    }

    start() {
      const loop = (t) => {
        this.render(t);
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    }

    stop() {
      cancelAnimationFrame(this.raf);
    }
  }

  global.ColorCycler = ColorCycler;
})(window);
