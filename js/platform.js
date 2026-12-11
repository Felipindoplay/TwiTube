import * as auth from './auth.js';
import { loadProfile, saveProfile, cached, exportProfile } from './storage.js';
import { twitch, youtube } from './api.js';
import { CONFIG } from './config.js';

const $ = s => document.querySelector(s);
const status = msg => { $('#status').textContent = msg; };

// Os mesmos caches (tw:meta, yt:meta, ...) da página "Ambos", então os dados são compartilhados
const KINDS = {
  twitch: {
    account: s => s?.twitch,
    login: () => auth.loginTwitch(),
    param: 'tw',
    async list(s, p) {
      const meta = await cached(p, 'tw:meta', CONFIG.META_CACHE_MS, async () => {
        const f = await twitch.followed(s.twitch.userId);
        const users = await twitch.users(f.map(x => x.broadcaster_id));
        return users.map(u => ({ id: u.id, login: u.login, name: u.display_name, avatar: u.profile_image_url, description: u.description }));
      });
      const live = new Set(await cached(p, 'tw:live', CONFIG.LIVE_CACHE_MS,
        async () => (await twitch.liveFollowed(s.twitch.userId)).map(x => x.user_login)));
      return meta.map(c => ({ id: c.login, name: c.name, avatar: c.avatar, live: live.has(c.login) }));
    },
  },
  youtube: {
    account: s => s?.google,
    login: async () => { await auth.loginGoogle(); location.reload(); },
    param: 'yt',
    async list(s, p) {
      const meta = await cached(p, 'yt:meta', CONFIG.META_CACHE_MS, async () => {
        const subs = await youtube.subscriptions();
        const chs = await youtube.channels(subs.map(x => x.snippet.resourceId.channelId));
        return chs.map(c => ({ id: c.id, handle: c.snippet.customUrl, name: c.snippet.title,
          avatar: c.snippet.thumbnails?.default?.url, description: c.snippet.description, subs: +c.statistics.subscriberCount || 0 }));
      });
      // Checar live custa cota por canal, então só vale para os favoritos
      const favs = meta.filter(c => p.favorites.includes(c.id)).map(c => c.id);
      const live = favs.length ? await cached(p, 'yt:live', CONFIG.LIVE_CACHE_MS, () => youtube.liveVideos(favs)) : {};
      return meta.map(c => ({ id: c.id, name: c.name, avatar: c.avatar, live: !!live[c.id] }));
    },
  },
};

export async function initPlatform(kind) {
  const K = KINDS[kind];
  try { await auth.handleTwitchRedirect(); } catch (e) { status(e.message); }
  const session = await auth.renewSession(), acc = K.account(session);
  $('#btn-login').onclick = K.login;
  if (!auth.isValid(acc)) {
    $('#login').hidden = false;
    if (acc) status('Sua sessão expirou. Entre de novo.');
    return;
  }
  const profile = loadProfile();
  renderAccount(profile);

  async function load() {
    status('Carregando canais…');
    try {
      const items = await K.list(session, profile);
      items.sort((a, b) => b.live - a.live || fav(b) - fav(a) || a.name.localeCompare(b.name));
      $('#grid').replaceChildren(...items.map(card));
      status(items.length ? '' : 'Nenhum canal encontrado nesta conta.');
    } catch (e) { status('Erro ao carregar: ' + e.message); }
  }
  const fav = it => profile.favorites.includes(it.id);

  function card(it) {
    const el = document.createElement('article');
    el.className = 'card' + (it.live ? ' live' : '');
    const img = Object.assign(new Image(), { alt: '', loading: 'lazy', src: it.avatar || '' });
    const info = Object.assign(document.createElement('div'), { className: 'info' });
    info.append(Object.assign(document.createElement('strong'), { textContent: it.name }));
    if (it.live) info.append(Object.assign(document.createElement('i'), { className: 'b live', textContent: 'Ao vivo' }));
    const star = Object.assign(document.createElement('button'), { className: 'fav', title: 'Favoritar', textContent: fav(it) ? '★' : '☆' });
    star.onclick = () => {
      profile.favorites = fav(it) ? profile.favorites.filter(f => f !== it.id) : [...profile.favorites, it.id];
      delete profile.cache['yt:live'];
      saveProfile(profile);
      load();
    };
    el.append(img, info, star);
    el.onclick = ev => { if (!ev.target.closest('button')) location.href = `./channel.html?${K.param}=${encodeURIComponent(it.id)}`; };
    return el;
  }

  function renderAccount(p) {
    const a = $('#account');
    const btn = (text, fn) => a.append(Object.assign(document.createElement('button'), { className: 'btn small', textContent: text, onclick: fn }));
    btn('Atualizar', () => { p.cache = {}; saveProfile(p); location.reload(); });
    btn('Exportar', () => exportProfile(p));
    btn('Sair', () => { auth.logout(); location.reload(); });
  }

  load();
}
