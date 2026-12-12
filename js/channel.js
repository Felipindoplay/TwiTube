import * as auth from './auth.js';
import { twitch, youtube } from './api.js';

const $ = s => document.querySelector(s);
const q = new URLSearchParams(location.search);
const ids = { twitch: q.get('tw'), youtube: q.get('yt') };
let src = q.get('src') || (ids.twitch ? 'twitch' : 'youtube');
let tab = 'lives', data = null;
let session = auth.getSession();

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const date = d => new Date(d).toLocaleDateString('pt-BR');
const twThumb = u => (u || '').replace('%{width}', '320').replace('%{height}', '180').replace('{width}', '320').replace('{height}', '180');
function ytDur(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  if (!m) return '';
  const [h, mi, s] = [m[1] || 0, m[2] || 0, String(m[3] || 0).padStart(2, '0')];
  return h ? `${h}:${String(mi).padStart(2, '0')}:${s}` : `${mi}:${s}`;
}
const go = p => { location.href = './player.html?' + new URLSearchParams(Object.entries({ ...p, t: data.name }).filter(([, v]) => v)); };

const EXT_TYPE = { panel: 'Painel', overlay: 'Sobreposição de vídeo', component: 'Componente de vídeo' };
function parseExtensions(d) {
  const seen = new Map();
  for (const [type, slots] of Object.entries(d || {})) for (const x of Object.values(slots || {})) {
    if (!x?.active || !x.id) continue;
    const e = seen.get(x.id) || { id: x.id, name: x.name, version: x.version, types: new Set() };
    e.types.add(EXT_TYPE[type] || type);
    seen.set(x.id, e);
  }
  return [...seen.values()].map(e => ({ ...e, types: [...e.types] }));
}

async function loadTwitch() {
  if (!auth.isValid(session?.twitch)) throw new Error('Entre com a Twitch para ver este canal.');
  const u = await twitch.userByLogin(ids.twitch);
  if (!u) throw new Error('Canal não encontrado na Twitch.');
  const [stream, archives, uploads, highlights, ext] = await Promise.all([
    twitch.stream(u.id), twitch.videos(u.id, 'archive'), twitch.videos(u.id, 'upload'), twitch.videos(u.id, 'highlight'),
    twitch.extensions(u.id).catch(() => null)]); // sem extensões se a API recusar
  const mk = v => ({ title: v.title, thumb: twThumb(v.thumbnail_url), date: v.created_at, dur: v.duration, params: { src: 'twitch', tw: u.login, tv: v.id } });
  return {
    name: u.display_name, avatar: u.profile_image_url, desc: u.description,
    url: `https://www.twitch.tv/${u.login}`,
    extensions: parseExtensions(ext),
    live: stream && { title: stream.title, thumb: twThumb(stream.thumbnail_url),
      info: `${stream.viewer_count} assistindo${stream.game_name ? ', ' + stream.game_name : ''}`, params: { src: 'twitch', tw: u.login } },
    lives: archives.map(mk),
    videos: [...uploads, ...highlights].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(mk),
  };
}

async function loadYoutube() {
  if (!auth.isValid(session?.google)) throw new Error('Entre com o Google para ver este canal.');
  const [c] = await youtube.channels([ids.youtube]);
  if (!c) throw new Error('Canal não encontrado no YouTube.');
  const r = await youtube.recent(c.id);
  const mk = v => ({ title: v.snippet.title, thumb: v.snippet.thumbnails?.medium?.url, date: v.snippet.publishedAt,
    dur: ytDur(v.contentDetails?.duration), params: { src: 'youtube', yt: c.id, v: v.id, vod: '1' } });
  const now = r.lives.find(v => v.snippet.liveBroadcastContent === 'live');
  return {
    name: c.snippet.title, avatar: c.snippet.thumbnails?.default?.url, desc: c.snippet.description,
    live: now && { title: now.snippet.title, thumb: now.snippet.thumbnails?.medium?.url, info: 'Ao vivo agora', params: { src: 'youtube', yt: c.id, v: now.id } },
    lives: r.lives.filter(v => v !== now).map(mk), // transmissões passadas e agendadas
    videos: r.videos.map(mk),
    shorts: r.shorts.map(mk),
  };
}

