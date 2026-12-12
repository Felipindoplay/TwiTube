import { twitch } from './api.js';
import { isValid } from './auth.js';

const IRC = 'wss://irc-ws.chat.twitch.tv:443';
const MAX_MSGS = 200;

function unescapeTag(v) {
  return v.replace(/\\s/g, ' ').replace(/\\:/g, ';').replace(/\\\\/g, '\\').replace(/\\r|\\n/g, '');
}

function parse(line) {
  const tags = {};
  if (line[0] === '@') {
    const i = line.indexOf(' ');
    for (const p of line.slice(1, i).split(';')) { const [k, ...v] = p.split('='); tags[k] = unescapeTag(v.join('=')); }
    line = line.slice(i + 1);
  }
  let prefix = '';
  if (line[0] === ':') { const i = line.indexOf(' '); prefix = line.slice(1, i); line = line.slice(i + 1); }
  let trailing = '';
  const t = line.indexOf(' :');
  if (t >= 0) { trailing = line.slice(t + 2); line = line.slice(0, t); }
  const [cmd, ...params] = line.split(' ');
  return { tags, prefix, cmd, params, trailing };
}

const readable = c => { // cores muito escuras somem no fundo do chat
  const n = parseInt((c || '').slice(1), 16);
  if (!c || Number.isNaN(n)) return '';
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum < 0.28 ? '' : c;
};

// Chat próprio da Twitch via IRC. Sem token com chat:read/chat:edit, entra como leitor anônimo.
export function startChat({ channel, session, log, form, input, note, onNeedLogin }) {
  const tw = session?.twitch;
  const canSend = isValid(tw) && tw.scopes?.includes('chat:read') && tw.scopes?.includes('chat:edit');
  const badges = {};
  let ws, retry = 0, stopped = false, me = {};

  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const near = () => log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  let queue = [], raf = 0;
  function flush() { // uma atualização de tela por quadro, mesmo que cheguem dezenas de mensagens
    raf = 0;
    const stick = near();
    log.append(...queue);
    queue = [];
    while (log.children.length > MAX_MSGS) log.firstChild.remove();
    if (stick) log.scrollTop = log.scrollHeight;
  }
  function push(row) {
    queue.push(row);
    if (queue.length > MAX_MSGS) queue.shift();
    if (!raf) raf = requestAnimationFrame(flush);
  }
  const system = text => push(mk('div', 'msg sys', text));

  function badgeImgs(list) {
    return (list || '').split(',').filter(Boolean).map(b => badges[b]).filter(Boolean)
      .map(src => Object.assign(new Image(), { className: 'badge', src, alt: '' }));
  }

  function body(text, emotes) {
    const span = mk('span', 'text'), chars = Array.from(text), found = [];
    for (const part of (emotes || '').split('/').filter(Boolean)) {
      const [id, ranges] = part.split(':');
      for (const r of ranges.split(',')) { const [a, b] = r.split('-').map(Number); found.push({ id, a, b }); }
    }
    found.sort((x, y) => x.a - y.a);
    let pos = 0;
    for (const { id, a, b } of found) {
      if (a < pos) continue;
      span.append(chars.slice(pos, a).join(''));
      const url = `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/`;
      span.append(Object.assign(new Image(), { className: 'emote', src: url + '1.0', srcset: `${url}2.0 2x`, alt: chars.slice(a, b + 1).join('') }));
      pos = b + 1;
    }
    span.append(chars.slice(pos).join(''));
    return span;
  }

  function addMessage({ name, color, badgeList, text, emotes, user }) {
    const action = text.startsWith('\x01ACTION ');
    if (action) text = text.replace(/^\x01ACTION |\x01$/g, '');
    const row = mk('div', 'msg' + (action ? ' action' : ''));
    if (user) row.dataset.user = user;
    const who = mk('strong', 'who', name);
    const c = readable(color);
    if (c) who.style.color = c;
    row.append(...badgeImgs(badgeList), who, action ? ' ' : ': ', body(text, emotes));
    push(row);
  }

  async function loadBadges() {
    if (!isValid(tw)) return;
    try {
      const u = await twitch.userByLogin(channel);
      const sets = [...await twitch.badges(), ...(u ? await twitch.badges(u.id) : [])]; // os do canal vêm por último e substituem
      for (const s of sets) for (const v of s.versions) badges[`${s.set_id}/${v.id}`] = v.image_url_1x;
    } catch { /* sem insígnias, o chat segue funcionando */ }
  }

  function handle(line) {
    const m = parse(line);
    switch (m.cmd) {
      case 'PING': ws.send('PONG :' + m.trailing); break;
      case '001': retry = 0; break;
      case 'PRIVMSG':
        addMessage({ name: m.tags['display-name'] || m.prefix.split('!')[0], color: m.tags.color, badgeList: m.tags.badges,
          text: m.trailing, emotes: m.tags.emotes, user: m.tags['user-id'] });
        break;
      case 'USERSTATE': me = m.tags; break;
      case 'CLEARCHAT':
        if (m.trailing) log.querySelectorAll('.msg').forEach(r => { if (r.querySelector('.who')?.textContent.toLowerCase() === m.trailing.toLowerCase()) r.classList.add('gone'); });
        else log.replaceChildren();
        break;
      case 'NOTICE': system(m.trailing); break;
    }
  }

  function connect() {
    ws = new WebSocket(IRC);
    ws.onopen = () => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS ' + (canSend ? 'oauth:' + tw.token : 'SCHMOOPIIE'));
      ws.send('NICK ' + (canSend ? tw.login : 'justinfan' + Math.floor(10000 + Math.random() * 80000)));
      ws.send('JOIN #' + channel.toLowerCase());
    };
    ws.onmessage = ev => ev.data.split('\r\n').filter(Boolean).forEach(handle);
    ws.onclose = () => {
      if (stopped) return;
      system('Chat desconectado. Reconectando…');
      setTimeout(connect, Math.min(1000 * 2 ** retry++, 15000));
    };
  }

  if (canSend) {
    note.textContent = '';
  } else {
    input.disabled = true;
    input.placeholder = 'Chat somente leitura';
    note.replaceChildren(mk('span', '', tw && !isValid(tw) ? 'Sua sessão da Twitch expirou. ' : 'Para conversar, a Twitch precisa autorizar o chat. '));
    const b = mk('button', 'btn small', tw ? 'Reconectar Twitch' : 'Entrar com Twitch');
    b.type = 'button';
    b.onclick = onNeedLogin;
    note.append(b);
  }

  form.onsubmit = e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !canSend || ws?.readyState !== 1) return;
    ws.send(`PRIVMSG #${channel.toLowerCase()} :${text}`); // o IRC não devolve a própria mensagem, então ela é exibida aqui
    addMessage({ name: me['display-name'] || tw.login, color: me.color, badgeList: me.badges, text });
    input.value = '';
  };

  loadBadges().finally(connect);
  return { stop() { stopped = true; cancelAnimationFrame(raf); queue = []; ws?.close(); log.replaceChildren(); } };
}
