/*
 * Scene fotografiche in pixel art, mostrate a rotazione (vedi js/main.js).
 *
 * L'elenco è in js/photos/manifest.js, i dati in js/photos/<nome>.js (caricati
 * solo quando servono). Le foto fatte con l'editor hanno le loro impostazioni nei
 * dati; le prime tre (Cofete, monday, Pico do Areeiro) le hanno qui sotto, in DAYS.
 *
 * La foto è il "riferimento" di un momento della giornata (Cofete = giorno,
 * venerdì = tramonto): in quel momento la scena è identica alla foto. Negli
 * altri momenti ogni zona viene ricolorata con un transfer a rampe: si trova
 * la posizione del colore nella rampa di luminanza della foto e lo si sposta
 * sulla rampa del tema, conservando lo scarto (cioè i dettagli della foto).
 *
 * Le zone "animate" (acqua, nuvole) diventano gamme di color cycling;
 * sole, luna e stelle vengono disegnati solo sui pixel di cielo.
 */
(function (global) {
  'use strict';

  const { clamp, mix, fract, hash2, noise2, rng } = global.PixUtil;
  const THEMES = global.Themes.THEMES;
  const N = 12; // colori per ogni gamma che cicla
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

  // tutti i temi hanno anche un tono di nuvola "profondo" (usato dal mare di nuvole)
  for (const k in THEMES) if (!THEMES[k].cloudDeep) THEMES[k].cloudDeep = mix(THEMES[k].cloud[2], THEMES[k].sky[0], 0.35);

  // Come leggere/scrivere una rampa di zona nei colori di un tema (dal più scuro al più chiaro).
  const RAMPS = {
    sky6: { get: (T) => [...T.sky, T.cloud[0]], set: (T, r) => { T.sky = r.slice(0, 5); T.cloud[0] = r[5]; } },
    sky5: { get: (T) => T.sky.slice(), set: (T, r) => { T.sky = r.slice(); } },
    rock5: {
      get: (T) => [T.rock[3], T.rock[2], T.rock[1], T.rock[0], T.haze],
      set: (T, r) => { T.rock = [r[3], r[2], r[1], r[0]]; T.haze = r[4]; },
    },
    // terra vista da lontano: il tono più chiaro (pianura in fondo, creste in luce)
    // resta un colore di terra velato, non il bianco della foschia del tema
    rockLand5: {
      get: (T) => [T.rock[3], T.rock[2], T.rock[1], T.rock[0], mix(T.rock[0], T.haze, 0.3)],
      set: (T, r) => { T.rock = [r[3], r[2], r[1], r[0]]; T.haze = r[4]; },
    },
    sand3: { get: (T) => [T.sand[2], T.sand[1], T.sand[0]], set: (T, r) => { T.sand = [r[2], r[1], r[0]]; } },
    water4: {
      get: (T) => [T.sea[0], T.sea[1], T.sea[2], T.surf],
      set: (T, r) => { T.sea = r.slice(0, 3); T.surf = r[3]; },
    },
    // zona senza colori propri nei temi (prati, boschi): prende la luce di un'altra
    // zona — stesso rapporto colore tema / colore foto della zona `from`
    // mare visto dall'alto: il tono più chiaro è il riflesso del cielo, non la schiuma
    waterSky4: {
      get: (T) => [T.sea[0], T.sea[1], T.sea[2], mix(T.sea[2], mix(T.sky[2], T.sky[3], 0.5), 0.55)],
      set: (T, r) => { T.sea = r.slice(0, 3); },
    },
    // foschia all'orizzonte: i toni medi del cielo verso il mare, mai il bianco
    hazeSky4: {
      get: (T) => [mix(T.sky[1], T.sea[2], 0.5), mix(T.sky[2], T.sea[2], 0.3), T.sky[2], mix(T.sky[2], T.sky[3], 0.6)],
    },
    // materiali senza colori propri nei temi: tengono i colori della foto e cambiano
    // luce come la gamma del tema indicata (tema dell'ora / tema della foto)
    marble: { light: 'cloud4' },  // marmo, muri chiari: si colorano come le nuvole (rosa al tramonto, blu di notte)
    green: { light: 'rock5' },    // prati, alberi
    brick: { light: 'sand3' },    // pietra rossa, mattoni, cotto
    // città: di notte si scurisce e si accendono finestre e lampioni (vedi "luci")
    city: { light: 'cloud4', night: 0.6, moon: 0.2, lamps: true },
    // la stessa città, ma con le finestre spente
    citydark: { light: 'cloud4', night: 0.6, moon: 0.2 },
    // monumento illuminato: di giorno come il marmo, col buio lo accendono i fari dorati
    floodlit: { light: 'cloud4', flood: [255, 196, 112] },
    // bandiere, insegne: di notte sono illuminate ma tengono i loro colori
    litcolor: { light: 'cloud4', keep: 0.88 },
    // montagne lontane: in mezzo c'è aria, quindi prendono il colore del cielo;
    // con la luna in cielo si schiariscono
    mountain: { light: 'rock5', air: 0.25, night: 0.5, moon: 0.35 },
    litByRock: { derived: 'rock' },
    litByWater: { derived: 'water' },
    litBySand: { derived: 'sand' },
    cloud4: {
      get: (T) => [T.cloudDeep, T.cloud[2], T.cloud[1], T.cloud[0]],
      set: (T, r) => { T.cloudDeep = r[0]; T.cloud = [r[3], r[2], r[1]]; },
    },
  };

  // ---------- impostazioni delle prime tre foto, per nome del file ----------
  const DAYS = {
    // Cofete (Fuerteventura): foto di giorno, mare animato, il sole tramonta nell'oceano a sinistra.
    // Cofete dall'alto all'ora d'oro: la foto è il riferimento del tramonto.
    // Acqua alla Mark Ferrari: creste parallele alla riva che avanzano verso la
    // spiaggia (più fitte in lontananza) e schiuma che sale e si ritira sulla battigia.
    'cofete-fuerteventura': {
      place: 'Cofete - Fuerteventura',
      geo: { name: 'Cofete', lat: 28.0991, lon: -14.3897, tz: 'Atlantic/Canary' }, // meteo e ora
      anchor: 'sunset',
      ramps: { sky: 'sky5', rock: 'rockLand5', sand: 'sand3', water: 'waterSky4', foam: 'litByWater', haze: 'hazeSky4', swash: 'litBySand' },
      rampMix: { sand: 0.45, rock: 0.3 }, // sabbia e pianura restano vicine ai toni della foto
      themeTweaks: { day: { sea: ['#052446', '#0b4580', '#1a68aa'] } }, // blu oceano di giorno
      detail: { haze: 0.1 }, // lontano dal tramonto la foschia perde il bagliore della foto
      cycle: {
        // mare uniforme con piccole creste bianche sparse (caps: quanto sono bianche)
        water: { rate: 4, n: 20, caps: 0.8, capsTo: 'foam' },
        // onde che si rompono: frangente (foam) e battigia (swash) hanno lo stesso
        // ritmo, così l'onda bianca prosegue sulla sabbia e si ritira bagnandola
        foam: { rate: 1.6, n: 12, caps: 1, capsTo: 'foam', white: true, glowLen: 0.5, toBase: 'water' },
        swash: { rate: 1.6, n: 12, swash: true },
      },
      phase(x, y, D) {
        const sx = D.shore[y];
        const dist = Math.max(0, sx - x); // distanza orizzontale dalla battigia
        const d = clamp((y - D.HY) / (D.H - D.HY), 0, 1);
        const zone = D.regions[D.cycleRegion[D.BASE[y * D.W + x] - D.S]];
        if (zone === 'swash' || (zone === 'foam' && dist < 3 + 6 * d)) {
          // frangente e battigia: un'unica onda che corre verso terra; lungo la
          // spiaggia arriva in momenti diversi (niente muro d'acqua)
          const L = (5 + 13 * d) / 0.4;
          return (x - sx) / L + noise2(y * 0.03, 5) * 1.8 + noise2(y * 0.12, 9) * 0.25;
        }
        // strisce corte orizzontali (più lunghe in primo piano), ognuna con il suo
        // momento; dentro la striscia la luce scorre verso la riva
        const foam = zone === 'foam';
        const cw = foam ? 4 + Math.round(4 * d) : Math.round(6 + 16 * d);
        const row = Math.floor(y / (d > 0.5 ? 2 : 1));
        const cell = Math.floor((x + hash2(row, 3) * cw) / cw);
        // pendenza bassa lungo la corrente: la punta chiara corre di ~2-4 px per
        // passo verso la riva (in prospettiva più veloce in primo piano)
        const flow = -dist * (foam ? 0.06 : 0.022) / (0.35 + d);
        return hash2(cell, row) * 0.9 + noise2(x * 0.015, y * 0.05) * 0.8 + flow;
      },
      sunR: 12,
      moonR: 7,
      glitter: { depth: 1, width: 0.4 },
      // arco da destra (sorge dietro i monti) a sinistra (tramonta nell'oceano)
      sunPos: (s, alt, D) => ({
        x: Math.round(D.W * (0.75 - 0.57 * s)),
        y: Math.round(D.HY - 2 - Math.pow(Math.sin(Math.PI * s), 0.7) * (D.HY - D.H * 0.1)),
      }),
      moonPos: (n, D) => ({ x: Math.round(D.W * (0.8 - 0.6 * n)), y: Math.round(D.HY - 14 - Math.sin(Math.PI * n) * (D.HY - D.H * 0.12)) }),
    },

    // Alpe di Siusi e Sassolungo: foto di giorno. Il vento fa ondeggiare l'erba
    // del pendio in primo piano; sole e luna passano dietro cime e nuvole.
    monday: {
      place: 'Alpe di Siusi',
      geo: { name: 'Alpe di Siusi', lat: 46.54, lon: 11.62, tz: 'Europe/Rome' }, // meteo e ora
      anchor: 'day',
      ramps: { sky: 'sky5', clouds: 'cloud4', rock: 'rock5', green: 'litByRock', grass: 'litByRock' },
      cycle: { grass: { rate: 1.1, crest: [0.1, 0.25], crestPow: 3, trough: [0.12, 0.05] } },
      // raffiche che attraversano il pendio da sinistra verso destra/basso
      phase(x, y) {
        return x * 0.012 + y * 0.006 + noise2(x * 0.018, y * 0.035) * 1.6 + noise2(x * 0.07, y * 0.12) * 0.35;
      },
      glitter: { depth: 0 },
      clearSkyAll: true,
      sunOver: ['clouds'], // il cielo è pieno di cumuli: il sole resta visibile davanti
      derivedSoft: 0.75,   // prati al tramonto meno arancioni
      glowScale: 0.3,      // bagliore leggero: il cielo è spezzettato dalle nuvole
      sunR: 10,
      moonR: 6,
      // arco da destra a sinistra sopra le cime, sempre nell'inquadratura
      sunPos: (s, alt, D) => ({
        x: Math.round(D.W * (0.82 - 0.62 * s)),
        y: Math.round(D.HY - 40 - Math.pow(Math.sin(Math.PI * s), 0.6) * (D.HY - 78)),
      }),
      moonPos: (n, D) => ({ x: Math.round(D.W * (0.8 - 0.6 * n)), y: Math.round(110 - Math.sin(Math.PI * n) * 80) }),
    },

    // Mare di nuvole al tramonto: la foto è il riferimento del tramonto.
    // Le nuvole "respirano" e scorrono verso chi guarda; nella gola cadono come una cascata.
    'pico-do-areeiro-madeira': {
      place: 'Pico do Areeiro - Madeira',
      geo: { name: 'Pico do Areeiro', lat: 32.7356, lon: -16.9289, tz: 'Atlantic/Madeira' }, // meteo e ora
      anchor: 'sunset',
      ramps: { sky: 'sky5', rock: 'rock5', clouds: 'cloud4' },
      cycle: { clouds: { rate: 1.4, crest: [0.08, 0.22], crestPow: 2, trough: [0.16, 0.0] } },
      phase(x, y, D) {
        const d = clamp((y - D.HY + 0.5) / (D.H - D.HY), 0, 1);
        // gola centrale: lunghe strisce che scendono veloci
        const gorge = x > D.W * 0.37 && x < D.W * 0.63 && y > D.H * 0.68;
        if (gorge) return y * 0.009 + noise2(x * 0.18, y * 0.02) * 0.9 + noise2(x * 0.5, y * 0.05) * 0.2;
        const z = 1 / (d + 0.25);
        return -z * 1.3 + d * 5 + noise2(x * z * 0.03, d * 4) * 1.3 + noise2(x * z * 0.09 + 4, d * 9) * 0.4;
      },
      sunR: 6,
      moonR: 5,
      glitter: { depth: 0.42, width: 0.55 },
      detail: { sky: 0.2, clouds: 0.6 },
      rampMix: { rock: 0.55 }, // la scia resta sul mare di nuvole lontano
      // arco da destra a sinistra, sempre dentro l'inquadratura;
      // al tramonto arriva esattamente dov'era il sole nella foto
      sunPos(s, alt, D) {
        const sx = D.W * (452 / 800);
        return {
          x: Math.round(sx + (1 - s) * D.W * 0.2),
          y: Math.round(D.HY - 1 - Math.pow(Math.sin(Math.PI * s), 0.7) * (D.HY - 18)),
        };
      },
      moonPos: (n, D) => ({ x: Math.round(D.W * (0.8 - 0.6 * n)), y: Math.round(D.HY - 12 - Math.sin(Math.PI * n) * 68) }),
    },
  };

  // ---------- foto create con l'editor (tools/editor) ----------
  // La configurazione è dentro il file della foto (D.config): rampe per zona,
  // animazioni scelte fra modelli pronti, arco di sole e luna.
  const deg = Math.PI / 180;
  const PHASES = {
    // bande che avanzano nella direzione scelta, un po' irregolari
    onde: (u, v, x, y, a) => u / a.size + noise2(x / (a.size * 1.5), y / (a.size * 1.5)) * a.turb,
    // acqua alla Ferrari: brevi scie che si accendono una dopo l'altra
    scie: (u, v, x, y, a) => {
      const cw = Math.max(2, a.size * 0.4);
      const row = Math.floor(v / 2);
      const cell = Math.floor((u + hash2(row, 3) * cw) / cw);
      return hash2(cell, row) * 0.9 + noise2(u * 0.015, v * 0.05) * 0.8 * a.turb + u / (a.size * 4);
    },
    // raffiche di vento su erba e chiome
    vento: (u, v, x, y, a) => {
      const s = 40 / a.size;
      return u / a.size + noise2(x * 0.018 * s, y * 0.035 * s) * 1.6 * a.turb + noise2(x * 0.07, y * 0.12) * 0.35;
    },
    // luccichio sparso, quasi casuale
    scintillio: (u, v, x, y, a) => hash2(x, y) * 3 * a.turb + u / (a.size * 5),
  };

  // punto sull'arco (curva che passa per alba, culmine e tramonto), s da 0 a 1
  function arcAt(arc, s, D) {
    const [a, t, b] = [arc.rise, arc.top, arc.set];
    const c = [2 * t[0] - (a[0] + b[0]) / 2, 2 * t[1] - (a[1] + b[1]) / 2];
    const k = 1 - s;
    return {
      x: Math.round(D.W * (k * k * a[0] + 2 * k * s * c[0] + s * s * b[0])),
      y: Math.round(D.H * (k * k * a[1] + 2 * k * s * c[1] + s * s * b[1])),
    };
  }

  function fromConfig(C) {
    const anim = C.anim || {};
    const ramps = {};
    for (const z in C.ramps) {
      const r = C.ramps[z];
      ramps[z] = r.startsWith('luce:') ? { derived: r.slice(5) } : r;
    }
    const cycle = {};
    for (const z in anim) {
      const a = anim[z];
      const I = a.strength ?? 1;
      cycle[z] = a.caps
        ? { rate: a.rate, n: a.steps || N, caps: 0.8 * I, capsTo: z, white: true, glowLen: 0.5 }
        : { rate: a.rate, n: a.steps || N, crest: [0.1 * I, 0.25 * I], crestPow: 3, trough: [0.12 * I, 0.05 * I] };
    }
    return {
      place: C.place || '',
      anchor: C.anchor || 'day',
      ramps,
      cycle,
      lights: C.lights || [], // zone "luci di notte"
      windows: C.windows || [], // quelle in cui ogni macchia è una finestra intera
      people: C.people || [], // zone "persone che camminano"
      flags: C.flags || {}, // zone "bandiera al vento": { zona: { amp, rate } }
      traffic: C.traffic || null, // corsie delle auto
      boats: C.boats || null, // barche: { sail: [{ kind, y, speed, at }], moored: [[x, y]] }
      reflect: C.reflect || {}, // zone "riflesso sull'acqua": { zona: { amp, rate } }
      phase(x, y, D) {
        const z = D.regions[D.cycleRegion[D.BASE[y * D.W + x] - D.S]];
        const a = anim[z];
        if (!a) return 0;
        const th = (a.dir ?? 0) * deg;
        const u = x * Math.cos(th) + y * Math.sin(th);
        const v = -x * Math.sin(th) + y * Math.cos(th);
        return (PHASES[a.type] || PHASES.onde)(u, v, x, y, { size: a.size || 20, turb: a.turb ?? 1 });
      },
      glitter: { depth: C.glitter || 0 },
      clearSkyAll: true,
      // sole e luna si vedono sempre sopra l'orizzonte, qualunque sia la zona
      sunAny: true,
      hideSun: !!C.sun?.hide,
      sunR: C.sun?.r || 10,
      moonR: C.sun?.moonR || 6,
      sunPos: (s, alt, D) => arcAt(C.sun, s, D),
      moonPos: (n, D) => arcAt(C.sun, n, D),
    };
  }

  // Barche in pixel art, prua a destra (chi va a sinistra è specchiata). Una lettera per
  // colore: w bianco, g vetro, r fascia rossa, h scafo, b blu, k scuro, o legno, s vela,
  // p persona. Le maiuscole sono luci: di giorno si vedono appena, col buio si accendono.
  const BOATS = {
    battello: [
      '....................L.........',
      '....................k.........',
      '...wwwwwwwwwwwwwwwwwwwww......',
      '...rrrrrrrrrrrrrrrrrrrrr......',
      '....k.....k.....k.....gk......',
      '....kGGGGGkGGGGGkGGGGGkgk.....',
      '....kGGGGGkGGGGGkGGGGGkggk....',
      'A..wwwwwwwwwwwwwwwwwwwwwwwwwwV',
      '.wwwwwwwwwwwwwwwwwwwwwwwwwwww.',
      '.bbbbbbbbbbbbbbbbbbbbbbbbbbb..',
      '..hhhhhhhhhhhhhhhhhhhhhhhhh...',
    ],
    vela: [
      '.......L.......',
      '.......k.......',
      '......sks......',
      '......skss.....',
      '.....sskss.....',
      '.....ssksss....',
      '....sssksss....',
      '....ssskssss...',
      '...ssssksssss..',
      '...ssssksssss..',
      '..sssssk.......',
      '.......k.p.....',
      'A.ooooookooooV.',
      '.wwwwwwwwwwwww.',
      '..hhhhhhhhhhh..',
    ],
    motoscafo: [
      '.....L........',
      '....kkk.......',
      '....kGGg......',
      'A..pkGGgg...V.',
      '.wwwwwwwwwwww.',
      '..rrrrrrrrrr..',
    ],
    barchetta: [
      '...L....',
      '..p..p..',
      'oooooooo',
      '.hhhhhh.',
    ],
  };

  // ---------- scena per un giorno ----------
  function makeScene(day, D) {
    const CFG = D.config ? fromConfig(D.config) : DAYS[day];
    const { W, H, HY } = D;
    const S = D.static.length;
    const SKY_N = D.skyCount;
    const BASE = Uint8Array.from(atob(D.pixels), (ch) => ch.charCodeAt(0));
    let HAS_SKY = false;
    for (let i = 0; i < BASE.length; i++) if (BASE[i] < SKY_N) { HAS_SKY = true; break; }
    // nuvole della foto (editor): per ogni pixel tono (4 bit alti) e densità (4 bit bassi)
    const CLOUDS = D.clouds ? Uint8Array.from(atob(D.clouds), (ch) => ch.charCodeAt(0)) : null;
    // nuvole in pixel art: quelle messe nell'editor, oppure una disposizione automatica
    // D.pixClouds = { list: [{ seed, w, x, y }], move } (x, y, w in frazioni della scena)
    const defaultClouds = () =>
      global.PixClouds ? global.PixClouds.layout(W * 7 + H, W, H, HY, Math.max(8, Math.round(W / 55))) : [];
    let SPRITES = [];
    function setClouds(list, move) {
      SPRITES = (list || defaultClouds()).map((c) => {
        const s = global.PixClouds ? global.PixClouds.make(c.seed, c.w * W) : { w: 0, h: 0, data: [] };
        return { ...s, x: c.x, y: c.y, move: move !== false, speed: c.speed || 1.5 + (s.w / W) * 14 };
      });
    }
    setClouds(D.pixClouds && D.pixClouds.list, D.pixClouds && D.pixClouds.move);
    const PHOTO = D.regions.map((name) => D.ramps[name]);
    const PHOTO_L = PHOTO.map((r) => r.map(lum));
    const rampDef = D.regions.map((name) => {
      const r = CFG.ramps[name];
      return typeof r === 'string' ? RAMPS[r] : r;
    });

    // Due zone con la stessa rampa (es. due "roccia") scriverebbero gli stessi colori
    // del tema, una sopra l'altra: la tiene la zona più grande, le altre conservano i
    // colori della foto e ne seguono solo la luce.
    {
      const size = D.regions.map(() => 0);
      for (let i = 0; i < BASE.length; i++) size[BASE[i] < S ? D.staticRegion[BASE[i]] : D.cycleRegion[BASE[i] - S]]++;
      const FAMILY = { rockLand5: 'rock5', waterSky4: 'water4', sky6: 'sky5' };
      const owner = {};
      const keyOf = (r) => { const k = CFG.ramps[D.regions[r]]; return typeof k === 'string' && RAMPS[k].set ? FAMILY[k] || k : null; };
      D.regions.forEach((_, r) => { const k = keyOf(r); if (k && (owner[k] === undefined || size[r] > size[owner[k]])) owner[k] = r; });
      D.regions.forEach((n, r) => { const k = keyOf(r); if (k && owner[k] !== r) rampDef[r] = { light: CFG.ramps[n] }; });
    }

    // il tema di riferimento prende i colori della foto
    const anchor = global.Themes.lerp(THEMES[CFG.anchor], THEMES[CFG.anchor], 0);
    rampDef.forEach((rd, i) => rd.set && rd.set(anchor, PHOTO[i]));
    const themeOverride = { [CFG.anchor]: anchor };
    // ritocchi di un tema solo per questa scena (es. il mare blu oceano di giorno)
    const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    for (const name in CFG.themeTweaks || {}) {
      const t = global.Themes.lerp(THEMES[name], THEMES[name], 0);
      for (const key in CFG.themeTweaks[name]) {
        const v = CFG.themeTweaks[name][key];
        t[key] = Array.isArray(v) ? v.map(hexRgb) : hexRgb(v);
      }
      themeOverride[name] = t;
    }

    // fase dell'animazione per ogni pixel animato (calcolata una volta)
    D.BASE = BASE; // la fase può dipendere dalla zona del pixel
    D.S = S;
    const PHASE = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (BASE[y * W + x] >= S) PHASE[y * W + x] = CFG.phase(x, y, D);

    // auto: ogni corsia è una linea di pixel numerati nel verso di marcia. I colori della
    // sequenza (auto, spazio, auto…) ruotano nella tavolozza e così le auto avanzano.
    // traffic = { lanes: [{ pts, loop, kind }], hide: [poligoni] }, in frazioni della scena;
    // kind: 'ring' (si vedono davanti e dietro), 'to' (vengono verso di noi), 'away'
    const CAR_N = 32;
    const CAR_KINDS = ['ring', 'to', 'away'];
    const ROAD = []; // { i, kind, slot }
    const ROADSIDE = new Uint8Array(W * H); // corsie e bordi: qui niente finestre accese
    const CLEAN = new Map(); // auto ferme della foto → asfalto vicino
    const warm = (c) => c[0] - c[2] > 38; // alberi autunnali e sabbia: coprono la strada
    if (CFG.traffic) {
      const inside = (p, x, y) => {
        let r = false;
        for (let a = 0, b = p.length - 1; a < p.length; b = a++)
          if (p[a][1] > y !== p[b][1] > y && x < ((p[b][0] - p[a][0]) * (y - p[a][1])) / (p[b][1] - p[a][1]) + p[a][0]) r = !r;
        return r;
      };
      const hide = (CFG.traffic.hide || []).map((p) => p.map(([x, y]) => [x * W, y * H]));
      const hidden = (x, y) => hide.some((p) => inside(p, x + 0.5, y + 0.5));
      const top = HAS_SKY ? HY : 0;
      const depthAt = (y) => clamp((y - top) / (H - top), 0, 1);
      const taken = new Uint8Array(W * H);
      const u = W / 480;
      CFG.traffic.lanes.forEach((lane, li) => {
        const P = lane.pts.map(([x, y]) => [x * W, y * H]);
        if (lane.loop) P.push(P[0]);
        // punti fitti lungo la corsia, con la distanza misurata in "passi" (più lunghi da vicino)
        const dots = [];
        let run = 0;
        for (let k = 0; k < P.length - 1; k++) {
          const [ax, ay] = P[k], [bx, by] = P[k + 1];
          const len = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(len * 3));
          for (let q = 0; q < m; q++) {
            const x = ax + ((bx - ax) * q) / m, y = ay + ((by - ay) * q) / m;
            dots.push({ x, y, run, nx: -(by - ay) / (len || 1), ny: (bx - ax) / (len || 1) });
            run += len / m / ((0.75 + 1.0 * depthAt(y)) * u);
          }
        }
        // un anello si chiude senza salti: lunghezza multipla della sequenza
        const fit = lane.loop ? (Math.max(1, Math.round(run / CAR_N)) * CAR_N) / run : 1;
        const shift = Math.floor(hash2(li + 3, 17) * CAR_N);
        const kind = Math.max(0, CAR_KINDS.indexOf(lane.kind));
        for (const d of dots) {
          const wide = Math.max(1, Math.round((0.7 + 1.5 * depthAt(d.y)) * u));
          for (let q = 0; q < wide; q++) {
            const x = Math.round(d.x + d.nx * (q - (wide - 1) / 2)), y = Math.round(d.y + d.ny * (q - (wide - 1) / 2));
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            const i = y * W + x;
            if (taken[i] || BASE[i] >= S || BASE[i] < SKY_N || hidden(x, y)) continue;
            taken[i] = 1;
            for (let dy = -3; dy <= 3; dy++)
              for (let dx = -3; dx <= 3; dx++)
                if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) ROADSIDE[(y + dy) * W + x + dx] = 1;
            if (warm(D.static[BASE[i]])) continue;
            ROAD.push({ i, kind, slot: (Math.floor(d.run * fit) + shift) % CAR_N });
          }
        }
      });
      // le auto ferme della foto si tolgono: macchioline più chiare o più scure dell'asfalto
      const L = D.static.map(lum);
      const isRoad = (i) => ROADSIDE[i] && BASE[i] < S && !warm(D.static[BASE[i]]) && !hidden(i % W, (i / W) | 0);
      const odd = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) {
        if (!isRoad(i)) continue;
        const x = i % W, y = (i / W) | 0, near = [];
        for (let dy = -4; dy <= 4; dy++)
          for (let dx = -4; dx <= 4; dx++) {
            const X = x + dx, Y = y + dy;
            if (X >= 0 && Y >= 0 && X < W && Y < H && isRoad(Y * W + X)) near.push(L[BASE[Y * W + X]]);
          }
        near.sort((a, b) => a - b);
        if (near.length > 20 && Math.abs(L[BASE[i]] - near[near.length >> 1]) > 26) odd[i] = 1;
      }
      for (let i = 0; i < W * H; i++) {
        if (!odd[i]) continue;
        const x = i % W, y = (i / W) | 0;
        for (let n = 0; n < 60; n++) {
          const R = 2 + (n >> 3);
          const X = x + Math.round((hash2(i, n) * 2 - 1) * R), Y = y + Math.round((hash2(n, i) * 2 - 1) * R);
          const k = Y * W + X;
          if (X >= 0 && Y >= 0 && X < W && Y < H && isRoad(k) && !odd[k]) { CLEAN.set(i, BASE[k]); break; }
        }
      }
      // arco e altri edifici nascosti: niente finestre automatiche
      for (let i = 0; i < W * H; i++) if (hidden(i % W, (i / W) | 0)) ROADSIDE[i] = 1;
    }
    // bandiera al vento: ogni pezzo unito della zona è un telo. Il lato dell'asta si trova da
    // solo (è quello che tocca qualcosa che non è cielo) e resta fermo; l'onda corre verso
    // il lato libero e cresce lungo il telo
    const FLAGS = [];
    D.regions.forEach((name, r) => {
      const o = (CFG.flags || {})[name];
      if (!o) return;
      const zone = new Uint8Array(W * H), seen = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) if (BASE[i] < S && D.staticRegion[BASE[i]] === r) zone[i] = 1;
      for (let i0 = 0; i0 < W * H; i0++) {
        if (!zone[i0] || seen[i0]) continue;
        const q = [i0];
        seen[i0] = 1;
        let x0 = W, x1 = 0, y0 = H, y1 = 0;
        for (let h = 0; h < q.length; h++) {
          const x = q[h] % W, y = (q[h] / W) | 0;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const X = x + dx, Y = y + dy, j = Y * W + X;
              if (X < 0 || Y < 0 || X >= W || Y >= H || !zone[j] || seen[j]) continue;
              seen[j] = 1;
              q.push(j);
            }
        }
        if (q.length < 4) continue;
        const cloth = new Uint8Array(W * H);
        for (const i of q) cloth[i] = 1;
        let left = 0, right = 0;
        const solid = (x, y) => x >= 0 && x < W && BASE[y * W + x] >= SKY_N && !zone[y * W + x];
        for (let y = y0; y <= y1; y++) {
          if (solid(x0 - 1, y)) left++;
          if (solid(x1 + 1, y)) right++;
        }
        const pole = right > left ? -1 : 1; // 1 = asta a sinistra, il telo va verso destra
        // cosa c'è dietro il telo: il primo pixel fuori, dal lato libero, a passo pari per
        // non spezzare la scacchiera del retino
        const behind = new Map();
        for (const i of q) {
          const y = (i / W) | 0;
          let x = i % W;
          while (x >= 0 && x < W && zone[y * W + x]) x += 2 * pole;
          if (x < 0 || x >= W) { x = i % W; while (x >= 0 && x < W && zone[y * W + x]) x -= 2 * pole; }
          behind.set(i, y * W + clamp(x, 0, W - 1));
        }
        const amp = (o.amp ?? 1.5) * (W / 480);
        FLAGS.push({ cloth, behind, pole, x0, x1, y0, y1, amp, rate: o.rate ?? 1.2, pad: Math.ceil(amp) + 1 });
      }
    });

    // riflesso sull'acqua: ogni riga della zona oscilla attorno alla sua posizione, quasi
    // ferma a riva e un po' di più da vicino. Il cielo riflesso (acqua azzurra, non il
    // riflesso scuro degli edifici) è dove si specchiano sole e luna.
    const REFLECT = [];
    const lerp1 = (a, b, t) => a + (b - a) * t;
    D.regions.forEach((name, r) => {
      const o = (CFG.reflect || {})[name];
      if (!o) return;
      const list = [];
      for (let i = 0; i < W * H; i++) if (BASE[i] < S && D.staticRegion[BASE[i]] === r) list.push(i);
      if (!list.length) return;
      const zone = new Uint8Array(W * H), blue = new Uint8Array(W * H), sky = new Uint8Array(W * H);
      for (const i of list) {
        zone[i] = 1;
        const c = D.static[BASE[i]];
        if (c[2] - c[0] > 20) blue[i] = 1;
      }
      // maggioranza dei vicini: toglie i puntini del retino
      for (const i of list) {
        const x = i % W, y = (i / W) | 0;
        let n = 0, b = 0;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const X = x + dx, Y = y + dy;
            if (X < 0 || Y < 0 || X >= W || Y >= H || !zone[Y * W + X]) continue;
            n++;
            b += blue[Y * W + X];
          }
        if (b > n * 0.6) sky[i] = 1;
      }
      // acqua grigia o marrone (foto col cielo coperto): nemmeno i punti più azzurri lo sono
      // davvero, quindi il colore non dice dov'è il cielo riflesso. Sole e luna si specchiano
      // su tutta l'acqua
      const tint = list.map((i) => D.static[BASE[i]][2] - D.static[BASE[i]][0]).sort((a, b) => a - b);
      if (tint[Math.floor(tint.length * 0.9)] < 40) for (const i of list) sky[i] = 1;
      const top = (list[0] / W) | 0;
      const amp = (o.amp ?? 2) * (W / 480), rate = o.rate ?? 0.3;
      // spostamento in pixel della riga y al secondo sec: due onde lente che si incrociano
      const sway = (y, sec) => {
        const d = (y - top) / Math.max(1, H - top);
        const u = 9 * Math.pow(d, 0.65);
        const a = amp * (0.3 + 0.7 * d) * clamp((y - top) / 5, 0, 1);
        return a * (0.68 * Math.sin(2 * Math.PI * (rate * sec - u)) + 0.32 * Math.sin(2 * Math.PI * (rate * 0.61 * sec + u * 2.3 + 0.3)));
      };
      // direzione delle onde in gradi (0 = verso destra, 90 = verso chi guarda, 180 = verso
      // sinistra). A 90 vale il movimento per righe qui sopra; con gli altri angoli le creste
      // attraversano l'acqua in quella direzione e ogni pixel fa un piccolo giro, come l'acqua
      const dir = (((o.dir ?? 90) % 360) + 360) % 360;
      let move = null;
      if (dir !== 90) {
        const cos = Math.cos((dir * Math.PI) / 180), sin = Math.sin((dir * Math.PI) / 180);
        const long = 64 * (W / 480); // distanza fra due creste, in pixel
        const LUT = 1024, wave = new Float32Array(LUT);
        for (let k = 0; k < LUT; k++) wave[k] = Math.sin((2 * Math.PI * k) / LUT);
        const p1 = new Float32Array(list.length), p2 = new Float32Array(list.length), am = new Float32Array(list.length);
        const at = new Int32Array(W * H).fill(-1);
        list.forEach((i, k) => {
          const x = i % W, y = (i / W) | 0;
          const d = (y - top) / Math.max(1, H - top);
          // creste un po' storte, e più fitte lontano che vicino
          const u = (x * cos) / long + sin * 9 * Math.pow(d, 0.65) + noise2(x * 0.018, y * 0.05) * 1.1;
          p1[k] = u;
          p2[k] = u * 1.7 + noise2(x * 0.03 + 9, y * 0.09) * 0.8;
          am[k] = amp * (0.3 + 0.7 * d) * clamp((y - top) / 5, 0, 1);
          at[i] = k;
        });
        const sinOf = (p) => wave[Math.floor((p - Math.floor(p)) * LUT) & (LUT - 1)];
        // spostamento [dx, dy] del pixel i al secondo sec
        const out = [0, 0];
        move = (i, sec) => {
          const k = at[i];
          if (k < 0) { out[0] = out[1] = 0; return out; }
          const a = rate * sec - p1[k], b = rate * 0.61 * sec - p2[k];
          const side = am[k] * (0.68 * sinOf(a) + 0.32 * sinOf(b));
          const along = am[k] * (0.68 * sinOf(a + 0.25) + 0.32 * sinOf(b + 0.25));
          out[0] = Math.round(side * sin + along * cos);
          out[1] = Math.round(side * cos * 0.6);
          return out;
        };
      }
      // luci di notte specchiate. shore = linea di riva [[x, y], …] in frazioni della scena;
      // senza, vale il primo punto d'acqua sotto ogni luce
      let mirrorLights = null;
      if (o.lights) {
        const pts = o.lights.shore, first = new Int16Array(W).fill(-1);
        for (const i of list) if (first[i % W] < 0) first[i % W] = (i / W) | 0;
        const shore = (x) => {
          if (!pts) return first[x];
          const u = x / W;
          let j = 0;
          while (j < pts.length - 2 && u > pts[j + 1][0]) j++;
          return H * lerp1(pts[j][1], pts[j + 1][1], clamp((u - pts[j][0]) / (pts[j + 1][0] - pts[j][0]), 0, 1));
        };
        mirrorLights = { amount: o.lights.amount ?? 0.6, k: o.lights.k ?? 0.6, shore };
      }
      REFLECT.push({ r, list: Int32Array.from(list), zone, sky, top, amp, sway, move, mirrorLights, round: !!o.round });
    });

    // sequenza delle auto: per ogni passo [auto, pezzo] con pezzo 0 = coda, 1 = corpo, 2 = muso
    const CAR_SEQ = CAR_KINDS.map((_, k) => {
      const seq = new Array(CAR_N).fill(null);
      const at = [[1, 8, 14, 23], [2, 7, 15, 20, 27], [0, 6, 13, 24]][k];
      at.forEach((p, c) => { for (let q = 0; q < 3; q++) seq[p + q] = [c + k * 5, q]; });
      return seq;
    });

    // luci della città: i punti dove può esserci una finestra, cioè pixel più scuri di
    // quelli accanto (così restano fuori prati, alberi, strade e pareti lisce).
    // Ogni punto ha un ordine di accensione: al crepuscolo si accendono poco per volta.
    const LAMPS = [];
    rampDef.forEach((rd, r) => {
      // zona "luci di notte": si accende ogni suo pixel
      if ((CFG.windows || []).includes(D.regions[r])) {
        // finestre intere: i pixel attaccati si accendono insieme; una su cinque resta spenta
        const seen = new Uint8Array(W * H);
        const mine = (i) => BASE[i] < S && D.staticRegion[BASE[i]] === r;
        for (let i0 = 0; i0 < W * H; i0++) {
          if (seen[i0] || !mine(i0)) continue;
          const q = [i0], x = i0 % W, y = (i0 / W) | 0;
          seen[i0] = 1;
          for (let h = 0; h < q.length; h++) {
            const X = q[h] % W;
            for (const j of [X > 0 ? q[h] - 1 : -1, X < W - 1 ? q[h] + 1 : -1, q[h] - W, q[h] + W])
              if (j >= 0 && j < W * H && !seen[j] && mine(j)) { seen[j] = 1; q.push(j); }
          }
          const order = hash2(x * 3 + 1, y * 5 + 2) * 1.25, phase = hash2(x + 71, y + 13);
          for (const i of q) LAMPS.push({ i, order, phase });
        }
        return;
      }
      if ((CFG.lights || []).includes(D.regions[r])) {
        for (let i = 0; i < W * H; i++)
          if (BASE[i] < S && D.staticRegion[BASE[i]] === r) {
            const x = i % W, y = (i / W) | 0;
            LAMPS.push({ i, order: hash2(x * 3 + 1, y * 5 + 2), phase: hash2(x + 71, y + 13) });
          }
        return;
      }
      if (!rd.lamps) return;
      const at = (i) => (BASE[i] < S ? D.static[BASE[i]] : null);
      const leafy = (c) => c[1] > c[0] + 4 && c[1] > c[2] + 4;
      for (let y = 1; y < H - 1; y++)
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          const c = at(i);
          if (!c || D.staticRegion[BASE[i]] !== r || leafy(c) || warm(c) || ROADSIDE[i]) continue;
          let near = 0, n = 0, green = false;
          for (const j of [i - 1, i + 1, i - W, i + W]) {
            const q = at(j);
            if (q && (leafy(q) || (warm(q) && lum(q) < 150))) green = true;
            if (q && D.staticRegion[BASE[j]] === r) { near += lum(q); n++; }
          }
          if (green || n < 3 || near / n - lum(c) < 14) continue;
          // fitte in lontananza, rade in primo piano (lì ci sono strade e piazze)
          // (senza cielo la foto è presa dall'alto: finestre ovunque)
          const some = HAS_SKY ? 0.32 - 0.27 * clamp((y - HY) / (0.6 * (H - HY)), 0, 1) : 0.15 - 0.03 * (y / H);
          const order = hash2(x * 3 + 1, y * 5 + 2);
          if (order < some) LAMPS.push({ i, order: order / some, phase: hash2(x + 71, y + 13) });
        }
    });

    // persone che camminano (zona "persone"): i gruppetti di pixel più scuri del pavimento
    // attorno diventano figurine in piedi, larghe un pixel e più alte da vicino. Dalla scena si tolgono (FLOOR = indice del pavimento
    // vicino) e si ridisegnano a ogni fotogramma un po' più in là.
    const PEOPLE = [];
    const FLOOR = new Map();
    const WALK = new Uint8Array(W * H); // dove si può camminare
    D.regions.forEach((name, r) => {
      if (!(CFG.people || []).includes(name)) return;
      const inZone = (i) => BASE[i] < S && D.staticRegion[BASE[i]] === r;
      const L = D.static.map(lum);
      const dark = new Uint8Array(W * H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (!inZone(i)) continue;
          WALK[i] = 1;
          let sum = 0, n = 0;
          for (let dy = -3; dy <= 3; dy++)
            for (let dx = -3; dx <= 3; dx++) {
              const X = x + dx, Y = y + dy;
              if (X < 0 || Y < 0 || X >= W || Y >= H || !inZone(Y * W + X)) continue;
              sum += L[BASE[Y * W + X]];
              n++;
            }
          // 2 = persona, 1 = alone scuro attorno: si pulisce insieme a lei
          const gap = n > 12 ? sum / n - L[BASE[i]] : 0;
          if (gap > 9) dark[i] = gap > 20 ? 2 : 1;
        }
      const seen = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) {
        if (!dark[i] || seen[i]) continue;
        const px = [], todo = [i];
        seen[i] = 1;
        while (todo.length) {
          const j = todo.pop(), x = j % W;
          px.push(j);
          for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W])
            if (k >= 0 && k < W * H && dark[k] && !seen[k]) { seen[k] = 1; todo.push(k); }
        }
        if (px.length > 90) continue; // troppo grande: è un oggetto o un'ombra
        // una figurina ogni 3 colonne della macchia: una striscia larga diventa più
        // persone staccate, mai una riga orizzontale
        const strong = px.filter((j) => dark[j] === 2);
        const cols = new Map();
        for (const j of strong) {
          const c = Math.floor((j % W) / 3);
          const best = cols.get(c);
          if (best === undefined || L[BASE[j]] < L[BASE[best]]) cols.set(c, j);
        }
        for (const j of cols.values()) {
          const hx = j % W, hy = (j / W) | 0;
          const depth = clamp((hy - HY) / (H - HY), 0, 1);
          const near = 0.45 + 0.9 * depth; // vicino = passi più lunghi
          const tall = Math.round((1.4 + 2.2 * depth + 0.8 * hash2(hx + 2, hy + 6)) * (W / 480));
          PEOPLE.push({
            x: hx,
            y: hy,
            tall: Math.max(2, tall),
            v: BASE[j],
            still: hash2(hx + 5, hy + 9) < 0.2, // qualcuno sta fermo a chiacchierare
            len: (10 + 26 * hash2(hx + 1, hy)) * near,
            speed: (1.6 + 2.6 * hash2(hx, hy + 3)) * near,
            slope: (hash2(hx + 7, hy + 2) - 0.5) * 0.9,
            phase: hash2(hx + 3, hy + 8),
            order: hash2(hx + 11, hy + 4),
          });
        }
        // pavimento sotto la persona: un pixel chiaro lì vicino
        for (const j of px) {
          const x = j % W, y = (j / W) | 0;
          for (let n = 0, R = 1; n < 60; n++) {
            if (n % 10 === 9) R++;
            const X = x + Math.round((hash2(j, n) * 2 - 1) * R), Y = y + Math.round((hash2(n, j) * 2 - 1) * R);
            const k = Y * W + X;
            if (X >= 0 && X < W && Y >= 0 && Y < H && inZone(k) && !dark[k]) { FLOOR.set(j, BASE[k]); break; }
          }
        }
      }
    });
    PEOPLE.sort((p, q) => p.y - q.y); // chi è più vicino passa davanti
    const tri = (v) => { const p = fract(v); return p < 0.5 ? 4 * p - 1 : 3 - 4 * p; }; // avanti e indietro, -1..1

    function rampAt(r, t) {
      const i = clamp(Math.floor(t), 0, r.length - 2);
      return mix(r[i], r[i + 1], clamp(t - i, 0, 1));
    }
    // quanto conservare dei dettagli di colore della foto: tutto quando il tema è
    // quello della foto, solo `detail` quando ne è lontano (es. il cielo arancione
    // del tramonto non deve restare arancione di notte)
    function detailFor(region, ramps) {
      const floor = (CFG.detail && CFG.detail[D.regions[region]]) ?? 1;
      if (floor >= 1) return 1;
      const a = ramps[region], b = PHOTO[region];
      let dist = 0;
      for (let i = 0; i < a.length; i++) dist += Math.abs(a[i][0] - b[i][0]) + Math.abs(a[i][1] - b[i][1]) + Math.abs(a[i][2] - b[i][2]);
      const near = 1 - clamp(dist / a.length / 90, 0, 1);
      return floor + (1 - floor) * near;
    }

    function grade(c, region, ramps, detail) {
      const L = PHOTO_L[region];
      const l = lum(c);
      let t = 0;
      if (l >= L[L.length - 1]) t = L.length - 1;
      else if (l > L[0])
        for (let i = 0; i < L.length - 1; i++)
          if (l <= L[i + 1]) { t = i + (l - L[i]) / Math.max(1, L[i + 1] - L[i]); break; }
      const target = rampAt(ramps[region], t);
      const ref = rampAt(PHOTO[region], t);
      const k = clamp(lum(target) / Math.max(lum(ref), 1), 0.25, 1.15) * (detail === undefined ? 1 : detail[region]);
      return [0, 1, 2].map((i) => clamp(target[i] + (c[i] - ref[i]) * k, 0, 255));
    }

    function generate(P) {
      const T = P.theme;
      // rampMix: quanto la zona resta vicina ai toni della foto (rocce controluce)
      const ramps = rampDef.map((rd, r) => {
        if (rd.derived || rd.light) return null;
        const m = (CFG.rampMix && CFG.rampMix[D.regions[r]]) || 0;
        const tr = rd.get(T);
        return m ? tr.map((c, i) => mix(c, PHOTO[r][i], m)) : tr;
      });
      const meanOf = (ramp) => [0, 1, 2].map((k) => ramp.reduce((a, c) => a + c[k], 0) / ramp.length);
      rampDef.forEach((rd, r) => {
        if (!rd.light) return;
        const src = RAMPS[rd.light];
        const a = meanOf(src.get(T)), b = meanOf(src.get(anchor));
        const night = P.night || 0;
        const dim = (1 - (1 - (rd.night ?? 1)) * night) * (1 + (rd.moon || 0) * (P.moonlight || 0));
        const ratio = [0, 1, 2].map((k) => clamp((a[k] / Math.max(b[k], 1)) * dim, 0.04, 2));
        // aria: niente nel momento della foto, poi sempre di più quando il cielo cambia
        const st = meanOf(T.sky), sa = meanOf(anchor.sky);
        const away = clamp((Math.abs(st[0] - sa[0]) + Math.abs(st[1] - sa[1]) + Math.abs(st[2] - sa[2])) / 120, 0, 1);
        const air = (rd.air || 0) * away;
        ramps[r] = PHOTO[r].map((c) => mix(c.map((v, k) => clamp(v * ratio[k], 0, 255)), T.sky[3], air));
        if (rd.keep && night > 0) {
          const k = clamp(night * 1.6, 0, 1) * (1 - 0.35 * (P.fog || 0));
          ramps[r] = ramps[r].map((c, n) => mix(c, PHOTO[r][n].map((v) => v * rd.keep), k));
        }
        if (rd.flood && night > 0) {
          // la pietra chiara prende tutta la luce, archi e fregi restano in ombra
          const k = clamp(night * 1.6, 0, 1) * (1 - 0.35 * (P.fog || 0));
          ramps[r] = ramps[r].map((c, n) => mix(c, rd.flood.map((v) => clamp(v * Math.pow(lum(PHOTO[r][n]) / 215, 1.25), 0, 255)), k));
        }
      });
      rampDef.forEach((rd, r) => {
        if (!rd.derived) return;
        const src = D.regions.indexOf(rd.derived);
        const mean = (ramp) => [0, 1, 2].map((k) => ramp.reduce((a, c) => a + c[k], 0) / ramp.length);
        const a = mean(ramps[src]), b = mean(PHOTO[src]);
        const soft = CFG.derivedSoft || 1;
        const ratio = [0, 1, 2].map((k) => clamp(Math.pow(a[k] / Math.max(b[k], 1), soft), 0.04, 2));
        ramps[r] = PHOTO[r].map((c) => c.map((v, k) => clamp(v * ratio[k], 0, 255)));
      });
      const detail = D.regions.map((_, r) => detailFor(r, ramps));
      const palette = [];
      const cycles = [];
      const add = (c) => {
        palette.push(c.map(Math.round));
        return palette.length - 1;
      };

      D.static.forEach((c, i) => add(grade(c, D.staticRegion[i], ramps, detail)));

      const px = new Uint8Array(BASE);
      const PX = W / 480; // misure pensate per 480 px, scalate alla larghezza della scena
      const isSky = (i) => BASE[i] < SKY_N;
      const sunOff = P.sun.y < -16; // sole fuori dall'inquadratura (alto o dietro)

      // bagliore attorno al sole: colori di cielo "scaldati", applicati con un retino
      const G = P.glow;
      const glowAmt = (sunOff && G.x === P.sun.x ? 0 : G.amount) * (CFG.glowScale ?? 1);
      if (glowAmt > 0.01) {
        const GLOW0 = palette.length;
        const warm = mix(T.sun[1], T.sky[4], 0.4);
        for (let k = 0; k < SKY_N; k++) add(mix(palette[k], warm, clamp(glowAmt * 0.9, 0, 0.6)));
        for (let y = 0; y < HY; y++)
          for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (!isSky(i)) continue;
            const dx = (x - G.x) / W, dy = (y - G.y) / H;
            const g = Math.exp(-Math.sqrt(dx * dx + dy * dy * 2.2) * 4.5);
            const bay = (((x & 3) * 4 + (y & 3) * 7 + ((x ^ y) & 3) * 3) % 16) / 16;
            if (g > 0.15 + bay * 0.7) px[i] = GLOW0 + px[i];
          }
      }

      // stelle
      const STAR_N = 16;
      const STAR0 = palette.length;
      {
        const base = mix(T.sky[0], T.sky[1], 0.5);
        for (let k = 0; k < STAR_N; k++) {
          const w = Math.cos((2 * Math.PI * k) / STAR_N);
          add(mix(base, [255, 250, 235], clamp(0.5 + 0.3 * w + (k === 0 ? 0.2 : 0), 0, 1) * P.stars));
        }
        cycles.push({ low: STAR0, high: STAR0 + STAR_N - 1, rate: 2.5, reverse: false });
        if (P.stars > 0.02) {
          const rand = rng(4242);
          const count = Math.round(240 * PX * PX * P.stars);
          for (let n = 0; n < count; n++) {
            const x = Math.floor(rand() * W);
            const y = Math.floor(Math.pow(rand(), 1.5) * HY * 0.9);
            const i = y * W + x;
            if (isSky(i) && BASE[i] < SKY_N * 0.75) px[i] = STAR0 + Math.floor(rand() * STAR_N);
          }
        }
      }

      // sole e luna, solo sul cielo (passano dietro monti e nuvole)
      const clearSky = (i) => isSky(i) && (CFG.clearSkyAll || BASE[i] < SKY_N - 4 || i >= (HY - Math.round(28 * PX)) * W);
      const SUN = add(T.sun[0]);
      const SUN_RIM = add(T.sun[1]);
      const overIdx = new Set((CFG.sunOver || []).map((n) => D.regions.indexOf(n)));
      // sole e luna stanno sopra il cielo e dietro tutto il resto; solo se la scena non ha
      // cielo (tutta "terra") si disegnano comunque, per vederli sempre
      const sunAll = CFG.sunAny && !HAS_SKY;
      const sunCan = (i) => sunAll || clearSky(i) || (BASE[i] < S && overIdx.has(D.staticRegion[BASE[i]]));
      const showSun = !CFG.hideSun;
      // nebbia: il sole è una palla sfocata, più grande e smorta, con il bordo a retino
      const SUN_FOG = P.sun.fog ? add(mix(T.sun[0], T.cloud[1], 0.4)) : -1;
      const SUN_FOG2 = P.sun.fog ? add(mix(T.sun[1], T.cloud[1], 0.65)) : -1;
      if (showSun && P.sun.visible && !sunOff && P.sun.fog) {
        const r = CFG.sunR * 1.5;
        for (let y = Math.floor(P.sun.y - r - 2); y <= P.sun.y + r + 2; y++)
          for (let x = Math.floor(P.sun.x - r - 2); x <= P.sun.x + r + 2; x++) {
            if (x < 0 || x >= W || y < 0 || y >= HY) continue;
            const i = y * W + x;
            if (!sunCan(i)) continue;
            const d = Math.hypot(x - P.sun.x, y - P.sun.y) / r;
            const bay = ([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5][(y & 3) * 4 + (x & 3)] + 0.5) / 16;
            if (d < 0.45 + bay * 0.3) px[i] = SUN_FOG;
            else if (d < 0.8 + bay * 0.4) px[i] = SUN_FOG2;
          }
      } else if (showSun && P.sun.visible && !sunOff) {
        const r = CFG.sunR;
        for (let y = P.sun.y - r - 1; y <= P.sun.y + r + 1; y++)
          for (let x = P.sun.x - r - 1; x <= P.sun.x + r + 1; x++) {
            if (x < 0 || x >= W || y < 0 || y >= HY) continue;
            const i = y * W + x;
            if (!sunCan(i)) continue;
            const d = Math.hypot(x - P.sun.x, y - P.sun.y);
            if (d < r - 1) px[i] = SUN;
            else if (d < r + 0.4) px[i] = SUN_RIM;
          }
      }
      const MOON = add([244, 241, 220]);
      const MOON_DARK = add(mix(T.sky[1], [244, 241, 220], 0.14));
      if (showSun && P.moon.visible) {
        const mr = CFG.moonR;
        const k = Math.cos(2 * Math.PI * P.moon.phase);
        const waxing = P.moon.phase < 0.5;
        for (let y = -mr - 1; y <= mr + 1; y++)
          for (let x = -mr - 1; x <= mr + 1; x++) {
            const dx = x / mr, dy = y / mr;
            const X = P.moon.x + x, Y = P.moon.y + y;
            if (dx * dx + dy * dy > 1 || X < 0 || X >= W || Y < 0 || Y >= HY) continue;
            const i = Y * W + X;
            if (!sunAll && !clearSky(i) && !(px[i] >= STAR0 && px[i] < STAR0 + STAR_N)) continue;
            const term = k * Math.sqrt(1 - dy * dy);
            px[i] = (waxing ? dx > term : -dx > term) ? MOON : MOON_DARK;
          }
      }

      // nuvole: con il sereno non ci sono; più il cielo è coperto, più compaiono,
      // prima le parti dense e poi i bordi sfrangiati (con un retino)
      if (CLOUDS && P.cloud > 0.12) {
        const cover = clamp((P.cloud - 0.12) / 0.7, 0, 1);
        const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
        for (let i = 0; i < W * H; i++) {
          const b = CLOUDS[i];
          if (!b) continue;
          const x = i % W, y = (i / W) | 0;
          const bay = BAY[(y & 3) * 4 + (x & 3)] / 16 - 0.5;
          if ((b & 15) / 15 > 1.02 - cover + bay * 0.3) px[i] = D.cloudBase + (b >> 4);
        }
      }

      // zone animate: ogni tono della foto diventa una gamma che cicla
      const rough = P.rough;
      const toneStart = [];
      const toneLen = [];
      D.cycle.forEach((c, t) => {
        const region = D.cycleRegion[t];
        const cp = CFG.cycle[D.regions[region]];
        const base = grade(c, region, ramps, detail);
        const top = ramps[region][ramps[region].length - 1];
        const tones = D.cycleRegion.filter((r) => r === region).length;
        const first = D.cycleRegion.indexOf(region);
        const wl = tones > 1 ? (t - first) / (tones - 1) : 0.5; // 0 = scuro, 1 = chiaro
        // shadeTo: nel ventre dell'onda il tono va verso un'altra zona (la schiuma
        // "sparisce" nell'acqua), altrimenti si scurisce del 20%
        const dark = cp.shadeTo
          ? ramps[D.regions.indexOf(cp.shadeTo)][cp.shadeIdx ?? 1]
          : base.map((v) => v * 0.8);
        const start = palette.length;
        const n = cp.n || N;
        if (cp.swash) {
          // battigia: arriva la schiuma bianca, poi sabbia bagnata che si asciuga
          const white = T.cloud[0]; // il bianco della luce del momento
          const wet = mix(base.map((v) => v * 0.7), ramps[D.regions.indexOf('water')].slice(-1)[0], 0.25);
          for (let k = 0; k < n; k++) {
            const f = k / n;
            add(f < 0.12 ? mix(base, white, 0.95)
              : f < 0.32 ? mix(white, wet, (f - 0.12) / 0.2)
              : mix(wet, base, clamp((f - 0.3) / 0.55, 0, 1)));
          }
          cycles.push({ low: start, high: start + n - 1, rate: cp.rate, reverse: false });
          toneStart.push(start);
          toneLen.push(n);
          return;
        }
        if (cp.caps) {
          // acqua che scorre (come nei mari di Ferrari): ogni tono passa da una
          // punta bianca a una scia chiara che si spegne nel colore del mare
          const capRamp = ramps[D.regions.indexOf(cp.capsTo)];
          const cap = cp.white ? T.cloud[0] : capRamp[capRamp.length - 1];
          // toBase: la schiuma "riposa" sul tono più chiaro dell'acqua (niente stacco)
          const rest = cp.toBase ? mix(base, ramps[D.regions.indexOf(cp.toBase)].slice(-1)[0], 0.7) : base;
          const a = clamp(cp.caps * (0.55 + 0.45 * rough), 0, 1);
          const glowLen = cp.glowLen || 0.35;
          for (let k = 0; k < n; k++) {
            const f = k / n;
            const glow = Math.max(0, 1 - f / glowLen);
            add(k === 0 ? mix(rest, cap, a) : mix(rest, cap, a * 0.45 * glow * glow));
          }
          cycles.push({ low: start, high: start + n - 1, rate: cp.rate, reverse: false });
          toneStart.push(start);
          toneLen.push(n);
          return;
        }
        for (let k = 0; k < n; k++) {
          const w = Math.cos((2 * Math.PI * k) / n);
          add(w > 0
            ? mix(base, top, clamp(Math.pow(w, cp.crestPow) * (cp.crest[0] + cp.crest[1] * wl) * rough, 0, 1))
            : mix(base, dark, clamp(-w * (cp.trough[0] + cp.trough[1] * wl) * rough, 0, 1)));
        }
        cycles.push({ low: start, high: start + n - 1, rate: cp.rate, reverse: false });
        toneStart.push(start);
        toneLen.push(n);
      });

      // scia di luce sotto il sole (o la luna) basso
      const GLIT = palette.length;
      for (let k = 0; k < N; k++) {
        const w = Math.cos((2 * Math.PI * k) / N);
        add(w > 0 ? mix(T.glit[0], T.glit[1], Math.pow(w, 5)) : mix(T.glit[0], T.glit[2], -w * 0.55));
      }
      cycles.push({ low: GLIT, high: GLIT + N - 1, rate: 7, reverse: false });
      const GA = sunOff && P.glitter.x === P.sun.x ? 0 : P.glitter.amount;
      const GD = CFG.glitter ? CFG.glitter.depth : 1; // 0 = niente scia (nessuna acqua)
      const GWD = (CFG.glitter && CFG.glitter.width) || 1;

      for (let y = HY - 4; y < H; y++) {
        const d = clamp((y - HY + 0.5) / (H - HY), 0, 1);
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          const v = BASE[i];
          if (v < S) continue;
          let p = PHASE[i];
          let start = toneStart[v - S];
          let steps = toneLen[v - S];
          if (GA > 0.02 && d < GD) {
            const gdx = Math.abs(x - P.glitter.x);
            const fade = GD < 1 ? 1 - Math.pow(d / GD, 2) : 1;
            const hw = PX * (4 + 50 * d) * GWD * fade * (0.5 + 0.9 * noise2(x * 0.04, y * 0.3)) * (0.4 + 0.6 * GA);
            if (gdx < hw) {
              const len = 2 + Math.floor(d * 5);
              const cell = Math.floor((x + hash2(7, y) * 8) / len);
              if (hash2(cell, y) < (0.12 + 0.6 * (1 - gdx / hw)) * GA) {
                start = GLIT;
                steps = N;
                p += hash2(cell + 13, y) * 0.6;
              }
            }
          }
          px[i] = start + Math.floor(fract(p) * steps);
        }
      }

      // sole e luna nell'acqua ferma: la scia come nel mare di Cofete, più il disco specchiato
      const mirrors = REFLECT.map((R) => {
        const moon = !P.sun.visible && P.moon.visible;
        const body = moon ? { ...P.moon, r: CFG.moonR } : { ...P.sun, r: CFG.sunR };
        const out = { R, glints: [], disc: [] };
        // striscia d'acqua bassa: il disco intero non ci starebbe quando il sole è alto
        const low = H - R.top < 5 * CFG.sunR;
        if (!showSun || !body.visible || body.fog || (!moon && sunOff)) return out;
        // dietro un palazzo non si riflette: conta quanta parte del disco si vede
        let seen = 0, all = 0;
        for (let y = -body.r; y <= body.r; y++)
          for (let x = -body.r; x <= body.r; x++) {
            if (x * x + y * y > body.r * body.r) continue;
            all++;
            const X = body.x + x, Y = body.y + y;
            if (X >= 0 && X < W && Y >= 0 && Y < HY && sunCan(Y * W + X)) seen++;
          }
        seen /= all;
        // col sole a picco la scia del mare si spegne; qui serve, o resta un disco nudo
        const high = low && !moon && GA <= 0.02 ? 0.5 * (1 - 0.95 * P.cloud) * (1 - P.fog) : 0;
        const ga = (high || GA) * seen;
        const gx = high ? body.x : P.glitter.x;
        if (GD <= 0 || seen < 0.05) return out;
        if (ga > 0.02)
          for (const i of R.list) {
            const x = i % W, y = (i / W) | 0;
            const d = (y - R.top + 0.5) / (H - R.top);
            if (d >= GD) continue;
            const gdx = Math.abs(x - gx);
            const fade = GD < 1 ? 1 - Math.pow(d / GD, 2) : 1;
            const hw = PX * (4 + 34 * d) * GWD * fade * (0.5 + 0.9 * noise2(x * 0.04, y * 0.3)) * (0.4 + 0.6 * ga);
            if (gdx >= hw) continue;
            const cell = Math.floor((x + hash2(7, y) * 8) / (2 + Math.floor(d * 5)));
            // sul riflesso dell'edificio arrivano solo pochi luccichii
            const some = (0.1 + 0.5 * (1 - gdx / hw)) * ga * (R.sky[i] ? 1 : 0.35);
            if (hash2(cell, y) < some) out.glints.push(i, GLIT + Math.floor(fract(hash2(cell + 13, y) * 0.6 + hash2(cell, 5) * 0.4) * N));
          }
        // disco specchiato: l'altezza sull'orizzonte si ribalta nell'acqua
        const water = ramps[R.r][ramps[R.r].length - 1];
        // nell'acqua bassa è un po' schiacciato e resta sempre intero, staccato dal bordo
        const ry = low ? Math.round(body.r * 0.7) : body.r;
        const span = low ? H - R.top - ry - 4 : H - R.top;
        const my = Math.round(R.top + ((R.top - body.y) * span) / R.top);
        const room = palette.length + 2 <= 240;
        const core = moon ? [244, 241, 220] : T.sun[0], edge = moon ? null : T.sun[1];
        const A = room ? add(mix(core, water, 0.12)) : moon ? MOON : SUN;
        const B = room ? add(edge ? mix(edge, water, 0.3) : mix(core, water, 0.8)) : moon ? MOON_DARK : SUN_RIM;
        const k = Math.cos(2 * Math.PI * (P.moon.phase || 0)), waxing = P.moon.phase < 0.5;
        for (let y = -ry; y <= ry; y++)
          for (let x = -body.r; x <= body.r; x++) {
            const dx = x / body.r, dy = y / ry, q = dx * dx + dy * dy;
            if (q > 1) continue;
            const term = k * Math.sqrt(1 - dy * dy);
            const lit = moon ? (waxing ? dx > term : -dx > term) : q < 0.75;
            out.disc.push(body.x + x, my + y, lit ? A : B);
          }
        if (R.round) out.rows = [my - ry, my + ry];
        out.low = low;
        return out;
      });

      // luci: finestre e lampioni accesi quando fa buio. Luccicano come le stelle, ma in
      // giallo: un lampo quasi bianco, poi oro, ambra e quasi spenta. Due gruppi con
      // ritmi diversi, e ogni luce parte da un punto a caso: non vanno mai a tempo
      const LIT = []; // pixel che fanno luce adesso: sono quelli che si specchiano nell'acqua
      const LAMP_N = Math.min(6, (256 - palette.length) >> 1); // passi per gruppo
      if (LAMPS.length && P.night > 0.02 && LAMP_N >= 3) {
        const LAMP0 = palette.length;
        const veil = mix(T.sky[3], T.cloud[1], 0.5);
        // le finestre intere respirano piano, senza lampi: sono stanze, non lucine
        const calm = (CFG.windows || []).length > 0;
        const DIM = calm ? [196, 128, 52] : [104, 64, 26];
        const GOLD = calm ? [240, 172, 78] : [255, 190, 60];
        const FLASH = calm ? [255, 208, 124] : [255, 250, 214];
        for (const rate of calm ? [1.3, 0.8] : [4.2, 2.6]) {
          const low = palette.length;
          for (let k = 0; k < LAMP_N; k++) {
            const w = Math.cos((2 * Math.PI * k) / LAMP_N);
            const c = w > 0 ? mix(GOLD, FLASH, w * w) : mix(GOLD, DIM, -w);
            add(mix(c, veil, (P.fog || 0) * 0.45));
          }
          cycles.push({ low, high: low + LAMP_N - 1, rate, reverse: false });
        }
        for (const l of LAMPS) if (l.order < P.night) LIT.push(l.i), px[l.i] = LAMP0 + Math.floor(l.phase * LAMP_N * 2);
      }

      // nuvole in pixel art (nuvoloso): 4 colori che seguono la luce dell'ora;
      // ogni fotogramma vengono ridisegnate spostate di qualche pixel verso sinistra
      let overlay = null;
      // auto: tre gamme che ruotano (rotonda, verso di noi, in allontanamento)
      let cars = null;
      if (ROAD.length && palette.length + 3 * CAR_N <= 256) {
        // i colori delle auto della foto: quasi tutte bianche, nere e grigie
        const PAINT = [
          [232, 234, 238], [34, 36, 44], [196, 200, 208], [46, 52, 66], [0, 0, 0],
          [228, 230, 236], [30, 32, 38], [168, 48, 42], [206, 208, 214], [52, 70, 108],
          [38, 40, 48], [230, 232, 236], [120, 126, 138], [190, 154, 44],
        ];
        const now = meanOf(T.cloud), ref = meanOf(anchor.cloud);
        const night = P.night || 0;
        const light = [0, 1, 2].map((k) => clamp(now[k] / Math.max(ref[k], 1), 0.05, 1.1) * (1 - 0.5 * night));
        // fari: si accendono al tramonto e con la nebbia fitta
        const on = clamp(Math.max(night * 2.5, ((P.fog || 0) - 0.4) * 3), 0, 1);
        const HEAD = [255, 246, 214], TAIL = [255, 46, 30];
        let sum = [0, 0, 0];
        for (const r of ROAD) { const c = palette[CLEAN.get(r.i) ?? BASE[r.i]]; for (let k = 0; k < 3; k++) sum[k] += c[k]; }
        const road = sum.map((v) => v / ROAD.length);
        cars = CAR_SEQ.map((seq, k) => {
          const low = palette.length;
          const rate = [5, 6, 5.5][k];
          seq.forEach((s) => {
            if (!s) return add(road);
            const body = PAINT[s[0] % PAINT.length].map((v, q) => v * light[q] * (s[1] === 1 ? 0.88 : 1));
            // verso di noi si vedono i fari bianchi, in allontanamento quelli rossi
            const lamp = s[1] === 2 ? (k === 2 ? null : HEAD) : s[1] === 0 ? (k === 1 ? null : TAIL) : k === 1 ? [190, 170, 130] : k === 2 ? [150, 24, 18] : null;
            add(lamp ? mix(body, lamp, on) : body);
          });
          cycles.push({ low, high: low + CAR_N - 1, rate, reverse: false });
          return { low, rate, seq };
        });
        CLEAN.forEach((v, i) => { if (px[i] === BASE[i]) px[i] = v; }); // non copre i lampioni accesi
      }
      // persone: di giorno 7 su 10 di quelle della foto, di notte 1 su 10
      const crowd = PEOPLE.filter((p) => p.order >= 0.3 + 0.6 * (P.night || 0));
      FLOOR.forEach((v, i) => (px[i] = v));
      if (P.sprites && global.PixClouds) {
        const tones = [
          mix(T.cloud[2], [36, 44, 84], 0.55).map((v) => v * 0.75), // 1 contorno
          mix(T.cloud[2], [36, 44, 84], 0.18), // 2 fondo in ombra
          mix(T.cloud[0], T.cloud[2], 0.42), // 3 grigio chiaro
          T.cloud[0], // 4 bianco
        ];
        // se la palette è piena (scene con tanti colori) usa i colori fissi più vicini
        let TONE;
        if (palette.length + 4 <= 256) TONE = tones.map((c) => add(c));
        else {
          const cyc = new Uint8Array(256);
          for (const c of cycles) for (let k = c.low; k <= c.high; k++) cyc[k] = 1;
          TONE = tones.map((c) => {
            let best = 0, bd = Infinity;
            palette.forEach((p, k) => {
              if (cyc[k]) return;
              const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
              if (d < bd) { bd = d; best = k; }
            });
            return best;
          });
        }
        overlay = (t, buf, speed) => {
          for (const c of SPRITES) {
            const span = W + c.w;
            // velocità in pixel al secondo: le nuvole grandi (più vicine) vanno più svelte
            const off = c.move ? Math.floor((t / 1000) * c.speed * (speed || 1)) : 0;
            const x0 = (((Math.round(c.x * W) + c.w - off) % span) + span) % span - c.w;
            const y0 = Math.round(c.y * H);
            for (let y = 0; y < c.h; y++) {
              const Y = y0 + y;
              if (Y < 0 || Y >= H) continue;
              for (let x = 0; x < c.w; x++) {
                const v = c.data[y * c.w + x];
                const X = x0 + x;
                if (!v || X < 0 || X >= W) continue;
                const i = Y * W + X;
                buf[i] = TONE[v - 1]; // davanti a tutto: sfondo, sole e luna
              }
            }
          }
        };
      }

      if (FLAGS.length) {
        // pieghe: ogni colore del telo ha una versione in luce e una in ombra (se c'è posto)
        const LIGHT = new Map(), DARK = new Map();
        const tones = new Set();
        for (const F of FLAGS) F.cloth.forEach((v, i) => { if (v) tones.add(px[i]); });
        if (palette.length + tones.size * 2 <= 256)
          for (const k of tones) {
            const c = palette[k];
            LIGHT.set(k, add(c.map((v) => Math.min(255, v * 1.16 + 5))));
            DARK.set(k, add(c.map((v) => v * 0.74)));
          }
        const over = overlay;
        overlay = (t, buf, speed, now = t) => {
          const sec = (now / 1000) * (speed || 1), TAU = 2 * Math.PI;
          for (const F of FLAGS) {
            const w = F.x1 - F.x0 + 1;
            F.behind.forEach((j, i) => (buf[i] = px[j]));
            for (let n = 0; n < w; n++) {
              const s = (n + 0.5) / w; // 0 = asta, 1 = lato libero
              const a = TAU * (F.rate * sec - 1.15 * s), b = TAU * (F.rate * 1.7 * sec - 2.1 * s + 0.3);
              const grow = Math.pow(s, 0.7);
              const dy = Math.round(F.amp * grow * (0.76 * Math.sin(a) + 0.24 * Math.sin(b)));
              const fold = grow * (0.76 * Math.cos(a) + 0.24 * Math.cos(b));
              // quando si piega il telo sembra un po' più corto
              const m = Math.floor((n + 0.5) * (1 + 0.035 * (1 + Math.sin(TAU * F.rate * 0.5 * sec))));
              if (m >= w) continue;
              const X = F.pole > 0 ? F.x0 + n : F.x1 - n, from = F.pole > 0 ? F.x0 + m : F.x1 - m;
              const tone = fold > 0.36 ? LIGHT : fold < -0.36 ? DARK : null;
              for (let y = F.y0; y <= F.y1; y++) {
                const i = y * W + from, Y = y + dy;
                if (!F.cloth[i] || Y < 0 || Y >= H) continue;
                buf[Y * W + X] = (tone && tone.get(px[i])) ?? px[i];
              }
            }
          }
          if (over) over(t, buf, speed, now);
        };
      }
      if (palette.length > 256) throw new Error('Palette troppo grande: ' + palette.length);
      const USED = palette.length;
      while (palette.length < 256) palette.push([0, 0, 0]);
      if (crowd.length) {
        const clouds = overlay;
        overlay = (t, buf, speed) => {
          const sec = (t / 1000) * (speed || 1);
          for (const p of crowd) {
            // la posizione di partenza è quella della foto
            const go = p.still ? 0 : (tri(p.phase + (sec * p.speed) / (4 * p.len)) - tri(p.phase)) * p.len;
            const dx = Math.round(go), dy = Math.round(go * p.slope);
            const X = p.x + dx, foot = p.y + dy;
            if (X < 0 || X >= W || foot < 0 || foot >= H || !WALK[foot * W + X]) continue;
            for (let k = 0; k < p.tall && foot - k >= 0; k++) buf[(foot - k) * W + X] = p.v;
          }
          if (clouds) clouds(t, buf, speed);
        };
      }
      if (cars) {
        const over = overlay;
        // la tavolozza ruota da sola; qui si decide solo dove si vede l'auto e dove
        // l'asfalto. `now` è l'ora della tavolozza (nell'editor le nuvole hanno la loro)
        overlay = (t, buf, speed, now = t) => {
          const step = cars.map((c) => Math.floor(((now / 1000) * c.rate * speed) % CAR_N));
          for (const r of ROAD) {
            const c = cars[r.kind];
            const j = (r.slot - step[r.kind] + CAR_N) % CAR_N;
            if (c.seq[j] || c.seq[(j - 1 + CAR_N) % CAR_N]) buf[r.i] = c.low + r.slot;
          }
          if (over) over(t, buf, speed, now);
        };
      }
      // ogni luce accesa lascia nell'acqua una scia verticale, capovolta rispetto alla riva
      const trails = new Map();
      if (REFLECT.some((R) => R.mirrorLights) && (P.night || 0) > 0.02) {
        // insegne e quadranti illuminati: accesi quando è quasi buio
        if (P.night > 0.35) rampDef.forEach((rd, r) => {
          if (rd.keep) for (let i = 0; i < W * H; i++) if (BASE[i] < S && D.staticRegion[BASE[i]] === r) LIT.push(i);
        });
        const u = W / 480;
        for (const R of REFLECT) {
          const m = R.mirrorLights;
          if (!m) continue;
          const best = new Map();
          for (const i of LIT) {
            const x = i % W, y = (i / W) | 0, b = m.shore(x), d = b - y;
            if (b < 0 || d <= 0) continue;
            const c = b + d * m.k, up = 1.5 * u, down = (7 + 0.17 * d) * u;
            for (let Y = Math.max(R.top, Math.ceil(c - up)); Y <= Math.min(H - 1, c + down); Y++) {
              const j = Y * W + x, f = Y < c ? 1 - (c - Y) / (up + 1) : 1 - (Y - c) / (down + 1);
              if (!R.zone[j]) continue;
              const old = best.get(j);
              if (!old || old.f < f) best.set(j, { x, Y, f, src: i });
            }
          }
          trails.set(R, [...best.values()]);
        }
      }
      if (mirrors.length) {
        const over = overlay;
        overlay = (t, buf, speed, now = t) => {
          const sec = (now / 1000) * (speed || 1);
          for (const { R, glints, disc, rows, low } of mirrors) {
            const shift = new Int16Array(H);
            if (!R.move) for (let y = R.top; y < H; y++) shift[y] = Math.round(R.sway(y, sec));
            if (R.move) {
              for (const i of R.list) {
                const [dx, dy] = R.move(i, sec);
                const y = (i / W) | 0, x = i - y * W;
                const j = clamp(y + dy, 0, H - 1) * W + clamp(x + dx, 0, W - 1);
                if (R.zone[j]) buf[i] = px[j];
              }
            } else for (const i of R.list) {
              const y = (i / W) | 0, x = i - y * W;
              const j = y * W + clamp(x + shift[y], 0, W - 1);
              if (R.zone[j]) buf[i] = px[j];
            }
            // le onde spezzano la scia in lineette che si spostano; il colore è quello della
            // luce vera in quel momento, quindi scintillano insieme
            for (const q of trails.get(R) || []) {
              const n = noise2(q.x * 0.22, q.Y * 0.85 - sec * 1.5);
              if (n > 0.24 + 0.68 * R.mirrorLights.amount * q.f) continue;
              const near = (q.Y - R.top) / (H - R.top);
              const X = q.x + Math.round((0.45 + 0.75 * near) * (W / 480) * Math.sin(q.Y * 0.9 + sec * 2.1 + q.x * 0.05));
              for (let w = 0; w < (n < 0.3 && near > 0.25 ? 2 : 1); w++) {
                const j = q.Y * W + X + w;
                if (X + w >= 0 && X + w < W && R.zone[j]) buf[j] = px[q.src];
              }
            }
            for (let k = 0; k < glints.length; k += 2) buf[glints[k]] = glints[k + 1];
            // disco fermo al suo posto: ondeggiano solo le sue righe, col ritmo dell'acqua. Lo
            // spostamento medio si toglie, altrimenti scivolerebbe tutto da un lato all'altro
            if (rows) {
              const sw = [];
              for (let y = rows[0]; y <= rows[1]; y++) sw.push(y < R.top ? 0 : R.sway(y, sec) * 0.6);
              const mean = sw.reduce((a, b) => a + b, 0) / sw.length;
              const mid = (rows[0] + rows[1]) / 2, half = (rows[1] - rows[0]) / 2 || 1;
              for (let k = 0; k < disc.length; k += 3) {
                const y = disc[k + 1], x = disc[k] - Math.round(sw[y - rows[0]] - mean);
                // le increspature lo tagliano in lineette, di più verso i bordi
                if (low && noise2(x * 0.14, y * 0.95 - sec * 1.1) > 0.8 - 0.34 * Math.abs(y - mid) / half) continue;
                if (x >= 0 && x < W && y >= R.top && y < H && R.sky[y * W + x]) buf[y * W + x] = disc[k + 2];
              }
              continue;
            }
            // onde in un'altra direzione: ogni pixel d'acqua guarda quale punto del disco gli
            // tocca (spostando i punti del disco resterebbero buchi)
            if (R.move && disc.length) {
              const at = new Map();
              let x0 = W, x1 = 0, y0 = H, y1 = 0;
              for (let k = 0; k < disc.length; k += 3) {
                at.set(disc[k + 1] * 4096 + disc[k], disc[k + 2]);
                x0 = Math.min(x0, disc[k]); x1 = Math.max(x1, disc[k]);
                y0 = Math.min(y0, disc[k + 1]); y1 = Math.max(y1, disc[k + 1]);
              }
              const pad = Math.ceil(R.amp) + 1;
              for (let y = Math.max(R.top, y0 - pad); y <= Math.min(H - 1, y1 + pad); y++)
                for (let x = Math.max(0, x0 - pad); x <= Math.min(W - 1, x1 + pad); x++) {
                  const i = y * W + x;
                  if (!R.sky[i]) continue;
                  const [dx, dy] = R.move(i, sec);
                  const c = at.get((y + dy) * 4096 + x + dx);
                  if (c !== undefined) buf[i] = c;
                }
            } else for (let k = 0; k < disc.length; k += 3) {
              const y = disc[k + 1];
              if (y < R.top || y >= H) continue;
              const x = disc[k] - shift[y];
              if (x >= 0 && x < W && R.sky[y * W + x]) buf[y * W + x] = disc[k + 2];
            }
          }
          if (over) over(t, buf, speed, now);
        };
      }
      // barche che navigano: passano da un lato all'altro e poi ricompaiono. I colori
      // seguono la luce dell'ora; col buio si accendono cabina, testa d'albero e fanali
      // (rosso a sinistra, verde a destra), che lasciano una scia tremolante nell'acqua
      if (CFG.boats && USED + 18 <= 256) {
        palette.length = USED; // i colori delle barche al posto di quelli vuoti
        const now = meanOf(T.cloud), ref = meanOf(anchor.cloud);
        const night = P.night || 0;
        const tint = [0, 1, 2].map((k) => clamp(now[k] / Math.max(ref[k], 1), 0.05, 1.1));
        const mean = (tint[0] + tint[1] + tint[2]) / 3;
        // meno tinta del cielo (al tramonto si staccano dall'acqua) e mai del tutto nere
        const light = tint.map((v, k) => Math.max((v * 0.6 + mean * 0.4) * (1 - 0.35 * night), [0.36, 0.4, 0.54][k]));
        const on = clamp(Math.max(night * 2.5, ((P.fog || 0) - 0.4) * 3), 0, 1);
        const lit = (c, lamp) => add(mix(c.map((v, k) => v * light[k]), lamp, on));
        const day = (c) => add(c.map((v, k) => v * light[k]));
        const wr = REFLECT.length ? ramps[REFLECT[0].r] : [[40, 70, 90], [120, 160, 180]];
        const C = {
          w: day([236, 238, 232]), g: day([92, 132, 150]), r: day([176, 52, 46]), h: day([34, 40, 50]),
          b: day([38, 78, 132]), k: day([54, 56, 62]), o: day([140, 98, 60]), s: day([244, 236, 214]), p: day([206, 112, 62]),
          G: lit([92, 132, 150], [255, 208, 112]), L: lit([210, 212, 208], [255, 246, 214]),
          red: lit([120, 60, 56], [255, 60, 44]), green: lit([64, 104, 80], [70, 255, 140]),
        };
        const SHADE = add(mix(wr[0], [0, 0, 0], 0.25));
        const FOAM = add(mix(wr[wr.length - 1], T.cloud[0], 0.45));
        const WARM = add(mix(wr[1], [255, 200, 104], 0.75));
        while (palette.length < 256) palette.push([0, 0, 0]);
        const u = Math.max(1, Math.round(W / 480));
        const fleet = (CFG.boats.sail || []).map((b) => {
          const art = BOATS[b.kind] || BOATS.barchetta;
          return { art, w: art[0].length * u, h: art.length * u, y: Math.round(b.y * H), v: b.speed * (W / 480), at: b.at || 0, left: b.speed < 0 };
        }).sort((a, b) => a.y - b.y); // le più vicine davanti
        const moored = (CFG.boats.moored || []).map(([x, y]) => [Math.round(x * W), Math.round(y * H)]);
        const over = overlay;
        overlay = (t, buf, speed, now2 = t) => {
          if (over) over(t, buf, speed, now2);
          const sec = (now2 / 1000) * (speed || 1);
          const put = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = c; };
          // scia di una luce nell'acqua: lineette che si spezzano e si spostano
          const streak = (x, y, len, c, wide) => {
            for (let k = 0; k < len; k++) {
              if (noise2(x * 0.31, (y + k) * 0.8 - sec * 1.6) > 0.72 - 0.4 * (k / len)) continue;
              const X = x + Math.round((0.4 + (1.4 * k) / len) * Math.sin((y + k) * 0.9 + sec * 2.2 + x * 0.07));
              for (let q = 0; q < wide; q++) put(X + q, y + k, c);
            }
          };
          for (const b of fleet) {
            const run = W + b.w + 60 * u;
            const go = (((b.at * run + sec * b.v) % run) + run) % run;
            const x0 = Math.round(go) - b.w - 30 * u;
            const near = clamp((b.y - HY) / (H - HY), 0, 1);
            const y0 = b.y - b.h + (near > 0.3 ? Math.round(0.5 + 0.5 * Math.sin(sec * 1.1 + b.at * 9)) : 0);
            // ombra dello scafo e scia bianca dietro la poppa
            const deep = Math.round(1 + 4 * near) * u;
            for (let k = 0; k < deep; k++)
              for (let x = 2 + k; x < b.w - 2 - k; x++)
                if (noise2((x0 + x) * 0.2, (b.y + k) * 0.9 - sec * 1.3) < 0.74 - 0.35 * (k / deep)) put(x0 + x, y0 + b.h + k, SHADE);
            const tail = Math.round(b.w * (0.5 + 0.5 * near));
            for (let k = 0; k < tail; k++) {
              const x = b.left ? x0 + b.w - 1 + k : x0 - k;
              const f = k / tail;
              if (hash2(Math.floor((b.left ? go - k : go + k) / 2), 3) < 0.85 - 0.75 * f) put(x, y0 + b.h - 1 + Math.round(f * 2 * near), FOAM);
              if (near > 0.3 && hash2(Math.floor(go / 2) + k, 8) < 0.45 - 0.45 * f) put(x, y0 + b.h + Math.round(f * 3 * near), FOAM);
            }
            for (let y = 0; y < b.h; y++) {
              const row = b.art[(y / u) | 0];
              for (let x = 0; x < b.w; x++) {
                const ch = row[((b.left ? b.w - 1 - x : x) / u) | 0];
                if (!ch || ch === '.') continue;
                // a prua il fanale del lato che si vede: verde se va a destra, rosso a sinistra
                const c = ch === 'V' ? (b.left ? C.red : C.green) : ch === 'A' ? C.L : C[ch];
                put(x0 + x, y0 + y, c);
                if (on > 0.3 && y0 + y < b.y + 2) {
                  const len = Math.round((3 + 13 * near) * u);
                  if (ch === 'G' && row !== b.art[((y / u) | 0) + 1] && x % (2 * u) === 0) streak(x0 + x, y0 + b.h, len, WARM, 1);
                  else if (ch === 'V' || ch === 'L') streak(x0 + x, y0 + b.h, len, c, u);
                }
              }
            }
          }
          // barche ferme della foto: solo la lanterna
          if (on > 0.3) for (const [x, y] of moored) { put(x, y, C.L); put(x + 1, y, C.G); streak(x, y + 4 * u, 6 * u, WARM, u); }
        };
      }
      return { width: W, height: H, pixels: px, palette, cycles, overlay };
    }

    return {
      day,
      place: CFG.place,
      geo: D.geo || CFG.geo || null, // luogo per meteo, ora e sole
      generate,
      info: { W, H, HY },
      themeOverride,
      sunPos: (s, alt) => CFG.sunPos(s, alt, D),
      moonPos: (n) => CFG.moonPos(n, D),
      setClouds,
      defaultClouds,
    };
  }

  // ---------- elenco delle foto e caricamento ----------
  const LIST = Array.isArray(global.PHOTO_MANIFEST) && global.PHOTO_MANIFEST.length ? global.PHOTO_MANIFEST : ['cofete-fuerteventura'];

  // nome mostrato: il luogo scritto nelle impostazioni, altrimenti il nome del file
  // ("lion-rock" → "Lion Rock")
  const title = (scene) => scene.place ||
    scene.day.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

  // carica una foto senza mostrarla (serve anche a preparare la prossima)
  const cache = {};
  function load(name) {
    if (!cache[name]) {
      cache[name] = new Promise((resolve, reject) => {
        const done = () => {
          const D = global.PHOTO_DATA && global.PHOTO_DATA[name];
          if (!D || !(D.config || DAYS[name])) return reject(new Error('Dati mancanti per ' + name));
          resolve(makeScene(name, D));
        };
        if (global.PHOTO_DATA && global.PHOTO_DATA[name]) return done();
        const s = document.createElement('script');
        s.src = 'js/photos/' + encodeURIComponent(name) + '.js';
        s.onload = done;
        s.onerror = () => reject(new Error('Impossibile caricare ' + s.src));
        document.head.appendChild(s);
      });
      cache[name].catch(() => delete cache[name]); // si potrà riprovare
    }
    return cache[name];
  }

  global.Scenes = global.Scenes || {};
  // `make` serve all'editor: crea la scena da dati in memoria
  global.Scenes.photo = { DAYS, LIST, title, load, make: makeScene, RAMPS };
})(window);
