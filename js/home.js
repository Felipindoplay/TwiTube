import { CONFIG } from './config.js';
import * as auth from './auth.js';
import { loadProfile, saveProfile, cached, exportProfile, importProfile } from './storage.js';
import { twitch, youtube } from './api.js';
import { fuse } from './fusion.js';

const $ = s => document.querySelector(s);
const VIA = { manual: 'Fusão manual', bio: 'Fundido via link na bio', name: 'Fundido por nome' };
let session, profile, entries = [], editing;

const status = msg => { $('#status').textContent = msg; };
const isFav = e => profile.favorites.includes(e.twitch?.login) || profile.favorites.includes(e.youtube?.id);

async function init() {
  try { await auth.handleTwitchRedirect(); } catch (e) { status(e.message); }
  session = auth.getSession();
  renderAccount();
  if (!session) {
    $('#login').hidden = false;
    $('#tabs').hidden = true;
    $('#btn-tw').onclick = auth.loginTwitch;
    $('#btn-yt').onclick = async () => { await auth.loginGoogle(); location.reload(); };
    return;
  }
  profile = loadProfile();
  $('#tabs').onclick = ev => {
    const tab = ev.target.dataset.tab;
    if (!tab) return;
    profile.prefs.tab = tab;
    saveProfile(profile);
    render();
  };
  try { await load(); } catch (e) { status('Erro ao carregar: ' + e.message); }
}

async function load() {
  status('Carregando canais…');
  const tOk = auth.isValid(session.twitch), yOk = auth.isValid(session.google);

  const tw = tOk ? await cached(profile, 'tw:meta', CONFIG.META_CACHE_MS, async () => {
    const f = await twitch.followed(session.twitch.userId);
    const users = await twitch.users(f.map(x => x.broadcaster_id));
    return users.map(u => ({ id: u.id, login: u.login, name: u.display_name, avatar: u.profile_image_url, description: u.description }));
  }) : [];

  const yt = yOk ? await cached(profile, 'yt:meta', CONFIG.META_CACHE_MS, async () => {
    const subs = await youtube.subscriptions();
    const chs = await youtube.channels(subs.map(x => x.snippet.resourceId.channelId));
    return chs.map(c => ({ id: c.id, handle: c.snippet.customUrl, name: c.snippet.title,
      avatar: c.snippet.thumbnails?.default?.url, description: c.snippet.description, subs: +c.statistics.subscriberCount || 0 }));
  }) : [];

  entries = await fuse(tw, yt, profile.fusions, id => twitch.followers(id));

  const twLive = new Set(tOk ? await cached(profile, 'tw:live', CONFIG.LIVE_CACHE_MS,
    async () => (await twitch.liveFollowed(session.twitch.userId)).map(s => s.user_login)) : []);
  const favYt = entries.filter(e => e.youtube && isFav(e)).map(e => e.youtube.id);
  const ytLive = yOk && favYt.length ? await cached(profile, 'yt:live', CONFIG.LIVE_CACHE_MS, () => youtube.liveVideos(favYt)) : {};

  for (const e of entries) {
    e.liveTw = !!e.twitch && twLive.has(e.twitch.login);
    e.ytVideo = e.youtube && ytLive[e.youtube.id];
  }
  render();
}

function render() {
  const tab = profile.prefs.tab;
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  const list = entries
    .filter(e => tab === 'both' || (tab === 'twitch' ? e.twitch : e.youtube))
    .map(e => ({ ...e, isLive: (tab !== 'youtube' && e.liveTw) || (tab !== 'twitch' && !!e.ytVideo) }))
    .sort((a, b) => b.isLive - a.isLive || isFav(b) - isFav(a) || a.name.localeCompare(b.name));
  $('#grid').replaceChildren(...list.map(card));
  status(list.length ? '' : 'Nenhum canal aqui. Vincule a outra plataforma ou troque de aba.');
}

function card(e) {
  const el = document.createElement('article');
  el.className = 'card' + (e.isLive ? ' live' : '');
  el.innerHTML = `<img alt="" loading="lazy"><div class="info"><strong></strong><span class="badges">
    ${e.twitch ? '<i class="b tw">Twitch</i>' : ''}${e.youtube ? '<i class="b yt">YouTube</i>' : ''}
    ${e.via ? `<i class="b link" title="${VIA[e.via]}">🔗</i>` : ''}</span></div>
    <button class="fav" title="Favoritar">${isFav(e) ? '★' : '☆'}</button><button class="edit" title="Ajustar fusão">⚙</button>`;
  el.querySelector('img').src = e.avatar || '';
  el.querySelector('strong').textContent = e.name;
  el.querySelector('.fav').onclick = () => toggleFav(e);
  el.querySelector('.edit').onclick = () => openModal(e);
  el.onclick = ev => { if (!ev.target.closest('button')) location.href = './player.html?' + playerParams(e); };
  return el;
}

