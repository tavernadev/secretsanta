import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { cleanup } from '../lib/cleanup.js';
import { drawPairs } from '../lib/draw.js';
import { createGroup, getGroup, joinGroup, recordRound, removeMember, runDraw, setSteam, steamProfile } from '../lib/game.js';

test('nobody draws themselves and everyone is drawn once', () => {
  for (let n = 3; n <= 20; n++) {
    const ids = Array.from({ length: n }, (_, i) => i);
    for (let run = 0; run < 50; run++) {
      const pairs = drawPairs(ids);
      assert.ok(pairs.every(([a, b]) => a !== b));
      assert.equal(new Set(pairs.map(([a]) => a)).size, n);
      assert.equal(new Set(pairs.map(([, b]) => b)).size, n);
    }
  }
});

const STEAM = 'https://steamcommunity.com/id/someone/';

test('only Steam profile links are accepted', () => {
  assert.equal(steamProfile(' steamcommunity.com/id/some_one?l=x '), 'https://steamcommunity.com/id/some_one/');
  assert.equal(steamProfile('https://www.steamcommunity.com/profiles/76561197960287930/'), 'https://steamcommunity.com/profiles/76561197960287930/');
  for (const bad of ['', 'someone', 'https://example.com/id/x1', 'https://steamcommunity.com.evil.test/id/x1', 'javascript:alert(1)']) {
    assert.equal(steamProfile(bad), null, bad);
  }
});

// In-memory Postgres, wrapped to look like the `postgres` client.
function wrap(pg) {
  const sql = async (strings, ...values) => (await pg.sql(strings, ...values)).rows;
  sql.begin = (work) => pg.transaction((tx) => work(async (s, ...v) => (await tx.sql(s, ...v)).rows));
  return sql;
}

test('a group from creation to picks, against the real schema', async () => {
  const pg = new PGlite();
  const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema);
  await pg.exec(schema); // running setup twice is safe
  const sql = wrap(pg);

  const admin = await createGroup(sql, 'Los Danados', 'Ana', STEAM);
  assert.equal(admin.slug, 'los-danados');
  assert.ok((await createGroup(sql, 'los danados', 'X', STEAM)).error);
  const other = await createGroup(sql, 'Outro', 'Ana', STEAM);

  const bia = await joinGroup(sql, admin.slug, 'Bia', STEAM);
  assert.ok((await joinGroup(sql, admin.slug, 'bia', STEAM)).error);
  assert.ok((await runDraw(sql, admin.slug, admin.token)).error, 'two people are not enough');
  const caio = await joinGroup(sql, admin.slug, 'Caio', STEAM);
  await joinGroup(sql, admin.slug, 'Extra', STEAM);

  const extra = (await getGroup(sql, admin.slug)).people.find((p) => p.name === 'Extra');
  assert.ok((await removeMember(sql, admin.slug, bia.token, extra.id)).error, 'only the admin removes');
  assert.ok((await runDraw(sql, admin.slug, bia.token)).error, 'only the admin draws');
  assert.ok((await runDraw(sql, admin.slug, other.token)).error, 'not an admin of another group');
  assert.deepEqual(await removeMember(sql, admin.slug, admin.token, extra.id), {});
  assert.deepEqual(await runDraw(sql, admin.slug, admin.token), {});

  assert.ok((await joinGroup(sql, admin.slug, 'Semlink', '')).error);
  assert.ok((await setSteam(sql, admin.slug, bia.token, 'nope')).error);
  assert.deepEqual(await setSteam(sql, admin.slug, bia.token, 'steamcommunity.com/id/bia99'), {});
  assert.equal((await getGroup(sql, admin.slug, bia.token)).me.steam, 'https://steamcommunity.com/id/bia99/');

  const picks = [];
  for (const { token } of [admin, bia, caio]) {
    const view = await getGroup(sql, admin.slug, token);
    assert.notEqual(view.pick.name, view.me.name);
    assert.equal(view.pick.steam, view.pick.name === 'Bia' ? 'https://steamcommunity.com/id/bia99/' : STEAM);
    picks.push(view.pick.name);
  }
  assert.deepEqual(picks.sort(), ['Ana', 'Bia', 'Caio']);

  const stranger = await getGroup(sql, admin.slug);
  assert.equal(stranger.pick, null);
  assert.ok(!JSON.stringify(stranger).includes(bia.token));
  assert.ok((await joinGroup(sql, admin.slug, 'Late', STEAM)).error);
  assert.equal((await getGroup(sql, 'outro')).drawn, false);
  const ids = (await getGroup(sql, admin.slug)).people.map((p) => p.id); // Ana, Bia, Caio
  assert.equal(await recordRound(sql, admin.slug, 'stranger', ids[0], ids, ids), false);
  assert.equal(await recordRound(sql, admin.slug, admin.token, ids[0], ids, [ids[1]]), true);
  const score = async () => (await getGroup(sql, admin.slug)).people.map((p) => [p.deaths, p.piniWins, p.snakeWins]);
  // Time ran out: Bia was eaten, Caio survived, the snake (Ana) did not win.
  assert.deepEqual(await score(), [[0, 0, 0], [1, 0, 0], [0, 1, 0]]);
  // Reported by a Pini who took over as referee.
  await recordRound(sql, admin.slug, bia.token, ids[0], ids, [ids[1], ids[2]]);
  assert.deepEqual(await score(), [[0, 0, 1], [2, 0, 0], [1, 1, 0]]);
  await cleanup(sql);
  assert.equal(await getGroup(sql, admin.slug), null);
  assert.equal((await sql`select count(*)::int as n from members`)[0].n, 0);
  await pg.close();
});
