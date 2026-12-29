import { randomUUID } from 'node:crypto';
import { drawPairs } from './draw.js';

export const MIN_PEOPLE = 3;
const NO_GROUP = 'Esse grupo não existe.';
const DONE = 'O sorteio já foi feito.';
const NOT_ADMIN = 'Só quem criou o grupo pode fazer isso.';

const clean = (value) => String(value ?? '').trim().slice(0, 40);

const BAD_STEAM = 'Cole o link do seu perfil Steam, como https://steamcommunity.com/id/seunome';

// Accepts only Steam profile links and returns them in one shape; null for anything else.
export function steamProfile(value) {
  const match = String(value ?? '')
    .trim()
    .match(/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(id\/[A-Za-z0-9_-]{2,64}|profiles\/\d{17})\/?(?:[?#].*)?$/i);
  return match ? `https://steamcommunity.com/${match[1]}/` : null;
}

export const slugify = (value) =>
  clean(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function createGroup(sql, groupName, adminName, adminSteam) {
  const slug = slugify(groupName);
  if (!slug) return { error: 'Escreva o nome do grupo.' };
  if (!clean(adminName)) return { error: 'Escreva seu nome.' };
  const steam = steamProfile(adminSteam);
  if (!steam) return { error: BAD_STEAM };
  return sql.begin(async (tx) => {
    const [made] = await tx`insert into groups (slug, name) values (${slug}, ${clean(groupName)})
      on conflict do nothing returning slug`;
    if (!made) return { error: 'Já existe um grupo com esse nome.' };
    const token = randomUUID();
    await tx`insert into members (group_slug, name, steam, token, is_admin) values (${slug}, ${clean(adminName)}, ${steam}, ${token}, true)`;
    return { slug, token };
  });
}

// What one visitor may see: everyone's names, and only their own pick (with that person's Steam link).
export async function getGroup(sql, slug, token) {
  const [group] = await sql`select slug, name from groups where slug = ${slug}`;
  if (!group) return null;
  const rows = await sql`select id, name, steam, token, is_admin, drawn_id, deaths, pini_wins, snake_wins from members where group_slug = ${slug} order by id`;
  const me = token ? rows.find((r) => r.token === token) : undefined;
  const picked = me && rows.find((r) => r.id === me.drawn_id);
  return {
    slug: group.slug,
    name: group.name,
    people: rows.map((r) => ({ id: r.id, name: r.name, deaths: r.deaths, piniWins: r.pini_wins, snakeWins: r.snake_wins })),
    drawn: rows.some((r) => r.drawn_id !== null),
    me: me ? { id: me.id, name: me.name, admin: me.is_admin, steam: me.steam } : null,
    pick: picked ? { name: picked.name, steam: picked.steam } : null,
  };
}

// Changes to a group run one at a time, and only while there is no draw yet.
function beforeDraw(sql, slug, change) {
  return sql.begin(async (tx) => {
    const [group] = await tx`select slug from groups where slug = ${slug} for update`;
    if (!group) return { error: NO_GROUP };
    const [done] = await tx`select 1 from members where group_slug = ${slug} and drawn_id is not null limit 1`;
    if (done) return { error: DONE };
    return (await change(tx)) ?? {};
  });
}

async function isAdmin(tx, slug, token) {
  const [row] = await tx`select 1 from members where group_slug = ${slug} and token = ${token ?? ''} and is_admin`;
  return Boolean(row);
}

export function joinGroup(sql, slug, name, profile) {
  if (!clean(name)) return Promise.resolve({ error: 'Escreva seu nome.' });
  const steam = steamProfile(profile);
  if (!steam) return Promise.resolve({ error: BAD_STEAM });
  return beforeDraw(sql, slug, async (tx) => {
    const [same] = await tx`select 1 from members where group_slug = ${slug} and lower(name) = lower(${clean(name)})`;
    if (same) return { error: 'Esse nome já está no grupo.' };
    const token = randomUUID();
    await tx`insert into members (group_slug, name, steam, token) values (${slug}, ${clean(name)}, ${steam}, ${token})`;
    return { token };
  });
}

// For members who joined before the link was asked, and for fixing a wrong one. Allowed after the draw.
export async function setSteam(sql, slug, token, profile) {
  const steam = steamProfile(profile);
  if (!steam) return { error: BAD_STEAM };
  await sql`update members set steam = ${steam} where group_slug = ${slug} and token = ${token ?? ''}`;
  return {};
}

export function removeMember(sql, slug, token, id) {
  return beforeDraw(sql, slug, async (tx) => {
    if (!(await isAdmin(tx, slug, token))) return { error: NOT_ADMIN };
    await tx`delete from members where id = ${id} and group_slug = ${slug} and not is_admin`;
  });
}

export function runDraw(sql, slug, token) {
  return beforeDraw(sql, slug, async (tx) => {
    if (!(await isAdmin(tx, slug, token))) return { error: NOT_ADMIN };
    const rows = await tx`select id from members where group_slug = ${slug}`;
    if (rows.length < MIN_PEOPLE) return { error: `Precisa de pelo menos ${MIN_PEOPLE} pessoas.` };
    for (const [giver, receiver] of drawPairs(rows.map((r) => r.id))) {
      await tx`update members set drawn_id = ${receiver} where id = ${giver}`;
    }
  });
}

// Minigame score, reported by one player of the round (the referee). An eaten Pini gets a death, a
// survivor gets a win, and the snake gets a win only if it ate every Pini.
export async function recordRound(sql, slug, token, snakeId, players, eaten, snakeCanWin = true) {
  return sql.begin(async (tx) => {
    const rows = await tx`select id, token from members where group_slug = ${slug}`;
    const reporter = rows.find((r) => r.token === token);
    const snake = rows.find((r) => r.id === snakeId);
    const pinis = rows.map((r) => r.id).filter((id) => id !== snakeId && players.includes(id));
    // The snake may have been removed mid-round: the Pinis still get their result.
    if (!reporter || !players.includes(reporter.id) || !pinis.length) return false;
    for (const id of pinis) {
      if (eaten.includes(id)) await tx`update members set deaths = deaths + 1 where id = ${id}`;
      else await tx`update members set pini_wins = pini_wins + 1 where id = ${id}`;
    }
    if (snake && snakeCanWin && pinis.every((id) => eaten.includes(id))) {
      await tx`update members set snake_wins = snake_wins + 1 where id = ${snake.id}`;
    }
    return true;
  });
}
