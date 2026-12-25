/*
 * Ambiente: ora, posizione del sole, fase lunare e meteo del luogo della foto mostrata.
 * Produce i parametri con cui viene generata la scena.
 *
 * Parametri URL per i test:
 *   ?ora=21:30            ora locale simulata (oggi)
 *   ?data=2026-06-21      giorno simulato
 *   ?meteo=pioggia        sereno | nuvoloso | nebbia | pioggia | temporale | neve-sereno | neve-coperto
 */
(function (global) {
  'use strict';

  // Luogo della foto mostrata ({ name, lat, lon, tz }): lo imposta setPlace().
  // Una foto senza luogo usa il fuso del dispositivo, senza nome né meteo.
  const NOWHERE = {
    name: '', lat: 45, lon: -new Date().getTimezoneOffset() / 4,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
  let PLACE = NOWHERE;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ---------- astronomia (formule di SunCalc, V. Agafonkin) ----------
  const rad = Math.PI / 180;
  const toDays = (ms) => ms / 864e5 - 0.5 + 2440588 - 2451545;
  const E = rad * 23.4397;

  function sunAltAz(ms) {
    const d = toDays(ms);
    const M = rad * (357.5291 + 0.98560028 * d);
    const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    const L = M + C + rad * 102.9372 + Math.PI;
    const dec = Math.asin(Math.sin(E) * Math.sin(L));
    const ra = Math.atan2(Math.sin(L) * Math.cos(E), Math.cos(L));
    const lw = rad * -PLACE.lon;
    const phi = rad * PLACE.lat;
    const H = rad * (280.16 + 360.9856235 * d) - lw - ra;
    const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
    return { alt: alt / rad, az: az / rad };
  }

  const HORIZON = -0.833;
  const STEP = 5 * 60e3;

  // Cerca il passaggio del sole sull'orizzonte (alba o tramonto) a partire da t.
  function findCrossing(t, dir, rising) {
    let prev = sunAltAz(t).alt;
    for (let i = 1; i <= 432; i++) {
      const tt = t + dir * i * STEP;
      const a = sunAltAz(tt).alt;
      const earlier = dir > 0 ? prev : a;
      const later = dir > 0 ? a : prev;
      if (rising ? earlier < HORIZON && later >= HORIZON : earlier >= HORIZON && later < HORIZON)
        return tt - (dir * STEP) / 2;
      prev = a;
    }
    return t + dir * 12 * 3600e3;
  }

  function moonPhase(ms) {
    const days = (ms - Date.UTC(2000, 0, 6, 18, 14)) / 864e5;
    const p = (days / 29.530588853) % 1;
    return p < 0 ? p + 1 : p;
  }

  // ---------- meteo ----------
  // sun: 'si' = sole e luna visibili, 'nebbia' = palla sfocata dietro la nebbia, 'no' = nascosti
  // sprites: nuvole in pixel art che scorrono nel cielo
  const PRESETS = {
    sereno: { key: 'sereno', label: 'sereno', cloud: 0, fog: 0, rain: 0, snow: 0, storm: 0, sun: 'si', sprites: false },
    nuvoloso: { key: 'nuvoloso', label: 'nuvoloso', cloud: 0.5, fog: 0, rain: 0, snow: 0, storm: 0, sun: 'si', sprites: true },
    nebbia: { key: 'nebbia', label: 'nebbia', cloud: 0.4, fog: 0.85, rain: 0, snow: 0, storm: 0, sun: 'nebbia', sprites: false },
    pioggia: { key: 'pioggia', label: 'pioggia', cloud: 0.95, fog: 0.15, rain: 0.7, snow: 0, storm: 0, sun: 'no', sprites: true },
    temporale: { key: 'temporale', label: 'temporale', cloud: 1, fog: 0.1, rain: 1, snow: 0, storm: 1, sun: 'no', sprites: true },
    'neve-sereno': { key: 'neve-sereno', label: 'neve (sereno)', cloud: 0.1, fog: 0, rain: 0, snow: 0.7, storm: 0, sun: 'si', sprites: false },
    'neve-coperto': { key: 'neve-coperto', label: 'neve (coperto)', cloud: 0.95, fog: 0.25, rain: 0, snow: 0.8, storm: 0, sun: 'no', sprites: false },
  };
  // vecchi nomi (link e parametri ?meteo= già usati)
  const ALIASES = {
    'poco-nuvoloso': 'nuvoloso', coperto: 'nuvoloso', pioviggine: 'pioggia', neve: 'neve-coperto',
  };
  const preset = (k) => PRESETS[k] || PRESETS[ALIASES[k]] || null;

  // Codici WMO usati da Open-Meteo.
  function fromWmo(code, cloudCover) {
    const cover = clamp((cloudCover ?? 0) / 100, 0, 1);
    let w;
    if (code <= 1) w = PRESETS.sereno;
    else if (code <= 3) w = PRESETS.nuvoloso;
    else if (code === 45 || code === 48) w = PRESETS.nebbia;
    else if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
      const heavy = code === 65 || code === 67 || code === 82;
      w = { ...PRESETS.pioggia, rain: heavy ? 0.95 : code <= 57 || code === 61 || code === 80 ? 0.45 : 0.7 };
      if (code >= 80) w.label = 'rovesci';
      else if (code <= 57) w.label = 'pioviggine';
    } else if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
      w = { ...(cover < 0.5 ? PRESETS['neve-sereno'] : PRESETS['neve-coperto']) };
      w.snow = code === 75 || code === 86 ? 1 : code === 71 ? 0.5 : w.snow;
    } else if (code >= 95) w = PRESETS.temporale;
    else w = PRESETS.sereno;
    return { ...w };
  }

  const CACHE_KEY = 'miki-meteo-v3';
  const CACHE_MS = 20 * 60e3;

  // meteo attuale di un luogo (null se la foto non ne ha uno); in memoria per 20 minuti
  async function fetchWeather(geo) {
    if (!geo) return null;
    const id = geo.lat + ',' + geo.lon;
    const readCache = () => {
      try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { return {}; }
    };
    const cached = readCache()[id];
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.data;

    const url =
      'https://api.open-meteo.com/v1/forecast' +
      `?latitude=${geo.lat}&longitude=${geo.lon}` +
      '&current=temperature_2m,weather_code,cloud_cover' +
      '&timezone=' + encodeURIComponent(geo.tz);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const c = json.current;
      const data = { ...fromWmo(c.weather_code, c.cloud_cover), temp: c.temperature_2m };
      try {
        const all = readCache();
        for (const k in all) if (Date.now() - all[k].at >= CACHE_MS) delete all[k];
        all[id] = { at: Date.now(), data };
        localStorage.setItem(CACHE_KEY, JSON.stringify(all));
      } catch (e) { /* ignora */ }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- ora (con eventuale simulazione da URL) ----------
  /*
   * IMPOSTAZIONE TEMPORANEA: scena fissa "bel tempo alle 13:00".
   * Metti FORCED = null per tornare a ora e meteo reali.
   * I parametri nell'URL (?ora=, ?meteo=, ?data=) hanno comunque la precedenza.
   */
  const FORCED = null;

  const params = new URLSearchParams(location.search);
  const urlHasTime = params.has('ora') || params.has('data');
  if (FORCED && !urlHasTime) params.set('ora', FORCED.ora);
  if (FORCED && !params.has('meteo')) params.set('meteo', FORCED.meteo);
  const frozen = !!FORCED && !urlHasTime; // ora ferma, non avanza
  const startReal = Date.now();
  let simBase = null;

  function tzOffsetMinutes(ms) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: PLACE.tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(ms));
    const g = (t) => +parts.find((p) => p.type === t).value;
    return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ms) / 60e3;
  }

  if (params.has('ora') || params.has('data')) {
    const nowParts = new Intl.DateTimeFormat('en-CA', { timeZone: PLACE.tz }).format(new Date());
    const [y, m, d] = (params.get('data') || nowParts).split('-').map(Number);
    const [hh, mm] = (params.get('ora') || '12:00').split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, hh || 0, mm || 0);
    simBase = guess - tzOffsetMinutes(guess) * 60e3;
  }
  let weatherOverride = preset(params.get('meteo'));
  let simulated = simBase !== null; // l'ora; il meteo simulato è weatherOverride

  // Orologio: ora reale, oppure simulata che scorre a velocità `rate`
  // (1 = normale, 0 = ferma, 720 = un'ora ogni 5 secondi…)
  let anchorSim = simBase;
  let anchorReal = startReal;
  let rate = frozen ? 0 : 1;
  const now = () => (anchorSim === null ? Date.now() : anchorSim + (Date.now() - anchorReal) * rate);

  // usato dal pannello di sviluppo (timelapse)
  function setClock(ms, newRate) {
    anchorSim = ms === undefined || ms === null ? now() : ms;
    anchorReal = Date.now();
    if (newRate !== undefined) rate = newRate;
    simulated = true;
  }

  // Cambia luogo. L'ora vera diventa quella locale del nuovo posto; quella simulata
  // resta la stessa sull'orologio (le 18:00 di Agra diventano le 18:00 di Madeira).
  function setPlace(geo) {
    const wall = anchorSim === null ? null : now() + Math.round(tzOffsetMinutes(now())) * 60e3;
    PLACE = geo || NOWHERE;
    if (wall === null) return;
    const guess = wall - Math.round(tzOffsetMinutes(wall)) * 60e3;
    anchorSim = wall - Math.round(tzOffsetMinutes(guess)) * 60e3;
    anchorReal = Date.now();
  }

  // istante di oggi (giorno simulato) alle `minutes` minuti dopo la mezzanotte del luogo
  function atMinutes(minutes) {
    const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: PLACE.tz }).format(new Date(now()));
    const [y, m, d] = ymd.split('-').map(Number);
    const guess = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
    return guess - tzOffsetMinutes(guess) * 60e3;
  }
  // minuti dopo la mezzanotte del luogo e data (YYYY-MM-DD) dell'istante ms
  function partsOf(ms) {
    const f = new Intl.DateTimeFormat('en-CA', {
      timeZone: PLACE.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(new Date(ms));
    const g = (t) => f.find((p) => p.type === t).value;
    return { minutes: +g('hour') * 60 + +g('minute'), date: g('year') + '-' + g('month') + '-' + g('day') };
  }

  const clock = (ms) => new Intl.DateTimeFormat('it-IT', { timeZone: PLACE.tz, hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

  // ---------- parametri della scena ----------
  function compute(ms, weather) {
    const w = weather || { ...PRESETS.sereno, label: '' }; // meteo sconosciuto: cielo sereno, senza scriverlo
    const { alt } = sunAltAz(ms);
    const up = alt >= HORIZON;

    let s, n, morning;
    if (up) {
      const rise = findCrossing(ms, -1, true);
      const set = findCrossing(ms, 1, false);
      s = clamp((ms - rise) / (set - rise), 0, 1);
      morning = s < 0.5;
    } else {
      const lastSet = findCrossing(ms, -1, false);
      const nextRise = findCrossing(ms, 1, true);
      n = clamp((ms - lastSet) / (nextRise - lastSet), 0, 1);
      morning = n > 0.5;
      s = morning ? 0 : 1;
    }

    const SC = Scenes.active;
    const theme = Themes.withWeather(Themes.forSun(alt, morning, SC.themeOverride), w);

    // Sole e luna: la traiettoria la decide la scena attiva.
    const { x: sunX, y: sunY } = SC.sunPos(s, alt);
    const sunMode = w.sun || (w.cloud < 0.9 && w.fog < 0.7 ? 'si' : 'no');
    const sunVisible = alt > -5 && sunY > -30 && sunMode !== 'no';

    // Luna: visibile di notte, con fase reale.
    const phase = moonPhase(ms);
    const illum = (1 - Math.cos(2 * Math.PI * phase)) / 2;
    const np = n ?? 0;
    const mp = SC.moonPos(np);
    const moon = {
      x: mp.x,
      y: mp.y,
      phase,
      visible: !up && alt < -3 && illum > 0.04 && sunMode !== 'no',
      fog: sunMode === 'nebbia',
    };

    // Bagliore nel cielo.
    let glow;
    if (alt > -12) {
      glow = { x: sunX, y: Math.min(sunY, SC.info.HY - 8), amount: theme.glow * clamp((alt + 12) / 12, 0, 1) };
    } else {
      glow = { x: moon.x, y: moon.y, amount: moon.visible ? 0.12 * illum : 0 };
    }

    const stars = clamp((-alt - 6) / 8, 0, 1) * clamp(1 - w.cloud * 1.1, 0, 1) * (1 - w.fog);

    // Colonna di scintillii sull'acqua.
    let glitter = { x: sunX, amount: 0 };
    if (alt > -1.5 && alt < 45) {
      glitter = { x: sunX, amount: (1 - 0.95 * w.cloud) * (alt > 20 ? 0.6 : 1) * (1 - w.fog) * (1 - 0.5 * w.rain) };
    } else if (moon.visible) {
      glitter = { x: moon.x, amount: 0.45 * illum * (1 - w.cloud) };
    }

    const sceneParams = {
      theme,
      sun: { x: sunX, y: sunY, visible: sunVisible, fog: sunMode === 'nebbia' },
      moon,
      glow,
      stars,
      cloud: w.cloud,
      fog: w.fog,
      sprites: !!w.sprites,
      // buio (0 = giorno, 1 = notte): accende le luci delle città; chiaro di luna secondo la fase
      night: clamp((1 - alt) / 8, 0, 1),
      moonlight: moon.visible ? illum * (1 - w.cloud) * (1 - w.fog) : 0,
      rough: 1 + 0.6 * w.rain + 0.4 * w.storm,
      glitter,
    };

    return {
      scene: sceneParams,
      fx: {
        rain: w.rain, snow: w.snow, storm: w.storm, color: theme.precip,
        // nebbia: un velo che copre tutta la scena, del colore del cielo di quell'ora
        fog: w.fog > 0.5 ? w.fog : 0,
        fogColor: theme.cloud[1].map((v, k) => v * 0.65 + theme.cloud[2][k] * 0.35),
      },
      info: {
        place: PLACE.name,
        time: clock(ms),
        weather: w.label,
        temp: typeof w.temp === 'number' ? Math.round(w.temp) : null,
        simulated: simulated || !!weatherOverride,
      },
      // usato per decidere quando rigenerare la scena
      // posizione sullo schermo di sole e luna: a mezzogiorno l'altezza reale cambia
      // pochissimo, ma il sole deve continuare a muoversi lungo il suo arco
      signature: { alt, key: w.key, cloud: w.cloud, sprites: !!w.sprites, sunX, sunY, moonX: moon.x, moonY: moon.y },
    };
  }

  global.Environment = {
    setPlace,
    PRESETS,
    now,
    compute,
    fetchWeather: (geo) => (weatherOverride ? Promise.resolve(weatherOverride) : fetchWeather(geo)),
    // meteo simulato senza ricaricare la pagina ('' o null = quello reale)
    setWeather: (key) => { weatherOverride = preset(key); },
    setClock,
    // torna all'ora reale
    realClock: () => { anchorSim = null; rate = 1; simulated = false; },
    rate: () => rate,
    atMinutes,
    partsOf,
  };
})(window);
