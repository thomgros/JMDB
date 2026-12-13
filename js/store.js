// Stockage local de JMDB (tout reste sur l'iPhone de Julia).
const KEY = 'jmdb:v1';

function fresh() {
  return {
    version: 1,
    films: {},      // cache des films utilisés : { [id]: {id,title,year,poster,...} }
    meta: {},       // état par film : { [id]: {watched, liked, rating, watchlist, watchedAt} }
    entries: [],    // journal : [{id, filmId, date, rating, liked, rewatch, review, spoiler, tags, createdAt}]
    lists: [],      // listes : [{id, name, description, ranked, items:[filmId], createdAt, updatedAt}]
    favorites: [],  // 4 films favoris max
    settings: { name: 'Julia', tmdbKey: '', lastBackup: null, lock: null },
  };
}

function load() {
  let d;
  try { d = JSON.parse(localStorage.getItem(KEY)); } catch { d = null; }
  const base = fresh();
  if (!d || typeof d !== 'object') return base;
  return { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
}

let data = load();
const subs = new Set();

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const store = {
  get data() { return data; },

  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {
      alert("Impossible d'enregistrer : la mémoire est pleine. Fais une sauvegarde dans Réglages.");
    }
    subs.forEach((f) => f());
  },

  // ---------- Films ----------
  film(id) { return data.films[id]; },

  upsertFilm(f) {
    if (!f || !f.id) return;
    const { similar, ...rest } = f;
    data.films[f.id] = { ...(data.films[f.id] || {}), ...rest };
  },

  // ---------- État par film ----------
  meta(id) { return data.meta[id] || {}; },

  setMeta(id, patch, film) {
    if (film) this.upsertFilm(film);
    const m = { ...this.meta(id), ...patch };
    if (m.watched && !m.watchedAt) m.watchedAt = Date.now();
    if (!m.watched) { m.watchedAt = null; }
    // Un film vu sort automatiquement de la liste « À voir » (comme Letterboxd)
    if (patch.watched || patch.rating || patch.liked) m.watchlist = null;
    data.meta[id] = m;
    this.save();
  },

  entriesFor(id) {
    return data.entries.filter((e) => e.filmId === id).sort(byDateDesc);
  },

  // ---------- Journal ----------
  addEntry(entry, film) {
    if (film) this.upsertFilm(film);
    const e = { id: uid(), createdAt: Date.now(), tags: [], review: '', ...entry };
    data.entries.push(e);
    const m = this.meta(e.filmId);
    const patch = { watched: true, watchlist: null };
    if (e.rating) patch.rating = e.rating;
    if (e.liked) patch.liked = true;
    data.meta[e.filmId] = { ...m, ...patch, watchedAt: m.watchedAt || Date.now() };
    this.save();
    return e;
  },

  updateEntry(id, patch) {
    const e = data.entries.find((x) => x.id === id);
    if (!e) return;
    Object.assign(e, patch);
    // la note la plus récente devient la note du film
    const latest = this.entriesFor(e.filmId)[0];
    if (latest && latest.id === id && patch.rating !== undefined && patch.rating) {
      data.meta[e.filmId] = { ...this.meta(e.filmId), rating: patch.rating };
    }
    if (patch.liked) data.meta[e.filmId] = { ...this.meta(e.filmId), liked: true };
    this.save();
  },

  deleteEntry(id) {
    data.entries = data.entries.filter((e) => e.id !== id);
    this.save();
  },

  // ---------- Listes ----------
  createList({ name, description = '', ranked = false }) {
    const l = { id: uid(), name, description, ranked, items: [], createdAt: Date.now(), updatedAt: Date.now() };
    data.lists.unshift(l);
    this.save();
    return l;
  },
  list(id) { return data.lists.find((l) => l.id === id); },
  updateList(id, patch) {
    const l = this.list(id);
    if (!l) return;
    Object.assign(l, patch, { updatedAt: Date.now() });
    this.save();
  },
  deleteList(id) {
    data.lists = data.lists.filter((l) => l.id !== id);
    this.save();
  },
  addToList(listId, film) {
    const l = this.list(listId);
    if (!l) return false;
    this.upsertFilm(film);
    if (l.items.includes(film.id)) return false;
    l.items.push(film.id);
    l.updatedAt = Date.now();
    this.save();
    return true;
  },
  removeFromList(listId, filmId) {
    const l = this.list(listId);
    if (!l) return;
    l.items = l.items.filter((x) => x !== filmId);
    l.updatedAt = Date.now();
    this.save();
  },
  moveInList(listId, filmId, dir) {
    const l = this.list(listId);
    if (!l) return;
    const i = l.items.indexOf(filmId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= l.items.length) return;
    [l.items[i], l.items[j]] = [l.items[j], l.items[i]];
    this.save();
  },

  // ---------- Favoris ----------
  toggleFavorite(film) {
    const i = data.favorites.indexOf(film.id);
    if (i >= 0) { data.favorites.splice(i, 1); this.save(); return false; }
    if (data.favorites.length >= 4) return null;
    this.upsertFilm(film);
    data.favorites.push(film.id);
    this.save();
    return true;
  },
  setFavoriteAt(index, film) {
    this.upsertFilm(film);
    data.favorites = data.favorites.filter((x) => x !== film.id);
    data.favorites.splice(index, 0, film.id);
    data.favorites = data.favorites.slice(0, 4);
    this.save();
  },

  // ---------- Réglages / sauvegarde ----------
  setSettings(patch) {
    data.settings = { ...data.settings, ...patch };
    this.save();
  },

  exportJSON() {
    // le mot de passe et la clé ne partent jamais dans la sauvegarde
    const { lock, tmdbKey, bio, bioAsked, lockDelay, ...settings } = data.settings;
    return JSON.stringify({ ...data, settings, exportedAt: new Date().toISOString() }, null, 2);
  },

  importJSON(text) {
    const d = JSON.parse(text);
    if (!d || typeof d !== 'object' || !d.films || !Array.isArray(d.entries)) {
      throw new Error('Fichier non reconnu');
    }
    const { tmdbKey: keepKey, lock: keepLock, bio: keepBio, bioAsked, lockDelay } = data.settings;
    const base = fresh();
    data = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
    if (!data.settings.tmdbKey) data.settings.tmdbKey = keepKey;
    data.settings.lock = keepLock || null; // on garde toujours le mot de passe actuel
    Object.assign(data.settings, { bio: keepBio || null, bioAsked: !!bioAsked, lockDelay });
    delete data.exportedAt;
    this.save();
  },

  // remplace les films par ceux du compte (garde les réglages propres au téléphone)
  replaceData(d) {
    const base = fresh();
    data = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
    this.save();
  },

  // vide complètement ce téléphone (déconnexion)
  wipe() {
    data = fresh();
    try { localStorage.removeItem(KEY); } catch {}
  },

  reset() {
    const { tmdbKey, lock, bio, bioAsked, lockDelay } = data.settings;
    data = fresh();
    Object.assign(data.settings, { tmdbKey, lock: lock || null, bio: bio || null, bioAsked: !!bioAsked, lockDelay });
    this.save();
  },
};

export function byDateDesc(a, b) {
  return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0);
}
