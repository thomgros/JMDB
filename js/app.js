// JMDB — Julia Movie Data Base
import { store, byDateDesc } from './store.js';
import * as tmdb from './tmdb.js';
import { requireUnlock, isUnlocked, watchBackground, changePassword, biometricAvailable, biometricEnabled, enableBiometric, disableBiometric, LOCK_DELAYS, logOutAndWipe, accountEmail } from './lock.js';
import { pull, syncStatus, onSyncStatus } from './cloud.js';
import {
  esc, icon, stars, starInput, ratingFromClick, poster, posterImg, posterRow, posterGrid, collage,
  toast, openSheet, closeSheet, confirmSheet, localISO, fmtDate, fmtRuntime, MONTHS, MONTHS_SHORT,
} from './ui.js';

const $view = document.getElementById('view');
const $title = document.getElementById('page-title');
const $back = document.getElementById('top-back');
const $logo = document.getElementById('top-logo');
const D = () => store.data;
const film = (id) => store.film(id);
const filmsOf = (ids) => ids.map(film).filter(Boolean);
let renderToken = 0;
let navDepth = 0;

// ============================================================
// Routeur
// ============================================================
const TABS = { home: 'home', search: 'search', diary: 'diary', lists: 'lists', profile: 'profile' };
const routes = [
  [/^\/(home)?$/, home, 'home'],
  [/^\/search$/, search, 'search'],
  [/^\/film\/(.+)$/, filmPage],
  [/^\/diary$/, diary, 'diary'],
  [/^\/entry\/(.+)$/, entryPage],
  [/^\/lists$/, lists, 'lists'],
  [/^\/list\/(.+)$/, listPage],
  [/^\/watchlist$/, watchlist],
  [/^\/profile$/, profile, 'profile'],
  [/^\/films$/, filmsPage],
  [/^\/likes$/, likesPage],
  [/^\/reviews$/, reviewsPage],
  [/^\/stats$/, statsPage],
  [/^\/settings$/, settingsPage],
  [/^\/person\/(.+)$/, personPage],
  [/^\/duel$/, duelPage, 'duel'],
  [/^\/setup$/, setupPage],
];

function router() {
  if (!isUnlocked()) return;
  const h = decodeURI(location.hash.slice(1)) || '/home';
  const [path, qs] = h.split('?');
  const params = new URLSearchParams(qs || '');
  for (const [re, view, tab] of routes) {
    const m = path.match(re);
    if (m) {
      const token = ++renderToken;
      document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
      const isRoot = !!tab;
      $back.hidden = isRoot;
      setTitle('');
      closeSheet();
      Promise.resolve(view(m[1] && decodeURIComponent(m[1]), params, token)).catch((e) => {
        console.error(e);
        if (token === renderToken) $view.innerHTML = errorBox(e);
      });
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = '#/home';
}

function setTitle(t) { $title.textContent = t; $title.hidden = !t; }
const current = (token) => token === renderToken;

window.addEventListener('hashchange', () => { navDepth++; router(); });
$back.addEventListener('click', () => {
  if (navDepth > 0) { navDepth -= 2; history.back(); } else location.hash = '#/home';
});

function errorBox(e) {
  const msg = {
    NO_KEY: `Il manque la clé TMDB pour chercher des films. <a href="#/settings">Ouvrir les réglages</a>`,
    BAD_KEY: `La clé TMDB n'est pas valide. <a href="#/settings">Vérifier dans les réglages</a>`,
    OFFLINE: `Pas de connexion internet. Tes films enregistrés restent disponibles.`,
  }[e?.message] || `Oups, quelque chose s'est mal passé (${esc(e?.message || e)}).`;
  return `<div class="notice">${msg}</div>`;
}

// ============================================================
// Accueil
// ============================================================
function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir';
}

async function home(_, __, token) {
  const d = D();
  const year = String(new Date().getFullYear());
  const thisYear = d.entries.filter((e) => e.date?.startsWith(year));
  const recent = [...d.entries].sort(byDateDesc);
  const recentFilms = [...new Set(recent.map((e) => e.filmId))].slice(0, 12).map(film).filter(Boolean);
  const wl = watchlistFilms();
  const needBackup = backupNeeded();

  $view.innerHTML = `
    <section class="hello">
      <h1>${greeting()} ${esc(d.settings.name)} <span class="sparkle">✦</span></h1>
      <p class="muted">${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    </section>
    ${needBackup ? `<a class="notice soft" href="#/settings">💾 Pense à faire une petite sauvegarde de tes films.</a>` : ''}
    <section class="stat-cards">
      <a class="stat-card pink" href="#/stats"><b>${thisYear.length}</b><span>films en ${year}</span></a>
      <a class="stat-card blue" href="#/films"><b>${watchedIds().length}</b><span>films vus</span></a>
      <a class="stat-card butter" href="#/watchlist"><b>${wl.length}</b><span>à voir</span></a>
    </section>
    ${wl.length ? `<button class="btn tonight block" data-act="tonight">${icon('shuffle')} Qu'est-ce qu'on regarde ce soir ?</button>` : ''}
    <section>
      <div class="sec-head"><h2>Vus récemment</h2><a href="#/diary">Journal</a></div>
      ${posterRow(recentFilms, `Ton journal est vide. Cherche un film et appuie sur « Ajouter au journal » ✨`)}
    </section>
    ${wl.length ? `<section><div class="sec-head"><h2>À voir</h2><a href="#/watchlist">Tout voir</a></div>${posterRow(wl.slice(0, 12))}</section>` : ''}
    <section id="trending"><div class="sec-head"><h2>Tendances de la semaine</h2></div>
      ${tmdb.hasKey() ? '<div class="hscroll skeleton-row"></div>' : `<div class="notice">Ajoute ta clé TMDB dans les <a href="#/settings">réglages</a> pour chercher des films.</div>`}
    </section>`;

  if (tmdb.hasKey()) {
    try {
      const t = await tmdb.trending();
      if (!current(token)) return;
      document.querySelector('#trending .hscroll').outerHTML = posterRow(t);
    } catch (e) {
      if (current(token)) document.querySelector('#trending .hscroll').outerHTML = errorBox(e);
    }
  }
}

function watchedIds() {
  return Object.entries(D().meta).filter(([, m]) => m.watched).map(([id]) => id);
}
function watchlistFilms() {
  return Object.entries(D().meta)
    .filter(([, m]) => m.watchlist)
    .sort((a, b) => b[1].watchlist - a[1].watchlist)
    .map(([id]) => film(id))
    .filter(Boolean);
}
function backupNeeded() {
  const d = D();
  if (d.entries.length + Object.keys(d.meta).length < 15) return false;
  return !d.settings.lastBackup || Date.now() - d.settings.lastBackup > 30 * 864e5;
}

function tonight() {
  const wl = watchlistFilms();
  if (!wl.length) return;
  const f = wl[Math.floor(Math.random() * wl.length)];
  openSheet(`<div class="tonight-pick">
      <p class="muted">Ce soir, on regarde…</p>
      <div class="tonight-poster">${posterImg(f, 'w500')}</div>
      <h3>${esc(f.title)} <span class="muted">${esc(f.year || '')}</span></h3>
      <a class="btn primary block" href="#/film/${esc(f.id)}">Voir la fiche</a>
      <button class="btn ghost block" data-act="tonight">${icon('shuffle')} Un autre !</button>
    </div>`);
}

// ============================================================
// Recherche
// ============================================================
let lastQuery = '';
let searchTimer;

function search(_, params) {
  setTitle('Rechercher');
  const addTo = params.get('addTo');
  $view.innerHTML = `
    <div class="search-box">${icon('search')}
      <input id="q" type="search" placeholder="Un film, un·e réalisateur·rice, un·e acteur·rice…" autocomplete="off" autocorrect="off" enterkeyhint="search" value="${esc(lastQuery)}">
    </div>
    <div id="results"></div>
    <button class="btn ghost block" data-act="manual-add">${icon('plus')} Ajouter un film à la main</button>`;
  const q = document.getElementById('q');
  q.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(q.value, addTo), 350);
  });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') q.blur(); });
  if (lastQuery) runSearch(lastQuery, addTo);
  else if (!tmdb.hasKey()) document.getElementById('results').innerHTML = errorBox(new Error('NO_KEY'));
  else setTimeout(() => q.focus(), 50);
}

