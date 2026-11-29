// Verrou de JMDB : mot de passe choisi par Julia, stocké uniquement sous forme d'empreinte (PBKDF2).
import { store } from './store.js';
import { esc } from './ui.js';

const ITERATIONS = 150000;
const RELOCK_AFTER = 60 * 1000; // re-verrouille après 1 minute en arrière-plan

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
let hiddenAt = 0;
export const isUnlocked = () => unlocked;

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
    unlocked = true;
    hideScreen();
    resolve();
  };
}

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
  setTimeout(() => input.focus(), 100);
  let fails = 0;
  el.querySelector('#lk-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = el.querySelector('#lk-form button.primary');
    btn.disabled = true;
    const ok = await checkPassword(input.value);
    if (ok) {
      unlocked = true;
      hideScreen();
      resolve();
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
    store.setSettings({ lock: null });
    createScreen(resolve);
  };
}

export function requireUnlock() {
  return new Promise((resolve) => {
    if (!store.data.settings.lock) createScreen(resolve);
    else unlockScreen(resolve);
  });
}

// Re-verrouillage quand l'appli revient après un moment en arrière-plan
export function watchBackground(onRelock) {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      // on masque le contenu tout de suite (aperçu du sélecteur d'apps)
      document.body.classList.add('blur');
    } else {
      document.body.classList.remove('blur');
      if (unlocked && store.data.settings.lock && Date.now() - hiddenAt > RELOCK_AFTER) {
        unlocked = false;
        requireUnlock().then(onRelock);
      }
    }
  });
}

// Changement de mot de passe (depuis les réglages)
export async function changePassword(current, next) {
  if (!(await checkPassword(current))) throw new Error('Mot de passe actuel incorrect.');
  if (next.length < 4) throw new Error('Au moins 4 caractères, s’il te plaît.');
  await setPassword(next);
}
