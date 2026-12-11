import { CONFIG } from './config.js';
import { getSession } from './auth.js';

const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function get(base, path, params, headers) {
  const u = new URL(base + path);
  for (const [k, v] of Object.entries(params)) if (v != null) [].concat(v).forEach(x => u.searchParams.append(k, x));
  const r = await fetch(u, { headers });
  if (!r.ok) throw new Error(`${base.includes('twitch') ? 'Twitch' : 'YouTube'} respondeu ${r.status}`);
  return r.json();
}
const tw = (path, params = {}) => get('https://api.twitch.tv/helix/', path, params,
  { Authorization: 'Bearer ' + getSession().twitch.token, 'Client-Id': CONFIG.TWITCH_CLIENT_ID });
const yt = (path, params = {}) => get('https://www.googleapis.com/youtube/v3/', path, params,
  { Authorization: 'Bearer ' + getSession().google.token });

async function paged(page) {
  const out = [];
  let cursor;
  do { const r = await page(cursor); out.push(...r.items); cursor = r.next; } while (cursor);
  return out;
}

export const twitch = {
  followed: uid => paged(async after => {
    const r = await tw('channels/followed', { user_id: uid, first: 100, after });
    return { items: r.data, next: r.pagination?.cursor };
  }),
  users: async ids => (await Promise.all(chunks(ids, 100).map(id => tw('users', { id })))).flatMap(r => r.data),
  userByLogin: async login => (await tw('users', { login })).data[0],
  followers: async id => (await tw('channels/followers', { broadcaster_id: id })).total,
  stream: async uid => (await tw('streams', { user_id: uid })).data[0],
  videos: async (uid, type) => (await tw('videos', { user_id: uid, type, first: 24 })).data,
  liveFollowed: uid => paged(async after => {
    const r = await tw('streams/followed', { user_id: uid, first: 100, after });
    return { items: r.data, next: r.pagination?.cursor };
  }),
};

export const youtube = {
  subscriptions: () => paged(async pageToken => {
    const r = await yt('subscriptions', { part: 'snippet', mine: true, maxResults: 50, pageToken });
    return { items: r.items || [], next: r.nextPageToken };
  }),
  channels: async ids => (await Promise.all(chunks(ids, 50).map(c => yt('channels', { part: 'snippet,statistics', id: c.join(',') }))))
    .flatMap(r => r.items || []),
  // Últimos 50 envios do canal, com dados de live e duração (2 unidades de cota)
  async recent(channelId) {
    const pl = await yt('playlistItems', { part: 'contentDetails', playlistId: 'UU' + channelId.slice(2), maxResults: 50 });
    const ids = (pl.items || []).map(i => i.contentDetails.videoId);
    if (!ids.length) return [];
    return (await yt('videos', { part: 'snippet,liveStreamingDetails,contentDetails', id: ids.join(',') })).items || [];
  },
  byHandle: async handle => (await yt('channels', { part: 'snippet,statistics', forHandle: handle })).items?.[0],
  // 1 unidade por canal (uploads) + 1 por lote de 50 vídeos. Retorna { channelId: videoId } das lives ativas.
  async liveVideos(channelIds) {
    const lists = await Promise.all(channelIds.map(id =>
      yt('playlistItems', { part: 'contentDetails', playlistId: 'UU' + id.slice(2), maxResults: 3 }).catch(() => ({ items: [] }))));
    const ids = lists.flatMap(l => (l.items || []).map(i => i.contentDetails.videoId));
    const vids = (await Promise.all(chunks(ids, 50).map(c => yt('videos', { part: 'snippet', id: c.join(',') })))).flatMap(r => r.items || []);
    return Object.fromEntries(vids.filter(v => v.snippet.liveBroadcastContent === 'live').map(v => [v.snippet.channelId, v.id]));
  },
};