async function runSearch(q, addTo) {
  lastQuery = q.trim();
  const box = document.getElementById('results');
  if (!box) return;
  if (!lastQuery) { box.innerHTML = ''; return; }
  // recherche aussi dans les films déjà enregistrés (y compris ajoutés à la main)
  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nq = norm(lastQuery);
  const mine = Object.values(D().films).filter((f) => f.id.startsWith('m_') && norm(f.title).includes(nq));
  box.innerHTML = '<p class="muted center">Recherche…</p>';
  try {
    const [{ results }, people] = await Promise.all([
      tmdb.search(lastQuery),
      tmdb.searchPeople(lastQuery).catch(() => []),
    ]);
    if (norm(lastQuery) !== nq || !document.getElementById('results')) return;
    const all = [...mine, ...results];
    // les personnes passent en premier si leur nom correspond bien à la recherche
    const strong = people.filter((p) => norm(p.name).includes(nq) || nq.split(' ').every((w) => norm(p.name).includes(w)));
    const shownPeople = (strong.length ? strong : people).slice(0, strong.length ? 4 : 2);
    const peopleHtml = shownPeople.length
      ? `<h2 class="res-title">Personnes</h2><ul class="results people">${shownPeople.map(personRow).join('')}</ul>`
      : '';
    const filmsHtml = all.length
      ? `<h2 class="res-title">Films</h2><ul class="results">${all.map((f) => resultRow(f)).join('')}</ul>`
      : '';
    box.innerHTML = strong.length ? peopleHtml + filmsHtml : filmsHtml + peopleHtml;
    if (!all.length && !shownPeople.length) box.innerHTML = '<p class="empty">Rien trouvé. Essaie le titre original ?</p>';
  } catch (e) {
    box.innerHTML = (mine.length ? `<ul class="results">${mine.map((f) => resultRow(f)).join('')}</ul>` : '') + errorBox(e);
  }
}

function personRow(p) {
  return `<li><a href="#/person/${esc(p.id)}">
    <span class="thumb round">${p.profile ? `<img loading="lazy" src="${esc(tmdb.img(p.profile, 'w185'))}" alt="">` : `<span class="poster-ph"><span>${esc(p.name[0])}</span></span>`}</span>
    <span class="r-text"><b>${esc(p.name)}</b>
      <span class="muted">${esc(tmdb.jobLabel(p.department))}${p.knownFor.length ? ' · ' + esc(p.knownFor.join(', ')) : ''}</span></span></a></li>`;
}

function resultRow(f) {
  const m = store.meta(f.id);
  const flags = [m.watched ? icon('eye', 'tiny seen') : '', m.watchlist ? icon('clock', 'tiny') : '', m.liked ? icon('heart', 'tiny liked') : ''].join('');
  return `<li><a href="#/film/${esc(f.id)}">
    <span class="thumb">${posterImg(f, 'w154')}</span>
    <span class="r-text"><b>${esc(f.title)}</b>
      <span class="muted">${esc(f.year || '')}${f.originalTitle && f.originalTitle !== f.title ? ' · ' + esc(f.originalTitle) : ''}</span>
      <span class="r-flags">${stars(m.rating)}${flags}</span></span></a></li>`;
}

function manualAdd() {
  const sheet = openSheet(`<h3>Ajouter un film à la main</h3>
    <p class="muted small">Pour un film introuvable (court-métrage, film de famille…)</p>
    <label>Titre<input id="m-title" required></label>
    <div class="row2"><label>Année<input id="m-year" inputmode="numeric" maxlength="4"></label>
    <label>Durée (min)<input id="m-runtime" inputmode="numeric"></label></div>
    <label>Réalisateur·rice<input id="m-dir"></label>
    <label class="file-label">Affiche (photo)<input id="m-poster" type="file" accept="image/*"></label>
    <button class="btn primary block" id="m-save">Ajouter</button>`);
  sheet.querySelector('#m-save').onclick = async () => {
    const title = sheet.querySelector('#m-title').value.trim();
    if (!title) return toast('Il faut au moins un titre');
    const file = sheet.querySelector('#m-poster').files[0];
    const f = {
      id: 'm_' + Date.now().toString(36),
      title,
      year: sheet.querySelector('#m-year').value.trim(),
      runtime: +sheet.querySelector('#m-runtime').value || 0,
      directors: sheet.querySelector('#m-dir').value.trim() ? [sheet.querySelector('#m-dir').value.trim()] : [],
      genres: [], cast: [], overview: '',
      poster: file ? await resizeImage(file, 342) : null,
    };
    store.upsertFilm(f);
    store.save();
    closeSheet();
    location.hash = '#/film/' + f.id;
  };
}

function resizeImage(file, width) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = Math.round((im.height / im.width) * width);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      im.onerror = () => resolve(null);
      im.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// ============================================================
// Fiche film
// ============================================================
const detailCache = new Map();

async function filmPage(id, _, token) {
  const cached = film(id) || detailCache.get(id);
  if (cached) renderFilm(cached, true);
  else $view.innerHTML = '<div class="loading">Chargement…</div>';
  if (id.startsWith('m_')) {
    if (!cached) $view.innerHTML = '<p class="empty">Film introuvable.</p>';
    return;
  }
  try {
    const f = await tmdb.details(id);
    detailCache.set(id, f);
    if (store.film(id)) { store.upsertFilm(f); store.save(); }
    if (current(token)) renderFilm(f);
  } catch (e) {
    if (!current(token)) return;
    if (!cached) $view.innerHTML = errorBox(e);
  }
}

function getFilmObj(id) {
  return detailCache.get(id) || film(id);
}

function renderFilm(f, partial = false) {
  const m = store.meta(f.id);
  const entries = store.entriesFor(f.id);
  const isFav = D().favorites.includes(f.id);
  const inLists = D().lists.filter((l) => l.items.includes(f.id));
  setTitle('');
  const backdrop = f.backdrop ? tmdb.img(f.backdrop, 'w780') : '';
  $view.innerHTML = `
    <div class="film-hero ${backdrop ? '' : 'no-bd'}" ${backdrop ? `style="--bd:url('${esc(backdrop)}')"` : ''}></div>
    <div class="film-head">
      <div class="film-poster">${posterImg(f, 'w342')}</div>
      <div class="film-meta">
        <h1>${esc(f.title)}</h1>
        <p class="muted">${esc(f.year || '')}${f.runtime ? ' · ' + fmtRuntime(f.runtime) : ''}</p>
        ${f.directorPeople?.length
          ? `<p class="small">Réalisé par ${f.directorPeople.map((d) => `<a class="person-link" href="#/person/${esc(d.id)}">${esc(d.name)}</a>`).join(', ')}</p>`
          : f.directors?.length ? `<p class="small">Réalisé par <b>${esc(f.directors.join(', '))}</b></p>` : ''}
        ${f.originalTitle && f.originalTitle !== f.title ? `<p class="small muted"><i>${esc(f.originalTitle)}</i></p>` : ''}
      </div>
    </div>

    <div class="action-card" data-film="${esc(f.id)}">
      <div class="action-row">
        <button class="act ${m.watched ? 'on seen' : ''}" data-act="toggle-watched">${icon('eye')}<span>${m.watched ? 'Vu' : 'Pas vu'}</span></button>
        <button class="act ${m.liked ? 'on liked' : ''}" data-act="toggle-like">${icon('heart')}<span>J'aime</span></button>
        <button class="act ${m.watchlist ? 'on wl' : ''}" data-act="toggle-watchlist">${icon('clock')}<span>À voir</span></button>
      </div>
      <div class="rate-row"><span class="muted small">${m.rating ? 'Ta note' : 'Noter'}</span>${starInput(m.rating || 0, 'rate')}</div>
      <button class="btn primary block" data-act="log">${icon('plus')} ${entries.length ? 'Revu ! Ajouter au journal' : 'Ajouter au journal'}</button>
      <div class="action-row2">
        <button class="btn ghost" data-act="add-to-list">${icon('lists')} Liste</button>
        <button class="btn ghost ${isFav ? 'fav-on' : ''}" data-act="toggle-fav">${icon('star')} ${isFav ? 'Favori' : 'Top 4'}</button>
      </div>
    </div>

    ${f.tagline ? `<p class="tagline">« ${esc(f.tagline)} »</p>` : ''}
    ${f.overview ? `<p class="overview">${esc(f.overview)}</p>` : partial && !f.id.startsWith('m_') ? '<p class="muted">…</p>' : ''}
    ${f.genres?.length ? `<div class="chips">${f.genres.map((g) => `<span class="chip">${esc(g)}</span>`).join('')}</div>` : ''}

    ${entries.length ? `<section><h2>Ton journal</h2><ul class="diary-mini">${entries.map((e) => `
      <li><a href="#/entry/${e.id}"><span>${fmtDate(e.date)}</span>${stars(e.rating)}${e.liked ? icon('heart', 'tiny liked') : ''}${e.rewatch ? icon('repeat', 'tiny') : ''}${e.review ? icon('review', 'tiny') : ''}</a>
      ${e.review ? `<p class="review-snippet">${esc(e.review.slice(0, 180))}${e.review.length > 180 ? '…' : ''}</p>` : ''}</li>`).join('')}</ul></section>` : ''}

    ${inLists.length ? `<section><h2>Dans tes listes</h2><div class="chips">${inLists.map((l) => `<a class="chip blue" href="#/list/${l.id}">${esc(l.name)}</a>`).join('')}</div></section>` : ''}

    ${f.cast?.length ? `<section><h2>Distribution</h2><div class="hscroll cast">${f.cast.map((c) => `
      <a class="cast-item" ${c.id ? `href="#/person/${esc(c.id)}"` : ''}><span class="cast-photo">${c.profile ? `<img loading="lazy" src="${tmdb.img(c.profile, 'w185')}" alt="">` : esc(c.name[0])}</span>
      <b>${esc(c.name)}</b><span class="muted">${esc(c.character || '')}</span></a>`).join('')}</div></section>` : ''}

    ${f.writers?.length || f.countries?.length ? `<section class="details small">
      ${f.writers?.length ? `<p><span class="muted">Scénario</span> ${esc(f.writers.join(', '))}</p>` : ''}
      ${f.countries?.length ? `<p><span class="muted">Pays</span> ${esc(f.countries.join(', '))}</p>` : ''}
      ${f.releaseDate ? `<p><span class="muted">Sortie</span> ${fmtDate(f.releaseDate)}</p>` : ''}
    </section>` : ''}

    ${f.similar?.length ? `<section><h2>Dans le même genre</h2>${posterRow(f.similar)}</section>` : ''}
    ${f.id.startsWith('m_') ? `<button class="btn ghost block" data-act="delete-manual">${icon('trash')} Supprimer ce film</button>` : '<p class="credit">Données : TMDB</p>'}
  `;
}

