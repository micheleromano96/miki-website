/*
 * Effetti meteo in pixel art: pioggia, neve e lampi.
 * Disegnati su un canvas alla stessa risoluzione della scena (640×360),
 * sovrapposto e ingrandito con gli stessi pixel "grossi".
 * I lampi non disegnano nulla qui: schiariscono la palette della scena.
 */
(function (global) {
  'use strict';

  class WeatherFx {
    constructor(canvas, info, onFlash) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onFlash = onFlash;
      this.state = { rain: 0, snow: 0, storm: 0, fog: 0, color: [220, 230, 255] };
      // quanto si vede adesso: durante un cambio di meteo va verso `state` poco per volta
      this.cur = { rain: 0, snow: 0, storm: 0, fog: 0, color: [220, 230, 255] };
      this.tween = null;
      this.drops = [];
      this.flakes = [];
      this.splashes = [];
      this.nextBolt = 0;
      this.boltSeq = [];
      this.last = 0;
      this.resize(info);
    }

    // dimensioni della scena (cambiano da una foto all'altra)
    resize(info) {
      this.W = info.W;
      this.H = info.H;
      this.HY = info.HY;
      this.canvas.width = this.W;
      this.canvas.height = this.H;
      this.drops = [];
      this.flakes = [];
      this.fogKey = null;
      this.fill();
    }

    // sec: durata del passaggio dal meteo di prima (0 = subito)
    set(state, sec = 0) {
      this.state = state;
      const to = { rain: state.rain, snow: state.snow, storm: state.storm, fog: state.fog ? 1 : 0, color: state.color };
      // la nebbia che se ne va tiene densità e colore che aveva
      if (state.fog) this.mist = { f: state.fog, color: state.fogColor };
      this.fogKey = null; // ricalcola la nebbia
      this.tween = sec ? { from: this.cur, to, done: 0, ms: sec * 1000 } : null;
      if (!sec) this.cur = to;
      this.fill();
    }

    // passo della transizione: parte dal primo fotogramma disegnato, come la dissolvenza
    advance(ms) {
      const w = this.tween;
      if (!w) return;
      const p = Math.min(1, w.done / w.ms), k = p * p * (3 - 2 * p);
      w.done += ms;
      const mix = (a, b) => a + (b - a) * k;
      this.cur = {
        rain: mix(w.from.rain, w.to.rain), snow: mix(w.from.snow, w.to.snow),
        storm: mix(w.from.storm, w.to.storm), fog: mix(w.from.fog, w.to.fog),
        color: w.from.color.map((v, i) => mix(v, w.to.color[i])),
      };
      if (p >= 1) { this.cur = w.to; this.tween = null; }
      this.fill();
    }

    // tante gocce e fiocchi quanti ne servono adesso
    fill() {
      this.nRain = 380 * this.cur.rain;
      this.nSnow = 260 * this.cur.snow;
      const rain = Math.ceil(this.nRain), snow = Math.ceil(this.nSnow);
      while (this.drops.length < rain) this.drops.push(this.newDrop(true));
      this.drops.length = rain;
      while (this.flakes.length < snow) this.flakes.push(this.newFlake(true));
      this.flakes.length = snow;
      this.canvas.style.display = rain || snow || this.cur.fog || this.tween ? '' : 'none';
    }

    // Nebbia in pixel art: banchi a retino (4 livelli) che scivolano lenti verso destra.
    // Copre tutta la scena, più fitta verso l'orizzonte; ridisegnata solo quando si sposta
    // di un pixel.
    drawFog(t) {
      const off = Math.floor((t / 1000) * 3);
      const key = off + '|' + this.mist.f + '|' + this.mist.color;
      if (key !== this.fogKey) {
        this.fogKey = key;
        const W = this.W, H = this.H, HY = this.HY;
        if (!this.fogCv) this.fogCv = document.createElement('canvas');
        if (!this.fogImg || this.fogImg.width !== W || this.fogImg.height !== H) {
          this.fogCv.width = W;
          this.fogCv.height = H;
          this.fogImg = this.ctx.createImageData(W, H);
        }
        const d = this.fogImg.data;
        const [r, g, b] = (this.mist.color || [200, 205, 210]).map(Math.round);
        const f = this.mist.f;
        const { noise2 } = global.PixUtil;
        const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
        const sc = 4 / Math.max(W, 320); // dimensione dei banchi proporzionale alla scena
        for (let y = 0; y < H; y++) {
          // più densa attorno all'orizzonte, un po' meno in alto e in primo piano
          const dy = (y - HY) / H;
          const prof = 0.55 + 0.45 * Math.exp(-dy * dy * 14);
          for (let x = 0; x < W; x++) {
            const u = (x - off) * sc;
            const n = 0.6 * noise2(u * 3, y * sc * 9) + 0.4 * noise2(u * 7 + 11, y * sc * 20);
            let a = f * prof * (0.5 + 0.55 * n);
            // 4 livelli con retino: niente sfumature lisce, resta pixel art
            const q = a * 4 + (BAY[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5;
            a = Math.max(0, Math.min(4, Math.round(q))) / 4;
            const k = (y * W + x) * 4;
            d[k] = r; d[k + 1] = g; d[k + 2] = b;
            d[k + 3] = Math.round(a * 0.82 * 255);
          }
        }
        this.fogCv.getContext('2d').putImageData(this.fogImg, 0, 0);
      }
      this.ctx.globalAlpha = this.cur.fog;
      this.ctx.drawImage(this.fogCv, 0, 0);
      this.ctx.globalAlpha = 1;
    }

    newDrop(anywhere) {
      const near = Math.random();
      return {
        x: Math.random() * (this.W + 80) - 40,
        y: anywhere ? Math.random() * this.H : -10 - Math.random() * 40,
        v: 260 + near * 160,
        len: 3 + Math.round(near * 4),
        a: 0.25 + near * 0.35,
        // dove la goccia "tocca" il lago (più vicina = più in basso)
        endY: this.HY + 4 + near * (this.H - this.HY - 4),
      };
    }

    newFlake(anywhere) {
      const near = Math.random();
      return {
        x: Math.random() * this.W,
        y: anywhere ? Math.random() * this.H : -4,
        v: 14 + near * 26,
        size: near > 0.75 ? 2 : 1,
        a: 0.5 + near * 0.5,
        phase: Math.random() * Math.PI * 2,
        endY: this.HY + near * (this.H - this.HY),
      };
    }

    updateFlash(t) {
      if (!this.cur.storm) {
        this.nextBolt = 0;
        this.boltSeq = [];
        this.onFlash(0);
        return;
      }
      if (!this.nextBolt) this.nextBolt = t + 2000 + Math.random() * 4000;
      if (t >= this.nextBolt && !this.boltSeq.length) {
        // doppio lampo: picco, pausa, secondo picco più debole
        const s = t;
        this.boltSeq = [
          [s, 0.85], [s + 70, 0.1], [s + 140, 0.6], [s + 420, 0],
        ];
        this.nextBolt = t + 5000 + Math.random() * 9000;
      }
      let f = 0;
      if (this.boltSeq.length) {
        const seq = this.boltSeq;
        if (t > seq[seq.length - 1][0]) this.boltSeq = [];
        else {
          for (let i = 0; i < seq.length - 1; i++) {
            if (t >= seq[i][0] && t < seq[i + 1][0]) {
              const k = (t - seq[i][0]) / (seq[i + 1][0] - seq[i][0]);
              f = seq[i][1] + (seq[i + 1][1] - seq[i][1]) * k;
            }
          }
        }
      }
      this.onFlash(f * this.cur.storm);
    }

    frame(t) {
      const ms = Math.min(100, t - (this.last || t)); // come la dissolvenza in main.js
      const dt = Math.min(0.05, ms / 1000);
      this.last = t;
      this.advance(ms);
      this.updateFlash(t);

      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.W, this.H);
      if (this.cur.fog > 0) this.drawFog(t);
      if (!this.drops.length && !this.flakes.length && !this.splashes.length) return;
      const [r, g, b] = this.cur.color.map(Math.round);
      // le ultime della lista sono appena accennate: così compaiono e spariscono senza scatti
      const seen = (n, i) => Math.min(1, (n - i) / 12);

      // pioggia: trattini obliqui di 1 pixel
      for (const [i, d] of this.drops.entries()) {
        const vis = seen(this.nRain, i);
        d.y += d.v * dt;
        d.x += d.v * dt * 0.22;
        if (d.y > d.endY) {
          if (d.endY < this.H && vis > 0.5) this.splashes.push({ x: d.x, y: d.endY, t });
          Object.assign(d, this.newDrop(false));
          continue;
        }
        ctx.fillStyle = `rgba(${r},${g},${b},${d.a * vis})`;
        for (let i = 0; i < d.len; i++)
          ctx.fillRect(Math.round(d.x - i * 0.22), Math.round(d.y - i), 1, 1);
      }

      // spruzzi sul lago
      this.splashes = this.splashes.filter((s) => t - s.t < 160);
      for (const s of this.splashes) {
        const k = (t - s.t) / 160;
        ctx.fillStyle = `rgba(${r},${g},${b},${0.5 * (1 - k)})`;
        const x = Math.round(s.x), y = Math.round(s.y);
        ctx.fillRect(x - 1 - Math.round(k), y, 1, 1);
        ctx.fillRect(x + 1 + Math.round(k), y, 1, 1);
        if (k < 0.5) ctx.fillRect(x, y - 1, 1, 1);
      }

      // neve: fiocchi che ondeggiano
      for (const [i, f] of this.flakes.entries()) {
        f.y += f.v * dt;
        f.x += Math.sin(t / 900 + f.phase) * 8 * dt + 4 * dt;
        if (f.y > f.endY || f.x > this.W + 2) {
          Object.assign(f, this.newFlake(false));
          continue;
        }
        ctx.fillStyle = `rgba(255,255,255,${f.a * seen(this.nSnow, i)})`;
        ctx.fillRect(Math.round(f.x), Math.round(f.y), f.size, f.size);
      }
    }
  }

  global.WeatherFx = WeatherFx;
})(window);
