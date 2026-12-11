import { loadProfile, saveProfile } from './storage.js';
import { getSession, loginTwitch } from './auth.js';
import { startChat } from './twitchchat.js';

const $ = s => document.querySelector(s);
const q = new URLSearchParams(location.search), host = location.hostname;
const st = { src: q.get('src') || 'twitch', tw: q.get('tw'), yt: q.get('yt'), v: q.get('v'), tv: q.get('tv'), vod: q.get('vod') === '1' };
const profile = loadProfile();
const enc = encodeURIComponent;
let hasChat = true, popoutUrl = '', chatCtl = null;

function render() {
  const player = $('#player'), chat = $('#chat');
  hasChat = false;
  popoutUrl = '';
  chatCtl?.stop();
  chatCtl = null;
  $('#tchat').hidden = true;
  chat.hidden = false;
  if (st.src === 'twitch' && st.tw) {
    if (st.tv) { // vídeo gravado: sem chat
      player.src = `https://player.twitch.tv/?video=${/^v/.test(st.tv) ? st.tv : 'v' + st.tv}&parent=${host}&autoplay=true`;
      chat.src = 'about:blank';
    } else {
      player.src = `https://player.twitch.tv/?channel=${enc(st.tw)}&parent=${host}&autoplay=true`;
      chat.src = 'about:blank';
      chat.hidden = true; // a Twitch usa o chat próprio do launcher (IRC), que mantém o login
      $('#tchat').hidden = false;
      chatCtl = startChat({ channel: st.tw, session: getSession(), log: $('#tchat-log'), form: $('#tchat-form'),
        input: $('#tchat-input'), note: $('#tchat-note'), onNeedLogin: loginTwitch });
      hasChat = true;
      popoutUrl = `https://www.twitch.tv/popout/${enc(st.tw)}/chat?popout=`;
    }
  } else {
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
