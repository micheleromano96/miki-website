/*
 * Palette per i momenti della giornata e loro fusione.
 * Ogni tema descrive i colori "chiave" della scena; la scena viene
 * ricolorata interpolando tra i temi in base all'altezza del sole
 * e poi modificata dal meteo (nuvole, nebbia, pioggia, neve).
 */
(function (global) {
  'use strict';

  const RAW = {
    night: {
      sky: ['#070b1e', '#0c1430', '#142046', '#1f2d58', '#2e3d68'],
      layers: ['#2a3560', '#222c52', '#1b2444', '#141c36', '#0f152a'],
      mists: ['#3a4672', '#2a3560', '#222c52', '#1b2444', '#141c36'],
      fg: ['#0c1022', '#060914'],
      sun: ['#ffd8a0', '#f7a070'],
      cloud: ['#4a557e', '#2c355a', '#171e3a'],
      rippleLight: '#8a9ac8',
      rippleDark: '#050814',
      waterTint: '#0a1028',
      glit: ['#3a4a78', '#e8ecff', '#1a2348'],
      foam: ['#2a3560', '#a8b8e8'],
      rock: ['#3a4670', '#283458', '#1c2644', '#121a32'],
      haze: '#3a4672',
      sand: ['#5a6488', '#46507a', '#343e66'],
      sea: ['#0c1430', '#14204a', '#1e2e5e'],
      surf: '#a8b8e8',
      wet: ['#2a3a6a', '#141c38'],
      precip: '#a8b8e8',
      glow: 0.15,
    },
    dusk: {
      sky: ['#1d1f4a', '#3b2f66', '#7a4a7a', '#c26a6a', '#f09a6a'],
      layers: ['#a0607a', '#7e4a6c', '#5e3a5c', '#43294a', '#2e1d38'],
      mists: ['#d27a7a', '#a0607a', '#7e4a6c', '#5e3a5c', '#43294a'],
      fg: ['#221530', '#140b1e'],
      sun: ['#ffd8a0', '#f7a070'],
      cloud: ['#f09a80', '#a0587a', '#4a3060'],
      rippleLight: '#f0a080',
      rippleDark: '#1e1530',
      waterTint: '#3a2850',
      glit: ['#c07080', '#ffd0a0', '#5a3a60'],
      foam: ['#6a4a70', '#f0b090'],
      rock: ['#8a5a7a', '#5e3a62', '#3e2648', '#281a34'],
      haze: '#c07a8a',
      sand: ['#c08a8a', '#9a6a7a', '#74506a'],
      sea: ['#2e2a5a', '#4a3a6e', '#7a5a80'],
      surf: '#f0c0b0',
      wet: ['#9a6a88', '#2e1e38'],
      precip: '#e0b0c0',
      glow: 0.4,
    },
    dawn: {
      sky: ['#5b4a8a', '#a86a9e', '#e88f8f', '#f7b98a', '#fde0b8'],
      layers: ['#e9a7a0', '#d48a90', '#b0707f', '#875667', '#5c3a4d'],
      mists: ['#f6c3b0', '#e9a7a0', '#d48a90', '#b0707f', '#875667'],
      fg: ['#3d2438', '#231527'],
      sun: ['#fff2dc', '#ffd6b0'],
      cloud: ['#fde4d4', '#f0a8a0', '#a86a8e'],
      rippleLight: '#ffe0c8',
      rippleDark: '#4a2a45',
      waterTint: '#5c3a5a',
      glit: ['#eea59a', '#fff4e8', '#a86a8e'],
      foam: ['#9a6a80', '#ffe6d6'],
      rock: ['#c88a94', '#8a5a74', '#5c3a5a', '#3a2440'],
      haze: '#f6c8c0',
      sand: ['#f8d8b8', '#e8b49a', '#c08a80'],
      sea: ['#6a6a9a', '#9a8ab0', '#d0a8b8'],
      surf: '#fff4f0',
      wet: ['#d8b0b8', '#5a3a4a'],
      precip: '#f4d8e0',
      glow: 0.45,
    },
    sunset: {
      sky: ['#c2402c', '#e86d2c', '#f79f36', '#fbc45a', '#fde3a3'],
      layers: ['#efa258', '#e0803f', '#c65f39', '#9d4339', '#702e34'],
      mists: ['#f8c675', '#efa258', '#e0803f', '#c65f39', '#9d4339'],
      fg: ['#4a1c2b', '#2a0f1c'],
      sun: ['#fff4d2', '#ffe6a6'],
      cloud: ['#fdd88e', '#f6ab55', '#cf6a3a'],
      rippleLight: '#ffd98c',
      rippleDark: '#5e2232',
      waterTint: '#7b2c3c',
      glit: ['#f2a24f', '#fff6dc', '#c8683c'],
      foam: ['#a9503e', '#ffdfa0'],
      rock: ['#c8704a', '#8a4048', '#5a2a3c', '#3a1a2c'],
      haze: '#f8c080',
      sand: ['#fcd08a', '#f0a85a', '#c8783e'],
      sea: ['#7a4a6a', '#b06a6a', '#e0986a'],
      surf: '#fff0d0',
      wet: ['#e8a870', '#6a3438'],
      precip: '#ffe0b0',
      glow: 0.5,
    },
    day: {
      sky: ['#3d86c6', '#5c9fd6', '#86bbe2', '#b5d5ec', '#e2eef4'],
      layers: ['#a9cfc6', '#86b5ae', '#5f9590', '#3f7470', '#2a5654'],
      mists: ['#d2e8dc', '#a9cfc6', '#86b5ae', '#5f9590', '#3f7470'],
      fg: ['#1f3d3c', '#122626'],
      sun: ['#fffdf0', '#fff5c8'],
      cloud: ['#ffffff', '#e2eeec', '#a3bfc4'],
      rippleLight: '#e8f6f2',
      rippleDark: '#1f4a52',
      waterTint: '#2c6670',
      glit: ['#9fd0d4', '#ffffff', '#4f8f98'],
      foam: ['#5f9fa4', '#eefaf6'],
      rock: ['#8e6c78', '#5e4458', '#3c2c42', '#261c2e'],
      haze: '#c8d8e4',
      sand: ['#f1d79a', '#e3bb6e', '#c99a52'],
      sea: ['#3f7fb0', '#5f9fc4', '#8cc8d8'],
      surf: '#f4f8fa',
      wet: ['#a9bccb', '#6e5a52'],
      precip: '#dfeef2',
      glow: 0.25,
    },
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const hex = (h) => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ];
  const mix = (a, b, t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];

  // Converte ricorsivamente le stringhe esadecimali in [r,g,b].
  function resolve(v) {
    if (typeof v === 'string') return hex(v);
    if (typeof v === 'number') return v;
    if (Array.isArray(v)) return v.map(resolve);
    const o = {};
    for (const k in v) o[k] = resolve(v[k]);
    return o;
  }
  const THEMES = {};
  for (const k in RAW) THEMES[k] = resolve(RAW[k]);

  const isColor = (v) => Array.isArray(v) && typeof v[0] === 'number';

  function lerp(a, b, t) {
    if (typeof a === 'number') return a + (b - a) * t;
    if (isColor(a)) return mix(a, b, t);
    if (Array.isArray(a)) return a.map((x, i) => lerp(x, b[i], t));
    const o = {};
    for (const k in a) o[k] = lerp(a[k], b[k], t);
    return o;
  }

  function mapColors(v, fn) {
    if (typeof v === 'number') return v;
    if (isColor(v)) return fn(v);
    if (Array.isArray(v)) return v.map((x) => mapColors(x, fn));
    const o = {};
    for (const k in v) o[k] = mapColors(v[k], fn);
    return o;
  }

  // Fotogrammi chiave per altezza del sole (gradi).
  const KEYS_MORNING = [[-18, 'night'], [-9, 'dusk'], [-2, 'dawn'], [5, 'dawn'], [16, 'day']];
  const KEYS_EVENING = [[-18, 'night'], [-9, 'dusk'], [-2, 'sunset'], [6, 'sunset'], [16, 'day']];

  // override: { nomeTema: temaSostitutivo } — la scena può sostituire un tema
  // (es. la foto del tramonto diventa il tema "sunset")
  function forSun(alt, morning, override) {
    const th = (name) => (override && override[name]) || THEMES[name];
    const keys = morning ? KEYS_MORNING : KEYS_EVENING;
    if (alt <= keys[0][0]) return th(keys[0][1]);
    for (let i = 1; i < keys.length; i++) {
      if (alt <= keys[i][0]) {
        const t = (alt - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]);
        return lerp(th(keys[i - 1][1]), th(keys[i][1]), smooth(t));
      }
    }
    return th(keys[keys.length - 1][1]);
  }
  const smooth = (t) => t * t * (3 - 2 * t);

  // Applica il meteo: desatura, scurisce, aggiunge nebbia.
  function withWeather(theme, w) {
    const overcast = clamp((w.cloud - 0.45) / 0.55, 0, 1);
    const desat = clamp(0.45 * overcast + 0.2 * w.rain + 0.35 * w.fog + 0.15 * w.snow, 0, 0.6);
    const dark = 0.14 * w.rain + 0.3 * w.storm + 0.12 * overcast;
    const cold = 0.18 * w.snow;
    const COLD = [215, 228, 240];

    let t = mapColors(theme, (c) => {
      const L = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
      // grigio-ardesia leggermente caldo, per non perdere l'atmosfera
      let r = mix(c, [L * 1.0, L * 0.96, L * 0.98], desat);
      r = mix(r, COLD, cold);
      return r.map((v) => clamp(v * (1 - dark), 0, 255));
    });

    if (w.fog > 0) {
      // scene foto senza cielo: i colori del cielo del tema sono vuoti, si usano le nuvole
      const skyOk = t.sky.some((c) => c[0] + c[1] + c[2] > 0);
      const fogCol = skyOk ? mix(t.sky[4], t.sky[3], 0.3) : mix(t.cloud[1], t.cloud[2], 0.35);
      t.layers = t.layers.map((c, i) => mix(c, fogCol, w.fog * clamp(0.85 - i * 0.14, 0, 1)));
      t.mists = t.mists.map((c, i) => mix(c, fogCol, w.fog * clamp(0.95 - i * 0.1, 0, 1)));
      t.cloud = t.cloud.map((c) => mix(c, fogCol, w.fog * 0.6));
      t.sky = t.sky.map((c, i) => mix(c, fogCol, w.fog * (0.75 - i * 0.08)));
      if (t.rock) {
        t.rock = t.rock.map((c) => mix(c, fogCol, w.fog * 0.55));
        t.haze = mix(t.haze, fogCol, w.fog);
        t.sand = t.sand.map((c) => mix(c, fogCol, w.fog * 0.3));
        t.sea = t.sea.map((c) => mix(c, fogCol, w.fog * 0.35));
      }
    }
    t.glow = theme.glow * (1 - 0.85 * overcast) * (1 - 0.7 * w.fog);
    return t;
  }

  global.Themes = { forSun, withWeather, lerp, THEMES };
})(window);
