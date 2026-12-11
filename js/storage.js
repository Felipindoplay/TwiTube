import { getSession } from './auth.js';

const empty = () => ({
  version: 1,
  favorites: [],                     // logins da Twitch e IDs de canal do YouTube
  fusions: { manual: [], never: [] }, // manual: [{login, ytId, ytTitle}], never: ['login|ytId']
  cache: {},
  prefs: { tab: 'both', chatOpen: true },
});

export function profileKey(s = getSession()) {
  if (!s) return null;
  const id = s.primary === 'twitch' ? s.twitch?.userId : s.google?.channelId;
  return `launcher_profile_${s.primary}_${id}`;
}

export function loadProfile() {
  const k = profileKey();
  const saved = k ? JSON.parse(localStorage.getItem(k) || '{}') : {};
  return { ...empty(), ...saved };
}

export function saveProfile(p) {
  const k = profileKey();
  if (k) localStorage.setItem(k, JSON.stringify(p));
}

// Executa fn só se o valor em cache tiver expirado
export async function cached(p, key, ttl, fn) {
  const c = p.cache[key];
  if (c && Date.now() - c.at < ttl) return c.v;
  const v = await fn();
  p.cache[key] = { at: Date.now(), v };
  saveProfile(p);
  return v;
}

export function exportProfile(p) {
  const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'launcher-perfil.json' });
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function importProfile(file) {
  const p = { ...empty(), ...JSON.parse(await file.text()) };
  saveProfile(p);
  return p;
}
