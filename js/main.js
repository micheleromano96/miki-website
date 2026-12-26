(function () {
  'use strict';

  // ---------- scena dinamica (ora + meteo del luogo della foto) ----------
  const stage = document.getElementById('stage');
  const fxCanvas = document.getElementById('fx');
  const statusEl = document.getElementById('status');

  const ROTATE_SEC = 30 * 60; // ogni quanti secondi cambia la foto (30 minuti)
  const PHOTO_FADE = 1; // secondi di dissolvenza fra una foto e l'altra
  const SKY_FADE = 1; // secondi di dissolvenza quando cambiano meteo o ora

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const speed = () => (reduceMotion.matches ? 0.2 : 1);

  // comandi sopra la scena: qui un tocco non cambia e non sposta la foto
  const CONTROLS = 'button, a, .menu, .status, .panel, .devpanel';

  let layers = []; // [{ canvas, cycler }] — l'ultimo è quello in primo piano

  // Avanza le dissolvenze. Il tempo parte dal primo fotogramma disegnato e la scena sotto
  // si toglie solo quando quella sopra è del tutto visibile: mai scatti né schermo vuoto.
  // Se un fotogramma tarda (computer impegnato) la dissolvenza riprende da dov'era.
  let lastFade = 0;
  function fadeLayers(t) {
    const dt = Math.min(100, t - lastFade);
    lastFade = t;
    for (const l of [...layers]) {
      if (!l.fade) continue;
      const k = Math.min(1, l.fade.done / l.fade.ms);
      l.fade.done += dt;
      l.canvas.style.opacity = k * k * (3 - 2 * k);
      if (k < 1) continue;
      l.fade = null;
      layers.splice(0, layers.indexOf(l)).forEach((old) => old.canvas.remove());
    }
  }
  let flash = 0;
  let fx = null; // creato quando la prima foto è caricata

  let weather = null;
  let lastSig = null;
  let lastInfo = null;

  function showScene(params, instant, sec = SKY_FADE) {
    const info = Scenes.active.info;
    const under = layers[layers.length - 1];
    const canvas = document.createElement('canvas');
    canvas.className = 'scene';
    canvas.setAttribute('aria-hidden', 'true');
    const cycler = new ColorCycler(canvas, Scenes.active.generate(params));
    cycler.render(performance.now());
    // stessa foto con un'altra luce: l'inquadratura resta dov'era
    const view = under && under.info === info ? under.view : newView(Scenes.active.day);
    const layer = { canvas, cycler, info, view };
    stage.appendChild(canvas);
    layers.push(layer);
    layout();

    // scheda in secondo piano: le animazioni sono ferme, si cambia senza dissolvenza
    if (instant || document.hidden) {
      canvas.style.opacity = 1;
      layers.slice(0, -1).forEach((l) => l.canvas.remove());
      layers = [layer];
      return;
    }
    // dissolvenza incrociata: la nuova scena compare sopra la vecchia, guidata da loop()
    canvas.style.opacity = 0;
    layer.fade = { done: 0, ms: sec * 1000 };
  }

  // ---------- impaginazione: la scena riempie sempre tutto lo schermo ----------
  // In orizzontale quello che avanza viene tagliato in modo uguale sui due lati.
  // In verticale (telefono) lo schermo è una finestra sulla foto larga: parte dal
  // soggetto, scorre piano da un lato all'altro e si può trascinare con il dito.
  // Ogni livello ha le sue misure: durante la dissolvenza ci sono due foto diverse.
  const FOCUS = { // dov'è il soggetto, da 0 (sinistra) a 1 (destra); le altre foto: 0.5
    'arc-de-triomphe': 0.45, 'cofete-fuerteventura': 0.53, 'lago-aviolo': 0.35, 'lago-bled': 0.46,
    'lion-rock': 0.31, londra: 0.79, 'lotus-tower-colombo': 0.47, 'pico-do-areeiro-madeira': 0.57,
    'sassopiatto-sassolungo': 0.6, sintra: 0.47, tirana: 0.33,
  };
  const PAN_SPEED = 16; // pixel dello schermo al secondo
  const PAN_WAIT = 3; // secondi fermi sul soggetto, e dopo che si è lasciato il dito

  let sideways = false; // telefono in verticale + modalità full: scena girata di 90°
  const upright = () => !sideways && window.innerHeight > window.innerWidth;

  // x: centro dell'inquadratura, da 0 a 1 sulla larghezza della foto
  const newView = (day) => {
    const x = FOCUS[day] ?? 0.5;
    return { x, v: 0, dir: x > 0.5 ? -1 : 1, wait: PAN_WAIT };
  };

  function fit(el, { W, H }, view) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const s = sideways ? Math.max(vh / W, vw / H) : Math.max(vw / W, vh / H);
    const w = W * s, h = H * s;
    let x = (vw - w) / 2;
    if (upright()) {
      const edge = Math.min(0.5, vw / 2 / w); // oltre si vedrebbe il bordo della foto
      view.w = w;
      view.x = Math.min(1 - edge, Math.max(edge, view.x));
      view.edge = edge;
      x = vw / 2 - view.x * w;
    }
    const dpr = window.devicePixelRatio || 1;
    x = Math.round(x * dpr) / dpr; // pixel sempre nitidi
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    el.style.transform = `translate3d(${x}px, ${(vh - h) / 2}px, 0)` + (sideways ? ' rotate(90deg)' : '');
  }
  function layout() {
    layers.forEach((l) => fit(l.canvas, l.info, l.view));
    const top = layers[layers.length - 1];
    if (top) fit(fxCanvas, top.info, top.view);
  }
  window.addEventListener('resize', layout);

  // scorrimento della foto in verticale
  let drag = null, dragged = false, lastPan = 0;
  function pan(t) {
    const dt = Math.min(0.1, (t - lastPan) / 1000);
    lastPan = t;
    const top = layers[layers.length - 1];
    if (!upright() || !top || drag) return;
    const view = top.view;
    if (view.wait > 0) {
      view.wait -= dt;
      view.v *= Math.exp(-dt * 5); // slancio del dito che si spegne
    } else if (reduceMotion.matches) {
      return;
    } else {
      if (view.x <= view.edge) view.dir = 1;
      else if (view.x >= 1 - view.edge) view.dir = -1;
      view.v += (view.dir * PAN_SPEED - view.v) * Math.min(1, dt * 1.5);
    }
    if (Math.abs(view.v) < 0.5) return;
    view.x += (view.v * dt) / view.w;
    layout();
  }
  document.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    dragged = false;
    if (e.button !== 0 || !upright() || !layers.length || e.target.closest(CONTROLS)) return;
    drag = { id: e.pointerId, from: e.clientX, x: e.clientX, t: e.timeStamp, v: 0 };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!dragged && Math.abs(e.clientX - drag.from) < 8) return; // è solo un tocco
    dragged = true;
    const { view } = layers[layers.length - 1];
    const dx = e.clientX - drag.x, dt = Math.max(1, e.timeStamp - drag.t) / 1000;
    drag.v += (-dx / dt - drag.v) * 0.4;
    drag.x = e.clientX;
    drag.t = e.timeStamp;
    view.x -= dx / view.w;
    layout();
  });
  const release = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { view } = layers[layers.length - 1];
    if (dragged) {
      view.v = e.timeStamp - drag.t < 80 ? drag.v : 0;
      if (view.v) view.dir = Math.sign(view.v);
      view.wait = PAN_WAIT;
    }
    drag = null;
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);

  function changed(a, b) {
    if (!b) return true;
    const moved = (ax, ay, bx, by) => Math.abs(ax - bx) >= 1 || Math.abs(ay - by) >= 1;
    return (
      Math.abs(a.alt - b.alt) > 0.4 ||
      a.key !== b.key ||
      Math.abs(a.cloud - b.cloud) > 0.05 ||
      moved(a.sunX, a.sunY, b.sunX, b.sunY) ||
      moved(a.moonX, a.moonY, b.moonX, b.moonY)
    );
  }

  function updateStatus(info) {
    const wx = info.weather ? [info.weather] : [];
    if (info.temp !== null) wx.push(info.temp + '°');
    statusEl.innerHTML = '';
    // nome del posto della foto, ora, meteo: una riga ciascuno
    const p = document.createElement('span');
    p.className = 'status-place';
    p.textContent = Scenes.photo.title(Scenes.active);
    const a = document.createElement('span');
    a.className = 'status-time';
    a.textContent = info.time;
    const b = document.createElement('span');
    b.className = 'status-wx';
    b.textContent = wx.join(' · ');
    statusEl.append(p, a, b);
    statusEl.classList.toggle('simulated', info.simulated);
    statusEl.title = info.simulated ? 'Ora/meteo simulati da URL' : 'Ora locale e meteo reali' + (info.place ? ' di ' + info.place : '');
  }

  // fondo dei riquadri: leggero col sereno, scuro con nebbia e nuvole; vedi css/style.css
  function tintBoxes(env) {
    document.body.classList.toggle('is-night', env.signature.alt < -4);
    document.body.classList.toggle('is-pale', !!weather && !['sereno', 'neve-sereno'].includes(weather.key));
  }

  // Durante lo scorrere veloce della giornata: ridisegna la scena in primo piano dov'è,
  // così sole e luce avanzano anche mentre la dissolvenza è in corso.
  function redrawTop() {
    const top = layers[layers.length - 1];
    if (!fx || !top || top.info !== Scenes.active.info) return;
    const env = Environment.compute(Environment.now(), weather);
    lastInfo = env.info;
    updateStatus(env.info);
    tintBoxes(env);
    if (!changed(env.signature, lastSig)) return;
    lastSig = env.signature;
    top.cycler = new ColorCycler(top.canvas, Scenes.active.generate(env.scene));
    top.cycler.render(performance.now());
  }

  function refresh(force, instant, sec) {
    if (!fx) return; // scena non ancora caricata
    const env = Environment.compute(Environment.now(), weather);
    lastInfo = env.info;
    updateStatus(env.info);
    tintBoxes(env);
    if (!force && !changed(env.signature, lastSig)) return;
    lastSig = env.signature;
    showScene(env.scene, instant, sec);
    // pioggia, neve e nebbia arrivano e se ne vanno insieme alla dissolvenza della scena
    fx.set(env.fx, instant || document.hidden ? 0 : sec || SKY_FADE);
  }

  // ---------- rotazione delle foto ----------
  // ?foto=lion-rock mostra solo quella
  const PHOTOS = Scenes.photo.LIST;
  const pinned = new URLSearchParams(location.search).get('foto');
  let index = Math.max(0, PHOTOS.indexOf(pinned));
  // senza ?foto si parte ogni volta da una foto diversa, tranne quando è il pannello di
  // sviluppo a ricaricare la pagina: lascia scritto (una volta sola) da quale ripartire
  let resume = null;
  try {
    resume = sessionStorage.getItem('miki-start');
    sessionStorage.removeItem('miki-start');
  } catch (e) { /* ignora */ }
  if (!PHOTOS.includes(pinned))
    index = PHOTOS.includes(resume) ? PHOTOS.indexOf(resume) : Math.floor(Math.random() * PHOTOS.length);
  let rotating = !PHOTOS.includes(pinned);
  let rotateSec = ROTATE_SEC;
  let timer = null, request = 0;
  let wanted = index; // foto chiesta per ultima (può essere ancora in caricamento)
  const at = (i) => ((i % PHOTOS.length) + PHOTOS.length) % PHOTOS.length;

  // mostra la foto i; se non si carica passa alla successiva (nel verso `step`)
  async function showPhoto(i, step = 1) {
    const mine = ++request;
    wanted = i;
    clearTimeout(timer);
    for (let n = 0; n < PHOTOS.length; n++) {
      const k = at(i + n * step);
      try {
        const scene = await Scenes.photo.load(PHOTOS[k]);
        if (mine !== request) return; // nel frattempo è stata chiesta un'altra foto
        // meteo del luogo della foto: si aspetta poco, se arriva dopo aggiorna con dissolvenza
        const asked = weatherOf(scene);
        const wx = await Promise.race([asked, new Promise((r) => setTimeout(r, 1200))]);
        if (mine !== request) return;
        const same = Scenes.active === scene;
        index = wanted = k;
        Scenes.active = scene;
        Environment.setPlace(scene.geo);
        weather = wx || (same ? weather : null);
        if (!wx) asked.then((late) => late && setWeather(scene, late));
        if (fx && !same) {
          fx.resize(scene.info);
          refresh(true, false, PHOTO_FADE);
        }
        break;
      } catch (e) {
        if (mine !== request) return;
        console.warn('Foto saltata.', e);
      }
    }
    schedule();
  }
  // un clic sulla scena cambia foto: sempre in modalità full, e nella pagina normale
  // quando non c'è la dashboard (che ha già i suoi comandi)
  const clickable = () => document.body.classList.contains('is-full') || !document.body.classList.contains('has-dev');

  function schedule() {
    clearTimeout(timer);
    // in modalità full le scene le sceglie planRandom()
    if (PHOTOS.length < 2 || document.body.classList.contains('is-full')) return;
    // prepara la prossima, meteo compreso: così il cambio è immediato
    if (rotating || clickable())
      Scenes.photo.load(PHOTOS[at(index + 1)]).then(weatherOf).catch(() => {});
    if (!rotating) return;
    timer = setTimeout(() => showPhoto(index + 1), rotateSec * 1000);
  }

  const weatherOf = (scene) => Environment.fetchWeather(scene.geo).catch((e) => {
    console.warn('Meteo non disponibile.', e);
    return null;
  });
  function setWeather(scene, w) {
    if (!w || Scenes.active !== scene) return; // nel frattempo la foto è cambiata
    weather = w;
    refresh(false);
  }

  function loop(t) {
    fadeLayers(t);
    pan(t);
    const top = layers[layers.length - 1];
    for (const l of layers) {
      l.cycler.speed = speed();
      l.cycler.flash = flash;
      // la scena sotto serve solo durante la dissolvenza
      if (l === top || layers.length > 1) l.cycler.render(t);
    }
    fx.frame(t);
    requestAnimationFrame(loop);
  }

  // Avvio: carica la prima foto con il suo meteo.
  showPhoto(index).then(() => {
    if (!Scenes.active) return console.error('Nessuna foto disponibile.');
    fx = new WeatherFx(fxCanvas, Scenes.active.info, (f) => (flash = reduceMotion.matches ? 0 : f));
    refresh(true, true);
    requestAnimationFrame(loop);
  });

  setInterval(() => refresh(false), 60e3); // sole e orologio

  // per il pannello di sviluppo: durante il timelapse le scene cambiano senza dissolvenza
  let lapse = null, asking = 0;
  window.App = {
    photo: () => PHOTOS[index],
    show: (name) => showPhoto(PHOTOS.indexOf(name)),
    step: (d) => showPhoto(index + d, d),
    rotate(on, sec) {
      rotating = on;
      if (sec) rotateSec = sec;
      schedule();
    },
    refresh: (force) => refresh(force, true),
    // cambia il meteo simulato ('' = reale) con la stessa dissolvenza del meteo vero
    async weather(key) {
      const mine = ++asking, scene = Scenes.active;
      Environment.setWeather(key);
      if (!scene) return;
      const w = await weatherOf(scene);
      if (mine !== asking || Scenes.active !== scene) return;
      weather = w;
      refresh(true, false);
    },
    timelapse(on) {
      clearInterval(lapse);
      lapse = on ? setInterval(() => {
        // non tronca la dissolvenza fra due foto
        layers.some((l) => l.fade) ? redrawTop() : refresh(false, true);
      }, 100) : null;
    },
  };
  // meteo: controlla ogni 5 minuti, ma lo richiede solo se ha più di 20 minuti
  setInterval(() => {
    const scene = Scenes.active;
    if (scene) weatherOf(scene).then((w) => setWeather(scene, w));
  }, 5 * 60e3);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && lastInfo) refresh(false);
  });

  // ---------- menu / pannello ----------
  const panel = document.getElementById('panel');
  const title = panel.querySelector('.panel-title');
  const body = panel.querySelector('.panel-body');
  const links = document.querySelectorAll('.menu a');

  const sections = {
    'chi-sono': 'Chi sono',
    progetti: 'Progetti',
    contatti: 'Contatti',
  };

  function route() {
    const id = location.hash.slice(1);
    links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + id));
    if (!sections[id]) {
      panel.hidden = true;
      return;
    }
    title.textContent = sections[id];
    body.replaceChildren(document.getElementById('tpl-' + id).content.cloneNode(true));
    panel.hidden = false;
  }

  function close() {
    history.pushState('', document.title, location.pathname + location.search);
    route();
  }

  document.querySelectorAll('[data-close]').forEach((el) =>
    el.addEventListener('click', (e) => {
      e.preventDefault();
      close();
    })
  );
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (document.body.classList.contains('is-full')) setFull(false);
    else if (!panel.hidden) close();
  });
  window.addEventListener('hashchange', route);

  // ---------- modalità full: nasconde tutto tranne la scena ----------
  const fullOn = document.getElementById('full-on');
  const fullOff = document.getElementById('full-off');
  const TURN_SEC = 5; // quanto resta l'invito a girare il telefono
  const DARK_MS = 350; // buio fra verticale e orizzontale (vedi .is-dark nel css)
  const turnEl = document.getElementById('turn');
  const phoneUpright = window.matchMedia('(pointer: coarse) and (orientation: portrait) and (max-width: 600px)');
  const phone = window.matchMedia('(pointer: coarse) and (orientation: portrait) and (max-width: 600px), (pointer: coarse) and (orientation: landscape) and (max-height: 500px)');
  const classes = document.body.classList;
  let turnTimer = null;
  turnEl.style.setProperty('--turn', TURN_SEC + 's');

  // Scena girata se si è in modalità full con lo schermo ancora verticale (rotazione
  // bloccata). Se invece lo schermo si è girato da solo, la scena è già orizzontale.
  function orient() {
    sideways = classes.contains('is-full') && !classes.contains('is-turning') && phoneUpright.matches;
    classes.toggle('is-sideways', sideways);
    layout();
  }
  // cambia orientamento al buio
  function throughDark() {
    clearTimeout(turnTimer);
    classes.add('is-dark');
    turnTimer = setTimeout(() => {
      classes.remove('is-turning');
      orient();
      classes.remove('is-dark');
      if (classes.contains('is-full')) planRandom();
    }, DARK_MS);
  }
  // telefono girato durante l'invito: il conto alla rovescia arriva comunque in fondo
  phoneUpright.addEventListener('change', orient);

  // schermo intero del browser (con il prefisso per i Safari meno recenti). Dove non c'è,
  // come su iPhone, la modalità full resta dentro la pagina.
  const root = document.documentElement;
  const fullscreenEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  async function browserFull(on) {
    try {
      if (on) {
        await (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root);
        if (!classes.contains('is-full')) browserFull(false); // nel frattempo si è usciti
      } else if (fullscreenEl()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } catch (e) { /* rifiutato dal browser: la modalità full funziona lo stesso */ }
  }
  // uscita dallo schermo intero con Esc o con il gesto "indietro": si torna alla vista normale
  for (const type of ['fullscreenchange', 'webkitfullscreenchange'])
    document.addEventListener(type, () => {
      if (!fullscreenEl() && classes.contains('is-full')) setFull(false);
    });

  // Sequenza casuale: ogni scena si vede per SHOW_SEC, poi ne arriva un'altra a caso
  // con un meteo a caso (mai due volte di fila la stessa foto o lo stesso meteo).
  const SHOW_SEC = 5;
  let showTimer = null, upcoming = null;
  let randomWx = null; // meteo messo dalla sequenza; null = non l'ha cambiato
  const pick = (list, not) => {
    const others = list.filter((v) => v !== not);
    return others[Math.floor(Math.random() * others.length)] ?? not;
  };
  function planRandom(fade = 0) {
    clearTimeout(showTimer);
    upcoming = {
      photo: pick([...PHOTOS.keys()], index),
      wx: pick(Object.keys(Environment.PRESETS), weather && weather.key),
    };
    Scenes.photo.load(PHOTOS[upcoming.photo]).catch(() => {}); // pronta per il cambio
    showTimer = setTimeout(() => (document.hidden ? planRandom() : showRandom()), (SHOW_SEC + fade) * 1000);
  }
  async function showRandom() {
    clearTimeout(showTimer);
    const { photo, wx } = upcoming;
    randomWx = wx;
    Environment.setWeather(wx);
    await showPhoto(photo);
    if (classes.contains('is-full')) planRandom(PHOTO_FADE); // i secondi partono a dissolvenza finita
  }

  function setFull(on) {
    clearTimeout(turnTimer);
    clearTimeout(showTimer);
    classes.remove('is-turning', 'is-dark');
    classes.toggle('is-full', on);
    browserFull(on);
    if (!on) backToReal();
    if (on && phone.matches) { // sempre, anche se il telefono è già in orizzontale
      classes.add('is-turning');
      turnTimer = setTimeout(throughDark, TURN_SEC * 1000);
    } else if (on) planRandom();
    else if (sideways) throughDark();
    (on ? fullOff : fullOn).focus({ preventScroll: true });
  }
  fullOn.addEventListener('click', () => setFull(true));
  fullOff.addEventListener('click', () => setFull(false));
  // ogni clic sulla scena passa alla foto successiva
  document.addEventListener('click', (e) => {
    if (dragged || classes.contains('is-turning') || classes.contains('is-dark')) return;
    if (!clickable() || e.target.closest(CONTROLS)) return;
    classes.contains('is-full') ? showRandom() : showPhoto(wanted + 1);
  });

  // uscita dalla modalità full: resta la foto mostrata, con ora e meteo veri
  function backToReal() {
    request++; // annulla un cambio di foto non ancora arrivato
    wanted = index;
    schedule();
    if (!randomWx && !(lastInfo && lastInfo.simulated)) return; // era già tutto vero
    randomWx = null;
    window.App.timelapse(false);
    Environment.realClock();
    window.App.weather('');
    window.dispatchEvent(new Event('miki-realtime')); // il pannello di sviluppo si riallinea
  }
  route();
})();
