// Compte de Julia (Firebase) : connexion par email + mot de passe,
// et synchronisation automatique de tous ses films dans le cloud.
import {
  initializeApp, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut,
  reauthenticateWithCredential, updatePassword, EmailAuthProvider, connectAuthEmulator,
  initializeFirestore, persistentLocalCache, persistentSingleTabManager, collection, doc, getDocs,
  writeBatch, connectFirestoreEmulator, waitForPendingWrites,
} from './vendor/firebase.js';
import { store } from './store.js';

const firebaseConfig = {
  apiKey: 'AIzaSyDOEGkgDqQY-aKR5LJRWKWfp7UAgNOVLrA',
  authDomain: 'jmdb-bc697.firebaseapp.com',
  projectId: 'jmdb-bc697',
  storageBucket: 'jmdb-bc697.firebasestorage.app',
  messagingSenderId: '910497583618',
  appId: '1:910497583618:web:c592282e7b4c724b000d1b',
};

const app = initializeApp(firebaseConfig);
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
let db;
try {
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() }) });
} catch {
  db = initializeFirestore(app, {});
}

// Tests locaux uniquement : ?emu=1 sur localhost → émulateurs Firebase
if (location.hostname === 'localhost' && new URLSearchParams(location.search).has('emu')) {
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, 'localhost', 8080);
}

// ---------------------------------------------------------------
// Authentification
// ---------------------------------------------------------------
export const currentUser = () => auth.currentUser;

export function authReady() {
  return new Promise((resolve) => {
    const off = onAuthStateChanged(auth, (u) => { off(); resolve(u); });
  });
}

const ERRORS = {
  'auth/invalid-email': 'Cette adresse email n’est pas valide.',
  'auth/missing-password': 'Il manque le mot de passe.',
  'auth/weak-password': 'Mot de passe trop court (6 caractères minimum).',
  'auth/email-already-in-use': 'Un compte existe déjà avec cet email : connecte-toi.',
  'auth/invalid-credential': 'Email ou mot de passe incorrect.',
  'auth/wrong-password': 'Mot de passe incorrect.',
  'auth/user-not-found': 'Aucun compte avec cet email.',
  'auth/too-many-requests': 'Trop d’essais. Attends quelques minutes et réessaie.',
  'auth/network-request-failed': 'Pas de connexion internet.',
  'auth/admin-restricted-operation': 'La création de compte est fermée.',
  'auth/operation-not-allowed': 'La création de compte est fermée.',
  'auth/requires-recent-login': 'Reconnecte-toi puis réessaie.',
};
export const errorMessage = (e) => ERRORS[e?.code] || 'Oups, ça n’a pas marché (' + (e?.code || e?.message || e) + ').';

export async function signIn(email, password) {
  return (await signInWithEmailAndPassword(auth, email.trim(), password)).user;
}
export async function signUp(email, password) {
  return (await createUserWithEmailAndPassword(auth, email.trim(), password)).user;
}
export const resetPassword = (email) => sendPasswordResetEmail(auth, email.trim());

export async function changeAccountPassword(current, next) {
  const u = auth.currentUser;
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, current));
  await updatePassword(u, next);
}

