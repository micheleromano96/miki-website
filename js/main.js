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
    const canvas = document.createElement('canvas');
    canvas.className = 'scene';
    canvas.setAttribute('aria-hidden', 'true');
    const cycler = new ColorCycler(canvas, Scenes.active.generate(params));
    cycler.render(performance.now());
    fit(canvas, Scenes.active.info);
    stage.appendChild(canvas);
    const layer = { canvas, cycler, info: Scenes.active.info };
    layers.push(layer);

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
  // (quello che avanza viene tagliato in modo uguale sui due lati, niente bande)
  // Ogni livello ha le sue misure: durante la dissolvenza ci sono due foto diverse.
  function fit(el, { W, H }) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const s = Math.max(vw / W, vh / H);
    const w = W * s, h = H * s;
    el.style.setProperty('--sx', (vw - w) / 2 + 'px');
    el.style.setProperty('--sy', (vh - h) / 2 + 'px');
    el.style.setProperty('--sw', w + 'px');
    el.style.setProperty('--sh', h + 'px');
  }
  function layout() {
    layers.forEach((l) => fit(l.canvas, l.info));
    if (Scenes.active) fit(fxCanvas, Scenes.active.info);
  }
  window.addEventListener('resize', layout);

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

  // fondo dei riquadri: nero trasparente di giorno, bianco trasparente di notte,
  // più scuro quando il cielo non è sereno (nebbia e nuvole sono chiare: il testo si perderebbe)
  function tintBoxes(env) {
    document.body.classList.toggle('is-night', env.signature.alt < -4);
    document.body.classList.toggle('is-pale', !!weather && weather.key !== 'sereno');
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
          layout();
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
    if (PHOTOS.length < 2) return;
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
    layout();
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
  function setFull(on) {
    if (!on) backToReal();
    document.body.classList.toggle('is-full', on);
    (on ? fullOff : fullOn).focus({ preventScroll: true });
    if (on) schedule(); // prepara la prossima foto
  }
  fullOn.addEventListener('click', () => setFull(true));
  fullOff.addEventListener('click', () => setFull(false));
  // ogni clic sulla scena passa alla foto successiva
  document.addEventListener('click', (e) => {
    if (!clickable() || e.target.closest('button, a, .menu, .status, .panel, .devpanel')) return;
    showPhoto(wanted + 1);
  });

  // uscita dalla modalità full: resta la foto mostrata, con ora e meteo veri
  function backToReal() {
    request++; // annulla un cambio di foto non ancora arrivato
    wanted = index;
    schedule();
    if (!lastInfo || !lastInfo.simulated) return; // era già tutto vero
    window.App.timelapse(false);
    Environment.realClock();
    window.App.weather('');
    window.dispatchEvent(new Event('miki-realtime')); // il pannello di sviluppo si riallinea
  }
  route();
})();