function playerParams(e) {
  const tab = profile.prefs.tab;
  const src = tab === 'twitch' ? 'twitch' : tab === 'youtube' ? 'youtube'
    : e.twitch && (e.liveTw || !e.ytVideo) ? 'twitch' : 'youtube';
  const p = new URLSearchParams({ src });
  if (e.twitch) p.set('tw', e.twitch.login);
  if (e.youtube) p.set('yt', e.youtube.id);
  if (e.ytVideo) p.set('v', e.ytVideo);
  return p;
}

function toggleFav(e) {
  const ids = [e.twitch?.login, e.youtube?.id].filter(Boolean);
  profile.favorites = isFav(e) ? profile.favorites.filter(f => !ids.includes(f)) : [...profile.favorites, ...ids];
  delete profile.cache['yt:live'];
  saveProfile(profile);
  render();
}

function openModal(e) {
  editing = e;
  $('#fm-name').textContent = e.name;
  $('#fm-input').value = '';
  $('#fm-input').placeholder = e.twitch ? 'URL ou @handle do canal no YouTube' : 'URL ou login do canal na Twitch';
  $('#fm-unlink').hidden = !e.via;
  $('#fusion-modal').showModal();
}

$('#fm-link').onclick = async () => {
  const v = $('#fm-input').value.trim(), e = editing;
  if (!v) return;
  try {
    let m;
    if (e.twitch) {
      const id = v.match(/UC[\w-]{22}/)?.[0];
      const handle = '@' + v.replace(/^.*youtube\.com\//, '').replace(/^@/, '').split(/[/?]/)[0];
      const ch = id ? (await youtube.channels([id]))[0] : await youtube.byHandle(handle);
      if (!ch) throw new Error('Canal do YouTube não encontrado.');
      m = { login: e.twitch.login, ytId: ch.id, ytTitle: ch.snippet.title };
    } else {
      const login = v.replace(/^.*twitch\.tv\//, '').replace(/^@/, '').split(/[/?]/)[0].toLowerCase();
      const u = await twitch.userByLogin(login);
      if (!u) throw new Error('Canal da Twitch não encontrado.');
      m = { login: u.login, ytId: e.youtube.id, ytTitle: e.youtube.name };
    }
    profile.fusions.manual = profile.fusions.manual.filter(x => x.login !== m.login && x.ytId !== m.ytId).concat(m);
    profile.fusions.never = profile.fusions.never.filter(k => k !== `${m.login}|${m.ytId}`);
    saveProfile(profile);
    $('#fusion-modal').close();
    await load();
  } catch (err) { status(err.message); }
};

$('#fm-unlink').onclick = async () => {
  const { twitch: t, youtube: y } = editing;
  profile.fusions.manual = profile.fusions.manual.filter(x => !(x.login === t.login && x.ytId === y.id));
  profile.fusions.never.push(`${t.login}|${y.id}`);
  saveProfile(profile);
  $('#fusion-modal').close();
  await load();
};

$('#import').onchange = async ev => {
  const f = ev.target.files[0];
  if (f) { await importProfile(f); location.reload(); }
};

function renderAccount() {
  const a = $('#account');
  a.replaceChildren();
  if (!session) return;
  const btn = (text, fn) => {
    const b = Object.assign(document.createElement('button'), { className: 'btn small', textContent: text, onclick: fn });
    a.append(b);
  };
  if (!auth.isValid(session.twitch)) btn(session.twitch ? 'Reconectar Twitch' : 'Vincular Twitch', auth.loginTwitch);
  if (!auth.isValid(session.google)) btn(session.google ? 'Reconectar YouTube' : 'Vincular YouTube',
    async () => { await auth.loginGoogle(session.google ? '' : 'consent'); location.reload(); });
  btn('Atualizar', () => { profile.cache = {}; saveProfile(profile); location.reload(); });
  btn('Exportar', () => exportProfile(profile));
  btn('Importar', () => $('#import').click());
  btn('Sair', () => { auth.logout(); location.reload(); });
}

init();
