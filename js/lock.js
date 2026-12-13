// Accès à JMDB : compte de Julia (email + mot de passe), Face ID, verrouillage.
// L'empreinte locale (PBKDF2) du mot de passe permet de déverrouiller même sans réseau.
import { store } from './store.js';
import * as cloud from './cloud.js';
import { esc } from './ui.js';

const ITERATIONS = 150000;
const ACTIVE_KEY = 'jmdb:lastActive';
export const LOCK_DELAYS = [
  [60e3, 'Après 1 minute'],
  [15 * 60e3, 'Après 15 minutes'],
  [60 * 60e3, 'Après 1 heure'],
  [24 * 60 * 60e3, 'Après 1 jour'],
];
const lockDelay = () => store.data.settings.lockDelay || 60e3;
function touch() { try { localStorage.setItem(ACTIVE_KEY, String(Date.now())); } catch {} }
function lastActive() { try { return +localStorage.getItem(ACTIVE_KEY) || 0; } catch { return 0; } }

const b64url = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations = ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return b64(bits);
}

export async function setPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt);
  store.setSettings({ lock: { salt: b64(salt), hash, iterations: ITERATIONS } });
}

export async function checkPassword(password) {
  const l = store.data.settings.lock;
  if (!l) return true;
  const hash = await derive(password, unb64(l.salt), l.iterations);
  // comparaison à temps constant
  if (hash.length !== l.hash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ l.hash.charCodeAt(i);
  return diff === 0;
}

let unlocked = false;
let unlockedByBio = false;
export const isUnlocked = () => unlocked;

function markUnlocked(byBio = false) {
  unlocked = true;
  unlockedByBio = byBio;
  touch();
}
setInterval(() => { if (unlocked && !document.hidden) touch(); }, 20e3);

// ============================================================
// Face ID (clé d'accès WebAuthn liée au site, vérifiée localement)
// ============================================================
export async function biometricAvailable() {
  try {
    return !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch { return false; }
}
export const biometricEnabled = () => !!store.data.settings.bio;

export async function enableBiometric() {
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'JMDB' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'jmdb', displayName: store.data.settings.name || 'Julia' },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
      attestation: 'none',
    },
  });
  let pk = null;
  try { pk = cred.response.getPublicKey?.(); } catch {}
  store.setSettings({ bio: { id: b64(cred.rawId), pk: pk ? b64(pk) : null }, bioAsked: true });
}

export function disableBiometric() {
  store.setSettings({ bio: null });
}

