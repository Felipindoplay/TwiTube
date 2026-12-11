import { CONFIG } from './config.js';

const KEY = 'launcher_session';
export const getSession = () => JSON.parse(localStorage.getItem(KEY) || 'null');
const setSession = s => localStorage.setItem(KEY, JSON.stringify(s));
export const logout = () => localStorage.removeItem(KEY);
export const isValid = acc => !!acc && acc.exp > Date.now() + 60_000;

// ---- Twitch: Implicit Grant ----
export function loginTwitch() {
  const state = crypto.randomUUID();
  sessionStorage.setItem('tw_state', state);
  sessionStorage.setItem('tw_return', location.pathname + location.search); // volta para a página que pediu o login
  const p = new URLSearchParams({
    client_id: CONFIG.TWITCH_CLIENT_ID,
    redirect_uri: CONFIG.REDIRECT_URI,
    response_type: 'token',
    scope: CONFIG.TWITCH_SCOPES.join(' '),
    state,
  });
  location.href = 'https://id.twitch.tv/oauth2/authorize?' + p;
}

export async function handleTwitchRedirect() {
  if (!location.hash.includes('access_token')) return;
  const h = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search); // limpa o token da URL
  if (h.get('state') !== sessionStorage.getItem('tw_state')) throw new Error('Login da Twitch recusado: state inválido.');
  const token = h.get('access_token');
  const r = await fetch('https://id.twitch.tv/oauth2/validate', { headers: { Authorization: 'OAuth ' + token } });
  if (!r.ok) throw new Error('Token da Twitch inválido.');
  const v = await r.json();
  const s = getSession() || { primary: 'twitch' };
  s.twitch = { token, userId: v.user_id, login: v.login, scopes: v.scopes || [], exp: Date.now() + v.expires_in * 1000 };
  setSession(s);
  const back = sessionStorage.getItem('tw_return');
  sessionStorage.removeItem('tw_return');
  if (back && back !== location.pathname + location.search) location.replace(back);
}

// ---- Google: GIS token client (precisa ser chamado a partir de um clique) ----
const gis = () => new Promise(res => {
  const t = () => (window.google?.accounts?.oauth2 ? res(google.accounts.oauth2) : setTimeout(t, 50));
  t();
});

export async function loginGoogle(prompt = 'consent') {
  const oauth2 = await gis();
  const resp = await new Promise((res, rej) => {
    oauth2.initTokenClient({
      client_id: CONFIG.GOOGLE_CLIENT_ID,
      scope: CONFIG.YT_SCOPE,
      callback: r => (r.error ? rej(new Error(r.error)) : res(r)),
      error_callback: rej,
    }).requestAccessToken({ prompt });
  });
  const me = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { Authorization: 'Bearer ' + resp.access_token },
  }).then(r => r.json());
  const ch = me.items?.[0];
  const s = getSession() || { primary: 'google' };
  // Conta Google sem canal no YouTube não tem ID estável aqui; usa um marcador fixo
  s.google = { token: resp.access_token, channelId: ch?.id || 'sem-canal', title: ch?.snippet.title, exp: Date.now() + resp.expires_in * 1000 };
  setSession(s);
  return s;
}
