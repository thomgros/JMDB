// Accès à The Movie Database (TMDB) : recherche, affiches, fiches films.
import { store } from './store.js';

const API = 'https://api.themoviedb.org/3';
const memo = new Map();

export function img(path, size = 'w342') {
  if (!path) return '';
  if (path.startsWith('data:') || path.startsWith('http')) return path;
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

export const hasKey = () => !!(store.data.settings.tmdbKey || '').trim();

async function get(path, params = {}, key = store.data.settings.tmdbKey) {
  key = (key || '').trim();
  if (!key) throw new Error('NO_KEY');
  const url = new URL(API + path);
  const headers = { accept: 'application/json' };
  // Clé v3 (32 caractères) ou jeton de lecture v4 (long)
  if (key.length > 40) headers.Authorization = 'Bearer ' + key;
  else url.searchParams.set('api_key', key);
  url.searchParams.set('language', 'fr-FR');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const cacheKey = url.toString();
  if (memo.has(cacheKey)) return memo.get(cacheKey);
  let r;
  try {
    r = await fetch(url, { headers });
  } catch {
    throw new Error('OFFLINE');
  }
  if (r.status === 401) throw new Error('BAD_KEY');
  if (!r.ok) throw new Error('HTTP_' + r.status);
  const json = await r.json();
  memo.set(cacheKey, json);
  return json;
}

export const lite = (m) => ({
  id: String(m.id),
  title: m.title,
  originalTitle: m.original_title,
  year: (m.release_date || '').slice(0, 4),
  poster: m.poster_path,
  backdrop: m.backdrop_path,
});

export async function testKey(key) {
  await get('/configuration', {}, key);
  return true;
}

export async function search(q, page = 1) {
  const r = await get('/search/movie', { query: q, page, include_adult: 'false' });
  return { results: r.results.map(lite), totalPages: r.total_pages };
}

export async function trending() {
  const r = await get('/trending/movie/week');
  return r.results.map(lite);
}

export async function details(id) {
  const d = await get('/movie/' + id, { append_to_response: 'credits,similar' });
  const crew = d.credits?.crew || [];
  return {
    id: String(d.id),
    title: d.title,
    originalTitle: d.original_title,
    year: (d.release_date || '').slice(0, 4),
    releaseDate: d.release_date,
    poster: d.poster_path,
    backdrop: d.backdrop_path,
    runtime: d.runtime || 0,
    genres: (d.genres || []).map((g) => g.name),
    directors: crew.filter((c) => c.job === 'Director').map((c) => c.name),
    writers: [...new Set(crew.filter((c) => c.department === 'Writing').map((c) => c.name))].slice(0, 4),
    cast: (d.credits?.cast || []).slice(0, 15).map((c) => ({ name: c.name, character: c.character, profile: c.profile_path })),
    overview: d.overview,
    tagline: d.tagline,
    countries: (d.production_countries || []).map((c) => c.name),
    similar: (d.similar?.results || []).slice(0, 12).map(lite),
  };
}