function renderLive() {
  const box = $('#live-now');
  box.hidden = !data.live;
  if (!data.live) return;
  const l = data.live, card = el('article', 'live-banner');
  const img = Object.assign(new Image(), { alt: '', src: l.thumb || '' });
  const text = el('div', 'live-text');
  text.append(el('i', 'b live', 'Ao vivo'), el('h3', '', l.title), el('p', '', l.info));
  card.append(img, text);
  card.onclick = () => go(l.params);
  box.replaceChildren(card);
}

function renderList() {
  const hasExt = !!data.extensions?.length;
  $('[data-t=shorts]').hidden = !data.shorts; // só o YouTube tem Shorts
  $('[data-t=extensions]').hidden = !hasExt;  // só aparece se o canal tem extensões ativas
  if ((tab === 'shorts' && !data.shorts) || (tab === 'extensions' && !hasExt)) tab = 'lives';
  for (const b of document.querySelectorAll('#subtabs button')) b.setAttribute('aria-selected', b.dataset.t === tab);
  $('#vgrid').classList.toggle('shorts', tab === 'shorts');

  if (tab === 'extensions') {
    const a = (text, href) => Object.assign(el('a', 'btn small', text), { href, target: '_blank', rel: 'noopener' });
    $('#vgrid').replaceChildren(...data.extensions.map(e => {
      const c = el('article', 'extcard'), row = el('div', 'row');
      row.append(a('Abrir o canal na Twitch', data.url), a('Página da extensão', 'https://www.twitch.tv/ext/' + encodeURIComponent(e.id)));
      c.append(el('h3', '', e.name || e.id), el('p', '', `${e.types.join(', ')}  ·  versão ${e.version}`), row);
      return c;
    }));
    $('#status').textContent = 'Extensões rodam dentro do site da Twitch, com o login dela. Aqui você vê quais estão ativas no canal.';
    return;
  }

  const items = data[tab];
  $('#vgrid').replaceChildren(...items.map(v => {
    const c = el('article', 'vcard');
    const img = Object.assign(new Image(), { alt: '', loading: 'lazy', src: v.thumb || '' });
    const meta = [v.date && date(v.date), v.dur].filter(Boolean).join('  ·  ');
    c.append(img, el('h3', '', v.title), el('p', '', meta));
    c.onclick = () => go(v.params);
    return c;
  }));
  const none = { lives: 'Nenhuma transmissão encontrada.', videos: 'Nenhum vídeo encontrado.', shorts: 'Nenhum short encontrado.' };
  $('#status').textContent = items.length ? '' : none[tab];
}

async function show() {
  session = await auth.renewSession();
  $('#status').textContent = 'Carregando…';
  $('#vgrid').replaceChildren();
  $('#live-now').hidden = true;
  try { data = await (src === 'twitch' ? loadTwitch() : loadYoutube()); }
  catch (e) { $('#status').textContent = e.message; return; }
  $('#ch-avatar').src = data.avatar || '';
  $('#ch-title').textContent = data.name;
  $('#ch-desc').textContent = (data.desc || '').slice(0, 280);
  document.title = data.name;
  renderLive();
  renderList();
}

$('#subtabs').onclick = ev => { if (ev.target.dataset.t) { tab = ev.target.dataset.t; if (data) renderList(); } };
$('#back').onclick = ev => { if (history.length > 1) { ev.preventDefault(); history.back(); } };
if (ids.twitch && ids.youtube) {
  for (const [k, label] of [['twitch', 'Twitch'], ['youtube', 'YouTube']]) {
    const b = el('button', 'btn small', label);
    b.onclick = () => { src = k; show(); };
    $('#switch').append(b);
  }
}
show();