function refreshFilm(id) {
  const f = getFilmObj(id);
  if (f && location.hash.startsWith('#/film/')) {
    const y = window.scrollY;
    renderFilm(f);
    window.scrollTo(0, y);
  }
}

function filmActions(act, id) {
  const f = getFilmObj(id);
  const m = store.meta(id);
  switch (act) {
    case 'toggle-watched':
      if (m.watched && store.entriesFor(id).length) return toast('Ce film est dans ton journal : supprime d’abord les entrées.');
      store.setMeta(id, { watched: !m.watched, ...(m.watched ? { rating: 0, liked: false } : {}) }, f);
      toast(m.watched ? 'Retiré des films vus' : 'Marqué comme vu 👀');
      break;
    case 'toggle-like':
      store.setMeta(id, { liked: !m.liked, ...(!m.liked ? { watched: true } : {}) }, f);
      if (!m.liked) toast('Coup de cœur 💗');
      break;
    case 'toggle-watchlist':
      if (!m.watchlist && m.watched) toast('Déjà vu… mais ajouté à « À voir » pour le revoir !');
      store.setMeta(id, { watchlist: m.watchlist ? null : Date.now() }, f);
      if (!m.watchlist) toast('Ajouté à « À voir » ⏰');
      break;
    case 'toggle-fav': {
      const r = store.toggleFavorite(f);
      if (r === null) toast('Ton Top 4 est complet : retire un film depuis ton profil.');
      else toast(r ? 'Ajouté à ton Top 4 ⭐' : 'Retiré de ton Top 4');
      break;
    }
    case 'log': return logSheet({ filmId: id });
    case 'add-to-list': return addToListSheet(f);
    case 'delete-manual':
      confirmSheet('Supprimer ce film et tout ce qui le concerne ?').then((ok) => {
        if (!ok) return;
        const d = D();
        d.entries = d.entries.filter((e) => e.filmId !== id);
        delete d.meta[id];
        d.lists.forEach((l) => (l.items = l.items.filter((x) => x !== id)));
        d.favorites = d.favorites.filter((x) => x !== id);
        delete d.films[id];
        store.save();
        location.hash = '#/home';
      });
      return;
  }
  refreshFilm(id);
}

// ============================================================
// Journal : ajout / modification d'une entrée
// ============================================================
function seenLabel(iso) {
  if (iso === localISO()) return 'Vu aujourd’hui ✓';
  if (iso === localISO(new Date(Date.now() - 864e5))) return 'Vu hier';
  return 'Vu le ' + fmtDate(iso);
}

function logSheet({ filmId, entry }) {
  const f = getFilmObj(filmId);
  const e = entry || { date: localISO(), rating: store.meta(filmId).rating || 0, liked: store.meta(filmId).liked || false, rewatch: store.entriesFor(filmId).length > 0, review: '', tags: [], spoiler: false };
  const state = { rating: e.rating || 0, liked: !!e.liked, rewatch: !!e.rewatch };
  const sheet = openSheet(`
    <div class="log-head"><span class="thumb">${posterImg(f, 'w154')}</span>
      <div><p class="muted small">${entry ? 'Modifier' : 'J’ai vu…'}</p><h3>${esc(f.title)}</h3><p class="muted small">${esc(f.year || '')}</p></div></div>
    <div class="date-card">
      <span class="date-ic">${icon('diary')}</span>
      <span class="date-text"><span class="muted small">Date de visionnage</span><b id="l-date-text">${esc(seenLabel(e.date))}</b></span>
    </div>
    <div class="date-actions">
      <button type="button" class="chip-btn" data-days="0">Aujourd’hui</button>
      <button type="button" class="chip-btn" data-days="1">Hier</button>
      <span class="date-picker-btn chip-btn">📅 Changer la date
        <input type="date" id="l-date" value="${esc(e.date)}" max="${localISO()}" aria-label="Choisir la date"></span>
    </div>
    <div class="log-rate">${starInput(state.rating, 'sheet-rate')}
      <button type="button" class="act ${state.liked ? 'on liked' : ''}" id="l-like">${icon('heart')}</button></div>
    <label class="check"><input type="checkbox" id="l-rewatch" ${state.rewatch ? 'checked' : ''}> ${icon('repeat', 'tiny')} Je l’avais déjà vu</label>
    <label>Ma critique<textarea id="l-review" rows="5" placeholder="Qu’en as-tu pensé ?">${esc(e.review)}</textarea></label>
    <label class="check"><input type="checkbox" id="l-spoiler" ${e.spoiler ? 'checked' : ''}> Contient des spoilers</label>
    <label>Tags <span class="muted small">(séparés par des virgules)</span><input id="l-tags" value="${esc((e.tags || []).join(', '))}" placeholder="cinéma, avec maman, pleuré…"></label>
    <button class="btn primary block" id="l-save">${entry ? 'Enregistrer' : 'Ajouter au journal'}</button>
    ${entry ? `<button class="btn ghost danger-text block" id="l-del">${icon('trash')} Supprimer l’entrée</button>` : ''}
  `);
  const dateInput = sheet.querySelector('#l-date');
  const syncDate = () => {
    if (!dateInput.value) dateInput.value = localISO();
    if (dateInput.value > localISO()) dateInput.value = localISO();
    sheet.querySelector('#l-date-text').textContent = seenLabel(dateInput.value);
    sheet.querySelectorAll('[data-days]').forEach((b) => b.classList.toggle('on', localISO(new Date(Date.now() - b.dataset.days * 864e5)) === dateInput.value));
  };
  dateInput.addEventListener('change', syncDate);
  dateInput.addEventListener('input', syncDate);
  sheet.querySelectorAll('[data-days]').forEach((b) => (b.onclick = () => {
    dateInput.value = localISO(new Date(Date.now() - b.dataset.days * 864e5));
    syncDate();
  }));
  syncDate();
  const si = sheet.querySelector('.star-input');
  si.addEventListener('click', (ev) => {
    const v = ratingFromClick(si, ev);
    if (v === null) return;
    state.rating = v;
    si.dataset.value = v;
    si.querySelectorAll('.star').forEach((s) => {
      const i = +s.dataset.i;
      s.className = 'star ' + (v >= i ? 'full' : v >= i - 0.5 ? 'half' : '');
    });
  });
  sheet.querySelector('#l-like').onclick = (ev) => {
    state.liked = !state.liked;
    ev.currentTarget.classList.toggle('on', state.liked);
    ev.currentTarget.classList.toggle('liked', state.liked);
  };
  sheet.querySelector('#l-save').onclick = () => {
    const data = {
      date: sheet.querySelector('#l-date').value || localISO(),
      rating: state.rating,
      liked: state.liked,
      rewatch: sheet.querySelector('#l-rewatch').checked,
      review: sheet.querySelector('#l-review').value.trim(),
      spoiler: sheet.querySelector('#l-spoiler').checked,
      tags: sheet.querySelector('#l-tags').value.split(',').map((t) => t.trim()).filter(Boolean),
    };
    if (entry) {
      store.updateEntry(entry.id, data);
      toast('Entrée modifiée');
    } else {
      store.addEntry({ filmId, ...data }, f);
      toast('Ajouté au journal 🎬');
    }
    closeSheet();
    setTimeout(router, 10);
  };
  sheet.querySelector('#l-del')?.addEventListener('click', async () => {
    closeSheet();
    await new Promise((r) => setTimeout(r, 260));
    if (await confirmSheet('Supprimer cette entrée du journal ?')) {
      store.deleteEntry(entry.id);
      toast('Entrée supprimée');
      if (location.hash.startsWith('#/entry/')) location.hash = '#/film/' + filmId;
      else router();
    }
  });
}

