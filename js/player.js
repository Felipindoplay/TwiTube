import { loadProfile, saveProfile } from './storage.js';
import { getSession, loginTwitch } from './auth.js';
import { startChat } from './twitchchat.js';

const $ = s => document.querySelector(s);
const q = new URLSearchParams(location.search), host = location.hostname;
const st = { src: q.get('src') || 'twitch', tw: q.get('tw'), yt: q.get('yt'), v: q.get('v'), tv: q.get('tv'), vod: q.get('vod') === '1' };
const profile = loadProfile();
const enc = encodeURIComponent;
let hasChat = true, popoutUrl = '', chatCtl = null;
let tp = null, readyTimer = 0, qualitiesDone = false;

// ---- Player da Twitch: API oficial (eventos, qualidade, detecção de falha) ----
const loadTwitchApi = () => window.Twitch?.Player ? Promise.resolve() : new Promise((res, rej) => {
  const s = Object.assign(document.createElement('script'), { src: 'https://player.twitch.tv/js/embed/v1.js', onload: res, onerror: rej });
  document.head.append(s);
});

function showMsg(text) { $('#tmsg-text').textContent = text; $('#tmsg').hidden = false; }
const hideMsg = () => { $('#tmsg').hidden = true; };

function destroyTwitch() {
  clearTimeout(readyTimer);
  tp = null;
  qualitiesDone = false;
  $('#tplayer').replaceChildren();
  $('#tbox').hidden = true;
  $('#quality').hidden = true;
}

async function mountTwitch() {
  destroyTwitch();
  $('#tbox').hidden = false;
  $('#topen').href = `https://www.twitch.tv/${st.tv ? 'videos/' + enc(st.tv.replace(/^v/, '')) : enc(st.tw)}`;
  hideMsg();
  try { await loadTwitchApi(); }
  catch { showMsg('Não foi possível carregar o player da Twitch. Um bloqueador de anúncios pode estar impedindo.'); return; }
  const opts = { width: '100%', height: '100%', parent: [host], autoplay: true, muted: false };
  if (st.tv) opts.video = /^v/.test(st.tv) ? st.tv : 'v' + st.tv; else opts.channel = st.tw;
  const player = tp = new Twitch.Player('tplayer', opts);
  readyTimer = setTimeout(() => showMsg('O player demorou para responder.'), 12000);
  player.addEventListener(Twitch.Player.READY, () => { clearTimeout(readyTimer); hideMsg(); });
  player.addEventListener(Twitch.Player.PLAYING, () => { hideMsg(); fillQualities(); });
  player.addEventListener(Twitch.Player.OFFLINE, () => { clearTimeout(readyTimer); showMsg('Este canal está offline.'); });
}

function fillQualities() {
  if (qualitiesDone || !tp) return;
  const qs = tp.getQualities();
  if (!qs?.length) return;
  qualitiesDone = true;
  const key = x => x.group || x.name;
  const sel = $('#quality');
  sel.replaceChildren(...qs.map(x => Object.assign(document.createElement('option'), { value: key(x), textContent: x.name === 'auto' ? 'Auto' : x.name })));
  const want = profile.prefs.quality;
  if (want && qs.some(x => key(x) === want)) tp.setQuality(want);
  sel.value = want && qs.some(x => key(x) === want) ? want : (tp.getQuality?.() || 'auto');
  sel.hidden = false;
}

$('#quality').onchange = e => {
  tp?.setQuality(e.target.value);
  profile.prefs.quality = e.target.value; // qualidade menor ajuda em conexões ou PCs lentos
  saveProfile(profile);
};
$('#tretry').onclick = mountTwitch;

// ---- Montagem da página ----
function render() {
  const player = $('#player'), chat = $('#chat');
  hasChat = false;
  popoutUrl = '';
  chatCtl?.stop();
  chatCtl = null;
  $('#tchat').hidden = true;
  chat.hidden = false;

  if (st.src === 'twitch' && st.tw) {
    player.hidden = true;
    player.src = 'about:blank';
    mountTwitch();
    chat.src = 'about:blank';
    if (!st.tv) { // vídeo gravado não tem chat
      chat.hidden = true; // chat próprio do launcher (IRC), que mantém o login
      $('#tchat').hidden = false;
      chatCtl = startChat({ channel: st.tw, session: getSession(), log: $('#tchat-log'), form: $('#tchat-form'),
        input: $('#tchat-input'), note: $('#tchat-note'), onNeedLogin: loginTwitch });
      hasChat = true;
      popoutUrl = `https://www.twitch.tv/popout/${enc(st.tw)}/chat?popout=`;
    }
  } else {
    destroyTwitch();
    player.hidden = false;
    player.src = st.v
      ? `https://www.youtube.com/embed/${enc(st.v)}?autoplay=1`
      : `https://www.youtube.com/embed/live_stream?channel=${enc(st.yt)}&autoplay=1`;
    // O chat do YouTube só existe com o ID do vídeo ao vivo
    hasChat = !!st.v && !st.vod;
    chat.src = hasChat ? `https://www.youtube.com/live_chat?v=${enc(st.v)}&embed_domain=${host}` : 'about:blank';
    popoutUrl = hasChat ? `https://www.youtube.com/live_chat?is_popout=1&v=${enc(st.v)}` : '';
  }
  $('#title').textContent = q.get('t') || (st.src === 'twitch' ? st.tw : 'YouTube');
  const swap = $('#swap');
  swap.hidden = !(st.tw && st.yt);
  swap.textContent = st.src === 'twitch' ? 'Ver no YouTube' : 'Ver na Twitch';
  applyChat();
}

function applyChat() {
  $('#stage').classList.toggle('no-chat', !hasChat || !profile.prefs.chatOpen);
  $('#toggle-chat').hidden = !hasChat;
  $('#popout').hidden = !popoutUrl;
  $('#toggle-chat').textContent = profile.prefs.chatOpen ? 'Recolher chat' : 'Mostrar chat';
}

$('#swap').onclick = () => {
  st.src = st.src === 'twitch' ? 'youtube' : 'twitch';
  q.set('src', st.src);
  history.replaceState(null, '', '?' + q);
  render();
};
$('#toggle-chat').onclick = () => {
  profile.prefs.chatOpen = !profile.prefs.chatOpen;
  saveProfile(profile);
  applyChat();
};
$('#popout').onclick = () => window.open(popoutUrl, '_blank', 'popup,width=420,height=720');
$('#back').onclick = ev => { if (history.length > 1) { ev.preventDefault(); history.back(); } };

render();
