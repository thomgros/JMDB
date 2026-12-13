// Petits composants d'interface partagés.
import { img } from './tmdb.js';
import { store } from './store.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function localISO(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${+d} ${MONTHS[+m - 1]} ${y}`;
}
export function fmtRuntime(min) {
  if (!min) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

// ---------- Icônes ----------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  diary: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M12 8h5M12 12h5"/>',
  lists: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  heart: '<path d="M12 20s-7.5-4.6-9.3-9.2C1.4 7.4 3.6 4 7 4c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.4 0 5.6 3.4 4.3 6.8C19.5 15.4 12 20 12 20z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  repeat: '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  review: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4M3 12h18"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 19h14"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
};
export const icon = (name, cls = '') =>
  `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// ---------- Étoiles ----------
export function stars(r, cls = '') {
  if (!r) return '';
  const full = Math.floor(r), half = r % 1 ? '½' : '';
  return `<span class="stars ${cls}" aria-label="${r} étoiles">${'★'.repeat(full)}${half}</span>`;
}

export function starInput(value = 0, act = 'rate', extra = '') {
  let html = `<div class="star-input" data-act="${act}" data-value="${value}" ${extra}>`;
  for (let i = 1; i <= 5; i++) {
    const cls = value >= i ? 'full' : value >= i - 0.5 ? 'half' : '';
    html += `<span class="star ${cls}" data-i="${i}">★</span>`;
  }
  return html + '</div>';
}

// Calcule la note depuis un clic : moitié gauche = demi-étoile
export function ratingFromClick(el, ev) {
  const star = ev.target.closest('.star');
  if (!star) return null;
  const i = +star.dataset.i;
  const rect = star.getBoundingClientRect();
  const x = (ev.clientX ?? rect.left + rect.width) - rect.left;
  let v = x < rect.width * 0.42 ? i - 0.5 : i;
  if (v === +el.dataset.value) v = 0; // retaper la même note l'efface
  return v;
}

// ---------- Affiches ----------
export function posterImg(f, size = 'w342') {
  const src = img(f?.poster, size);
  return src
    ? `<img loading="lazy" src="${esc(src)}" alt="${esc(f.title)}">`
    : `<span class="poster-ph"><span>${esc(f?.title || '?')}</span></span>`;
}

export function poster(f, { size = 'w342', info = false, rank = null, cls = '', year = false } = {}) {
  if (!f) return '';
  const m = store.meta(f.id);
  const badges = info
    ? `<span class="poster-info">${stars(m.rating)}${m.liked ? icon('heart', 'tiny liked') : ''}${m.watched && !m.rating && !m.liked ? icon('eye', 'tiny seen') : ''}${year && f.year ? `<span class="p-year">${esc(f.year)}</span>` : ''}</span>`
    : '';
  return `<a class="poster ${cls} ${info && m.watched ? 'is-seen' : ''}" href="#/film/${esc(f.id)}">
    ${rank != null ? `<span class="rank">${rank}</span>` : ''}
    <span class="poster-frame">${posterImg(f, size)}</span>${badges}</a>`;
}

export function posterRow(films, empty = '') {
  if (!films.length) return empty ? `<p class="empty">${empty}</p>` : '';
  return `<div class="hscroll">${films.map((f) => poster(f)).join('')}</div>`;
}

export function posterGrid(films, opts = {}) {
  if (!films.length) return `<p class="empty">${opts.empty || 'Rien ici pour le moment.'}</p>`;
  return `<div class="grid">${films.map((f, i) => poster(f, { info: opts.info, year: opts.years, rank: opts.ranked ? i + 1 : null })).join('')}</div>`;
}

export function collage(films) {
  const four = films.slice(0, 4);
  let html = '<div class="collage">';
  for (let i = 0; i < 4; i++) {
    html += `<span class="c-item" style="--i:${i}">${four[i] ? posterImg(four[i], 'w185') : ''}</span>`;
  }
  return html + '</div>';
}

// ---------- Toast & feuilles ----------
let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

export function openSheet(html, { onMount } = {}) {
  const root = document.getElementById('sheet-root');
  sheetGen++;
  root.innerHTML = `<div class="sheet-backdrop" data-act="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true"><div class="sheet-grip"></div>${html}</div>`;
  root.classList.add('open');
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => root.classList.add('visible'));
  onMount?.(root.querySelector('.sheet'));
  return root.querySelector('.sheet');
}

let sheetGen = 0;
export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (!root.classList.contains('open')) return;
  root.classList.remove('visible');
  document.body.classList.remove('no-scroll');
  const gen = sheetGen;
  setTimeout(() => {
    if (gen !== sheetGen) return; // une nouvelle feuille a été ouverte entre-temps
    root.classList.remove('open');
    root.innerHTML = '';
  }, 250);
}

export function confirmSheet(message, okLabel = 'Supprimer') {
  return new Promise((resolve) => {
    const sheet = openSheet(`<p class="confirm-msg">${esc(message)}</p>
      <button class="btn danger block" data-ok>${esc(okLabel)}</button>
      <button class="btn ghost block" data-cancel>Annuler</button>`);
    sheet.querySelector('[data-ok]').onclick = () => { closeSheet(); resolve(true); };
    sheet.querySelector('[data-cancel]').onclick = () => { closeSheet(); resolve(false); };
  });
}