// ============================================================
// Journal (diary)
// ============================================================
function diary(_, params) {
  setTitle('Journal');
  const all = [...D().entries].sort(byDateDesc);
  const years = [...new Set(all.map((e) => e.date.slice(0, 4)))];
  const year = params.get('year') || '';
  const list = year ? all.filter((e) => e.date.startsWith(year)) : all;
  let html = years.length > 1
    ? `<div class="pills">${['', ...years].map((y) => `<a class="pill ${y === year ? 'on' : ''}" href="#/diary${y ? '?year=' + y : ''}">${y || 'Tout'}</a>`).join('')}</div>`
    : '';
  if (!list.length) {
    $view.innerHTML = html + `<div class="empty-state">${icon('diary', 'big')}<p>Ton journal est vide.</p><a class="btn primary" href="#/search">Chercher un film</a></div>`;
    return;
  }
  let lastMonth = '';
  html += '<ul class="diary">';
  for (const e of list) {
    const f = film(e.filmId);
    if (!f) continue;
    const ym = e.date.slice(0, 7);
    if (ym !== lastMonth) {
      lastMonth = ym;
      html += `<li class="month">${MONTHS[+ym.slice(5) - 1]} ${ym.slice(0, 4)}</li>`;
    }
    html += `<li><a href="#/entry/${e.id}">
      <span class="day">${+e.date.slice(8)}</span>
      <span class="thumb">${posterImg(f, 'w154')}</span>
      <span class="d-text"><b>${esc(f.title)}</b><span class="muted small">${esc(f.year || '')}</span>
        <span class="d-flags">${stars(e.rating)}${e.liked ? icon('heart', 'tiny liked') : ''}${e.rewatch ? icon('repeat', 'tiny') : ''}${e.review ? icon('review', 'tiny') : ''}</span></span></a></li>`;
  }
  $view.innerHTML = html + '</ul>';
}

function entryPage(id) {
  const e = D().entries.find((x) => x.id === id);
  if (!e) { $view.innerHTML = '<p class="empty">Entrée introuvable.</p>'; return; }
  const f = film(e.filmId);
  setTitle('Journal');
  $view.innerHTML = `
    <div class="entry">
      <a class="entry-poster" href="#/film/${esc(f.id)}">${posterImg(f, 'w342')}</a>
      <h1><a href="#/film/${esc(f.id)}">${esc(f.title)}</a> <span class="muted">${esc(f.year || '')}</span></h1>
      <p class="muted">Vu le ${fmtDate(e.date)}${e.rewatch ? ' · revu' : ''}</p>
      <p class="entry-rating">${stars(e.rating, 'big')}${e.liked ? icon('heart', 'liked mid') : ''}</p>
      ${e.review ? (e.spoiler
        ? `<details class="review spoiler"><summary>⚠️ Contient des spoilers — afficher</summary><p>${esc(e.review).replace(/\n/g, '<br>')}</p></details>`
        : `<div class="review"><p>${esc(e.review).replace(/\n/g, '<br>')}</p></div>`) : ''}
      ${e.tags?.length ? `<div class="chips">${e.tags.map((t) => `<span class="chip">#${esc(t)}</span>`).join('')}</div>` : ''}
      <button class="btn primary block" data-act="edit-entry" data-id="${e.id}">${icon('edit')} Modifier</button>
    </div>`;
}

// ============================================================
// Listes
// ============================================================
function lists() {
  setTitle('Listes');
  const wl = watchlistFilms();
  const ls = D().lists;
  $view.innerHTML = `
    <a class="list-card watch" href="#/watchlist">${collage(wl)}
      <span class="lc-text"><b>${icon('clock', 'tiny')} À voir</b><span class="muted">${wl.length} film${wl.length > 1 ? 's' : ''}</span></span></a>
    <div class="sec-head"><h2>Mes listes</h2><button class="btn small primary" data-act="new-list">${icon('plus')} Nouvelle</button></div>
    ${ls.length ? ls.map((l) => `<a class="list-card" href="#/list/${l.id}">${collage(filmsOf(l.items))}
      <span class="lc-text"><b>${esc(l.name)}</b><span class="muted">${l.items.length} film${l.items.length > 1 ? 's' : ''}${l.ranked ? ' · classement' : ''}</span>
      ${l.description ? `<span class="small muted clamp">${esc(l.description)}</span>` : ''}</span></a>`).join('')
      : '<p class="empty">Crée ta première liste : « Films de Noël », « Mon top Ghibli », « Pour pleurer »…</p>'}`;
}

function listForm(l = {}) {
  return `<label>Nom<input id="ls-name" value="${esc(l.name || '')}" placeholder="Mes films doudous"></label>
    <label>Description<textarea id="ls-desc" rows="3">${esc(l.description || '')}</textarea></label>
    <label class="check"><input type="checkbox" id="ls-ranked" ${l.ranked ? 'checked' : ''}> Liste classée (numérotée)</label>`;
}
function readListForm(sheet) {
  return {
    name: sheet.querySelector('#ls-name').value.trim(),
    description: sheet.querySelector('#ls-desc').value.trim(),
    ranked: sheet.querySelector('#ls-ranked').checked,
  };
}

function newListSheet(thenAdd) {
  const sheet = openSheet(`<h3>Nouvelle liste</h3>${listForm()}<button class="btn primary block" id="ls-save">Créer</button>`);
  setTimeout(() => sheet.querySelector('#ls-name').focus(), 300);
  sheet.querySelector('#ls-save').onclick = () => {
    const v = readListForm(sheet);
    if (!v.name) return toast('Donne un nom à ta liste');
    const l = store.createList(v);
    closeSheet();
    if (thenAdd) { store.addToList(l.id, thenAdd); toast(`Ajouté à « ${l.name} »`); refreshFilm(thenAdd.id); }
    else location.hash = '#/list/' + l.id;
  };
}

function addToListSheet(f) {
  const ls = D().lists;
  const sheet = openSheet(`<h3>Ajouter « ${esc(f.title)} » à…</h3>
    <ul class="pick-list">${ls.map((l) => `<li><button data-list="${l.id}" class="${l.items.includes(f.id) ? 'in' : ''}">
      <span>${esc(l.name)}</span><span class="muted small">${l.items.includes(f.id) ? '✓ déjà dedans' : l.items.length + ' films'}</span></button></li>`).join('')}</ul>
    <button class="btn primary block" id="pl-new">${icon('plus')} Nouvelle liste</button>`);
  sheet.querySelectorAll('[data-list]').forEach((b) => (b.onclick = () => {
    const l = store.list(b.dataset.list);
    if (l.items.includes(f.id)) { store.removeFromList(l.id, f.id); toast(`Retiré de « ${l.name} »`); }
    else { store.addToList(l.id, f); toast(`Ajouté à « ${l.name} »`); }
    closeSheet();
    refreshFilm(f.id);
  }));
  sheet.querySelector('#pl-new').onclick = () => { closeSheet(); setTimeout(() => newListSheet(f), 260); };
}

