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
  session = await auth.renewSession();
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
  if (!tOk && !yOk) { status('Sua sessão expirou. Use os botões de reconectar no topo.'); return; }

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
  el.onclick = ev => { if (!ev.target.closest('button')) location.href = channelUrl(e); };
  return el;
}

function channelUrl(e) {
  const p = new URLSearchParams();
  if (e.twitch) p.set('tw', e.twitch.login);
  if (e.youtube) p.set('yt', e.youtube.id);
  if (profile.prefs.tab === 'youtube' && e.youtube) p.set('src', 'youtube');
  return './channel.html?' + p;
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
  const twIn = $('#fm-tw'), ytIn = $('#fm-yt');
  $('#fm-name').textContent = e.name;
  $('#fm-error').textContent = '';
  twIn.value = e.twitch?.login || '';
  twIn.readOnly = !!e.twitch && !e.youtube; // lado já conhecido fica travado quando o canal ainda não tem par
  ytIn.value = e.youtube ? (e.youtube.handle || e.youtube.id) : '';
  ytIn.readOnly = !!e.youtube && !e.twitch;
  $('#fm-unlink').hidden = !(e.twitch && e.youtube);
  $('#fusion-modal').showModal();
}

async function resolveYt(v) {
  const id = v.match(/UC[\w-]{22}/)?.[0];
  if (id) return (await youtube.channels([id]))[0];
  return youtube.byHandle('@' + v.replace(/^.*youtube\.com\//, '').replace(/^@/, '').split(/[/?]/)[0]);
}

$('#fm-link').onclick = async () => {
  const e = editing, twV = $('#fm-tw').value.trim(), ytV = $('#fm-yt').value.trim(), err = $('#fm-error');
  err.textContent = '';
  if (!twV || !ytV) { err.textContent = 'Preencha os dois lados do vínculo.'; return; }
  try {
    const login = twV.replace(/^.*twitch\.tv\//, '').replace(/^@/, '').split(/[/?]/)[0].toLowerCase();
    const t = login === e.twitch?.login ? e.twitch : await twitch.userByLogin(login);
    if (!t) throw new Error('Canal da Twitch não encontrado.');
    let y;
    if (e.youtube && ytV === (e.youtube.handle || e.youtube.id)) y = { id: e.youtube.id, title: e.youtube.name };
    else {
      const c = await resolveYt(ytV);
      if (!c) throw new Error('Canal do YouTube não encontrado.');
      y = { id: c.id, title: c.snippet.title };
    }
    const m = { login: t.login, ytId: y.id, ytTitle: y.title };
    profile.fusions.manual = profile.fusions.manual.filter(x => x.login !== m.login && x.ytId !== m.ytId).concat(m);
    profile.fusions.never = profile.fusions.never.filter(k => k !== `${m.login}|${m.ytId}`);
    saveProfile(profile);
    $('#fusion-modal').close();
    await load();
  } catch (ex) { err.textContent = ex.message; }
};

async function unlink(e) {
  const { twitch: t, youtube: y } = e, k = `${t.login}|${y.id}`;
  profile.fusions.manual = profile.fusions.manual.filter(x => !(x.login === t.login && x.ytId === y.id));
  if (!profile.fusions.never.includes(k)) profile.fusions.never.push(k);
  saveProfile(profile);
  await load();
}

$('#fm-unlink').onclick = async () => { $('#fusion-modal').close(); await unlink(editing); };

$('#import').onchange = async ev => {
  const f = ev.target.files[0];
  if (f) { await importProfile(f); location.reload(); }
};

function renderAccount() {
  const a = $('#account');
  a.replaceChildren();
  if (!session) return;
  const btn = (text, fn) => a.append(Object.assign(document.createElement('button'), { className: 'btn small', textContent: text, onclick: fn }));
  // Só aparece quando a sessão venceu e a renovação automática não funcionou
  if (session.twitch && !auth.isValid(session.twitch)) btn('Reconectar Twitch', auth.loginTwitch);
  if (session.google && !auth.isValid(session.google)) btn('Reconectar YouTube', async () => { await auth.loginGoogle(''); location.reload(); });
  btn('Opções', openOptions);
}

function openOptions() {
  const acts = $('#opt-actions');
  acts.replaceChildren();
  const btn = (text, fn) => acts.append(Object.assign(document.createElement('button'), { type: 'button', className: 'btn small', textContent: text, onclick: fn }));
  if (!session.twitch) btn('Vincular Twitch', auth.loginTwitch);
  if (!session.google) btn('Vincular YouTube', async () => { await auth.loginGoogle(); location.reload(); });
  btn('Atualizar', () => { profile.cache = {}; saveProfile(profile); location.reload(); });
  btn('Exportar', () => exportProfile(profile));
  btn('Importar', () => $('#import').click());
  btn('Sair', () => { auth.logout(); location.reload(); });
  renderFusionLists();
  $('#options-modal').showModal();
}

function renderFusionLists() {
  const mk = (tag, props) => Object.assign(document.createElement(tag), props);
  const empty = text => mk('p', { className: 'status', textContent: text });
  const row = (title, sub, actions) => {
    const r = mk('div', { className: 'optrow' }), info = mk('div');
    info.append(mk('strong', { textContent: title }), mk('small', { textContent: sub }));
    r.append(info, ...actions.map(([label, fn]) => mk('button', { type: 'button', className: 'btn small', textContent: label, onclick: fn })));
    return r;
  };
  const fused = entries.filter(e => e.twitch && e.youtube);
  $('#opt-fused').replaceChildren(...(fused.length ? fused.map(e => row(
    `${e.twitch.name || e.twitch.login} ↔ ${e.youtube.name}`, VIA[e.via],
    [['Editar', () => { $('#options-modal').close(); openModal(e); }],
     ['Desfazer', async () => { await unlink(e); renderFusionLists(); }]])) : [empty('Nenhum canal fundido ainda.')]));
  const ytName = id => profile.cache['yt:meta']?.v.find(c => c.id === id)?.name || id;
  const blocked = profile.fusions.never.map(k => {
    const [login, ytId] = k.split('|');
    return row(`${login} ↔ ${ytName(ytId)}`, 'Fusão bloqueada',
      [['Liberar', async () => { profile.fusions.never = profile.fusions.never.filter(x => x !== k); saveProfile(profile); await load(); renderFusionLists(); }]]);
  });
  $('#opt-blocked').replaceChildren(...(blocked.length ? blocked : [empty('Nenhuma fusão bloqueada.')]));
}

init();