// signature DER (ECDSA) → format brut r||s attendu par WebCrypto
function derToRaw(der) {
  const d = new Uint8Array(der);
  let i = 2;
  if (d[1] & 0x80) i += d[1] & 0x7f;
  const read = () => {
    const len = d[i + 1];
    let v = d.slice(i + 2, i + 2 + len);
    i += 2 + len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = read(), s2 = read();
  const raw = new Uint8Array(64);
  raw.set(r, 0); raw.set(s2, 32);
  return raw;
}

async function biometricCheck() {
  const bio = store.data.settings.bio;
  if (!bio) return false;
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const a = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [{ type: 'public-key', id: unb64(bio.id), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  const clientData = JSON.parse(new TextDecoder().decode(a.response.clientDataJSON));
  if (clientData.type !== 'webauthn.get' || clientData.challenge !== b64url(challenge)) return false;
  if (clientData.origin !== location.origin) return false;
  const authData = new Uint8Array(a.response.authenticatorData);
  if (!(authData[32] & 0x04)) return false; // Face ID / code de l'iPhone bien vérifié
  if (bio.pk) {
    const key = await crypto.subtle.importKey('spki', unb64(bio.pk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', a.response.clientDataJSON));
    const signed = new Uint8Array(authData.length + hash.length);
    signed.set(authData); signed.set(hash, authData.length);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(a.response.signature), signed);
    if (!ok) return false;
  }
  return true;
}

// ============================================================
// Écrans : connexion au compte, déverrouillage, Face ID
// ============================================================
const eye = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const pwField = (id, label, auto) => `<label>${label}<span class="pw-wrap">
  <input id="${id}" type="password" autocomplete="${auto}" autocapitalize="off" autocorrect="off" spellcheck="false">
  <button type="button" class="pw-eye" data-for="${id}" aria-label="Afficher">${eye}</button></span></label>`;
const faceIdSvg = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14V8a4 4 0 0 1 4-4h6M34 4h6a4 4 0 0 1 4 4v6M44 34v6a4 4 0 0 1-4 4h-6M14 44H8a4 4 0 0 1-4-4v-6"/><path d="M16 17v4M32 17v4M24 17v10h-2M17 33c4 3.5 10 3.5 14 0"/></svg>`;

function showScreen(html) {
  let el = document.getElementById('lock');
  if (!el) {
    el = document.createElement('div');
    el.id = 'lock';
    document.body.appendChild(el);
  }
  document.body.classList.add('locked');
  el.innerHTML = `<div class="lock-box"><div class="logo-badge big">JMDB</div>${html}</div>`;
  el.querySelectorAll('.pw-eye').forEach((b) => (b.onclick = () => {
    const i = el.querySelector('#' + b.dataset.for);
    i.type = i.type === 'password' ? 'text' : 'password';
  }));
  return el;
}

function hideScreen() {
  document.getElementById('lock')?.remove();
  document.body.classList.remove('locked');
}

// ---------- Connexion / création du compte ----------
function loginScreen(resolve, mode = 'login', prefill = '') {
  const create = mode === 'create';
  const el = showScreen(`
    <h1>${create ? 'Créer ton compte 💗' : 'Coucou 💗'}</h1>
    <p class="muted">${create
      ? 'Tes films seront enregistrés sur ton compte : tu ne les perdras plus jamais.'
      : 'Connecte-toi pour retrouver tous tes films.'}</p>
    <form id="lk-form" novalidate>
      <label>Email<input id="lk-email" type="email" autocomplete="${create ? 'username' : 'username'}" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="email" value="${esc(prefill)}"></label>
      ${pwField('lk-1', 'Mot de passe', create ? 'new-password' : 'current-password')}
      ${create ? pwField('lk-2', 'Encore une fois', 'new-password') : ''}
      <p class="lk-err" id="lk-err"></p>
      <button class="btn primary block">${create ? 'Créer mon compte' : 'Se connecter'}</button>
    </form>
    ${create
      ? `<button class="btn ghost block small" id="lk-switch">J’ai déjà un compte</button>`
      : `<button class="btn ghost block small" id="lk-forgot">Mot de passe oublié ?</button>
         <button class="btn ghost block small" id="lk-switch">Première fois ? Créer mon compte</button>`}`);
  const email = el.querySelector('#lk-email');
  const err = el.querySelector('#lk-err');
  el.querySelector('#lk-switch').onclick = () => loginScreen(resolve, create ? 'login' : 'create', email.value);
  el.querySelector('#lk-forgot')?.addEventListener('click', () => forgotScreen(resolve, email.value));
  el.querySelector('#lk-form').onsubmit = async (e) => {
    e.preventDefault();
    const pw = el.querySelector('#lk-1').value;
    if (!email.value.trim()) return (err.textContent = 'Il manque ton email.');
    if (create) {
      if (pw.length < 6) return (err.textContent = 'Au moins 6 caractères, s’il te plaît.');
      if (pw !== el.querySelector('#lk-2').value) return (err.textContent = 'Les deux mots de passe ne sont pas identiques.');
    }
    const btn = el.querySelector('#lk-form button.primary');
    btn.disabled = true;
    err.textContent = '';
    try {
      const user = create ? await cloud.signUp(email.value, pw) : await cloud.signIn(email.value, pw);
      await setPassword(pw); // permet de déverrouiller hors connexion
      showScreen(`<h1>Un instant…</h1><p class="muted">Je récupère tes films ✨</p>`);
      cloud.startSync(user);
      try { await cloud.pull(); } catch (e2) { console.error(e2); }
      markUnlocked();
      offerBiometric(resolve);
    } catch (e2) {
      err.textContent = cloud.errorMessage(e2);
      btn.disabled = false;
    }
  };
}

function forgotScreen(resolve, prefill = '') {
  const el = showScreen(`
    <h1>Mot de passe oublié</h1>
    <p class="muted">Indique ton email : tu vas recevoir un lien pour choisir un nouveau mot de passe. Pense à regarder dans les spams.</p>
    <form id="lk-form">
      <label>Email<input id="lk-email" type="email" autocapitalize="off" inputmode="email" value="${esc(prefill)}"></label>
      <p class="lk-err" id="lk-err"></p>
      <button class="btn primary block">Envoyer le lien</button>
    </form>
    <button class="btn ghost block" id="lk-back">Retour</button>`);
  el.querySelector('#lk-back').onclick = () => loginScreen(resolve, 'login', el.querySelector('#lk-email').value);
  el.querySelector('#lk-form').onsubmit = async (e) => {
    e.preventDefault();
    const err = el.querySelector('#lk-err');
    try {
      await cloud.resetPassword(el.querySelector('#lk-email').value);
      err.classList.add('ok');
      err.textContent = 'C’est envoyé ! Ouvre le lien reçu par email, puis reviens te connecter.';
    } catch (e2) {
      err.classList.remove('ok');
      err.textContent = cloud.errorMessage(e2);
    }
  };
}

// ---------- Proposer Face ID (une fois) ----------
async function offerBiometric(resolve) {
  if (biometricEnabled() || store.data.settings.bioAsked || !(await biometricAvailable())) {
    hideScreen();
    return resolve();
  }
  const el = showScreen(`
    <div class="faceid-icon">${faceIdSvg}</div>
    <h1>Entrer avec Face ID ?</h1>
    <p class="muted">Plus besoin de taper ton mot de passe : ton visage suffit. Le mot de passe reste là en secours.</p>
    <p class="lk-err" id="lk-err"></p>
    <button class="btn primary block" id="lk-bio-on">Activer Face ID</button>
    <button class="btn ghost block" id="lk-bio-no">Plus tard</button>`);
  el.querySelector('#lk-bio-on').onclick = async () => {
    try {
      await enableBiometric();
      hideScreen();
      resolve();
    } catch {
      el.querySelector('#lk-err').textContent = 'Face ID n’a pas pu être activé. Tu pourras réessayer dans Réglages.';
    }
  };
  el.querySelector('#lk-bio-no').onclick = () => {
    store.setSettings({ bioAsked: true });
    hideScreen();
    resolve();
  };
}

// ---------- Déverrouillage (déjà connectée) ----------
function unlockScreen(resolve) {
  const name = esc(store.data.settings.name || 'Julia');
  const el = showScreen(`
    <h1>Coucou ${name} ✦</h1>
    <form id="lk-form">
      ${pwField('lk-1', 'Mot de passe', 'current-password')}
      <p class="lk-err" id="lk-err"></p>
      <button class="btn primary block">Entrer</button>
    </form>
    <button class="btn ghost block small" id="lk-forgot">Mot de passe oublié ?</button>`);
  const input = el.querySelector('#lk-1');
  if (biometricEnabled()) {
    el.querySelector('#lk-form').insertAdjacentHTML('beforebegin', `<button class="btn faceid block" id="lk-bio">${faceIdSvg} Entrer avec Face ID</button><p class="or">ou avec ton mot de passe</p>`);
    const tryBio = async () => {
      try {
        if (await biometricCheck()) {
          markUnlocked(true);
          hideScreen();
          resolve();
        }
      } catch { /* annulé : le mot de passe reste possible */ }
    };
    el.querySelector('#lk-bio').onclick = tryBio;
    tryBio();
  } else {
    setTimeout(() => input.focus(), 100);
  }
  let fails = 0;
  el.querySelector('#lk-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = el.querySelector('#lk-form button.primary');
    btn.disabled = true;
    let ok = false;
    if (store.data.settings.lock) ok = await checkPassword(input.value);
    else {
      try { await cloud.signIn(cloud.currentUser().email, input.value); ok = true; await setPassword(input.value); } catch {}
    }
    if (ok) {
      markUnlocked();
      offerBiometric(resolve);
      return;
    }
    fails++;
    el.querySelector('#lk-err').textContent = 'Mot de passe incorrect.';
    input.value = '';
    setTimeout(() => { btn.disabled = false; input.focus(); }, Math.min(fails, 10) * 600);
  };
  // Oublié : on se déconnecte (les films restent en sécurité sur le compte) et on passe par l'email
  el.querySelector('#lk-forgot').onclick = async () => {
    const email = cloud.currentUser()?.email || '';
    await logOutAndWipe(false);
    forgotScreen(resolve, email);
  };
}

export function requireUnlock() {
  return new Promise(async (resolve) => {
    const user = await cloud.authReady();
    if (!user) return loginScreen(resolve, 'login');
    cloud.startSync(user);
    // encore dans le délai choisi : pas besoin de se ré-identifier
    if (Date.now() - lastActive() < lockDelay()) {
      markUnlocked();
      return resolve();
    }
    unlockScreen(resolve);
  });
}

// Re-verrouillage quand l'appli revient après un moment en arrière-plan
export function watchBackground(onRelock) {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (unlocked) touch();
      document.body.classList.add('blur');
    } else {
      document.body.classList.remove('blur');
      if (unlocked && Date.now() - lastActive() > lockDelay()) {
        unlocked = false;
        requireUnlock().then(onRelock);
      }
    }
  });
}

// Changement de mot de passe (depuis les réglages) : sur le compte et sur ce téléphone
export async function changePassword(current, next) {
  if (next.length < 6) throw new Error('Au moins 6 caractères, s’il te plaît.');
  try {
    await cloud.changeAccountPassword(current, next);
  } catch (e) {
    throw new Error(cloud.errorMessage(e));
  }
  await setPassword(next);
}

// Déconnexion : les films restent sur le compte, on vide seulement ce téléphone
export async function logOutAndWipe(reload = true) {
  await cloud.logOut();
  unlocked = false;
  try {
    Object.keys(localStorage).filter((k) => k.startsWith('jmdb:')).forEach((k) => localStorage.removeItem(k));
  } catch {}
  store.wipe();
  if (reload) location.reload();
}

export const accountEmail = () => cloud.currentUser()?.email || '';