let listEditMode = false;
function listPage(id) {
  const l = store.list(id);
  if (!l) { $view.innerHTML = '<p class="empty">Liste introuvable.</p>'; return; }
  setTitle('');
  const fs = filmsOf(l.items);
  const watched = fs.filter((f) => store.meta(f.id).watched).length;
  $view.innerHTML = `
    <div class="list-head"><h1>${esc(l.name)}</h1>
      ${l.description ? `<p class="muted">${esc(l.description).replace(/\n/g, '<br>')}</p>` : ''}
      ${fs.length ? `<div class="progress"><span style="width:${(watched / fs.length) * 100}%"></span></div>
      <p class="small muted">Tu en as vu ${watched} sur ${fs.length}</p>` : ''}
      <div class="action-row2">
        <button class="btn ghost" data-act="pick-for-list" data-id="${l.id}">${icon('plus')} Ajouter</button>
        <button class="btn ghost ${listEditMode ? 'on' : ''}" data-act="list-edit-mode" data-id="${l.id}">${icon('edit')} ${listEditMode ? 'Terminé' : 'Modifier'}</button>
      </div></div>
    ${listEditMode ? `
      <ul class="edit-list">${fs.map((f, i) => `<li><span class="thumb">${posterImg(f, 'w92')}</span>
        <span class="el-title">${l.ranked ? `<b>${i + 1}.</b> ` : ''}${esc(f.title)}</span>
        <button data-act="list-move" data-id="${l.id}" data-film="${esc(f.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button data-act="list-move" data-id="${l.id}" data-film="${esc(f.id)}" data-dir="1" ${i === fs.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        <button data-act="list-remove" data-id="${l.id}" data-film="${esc(f.id)}" class="danger-text">${icon('x')}</button></li>`).join('')}</ul>
      <button class="btn ghost block" data-act="list-settings" data-id="${l.id}">Nom, description, classement…</button>
      <button class="btn ghost danger-text block" data-act="list-delete" data-id="${l.id}">${icon('trash')} Supprimer la liste</button>`
      : posterGrid(fs, { ranked: l.ranked, info: true, empty: 'Liste vide. Ajoute des films avec le bouton « Ajouter » ou depuis une fiche film.' })}`;
}

// Petite recherche dans une feuille (pour listes et Top 4)
function filmPicker(title, onPick, { allowText = false } = {}) {
  const sheet = openSheet(`<h3>${esc(title)}</h3>
    <div class="search-box">${icon('search')}<input id="pk-q" type="search" placeholder="Titre…" autocomplete="off"></div>
    <ul class="results compact" id="pk-res"></ul>`);
  const q = sheet.querySelector('#pk-q');
  const res = sheet.querySelector('#pk-res');
  const showLocal = () => {
    const mine = [...new Set([...watchedIds(), ...watchlistFilms().map((f) => f.id)])].map(film).filter(Boolean).slice(0, 30);
    res.innerHTML = mine.map((f) => pickRow(f)).join('');
  };
  const pickRow = (f) => `<li><button data-pick="${esc(f.id)}"><span class="thumb">${posterImg(f, 'w92')}</span><span><b>${esc(f.title)}</b> <span class="muted">${esc(f.year || '')}</span></span></button></li>`;
  const textRow = () => allowText && q.value.trim()
    ? `<li><button data-text="1"><span class="thumb">${icon('edit')}</span><span>Juste « <b>${esc(q.value.trim())}</b> »</span></button></li>` : '';
  let found = new Map();
  let t;
  q.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      if (!q.value.trim()) return showLocal();
      try {
        const { results } = await tmdb.search(q.value.trim());
        results.forEach((f) => found.set(f.id, f));
        res.innerHTML = textRow() + (results.map(pickRow).join('') || (allowText ? '' : '<p class="empty">Rien trouvé</p>'));
      } catch (e) { res.innerHTML = textRow() + errorBox(e); }
    }, 350);
  });
  res.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-text]');
    if (t) return onPick({ id: null, title: q.value.trim(), poster: null }, t);
    const b = ev.target.closest('[data-pick]');
    if (!b) return;
    const f = film(b.dataset.pick) || found.get(b.dataset.pick);
    onPick(f, b);
  });
  showLocal();
  setTimeout(() => q.focus(), 300);
}

function watchlist(_, params) {
  setTitle('À voir');
  const sort = params.get('sort') || 'added';
  let fs = watchlistFilms();
  if (sort === 'title') fs.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  if (sort === 'year') fs.sort((a, b) => (b.year || '').localeCompare(a.year || ''));
  if (sort === 'old') fs.reverse();
  $view.innerHTML = `
    <div class="pills">${[['added', 'Récents'], ['old', 'Anciens'], ['title', 'A → Z'], ['year', 'Année']].map(([k, v]) => `<a class="pill ${k === sort ? 'on' : ''}" href="#/watchlist?sort=${k}">${v}</a>`).join('')}</div>
    ${fs.length ? `<button class="btn tonight block" data-act="tonight">${icon('shuffle')} Choisis pour moi !</button>` : ''}
    ${posterGrid(fs, { empty: 'Rien à voir pour l’instant. Appuie sur l’horloge ⏰ d’une fiche film pour l’ajouter ici.' })}`;
}

// ============================================================
// Profil
// ============================================================
function profile() {
  setTitle('');
  const d = D();
  const year = String(new Date().getFullYear());
  const watched = watchedIds();
  const favs = d.favorites.map(film);
  const recent = [...d.entries].sort(byDateDesc).slice(0, 4);
  const dist = ratingDistribution(Object.values(d.meta).map((m) => m.rating).filter(Boolean));
  $view.innerHTML = `
    <div class="profile-head">
      <div class="avatar">${esc((d.settings.name || 'J')[0])}</div>
      <h1>${esc(d.settings.name)}</h1>
      <div class="counts">
        <a href="#/films"><b>${watched.length}</b><span>Films</span></a>
        <a href="#/diary?year=${year}"><b>${d.entries.filter((e) => e.date.startsWith(year)).length}</b><span>En ${year}</span></a>
        <a href="#/lists"><b>${d.lists.length}</b><span>Listes</span></a>
        <a href="#/watchlist"><b>${watchlistFilms().length}</b><span>À voir</span></a>
      </div>
    </div>
    <section><div class="sec-head"><h2>Mon Top 4</h2></div>
      <div class="favs">${[0, 1, 2, 3].map((i) => favs[i]
        ? `<div class="fav">${poster(favs[i])}<button class="fav-x" data-act="fav-remove" data-film="${esc(favs[i].id)}" aria-label="Retirer">${icon('x')}</button></div>`
        : `<button class="fav empty-slot" data-act="fav-pick" data-i="${i}">${icon('plus')}</button>`).join('')}</div></section>
    ${recent.length ? `<section><div class="sec-head"><h2>Activité récente</h2><a href="#/diary">Journal</a></div>
      <div class="grid four">${recent.map((e) => { const f = film(e.filmId); return f ? `<a class="poster" href="#/entry/${e.id}"><span class="poster-frame">${posterImg(f)}</span><span class="poster-info">${stars(e.rating)}${e.liked ? icon('heart', 'tiny liked') : ''}</span></a>` : ''; }).join('')}</div></section>` : ''}
    ${dist.total ? `<section><div class="sec-head"><h2>Mes notes</h2></div>${distChart(dist)}</section>` : ''}
    <nav class="menu">
      <a href="#/films">${icon('film')} Films <span>${watched.length}</span></a>
      <a href="#/diary">${icon('diary')} Journal <span>${d.entries.length}</span></a>
      <a href="#/reviews">${icon('review')} Critiques <span>${d.entries.filter((e) => e.review).length}</span></a>
      <a href="#/likes">${icon('heart')} Coups de cœur <span>${Object.values(d.meta).filter((m) => m.liked).length}</span></a>
      <a href="#/lists">${icon('lists')} Listes <span>${d.lists.length}</span></a>
      <a href="#/watchlist">${icon('clock')} À voir <span>${watchlistFilms().length}</span></a>
      <a href="#/stats">${icon('chart')} Statistiques</a>
      <a href="#/settings">${icon('gear')} Réglages</a>
    </nav>`;
}

