import { loadProfile, saveProfile } from './storage.js';

const $ = s => document.querySelector(s);
const q = new URLSearchParams(location.search), host = location.hostname;
const st = { src: q.get('src') || 'twitch', tw: q.get('tw'), yt: q.get('yt'), v: q.get('v') };
const profile = loadProfile();
const enc = encodeURIComponent;

function render() {
  const player = $('#player'), chat = $('#chat');
  if (st.src === 'twitch' && st.tw) {
    player.src = `https://player.twitch.tv/?channel=${enc(st.tw)}&parent=${host}&autoplay=true`;
    chat.src = `https://www.twitch.tv/embed/${enc(st.tw)}/chat?parent=${host}&darkpopout`;
    $('#title').textContent = st.tw;
  } else {
    player.src = st.v
      ? `https://www.youtube.com/embed/${enc(st.v)}?autoplay=1`
      : `https://www.youtube.com/embed/live_stream?channel=${enc(st.yt)}&autoplay=1`;
    // O chat do YouTube só existe com o ID do vídeo ao vivo
    chat.src = st.v ? `https://www.youtube.com/live_chat?v=${enc(st.v)}&embed_domain=${host}` : 'about:blank';
    $('#title').textContent = 'YouTube';
  }
  const swap = $('#swap');
  swap.hidden = !(st.tw && st.yt);
  swap.textContent = st.src === 'twitch' ? 'Ver no YouTube' : 'Ver na Twitch';
}

function applyChat() {
  $('#stage').classList.toggle('no-chat', !profile.prefs.chatOpen);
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

render();
applyChat();
