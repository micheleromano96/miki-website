/*
 * Pannello di sviluppo (in basso a destra, si trascina dove si vuole): foto, rotazione, ora, meteo e timelapse.
 *
 * Compare SOLO in locale (localhost, 127.0.0.1, file://) oppure con ?dev
 * nell'URL: sul sito pubblicato non si vede.
 *  - foto: ‹ › e il menu cambiano foto e fermano la rotazione (?foto= nell'URL);
 *  - rotazione: accesa/ferma, e ogni quanto cambia (solo per le prove);
 *  - meteo: cambia subito, in dissolvenza (e aggiorna ?meteo= nell'URL senza ricaricare);
 *  - ora: cambia subito (e aggiorna ?ora= nell'URL senza ricaricare);
 *  - ▶: fa scorrere la giornata. 1x = un'ora ogni 5 secondi (giorno intero in 2 minuti).
 */
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const local = ['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname);
  if (!local && !params.has('dev')) return;

  const Env = window.Environment;
  const PHOTOS = window.Scenes.photo.LIST;
  const INTERVALS = [[5, '5 s'], [15, '15 s'], [60, '1 min'], [300, '5 min'], [1800, '30 min']];
  const WEATHER = ['', 'sereno', 'nuvoloso', 'nebbia', 'pioggia', 'temporale', 'neve-sereno', 'neve-coperto'];
  const SPEEDS = [1, 2, 4, 8, 16];
  const BASE_RATE = 720; // 1x: 1 ora reale di scena ogni 5 secondi
  const STORE = 'miki-dev-lapse'; // play, velocità e intervallo sopravvivono al ricaricamento

  let state = { playing: false, speed: 1, every: 1800 };
  try { state = { ...state, ...JSON.parse(sessionStorage.getItem(STORE) || '{}') }; } catch (e) { /* ignora */ }
  const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* ignora */ } };

  const fmt = (min) => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
  const parse = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + (m || 0); };

  // scrive ora/data correnti nell'URL senza ricaricare (così un reload riparte da lì)
  function syncUrl() {
    const p = new URLSearchParams(location.search);
    const { minutes, date } = Env.partsOf(Env.now());
    p.set('ora', fmt(minutes));
    p.set('data', date);
    history.replaceState(null, '', '?' + p.toString().replace(/%3A/g, ':') + location.hash);
  }

  // cambia i parametri nell'URL senza ricaricare
  function setUrl(changes) {
    const p = new URLSearchParams(location.search);
    for (const k in changes) (changes[k] === null || changes[k] === '' ? p.delete(k) : p.set(k, changes[k]));
    const q = p.toString().replace(/%3A/g, ':');
    history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
  }

  const el = document.createElement('aside');
  el.className = 'devpanel';
  el.innerHTML = `
    <div class="dev-title" title="Trascina per spostare, doppio clic per rimettere a posto">dashboard</div>
    <button type="button" class="dev-fold"></button>
    <div class="dev-row">foto
      <button type="button" class="dev-prev" title="Foto precedente">‹</button>
      <select class="dev-photo" aria-label="Foto"></select>
      <button type="button" class="dev-next" title="Foto successiva">›</button>
    </div>
    <div class="dev-row">rotazione
      <button type="button" class="dev-rot"></button>
      <select class="dev-every" aria-label="Cambia foto ogni"></select>
    </div>
    <label class="dev-row">ora
      <input type="range" min="0" max="1439" step="1" class="dev-range">
      <input type="time" class="dev-time">
    </label>
    <div class="dev-row dev-lapse">
      <button type="button" class="dev-play" title="Fai scorrere la giornata"></button>
      <div class="dev-speeds"></div>
    </div>
    <label class="dev-row">meteo <select class="dev-wx"></select></label>
    <button type="button" class="dev-reset">tutto reale</button>`;

  // foto e rotazione
  const option = (value, text) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    return o;
  };
  const photo = el.querySelector('.dev-photo');
  const every = el.querySelector('.dev-every');
  const rot = el.querySelector('.dev-rot');
  photo.append(...PHOTOS.map((n) => option(n, n)));
  every.append(...INTERVALS.map(([s, t]) => option(s, t)));
  every.value = state.every;
  let rotating = !PHOTOS.includes(params.get('foto'));
  function setRotating(on) {
    rotating = on;
    rot.textContent = on ? 'accesa' : 'ferma';
    rot.classList.toggle('on', on);
    window.App.rotate(on, state.every);
    syncPhoto();
  }
  // foto ferma: resta nell'URL, così un ricaricamento mostra la stessa
  function syncPhoto() {
    const p = new URLSearchParams(location.search);
    const want = rotating ? null : window.App.photo();
    if (p.get('foto') === want) return;
    want ? p.set('foto', want) : p.delete('foto');
    const q = p.toString().replace(/%3A/g, ':');
    history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
  }
  photo.onchange = () => { setRotating(false); window.App.show(photo.value); };
  el.querySelector('.dev-prev').onclick = () => { setRotating(false); window.App.step(-1); };
  el.querySelector('.dev-next').onclick = () => { setRotating(false); window.App.step(1); };
  rot.onclick = () => setRotating(!rotating);
  every.onchange = () => { state.every = +every.value; save(); setRotating(rotating); };
  function showPhotoName() {
    if (document.activeElement !== photo || rotating) photo.value = window.App.photo();
    if (!rotating) syncPhoto();
  }

  // ora: aggiornamento immediato
  const range = el.querySelector('.dev-range');
  const time = el.querySelector('.dev-time');
  let dragging = false;
  function showTime() {
    const { minutes } = Env.partsOf(Env.now());
    if (!dragging) range.value = minutes;
    if (document.activeElement !== time) time.value = fmt(minutes);
  }
  function setMinutes(min) {
    Env.setClock(Env.atMinutes(min), state.playing ? BASE_RATE * state.speed : 0);
    window.App.refresh(true);
    syncUrl();
    showTime();
  }
  range.addEventListener('pointerdown', () => (dragging = true));
  range.addEventListener('pointerup', () => (dragging = false));
  range.oninput = () => setMinutes(+range.value);
  time.onchange = () => time.value && setMinutes(parse(time.value));

  // timelapse
  const play = el.querySelector('.dev-play');
  const speeds = el.querySelector('.dev-speeds');
  for (const sp of SPEEDS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = sp + 'x';
    b.dataset.speed = sp;
    b.onclick = () => {
      state.speed = sp;
      apply();
    };
    speeds.appendChild(b);
  }
  play.onclick = () => {
    state.playing = !state.playing;
    apply();
  };
  function apply() {
    save();
    play.textContent = state.playing ? '❚❚' : '▶';
    play.classList.toggle('on', state.playing);
    speeds.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.speed === state.speed));
    if (state.playing) {
      Env.setClock(null, BASE_RATE * state.speed);
    } else if (Env.rate() !== 1 || params.has('ora')) {
      Env.setClock(null, 0); // ferma l'ora dov'è
      syncUrl();
    }
    window.App.timelapse(state.playing);
  }
  setInterval(() => {
    showTime();
    showPhotoName();
    if (state.playing) syncUrl();
  }, 250);

  // meteo
  const wx = el.querySelector('.dev-wx');
  for (const w of WEATHER) {
    const o = document.createElement('option');
    o.value = w;
    o.textContent = w || 'reale';
    wx.appendChild(o);
  }
  wx.value = params.get('meteo') || '';
  wx.onchange = () => {
    if (state.playing || params.has('ora')) syncUrl();
    setUrl({ meteo: wx.value });
    window.App.weather(wx.value);
  };

  // ora e meteo veri: rimette a posto comandi e URL
  function toReal() {
    state.playing = false;
    params.delete('ora');
    Env.realClock();
    apply();
    setUrl({ ora: null, data: null, meteo: null }); // la foto resta quella
    wx.value = '';
    showTime();
  }
  el.querySelector('.dev-reset').onclick = () => {
    toReal();
    window.App.weather('');
  };
  window.addEventListener('miki-realtime', toReal); // uscita dalla modalità full

  document.body.appendChild(el);
  document.body.classList.add('has-dev'); // con la dashboard un clic sulla scena non cambia foto

  // si trascina da qualsiasi punto che non sia un comando; la posizione resta salvata
  const POS = 'miki-dev-pos';
  let pos = null, grab = null, moved = false;
  try { pos = JSON.parse(localStorage.getItem(POS)); } catch (e) { /* ignora */ }
  function place() {
    if (!pos) { // posizione di partenza, dal CSS
      el.style.left = el.style.top = el.style.right = el.style.bottom = '';
      return;
    }
    // sempre tutta dentro la finestra, anche se è diventata più piccola
    const inside = (v, room) => Math.max(0, Math.min(v, room));
    el.style.left = inside(pos.x, window.innerWidth - el.offsetWidth) + 'px';
    el.style.top = inside(pos.y, window.innerHeight - el.offsetHeight) + 'px';
    el.style.right = el.style.bottom = 'auto';
  }
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, select, input')) return;
    const r = el.getBoundingClientRect();
    grab = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY };
    moved = false;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!grab) return;
    if (!moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 4) return; // è solo un clic
    moved = true;
    el.classList.add('dragging');
    pos = { x: e.clientX - grab.dx, y: e.clientY - grab.dy };
    place();
  });
  const drop = () => {
    if (!grab) return;
    grab = null;
    el.classList.remove('dragging');
    if (!moved) return;
    pos = { x: el.offsetLeft, y: el.offsetTop };
    try { localStorage.setItem(POS, JSON.stringify(pos)); } catch (e) { /* ignora */ }
  };
  el.addEventListener('pointerup', drop);
  el.addEventListener('pointercancel', drop);
  // dopo un trascinamento il clic non deve attivare la riga su cui si è partiti
  el.addEventListener('click', (e) => {
    if (moved) e.preventDefault();
    moved = false;
  }, true);
  el.querySelector('.dev-title').addEventListener('dblclick', () => {
    pos = null;
    try { localStorage.removeItem(POS); } catch (e) { /* ignora */ }
    place();
  });

  // triangolino in alto a destra: chiude e riapre, e se lo ricorda
  const FOLD = 'miki-dev-fold';
  const fold = el.querySelector('.dev-fold');
  let folded = false;
  try { folded = localStorage.getItem(FOLD) === '1'; } catch (e) { /* ignora */ }
  function showFold() {
    el.classList.toggle('folded', folded);
    fold.setAttribute('aria-expanded', String(!folded));
    fold.setAttribute('aria-label', folded ? 'Apri la dashboard' : 'Chiudi la dashboard');
    fold.title = folded ? 'Apri' : 'Chiudi';
  }
  fold.onclick = () => {
    const before = el.getBoundingClientRect();
    folded = !folded;
    showFold();
    // nella metà bassa dello schermo resta fermo il bordo di sotto, in quella alta quello di sopra
    if (pos && (before.top + before.bottom) / 2 > window.innerHeight / 2) pos = { x: before.left, y: before.bottom - el.offsetHeight };
    place();
    try {
      localStorage.setItem(FOLD, folded ? '1' : '0');
      if (pos) localStorage.setItem(POS, JSON.stringify(pos));
    } catch (e) { /* ignora */ }
  };
  showFold();
  place();
  window.addEventListener('resize', place);
  setRotating(rotating);
  showPhotoName();
  showTime();
  // riprende il timelapse dopo un ricaricamento (es. cambio meteo durante la riproduzione)
  if (state.playing) {
    const start = () => (window.App ? apply() : setTimeout(start, 100));
    start();
  } else apply();
})();