function ratingDistribution(ratings) {
  const buckets = {};
  for (let r = 0.5; r <= 5; r += 0.5) buckets[r] = 0;
  ratings.forEach((r) => (buckets[r] = (buckets[r] || 0) + 1));
  const max = Math.max(1, ...Object.values(buckets));
  const avg = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 0;
  return { buckets, max, total: ratings.length, avg };
}
function distChart({ buckets, max, total, avg }) {
  return `<div class="dist">
    <span class="dist-end">★</span>
    <div class="dist-bars">${Object.entries(buckets).map(([r, n]) => `<span class="bar" style="height:${Math.max(4, (n / max) * 100)}%" title="${r}★ : ${n}"><i>${n || ''}</i></span>`).join('')}</div>
    <span class="dist-end">★★★★★</span></div>
    <p class="small muted center">${total} films notés · moyenne ${avg.toFixed(1).replace('.', ',')} ★</p>`;
}

function filmsPage(_, params) {
  setTitle('Films');
  const sort = params.get('sort') || 'recent';
  const d = D();
  const lastSeen = {};
  d.entries.forEach((e) => { if (!lastSeen[e.filmId] || e.date > lastSeen[e.filmId]) lastSeen[e.filmId] = e.date; });
  let fs = watchedIds().map(film).filter(Boolean);
  const key = (f) => lastSeen[f.id] || localISO(new Date(store.meta(f.id).watchedAt || 0));
  const sorts = {
    recent: (a, b) => key(b).localeCompare(key(a)),
    rating: (a, b) => (store.meta(b.id).rating || 0) - (store.meta(a.id).rating || 0),
    title: (a, b) => a.title.localeCompare(b.title, 'fr'),
    year: (a, b) => (b.year || '').localeCompare(a.year || ''),
  };
  fs.sort(sorts[sort] || sorts.recent);
  $view.innerHTML = `<div class="pills">${[['recent', 'Récents'], ['rating', 'Note'], ['title', 'A → Z'], ['year', 'Année']].map(([k, v]) => `<a class="pill ${k === sort ? 'on' : ''}" href="#/films?sort=${k}">${v}</a>`).join('')}</div>
    ${posterGrid(fs, { info: true, empty: 'Aucun film vu pour l’instant.' })}`;
}

function likesPage() {
  setTitle('Coups de cœur');
  const fs = Object.entries(D().meta).filter(([, m]) => m.liked).map(([id]) => film(id)).filter(Boolean);
  $view.innerHTML = posterGrid(fs, { info: true, empty: 'Appuie sur le cœur d’une fiche film pour la retrouver ici 💗' });
}

function reviewsPage() {
  setTitle('Critiques');
  const es = D().entries.filter((e) => e.review).sort(byDateDesc);
  $view.innerHTML = es.length ? `<ul class="reviews">${es.map((e) => {
    const f = film(e.filmId);
    if (!f) return '';
    return `<li><a href="#/entry/${e.id}"><span class="thumb">${posterImg(f, 'w154')}</span>
      <span><b>${esc(f.title)}</b> <span class="muted small">${esc(f.year || '')}</span><br>${stars(e.rating)}${e.liked ? icon('heart', 'tiny liked') : ''}
      <span class="small muted"> · ${fmtDate(e.date)}</span>
      <p class="review-snippet">${e.spoiler ? '<i>⚠️ Spoilers</i>' : esc(e.review.slice(0, 200)) + (e.review.length > 200 ? '…' : '')}</p></span></a></li>`;
  }).join('')}</ul>` : '<p class="empty">Aucune critique pour l’instant.</p>';
}

// ============================================================
// Statistiques
// ============================================================
function statsPage(_, params) {
  setTitle('Statistiques');
  const d = D();
  const years = [...new Set(d.entries.map((e) => e.date.slice(0, 4)))].sort().reverse();
  const year = params.get('year') || (years[0] || String(new Date().getFullYear()));
  const es = year === 'all' ? d.entries : d.entries.filter((e) => e.date.startsWith(year));
  const fs = es.map((e) => film(e.filmId)).filter(Boolean);
  const unique = [...new Set(fs)];
  const minutes = fs.reduce((s, f) => s + (f.runtime || 0), 0);
  const count = (arr) => Object.entries(arr.reduce((acc, k) => ((acc[k] = (acc[k] || 0) + 1), acc), {})).sort((a, b) => b[1] - a[1]);
  const genres = count(unique.flatMap((f) => f.genres || [])).slice(0, 8);
  const directors = count(unique.flatMap((f) => f.directors || [])).filter(([, n]) => n > 1).slice(0, 6);
  const actors = count(unique.flatMap((f) => (f.cast || []).slice(0, 8).map((c) => c.name))).filter(([, n]) => n > 1).slice(0, 6);
  const decades = count(unique.filter((f) => f.year).map((f) => f.year.slice(0, 3) + '0s')).sort((a, b) => a[0].localeCompare(b[0]));
  const ratings = es.map((e) => e.rating).filter(Boolean);
  const top = [...es].filter((e) => e.rating).sort((a, b) => b.rating - a.rating).slice(0, 8);
  const topFilms = [...new Map(top.map((e) => [e.filmId, film(e.filmId)])).values()].filter(Boolean);

  const bars = (rows, cls) => {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return `<ul class="hbars ${cls}">${rows.map(([k, n]) => `<li><span class="hb-label">${esc(k)}</span><span class="hb-bar"><span style="width:${(n / max) * 100}%"></span></span><b>${n}</b></li>`).join('')}</ul>`;
  };

  let monthsHtml = '';
  if (year !== 'all') {
    const months = Array(12).fill(0);
    es.forEach((e) => months[+e.date.slice(5, 7) - 1]++);
    const max = Math.max(1, ...months);
    monthsHtml = `<section><h2>Films par mois</h2><div class="months">${months.map((n, i) => `<div class="m-col"><span class="m-bar" style="height:${Math.max(3, (n / max) * 100)}%"><i>${n || ''}</i></span><span class="m-label">${MONTHS_SHORT[i].slice(0, 3)}</span></div>`).join('')}</div></section>`;
  }

  $view.innerHTML = `
    <div class="pills">${[...years, 'all'].map((y) => `<a class="pill ${y === year ? 'on' : ''}" href="#/stats?year=${y}">${y === 'all' ? 'Depuis toujours' : y}</a>`).join('')}</div>
    ${!es.length ? '<p class="empty">Pas encore de films dans le journal pour cette période.</p>' : `
    <div class="big-stats">
      <div class="pink"><b>${es.length}</b><span>films vus</span></div>
      <div class="blue"><b>${Math.round(minutes / 60)}</b><span>heures</span></div>
      <div class="butter"><b>${es.filter((e) => e.review).length}</b><span>critiques</span></div>
      <div class="neon"><b>${es.filter((e) => e.liked).length}</b><span>coups de cœur</span></div>
    </div>
    ${monthsHtml}
    ${ratings.length ? `<section><h2>Mes notes</h2>${distChart(ratingDistribution(ratings))}</section>` : ''}
    ${topFilms.length ? `<section><h2>Les mieux notés</h2>${posterRow(topFilms)}</section>` : ''}
    ${genres.length ? `<section><h2>Genres préférés</h2>${bars(genres, 'pink')}</section>` : ''}
    ${decades.length ? `<section><h2>Par décennie</h2>${bars(decades, 'blue')}</section>` : ''}
    ${directors.length ? `<section><h2>Réalisateurs les plus vus</h2>${bars(directors, 'butter')}</section>` : ''}
    ${actors.length ? `<section><h2>Acteurs·rices les plus vus</h2>${bars(actors, 'neon')}</section>` : ''}
    `}`;
}


// ============================================================
// Personne : filmographie d'un·e réalisateur·rice ou acteur·rice
// ============================================================
const personCache = new Map();
let personTab = null;

async function personPage(id, _, token) {
  $view.innerHTML = '<div class="loading">Chargement…</div>';
  let p = personCache.get(id);
  if (!p) {
    try { p = await tmdb.person(id); } catch (e) {
      if (current(token)) $view.innerHTML = errorBox(e);
      return;
    }
    personCache.set(id, p);
  }
  if (!current(token)) return;
  const tabs = [['directed', 'Réalisation'], ['acted', 'Acteur·rice'], ['wrote', 'Scénario']].filter(([k]) => p[k].length);
  const preferred = p.department === 'Acting' ? 'acted' : p.department === 'Writing' ? 'wrote' : 'directed';
  if (!tabs.some(([k]) => k === personTab)) personTab = tabs.some(([k]) => k === preferred) ? preferred : tabs[0]?.[0];
  renderPerson(p, tabs);
}

