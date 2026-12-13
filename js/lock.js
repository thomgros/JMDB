// Verrou de JMDB : mot de passe choisi par Julia, stocké uniquement sous forme d'empreinte (PBKDF2).
import { store } from './store.js';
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


const eye = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const pwField = (id, label, auto) => `<label>${label}<span class="pw-wrap">
  <input id="${id}" type="password" autocomplete="${auto}" autocapitalize="off" autocorrect="off" spellcheck="false">
  <button type="button" class="pw-eye" data-for="${id}" aria-label="Afficher">${eye}</button></span></label>`;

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

// Premier lancement : Julia choisit son mot de passe
function createScreen(resolve) {
  const name = esc(store.data.settings.name || 'Julia');
  const el = showScreen(`
    <h1>Bienvenue ${name} 💗</h1>
    <p class="muted">Choisis ton mot de passe : il protège ton JMDB. Toi seule le connais.</p>
    <form id="lk-form">
      ${pwField('lk-1', 'Mot de passe', 'new-password')}
      ${pwField('lk-2', 'Encore une fois', 'new-password')}
      <p class="lk-err" id="lk-err"></p>
      <button class="btn primary block">C'est parti !</button>
    </form>
    <p class="small muted">⚠️ Note-le bien quelque part : s'il est oublié, il n'y a aucun moyen de le récupérer.</p>`);
  el.querySelector('#lk-form').onsubmit = async (e) => {
    e.preventDefault();
    const a = el.querySelector('#lk-1').value, b = el.querySelector('#lk-2').value;
    const err = el.querySelector('#lk-err');
    if (a.length < 4) return (err.textContent = 'Au moins 4 caractères, s’il te plaît.');
    if (a !== b) return (err.textContent = 'Les deux mots de passe ne sont pas identiques.');
    await setPassword(a);
    markUnlocked();
    offerBiometric(resolve);
  };
}

// Proposer Face ID une fois (après la création ou un déverrouillage par mot de passe)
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
    } catch (e) {
      el.querySelector('#lk-err').textContent = 'Face ID n’a pas pu être activé. Tu pourras réessayer dans Réglages.';
    }
  };
  el.querySelector('#lk-bio-no').onclick = () => {
    store.setSettings({ bioAsked: true });
    hideScreen();
    resolve();
  };
}

const faceIdSvg = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14V8a4 4 0 0 1 4-4h6M34 4h6a4 4 0 0 1 4 4v6M44 34v6a4 4 0 0 1-4 4h-6M14 44H8a4 4 0 0 1-4-4v-6"/><path d="M16 17v4M32 17v4M24 17v10h-2M17 33c4 3.5 10 3.5 14 0"/></svg>`;

// Écran de déverrouillage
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
    const form = el.querySelector('#lk-form');
    form.insertAdjacentHTML('beforebegin', `<button class="btn faceid block" id="lk-bio">${faceIdSvg} Entrer avec Face ID</button><p class="or">ou avec ton mot de passe</p>`);
    const tryBio = async () => {
      try {
        if (await biometricCheck()) {
          markUnlocked(true);
          hideScreen();
          resolve();
        }
      } catch { /* annulé ou refusé : le mot de passe reste possible */ }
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
    const ok = await checkPassword(input.value);
    if (ok) {
      markUnlocked();
      offerBiometric(resolve);
      return;
    }
    fails++;
    el.querySelector('#lk-err').textContent = 'Mot de passe incorrect.';
    input.value = '';
    // petite attente qui s'allonge après plusieurs erreurs
    setTimeout(() => { btn.disabled = false; input.focus(); }, Math.min(fails, 10) * 600);
  };
  el.querySelector('#lk-forgot').onclick = () => forgotScreen(resolve);
}

function forgotScreen(resolve) {
  const el = showScreen(`
    <h1>Mot de passe oublié</h1>
    <p>Pour protéger tes films, il n’existe aucun moyen de retrouver le mot de passe.</p>
    <p>La seule solution est d’<b>effacer JMDB</b> sur ce téléphone et de recommencer. Si tu as fait une sauvegarde, tu pourras ensuite la restaurer dans <b>Moi → Réglages</b>.</p>
    <p class="small muted">Pour confirmer, écris <b>EFFACER</b> ci-dessous.</p>
    <input id="lk-confirm" autocapitalize="characters" autocomplete="off">
    <button class="btn danger block" id="lk-wipe">Tout effacer et recommencer</button>
    <button class="btn ghost block" id="lk-back">Retour</button>`);
  el.querySelector('#lk-back').onclick = () => unlockScreen(resolve);
  el.querySelector('#lk-wipe').onclick = () => {
    if (el.querySelector('#lk-confirm').value.trim().toUpperCase() !== 'EFFACER') return;
    store.reset();
    store.setSettings({ lock: null, bio: null, bioAsked: false });
    createScreen(resolve);
  };
}

export function requireUnlock() {
  return new Promise((resolve) => {
    // encore dans le délai choisi : pas besoin de se ré-identifier
    if (store.data.settings.lock && Date.now() - lastActive() < lockDelay()) {
      markUnlocked();
      return resolve();
    }
    if (!store.data.settings.lock) createScreen(resolve);
    else unlockScreen(resolve);
  });
}

// Re-verrouillage quand l'appli revient après un moment en arrière-plan
export function watchBackground(onRelock) {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (unlocked) touch();
      // on masque le contenu tout de suite (aperçu du sélecteur d'apps)
      document.body.classList.add('blur');
    } else {
      document.body.classList.remove('blur');
      if (unlocked && store.data.settings.lock && Date.now() - lastActive() > lockDelay()) {
        unlocked = false;
        requireUnlock().then(onRelock);
      }
    }
  });
}

// Changement de mot de passe (depuis les réglages)
export async function changePassword(current, next) {
  // entrée avec Face ID : pas besoin de l'ancien mot de passe (pratique s'il est oublié)
  if (!unlockedByBio && !(await checkPassword(current))) throw new Error('Mot de passe actuel incorrect.');
  if (next.length < 4) throw new Error('Au moins 4 caractères, s’il te plaît.');
  await setPassword(next);
}