export async function logOut() {
  await flush().catch(() => {});
  // attend l'envoi des dernières modifications (au plus 4 s : hors ligne, elles partiront plus tard)
  await Promise.race([waitForPendingWrites(db).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  stopSync();
  pulled = false;
  await signOut(auth);
}

// ---------------------------------------------------------------
// Synchronisation
// Chaque film, entrée du journal et liste est un document à part dans
// users/{uid}/… ; seuls les documents modifiés sont envoyés.
// ---------------------------------------------------------------
const clean = (o) => JSON.parse(JSON.stringify(o ?? null));

function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + str.length;
}

// données de l'app → documents
function toDocs(d) {
  const docs = new Map();
  const ids = new Set([...Object.keys(d.films), ...Object.keys(d.meta)]);
  for (const id of ids) docs.set('films/' + id, clean({ film: d.films[id] || null, meta: d.meta[id] || null }));
  for (const e of d.entries) docs.set('entries/' + e.id, clean(e));
  for (const l of d.lists) docs.set('lists/' + l.id, clean(l));
  docs.set('profile/main', clean({
    favorites: d.favorites,
    name: d.settings.name,
    tmdbKey: d.settings.tmdbKey,
    lockDelay: d.settings.lockDelay || null,
  }));
  return docs;
}

// documents → données de l'app (en gardant les réglages propres à ce téléphone)
function fromDocs(docs, local) {
  const d = { films: {}, meta: {}, entries: [], lists: [], favorites: [] };
  for (const [path, v] of docs) {
    const [col, id] = path.split('/');
    if (col === 'films') {
      if (v.film) d.films[id] = v.film;
      if (v.meta) d.meta[id] = v.meta;
    } else if (col === 'entries') d.entries.push(v);
    else if (col === 'lists') d.lists.push(v);
  }
  d.lists.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const p = docs.get('profile/main') || {};
  d.favorites = (p.favorites || local.favorites || []).filter((id) => d.films[id]);
  d.settings = {
    ...local.settings,
    name: p.name || local.settings.name,
    tmdbKey: p.tmdbKey || local.settings.tmdbKey,
    lockDelay: p.lockDelay || local.settings.lockDelay,
  };
  return d;
}

let uid = null;
let pulled = false; // on n'envoie rien tant que ce téléphone n'a pas récupéré le compte
let unsub = null;
let timer = null;
let syncing = null;
const statusSubs = new Set();
let status = 'idle';
const setStatus = (s) => { status = s; statusSubs.forEach((f) => f(s)); };
export const syncStatus = () => status;
export const onSyncStatus = (f) => (statusSubs.add(f), () => statusSubs.delete(f));

const syncedKey = () => 'jmdb:synced:' + uid;
function loadSynced() {
  try { return new Map(Object.entries(JSON.parse(localStorage.getItem(syncedKey())) || {})); } catch { return new Map(); }
}
function saveSynced(m) {
  try { localStorage.setItem(syncedKey(), JSON.stringify(Object.fromEntries(m))); } catch {}
}

// Récupère tout le compte et le fusionne avec ce qui est sur le téléphone
export async function pull() {
  if (!uid) return;
  if (pulled) await flush().catch(() => {}); // d'abord envoyer les changements en attente
  const remote = new Map();
  await Promise.all(['films', 'entries', 'lists', 'profile'].map(async (col) => {
    const snap = await getDocs(collection(db, 'users', uid, col));
    snap.forEach((s) => remote.set(col + '/' + s.id, s.data()));
  }));
  const synced = loadSynced();
  const local = toDocs(store.data);
  const merged = new Map(remote);
  for (const [path, v] of local) {
    // jamais envoyé (ex. films ajoutés avant la connexion) → on le garde
    if (!remote.has(path) && !synced.has(path)) merged.set(path, v);
  }
  const newSynced = new Map();
  for (const [path, v] of remote) newSynced.set(path, hash(JSON.stringify(v)));
  saveSynced(newSynced);
  pulled = true;
  store.replaceData(fromDocs(merged, store.data)); // déclenche l'envoi des éléments locaux en plus
}

async function push() {
  if (!uid) return;
  const synced = loadSynced();
  // appareil jamais synchronisé : attendre la première récupération du compte
  if (!pulled && !synced.size) return;
  const docs = toDocs(store.data);
  const ops = [];
  for (const [path, v] of docs) {
    const h = hash(JSON.stringify(v));
    if (synced.get(path) !== h) ops.push(['set', path, v, h]);
  }
  for (const path of synced.keys()) if (!docs.has(path)) ops.push(['del', path]);
  if (!ops.length) { setStatus('saved'); return; }
  setStatus('saving');
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const [op, path, v] of ops.slice(i, i + 400)) {
      const [col, id] = path.split('/');
      const ref = doc(db, 'users', uid, col, id);
      if (op === 'set') batch.set(ref, v); else batch.delete(ref);
    }
    // commit() n'aboutit qu'une fois en ligne ; l'écriture est déjà mise en file
    // dans le cache local de Firestore, donc on met à jour l'état tout de suite.
    const chunk = ops.slice(i, i + 400);
    const done = batch.commit();
    for (const [op, path, , h] of chunk) { if (op === 'set') synced.set(path, h); else synced.delete(path); }
    saveSynced(synced);
    done.then(() => { if (!timer) setStatus(navigator.onLine === false ? 'offline' : 'saved'); })
      .catch((e) => { console.error(e); setStatus('error'); saveSynced(new Map()); });
  }
  if (navigator.onLine === false) setStatus('offline');
}

export function flush() {
  clearTimeout(timer);
  timer = null;
  syncing = (syncing || Promise.resolve()).then(push, push);
  return syncing;
}

export function startSync(user) {
  if (uid !== user.uid) pulled = false;
  uid = user.uid;
  stopSync();
  unsub = store.subscribe(() => {
    clearTimeout(timer);
    setStatus('pending');
    timer = setTimeout(flush, 800);
  });
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', flush);
}
function onVis() { if (document.hidden) flush(); }

export function stopSync() {
  unsub?.();
  unsub = null;
  clearTimeout(timer);
  document.removeEventListener('visibilitychange', onVis);
  window.removeEventListener('pagehide', flush);
}