function renderPerson(p, tabs) {
  setTitle('');
  const list = personTab ? p[personTab] : [];
  const seen = list.filter((f) => store.meta(f.id).watched).length;
  const life = [p.birthday && `Né·e le ${fmtDate(p.birthday)}`, p.place, p.deathday && `† ${fmtDate(p.deathday)}`].filter(Boolean).join(' · ');
  $view.innerHTML = `
    <div class="person-head">
      <span class="person-photo">${p.profile ? `<img src="${esc(tmdb.img(p.profile, 'w342'))}" alt="">` : esc(p.name[0])}</span>
      <div><h1>${esc(p.name)}</h1>
        <p class="muted small">${esc(tmdb.jobLabel(p.department))}</p>
        ${life ? `<p class="muted small">${esc(life)}</p>` : ''}</div>
    </div>
    ${p.biography ? `<details class="bio"><summary><span class="clamp4">${esc(p.biography)}</span><span class="more">Lire la suite</span></summary><p>${esc(p.biography).replace(/\n/g, '<br>')}</p></details>` : ''}
    ${tabs.length > 1 ? `<div class="pills">${tabs.map(([k, v]) => `<button class="pill ${k === personTab ? 'on' : ''}" data-act="person-tab" data-tab="${k}" data-id="${esc(p.id)}">${v} · ${p[k].length}</button>`).join('')}</div>` : ''}
    ${list.length ? `<div class="progress"><span style="width:${(seen / list.length) * 100}%"></span></div>
      <p class="small muted">Tu en as vu ${seen} sur ${list.length}</p>` : ''}
    ${posterGrid(list, { info: true, years: true, empty: 'Aucun film.' })}
    <p class="credit">Données : TMDB</p>`;
}

// ============================================================
// Pile ou face entre deux films
// ============================================================
const DUEL_KEY = 'jmdb:duel';
function loadDuel() {
  try { return JSON.parse(localStorage.getItem(DUEL_KEY)) || { left: null, right: null }; } catch { return { left: null, right: null }; }
}
function saveDuel(d) {
  try { localStorage.setItem(DUEL_KEY, JSON.stringify(d)); } catch {}
}

function duelSlot(side, f, label) {
  return `<button class="duel-slot ${f ? 'filled' : ''}" data-act="duel-pick" data-side="${side}">
    <span class="duel-label">${label}</span>
    ${f ? `<span class="duel-poster">${posterImg(f, 'w342')}</span><b class="duel-title">${esc(f.title)}</b>`
        : `<span class="duel-empty">${icon('plus')}<span>Choisir un film</span></span>`}
  </button>`;
}

function duelPage() {
  setTitle('Pile ou face');
  const d = loadDuel();
  $view.innerHTML = `
    <p class="muted center duel-intro">Deux films, une pièce, zéro dispute.</p>
    <div class="duel" id="duel">
      ${duelSlot('left', d.left, 'Pile')}
      <span class="vs">VS</span>
      ${duelSlot('right', d.right, 'Face')}
    </div>
    <div class="coin-wrap"><div class="coin" id="coin">
      <span class="coin-side pile">PILE</span><span class="coin-side face">FACE</span>
    </div></div>
    <button class="btn tonight block" id="flip" data-act="duel-flip" ${d.left && d.right ? '' : 'disabled'}>Lancer le pile ou face</button>
    <div id="duel-result" class="duel-result"></div>
    ${d.left || d.right ? `<button class="btn ghost block small" data-act="duel-clear">${icon('trash')} Vider</button>` : ''}`;
}

let flipping = false;
function duelFlip() {
  const d = loadDuel();
  if (flipping || !d.left || !d.right) return;
  flipping = true;
  const win = crypto.getRandomValues(new Uint8Array(1))[0] % 2 === 0 ? 'left' : 'right';
  const coin = document.getElementById('coin');
  const slots = document.querySelectorAll('.duel-slot');
  slots.forEach((s) => s.classList.remove('winner', 'loser'));
  document.getElementById('duel-result').innerHTML = '';
  coin.style.transition = 'none';
  coin.style.transform = 'rotateY(0deg)';
  void coin.offsetWidth;
  coin.style.transition = '';
  coin.classList.add('spinning');
  coin.style.transform = `rotateY(${1800 + (win === 'left' ? 0 : 180)}deg)`;
  setTimeout(() => {
    coin.classList.remove('spinning');
    flipping = false;
    const f = d[win];
    slots.forEach((s) => s.classList.add(s.dataset.side === win ? 'winner' : 'loser'));
    document.getElementById('duel-result').innerHTML = `
      <p class="duel-call">${win === 'left' ? 'Pile' : 'Face'} !</p>
      <p>Ce soir, on regarde <b>${esc(f.title)}</b> 🍿</p>
      ${f.id ? `<a class="btn primary block" href="#/film/${esc(f.id)}">Voir la fiche</a>` : ''}`;
    navigator.vibrate?.(30);
    document.getElementById('duel-result').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 1700);
}

// ============================================================
// Réglages
// ============================================================
function syncLabel(st) {
  return {
    saving: '☁️ Enregistrement en cours…',
    pending: '☁️ Enregistrement en cours…',
    offline: '📴 Hors connexion : tout sera envoyé dès le retour du réseau',
    error: '⚠️ Problème d’enregistrement en ligne (nouvel essai au prochain changement)',
  }[st] || '✅ Tout est enregistré en ligne';
}
onSyncStatus((st) => {
  const el = document.getElementById('s-sync');
  if (el) el.textContent = syncLabel(st);
});

function settingsPage() {
  setTitle('Réglages');
  const s = D().settings;
  $view.innerHTML = `
    <section class="card">
      <h2>Mon compte</h2>
      <p class="small">${icon('user', 'tiny')} ${esc(accountEmail())}</p>
      <p class="small sync-line" id="s-sync">${syncLabel(syncStatus())}</p>
      <p class="small muted">Tes films sont enregistrés sur ton compte : même si tu supprimes l’appli ou changes d’iPhone, il suffit de te reconnecter pour tout retrouver.</p>
      <button class="btn ghost block" data-act="logout">Se déconnecter</button>
    </section>
    <section class="card">
      <h2>Profil</h2>
      <label>Prénom<input id="s-name" value="${esc(s.name)}"></label>
    </section>
    <section class="card">
      <h2>Clé TMDB</h2>
      <p class="small muted">Elle sert à chercher les films et afficher les affiches.</p>
      <label>Clé d’API<input id="s-key" value="${esc(s.tmdbKey)}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Colle la clé ici"></label>
      <button class="btn primary block" data-act="save-settings">Enregistrer</button>
    </section>
    <section class="card">
      <h2>Mot de passe</h2>
      <p class="small muted">C’est celui de ton compte. Il sert aussi en secours si Face ID ne marche pas.</p>
      <label>Mot de passe actuel<input id="s-pw-old" type="password" autocomplete="current-password"></label>
      <label>Nouveau mot de passe<input id="s-pw-new" type="password" autocomplete="new-password"></label>
      <button class="btn ghost block" data-act="change-password">Changer mon mot de passe</button>
    </section>
    <section class="card">
      <h2>Face ID & verrouillage</h2>
      <div id="s-bio"><p class="small muted">Vérification…</p></div>
      <label>Redemander l’identification
        <select id="s-delay">${LOCK_DELAYS.map(([ms, label]) => `<option value="${ms}" ${ms === (s.lockDelay || 60e3) ? 'selected' : ''}>${label} sans utiliser l’appli</option>`).join('')}</select></label>
    </section>
    <section class="card">
      <h2>Sauvegarde (en plus)</h2>
      <p class="small muted">Facultatif : une copie de tes films dans un fichier (Fichiers ou iCloud Drive).
      ${s.lastBackup ? `<br>Dernière sauvegarde : ${fmtDate(localISO(new Date(s.lastBackup)))}` : ''}</p>
      <button class="btn primary block" data-act="export">${icon('download')} Sauvegarder mes films</button>
      <label class="btn ghost block file-btn">${icon('share')} Restaurer une sauvegarde<input type="file" accept="application/json,.json" id="s-import" hidden></label>
    </section>
    <section class="card about">
      <div class="logo-badge big">JMDB</div>
      <p><b>Julia Movie Data Base</b></p>
      <p class="small muted">Fait avec amour, rien que pour toi 💗<br>Données films : The Movie Database (TMDB).</p>
      <button class="btn ghost danger-text block" data-act="reset">Tout effacer</button>
    </section>`;
  renderBioSetting();
  document.getElementById('s-delay').addEventListener('change', (ev) => {
    store.setSettings({ lockDelay: +ev.target.value });
    toast('Enregistré ✓');
  });
  document.getElementById('s-import').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    if (!(await confirmSheet('Remplacer tous les films de l’app par cette sauvegarde ?', 'Restaurer'))) return;
    try {
      store.importJSON(await file.text());
      toast('Sauvegarde restaurée ✨');
      router();
    } catch (e) {
      toast('Ce fichier n’est pas une sauvegarde JMDB');
    }
  });
}

