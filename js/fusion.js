// Ordem: Manual > Links/@ na descrição (desempate por alcance) > Nome normalizado
const SUFFIX = /(tv|live|oficial|official|br)$/;

export function normalize(name = '') {
  let s = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_.\-]/g, '');
  while (SUFFIX.test(s) && s.replace(SUFFIX, '').length >= 3) s = s.replace(SUFFIX, '');
  return s;
}

export function extractRefs(text = '') {
  const t = text.toLowerCase(), tw = new Set(), yt = new Set();
  for (const m of t.matchAll(/twitch\.tv\/([a-z0-9_]{3,25})/g)) tw.add(m[1]);
  for (const m of t.matchAll(/twitch\s*[:\-–]\s*@?([a-z0-9_]{3,25})/g)) tw.add(m[1]);
  for (const m of t.matchAll(/youtube\.com\/(?:@|c\/|user\/)([\w.\-]+)/g)) yt.add('@' + m[1]);
  for (const m of t.matchAll(/(?:yt|youtube)\s*[:\-–]\s*@([\w.\-]+)/g)) yt.add('@' + m[1]);
  for (const m of text.matchAll(/youtube\.com\/channel\/(UC[\w-]{22})/g)) yt.add(m[1]); // ID diferencia maiúsculas
  return { tw, yt };
}

// tw: [{id, login, name, avatar, description}]  yt: [{id, handle, name, avatar, description, subs}]
export async function fuse(tw, yt, { manual = [], never = [] }, getFollowers = async () => 0) {
  const pairs = [], usedT = new Set(), usedY = new Set(), blocked = new Set(never);
  const add = (t, y, via) => { usedT.add(t.login); usedY.add(y.id); pairs.push({ t, y, via }); };
  const tBy = new Map(tw.map(t => [t.login, t])), yBy = new Map(yt.map(y => [y.id, y]));

  // 1. Vínculo manual (pode apontar para canal que o usuário não segue)
  for (const m of manual) add(tBy.get(m.login) || { login: m.login, name: m.login }, yBy.get(m.ytId) || { id: m.ytId, name: m.ytTitle || m.ytId }, 'manual');

  // 2. Links e menções nas descrições
  const refT = new Map(tw.map(t => [t.login, extractRefs(t.description)]));
  const refY = new Map(yt.map(y => [y.id, extractRefs(y.description)]));
  const cand = [];
  for (const t of tw) for (const y of yt) {
    if (usedT.has(t.login) || usedY.has(y.id) || blocked.has(`${t.login}|${y.id}`)) continue;
    const rt = refT.get(t.login), ry = refY.get(y.id);
    if (ry.tw.has(t.login) || rt.yt.has(y.id) || (y.handle && rt.yt.has(y.handle.toLowerCase()))) cand.push({ t, y });
  }
  // Seguidores da Twitch só para quem disputa o mesmo canal do YouTube
  const ytIds = cand.map(c => c.y.id), dup = new Set(ytIds.filter((id, i) => ytIds.indexOf(id) !== i));
  await Promise.all(cand.filter(c => dup.has(c.y.id) && c.t.followers == null)
    .map(async c => { c.t.followers = await getFollowers(c.t.id).catch(() => 0); }));
  cand.sort((a, b) => (b.y.subs || 0) - (a.y.subs || 0) || (b.t.followers || 0) - (a.t.followers || 0));
  for (const { t, y } of cand) if (!usedT.has(t.login) && !usedY.has(y.id)) add(t, y, 'bio');

  // 3. Nome/handle, só entre canais que não citam a outra plataforma
  const byName = new Map();
  for (const y of yt) if (!usedY.has(y.id) && !refY.get(y.id).tw.size)
    for (const k of [y.name, y.handle?.replace(/^@/, '')]) if (k) byName.set(normalize(k), y);
  for (const t of tw) {
    if (usedT.has(t.login) || refT.get(t.login).yt.size) continue;
    const y = [t.login, t.name].map(k => byName.get(normalize(k)))
      .find(y => y && !usedY.has(y.id) && !blocked.has(`${t.login}|${y.id}`));
    if (y) add(t, y, 'name');
  }

  return [
    ...pairs.map(({ t, y, via }) => ({ name: t.name || y.name, avatar: t.avatar || y.avatar, twitch: t, youtube: y, via })),
    ...tw.filter(t => !usedT.has(t.login)).map(t => ({ name: t.name, avatar: t.avatar, twitch: t })),
    ...yt.filter(y => !usedY.has(y.id)).map(y => ({ name: y.name, avatar: y.avatar, youtube: y })),
  ];
}