async function renderBioSetting() {
  const box = document.getElementById('s-bio');
  if (!box) return;
  if (!(await biometricAvailable())) {
    box.innerHTML = '<p class="small muted">Face ID n’est pas disponible ici. Ouvre JMDB depuis son icône sur l’écran d’accueil de l’iPhone.</p>';
    return;
  }
  box.innerHTML = biometricEnabled()
    ? `<p class="small">✅ Face ID est activé : ton visage suffit pour entrer.</p><button class="btn ghost block" data-act="bio-off">Désactiver Face ID</button>`
    : `<p class="small muted">Entre dans JMDB avec ton visage au lieu du mot de passe.</p><button class="btn primary block" data-act="bio-on">Activer Face ID</button>`;
}

async function saveSettings() {
  const name = document.getElementById('s-name').value.trim() || 'Julia';
  const key = document.getElementById('s-key').value.trim();
  if (key && key !== D().settings.tmdbKey) {
    try { await tmdb.testKey(key); } catch (e) {
      return toast(e.message === 'BAD_KEY' ? 'Cette clé ne fonctionne pas 😕' : 'Impossible de vérifier la clé (connexion ?)');
    }
  }
  store.setSettings({ name, tmdbKey: key });
  toast('Enregistré ✓');
}

async function exportData() {
  const json = store.exportJSON();
  const name = `jmdb-sauvegarde-${localISO()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Sauvegarde JMDB' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    store.setSettings({ lastBackup: Date.now() });
    toast('Sauvegarde créée 💾');
  } catch (e) {
    if (e.name !== 'AbortError') toast('La sauvegarde a échoué');
  }
}

// Lien magique : #/setup?key=XXXX&name=Julia → configure l'app d'un coup
function setupPage(_, params) {
  const key = params.get('key');
  const name = params.get('name');
  const patch = {};
  if (key) patch.tmdbKey = key.trim();
  if (name) patch.name = name.trim();
  store.setSettings(patch);
  history.replaceState(null, '', '#/home');
  toast(key ? 'JMDB est prêt 🎬' : 'Réglages enregistrés');
  router();
}

// ============================================================
// Actions (délégation des clics)
// ============================================================
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const filmId = el.closest('[data-film]')?.dataset.film;

  if (act === 'rate' && filmId) {
    const v = ratingFromClick(el, ev);
    if (v === null) return;
    store.setMeta(filmId, { rating: v, ...(v ? { watched: true } : {}) }, getFilmObj(filmId));
    return refreshFilm(filmId);
  }
  if (['toggle-watched', 'toggle-like', 'toggle-watchlist', 'toggle-fav', 'log', 'add-to-list', 'delete-manual'].includes(act) && filmId) {
    return filmActions(act, filmId);
  }

  switch (act) {
    case 'close-sheet': return closeSheet();
    case 'tonight': return tonight();
    case 'duel-pick': {
      const side = el.dataset.side;
      return filmPicker(side === 'left' ? 'Film de gauche (Pile)' : 'Film de droite (Face)', (f) => {
        const d = loadDuel();
        d[side] = { id: f.id, title: f.title, year: f.year, poster: f.poster };
        saveDuel(d);
        closeSheet();
        duelPage();
      }, { allowText: true });
    }
    case 'duel-flip': return duelFlip();
    case 'duel-clear': saveDuel({ left: null, right: null }); return duelPage();
    case 'person-tab': {
      personTab = el.dataset.tab;
      const p = personCache.get(el.dataset.id);
      const tabs = [['directed', 'Réalisation'], ['acted', 'Acteur·rice'], ['wrote', 'Scénario']].filter(([k]) => p[k].length);
      return renderPerson(p, tabs);
    }
    case 'manual-add': return manualAdd();
    case 'new-list': return newListSheet();
    case 'edit-entry': {
      const e = D().entries.find((x) => x.id === el.dataset.id);
      return logSheet({ filmId: e.filmId, entry: e });
    }
    case 'pick-for-list': {
      const id = el.dataset.id;
      return filmPicker('Ajouter à la liste', (f, btn) => {
        if (store.addToList(id, f)) { toast(`« ${f.title} » ajouté`); btn.classList.add('in'); }
        else toast('Déjà dans la liste');
        listPage(id);
      });
    }
    case 'list-edit-mode': listEditMode = !listEditMode; return listPage(el.dataset.id);
    case 'list-move': store.moveInList(el.dataset.id, el.dataset.film, +el.dataset.dir); return listPage(el.dataset.id);
    case 'list-remove': store.removeFromList(el.dataset.id, el.dataset.film); return listPage(el.dataset.id);
    case 'list-settings': {
      const l = store.list(el.dataset.id);
      const sheet = openSheet(`<h3>Modifier la liste</h3>${listForm(l)}<button class="btn primary block" id="ls-save">Enregistrer</button>`);
      sheet.querySelector('#ls-save').onclick = () => {
        const v = readListForm(sheet);
        if (!v.name) return toast('Donne un nom à ta liste');
        store.updateList(l.id, v);
        closeSheet();
        listPage(l.id);
      };
      return;
    }
    case 'list-delete': {
      const l = store.list(el.dataset.id);
      if (await confirmSheet(`Supprimer la liste « ${l.name} » ? (les films restent dans ton journal)`)) {
        store.deleteList(l.id);
        listEditMode = false;
        location.hash = '#/lists';
      }
      return;
    }
    case 'fav-pick': {
      const i = +el.dataset.i;
      return filmPicker('Choisir un film pour ton Top 4', (f) => {
        store.setFavoriteAt(i, f);
        closeSheet();
        profile();
      });
    }
    case 'fav-remove':
      ev.preventDefault();
      store.toggleFavorite({ id: el.dataset.film });
      return profile();
    case 'save-settings': return saveSettings();
    case 'bio-on':
      try { await enableBiometric(); toast('Face ID activé 🙂'); } catch { toast('Face ID n’a pas pu être activé'); }
      return renderBioSetting();
    case 'bio-off':
      disableBiometric(); toast('Face ID désactivé');
      return renderBioSetting();
    case 'change-password': {
      const oldPw = document.getElementById('s-pw-old'), newPw = document.getElementById('s-pw-new');
      try {
        await changePassword(oldPw.value, newPw.value);
        oldPw.value = newPw.value = '';
        toast('Mot de passe changé 🔒');
      } catch (e) { toast(e.message); }
      return;
    }
    case 'export': return exportData();
    case 'logout':
      if (await confirmSheet('Te déconnecter ? Tes films restent en sécurité sur ton compte.', 'Se déconnecter')) {
        toast('À bientôt 💗');
        await logOutAndWipe();
      }
      return;
    case 'reset':
      if (await confirmSheet('Effacer TOUS les films, le journal et les listes, aussi sur ton compte ? C’est définitif.', 'Tout effacer')) {
        if (await confirmSheet('Vraiment sûre ? Pense à faire une sauvegarde avant.', 'Oui, tout effacer')) {
          store.reset();
          toast('Tout a été effacé');
          location.hash = '#/home';
        }
      }
      return;
  }
});

// ============================================================
// Démarrage
// ============================================================
// Après l'ouverture : on récupère la dernière version du compte
// (modifications faites sur un autre appareil) et on rafraîchit si besoin.
async function refreshFromCloud() {
  const before = JSON.stringify(D());
  try { await pull(); } catch (e) { console.error(e); return; }
  const sheetOpen = document.getElementById('sheet-root').classList.contains('open');
  if (JSON.stringify(D()) !== before && !sheetOpen && isUnlocked()) router();
}

requireUnlock().then(() => { router(); refreshFromCloud(); });
watchBackground(() => { router(); refreshFromCloud(); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
