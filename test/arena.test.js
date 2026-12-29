import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY, bushAt, BUSHES, COUNTDOWN, createGame, ROUND, seenBySnake } from '../lib/arena.js';

const still = { dx: 0, dy: 0 };

// Several players joined by a fake network with no delay.
function table(ids) {
  let time = 1000;
  const games = {};
  const sent = [];
  const gone = new Set(); // players who closed or hid the tab
  for (const me of ids) {
    games[me] = createGame({
      me,
      now: () => time,
      random: () => 0, // the first player is the snake
      send: (event, data) => {
        sent.push(event);
        for (const other of ids) if (other !== me && !gone.has(other)) games[other].receive(event, structuredClone(data));
      },
    });
  }
  const run = (ms, input = () => still) => {
    for (let t = 0; t < ms; t += 16) {
      time += 16;
      for (const id of ids) if (!gone.has(id)) games[id].tick(input(id, games[id].round));
    }
  };
  return { games, run, sent, gone };
}
const names = { 1: 'Ana', 2: 'Bia', 3: 'Caio' };
const chase = (id, round) => {
  if (id !== round.snake) return still;
  const head = round.actors[id];
  const prey = Object.keys(round.actors).find((other) => other !== id && !round.eaten.includes(other));
  if (!prey) return still;
  const [x, y] = [round.actors[prey].x - head.x, round.actors[prey].y - head.y];
  const length = Math.hypot(x, y) || 1;
  return { dx: x / length, dy: y / length };
};

test('the snake eats every Santa and everyone agrees', () => {
  const { games, run } = table(['1', '2', '3']);
  assert.equal(games['2'].start(names), true);
  assert.equal(games['2'].round.snake, '1');
  assert.equal(games['3'].start(names), false, 'a round is already running');
  run(COUNTDOWN + 10000, chase);
  for (const game of Object.values(games)) {
    assert.equal(game.round.winner, 'snake');
    assert.deepEqual([...game.round.eaten].sort(), ['2', '3']);
  }
});

test('Santas win when time runs out, with few messages', () => {
  const { games, run, sent } = table(['1', '2']);
  games['1'].start({ 1: 'Ana', 2: 'Bia' });
  // The snake runs up into the wall and stays there; the Santa never moves.
  run(COUNTDOWN + ROUND + 100, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  assert.equal(games['2'].round.winner, 'santas');
  assert.ok(sent.length < 250, `${sent.length} messages in one minute for two players`);
});

test('one player cannot start', () => {
  const { games } = table(['1']);
  assert.equal(games['1'].start({ 1: 'Ana' }), false);
});

test('someone arriving mid-round catches up and watches', () => {
  const { games, run } = table(['1', '2', '4']);
  games['1'].receive('start', { id: 'r', snake: '1', names: { 1: 'Ana', 2: 'Bia' } });
  games['2'].receive('start', { id: 'r', snake: '1', names: { 1: 'Ana', 2: 'Bia' } });
  run(COUNTDOWN + 700);
  assert.equal(games['4'].round.id, 'r');
  assert.equal(games['4'].round.actors['4'], undefined);
});

test('only the mouth bites: touching the snake from behind is safe', () => {
  const { games, run } = table(['1', '2']);
  games['1'].start({ 1: 'Ana', 2: 'Bia' });
  run(COUNTDOWN + 100, (id) => (id === '1' ? { dx: -1, dy: 0 } : still)); // snake heads left
  const snake = games['1'];
  const behind = () => ({ x: snake.round.actors['1'].x + 30, y: snake.round.actors['1'].y, dx: 0, dy: 0 });
  const place = (spot) => snake.receive('move', { round: snake.round.id, id: '2', ...spot });
  place(behind());
  snake.tick({ dx: -1, dy: 0 });
  assert.deepEqual(snake.round.eaten, []);
  place({ ...behind(), x: snake.round.actors['1'].x - 30 });
  snake.tick({ dx: -1, dy: 0 });
  assert.deepEqual(snake.round.eaten, ['2']);
});

test('Pinis block each other and are not pushed while standing', () => {
  const { games, run } = table(['1', '2', '3']);
  games['1'].start(names);
  // The two Pinis start left and right of the snake; one walks at the other, above the snake.
  run(COUNTDOWN);
  games['2'].round.actors['2'] = { x: 200, y: 100, dx: 0, dy: 0, at: games['2'].round.startsAt };
  games['3'].round.actors['3'] = { x: 320, y: 100, dx: 0, dy: 0, at: games['2'].round.startsAt };
  games['2'].receive('move', { round: games['2'].round.id, id: '3', x: 320, y: 100, dx: 0, dy: 0 });
  games['3'].receive('move', { round: games['3'].round.id, id: '2', x: 200, y: 100, dx: 0, dy: 0 });
  run(2000, (id) => (id === '2' ? { dx: 1, dy: 0 } : still));
  const mover = games['2'].round.actors['2'];
  const stander = games['3'].round.actors['3'];
  assert.ok(Math.abs(stander.x - mover.x - BODY) < 2, `gap ${stander.x - mover.x}`);
  assert.equal(stander.x, 320);
});

test('the snake sees into a bush only from inside that bush', () => {
  const [first, second] = BUSHES;
  assert.equal(bushAt(first), first);
  assert.equal(seenBySnake({ x: 400, y: 300 }, { x: 400, y: 300 }), true);
  assert.equal(seenBySnake({ x: 400, y: 300 }, first), false);
  assert.equal(seenBySnake(second, first), false);
  assert.equal(seenBySnake({ x: first.x + 20, y: first.y }, first), true);
});

test('an eaten Pini leaves a chicken in the same place for everyone', () => {
  const { games, run } = table(['1', '2', '3']);
  games['1'].start(names);
  run(COUNTDOWN + 10000, chase);
  assert.deepEqual(Object.keys(games['1'].round.corpses).sort(), ['2', '3']);
  assert.deepEqual(games['2'].round.corpses, games['1'].round.corpses);
  assert.deepEqual(games['3'].round.corpses, games['1'].round.corpses);
});

test('the host picks the length, and the clock stops when everyone is eaten', () => {
  const short = table(['1', '2']);
  short.games['1'].start({ 1: 'Ana', 2: 'Bia' }, 10000);
  short.run(COUNTDOWN + 10100, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  assert.equal(short.games['2'].round.winner, 'santas');
  assert.equal(short.games['2'].round.left, 0);

  const eaten = table(['1', '2', '3']);
  eaten.games['1'].start(names, 30000);
  eaten.run(COUNTDOWN + 10000, chase);
  const { left } = eaten.games['1'].round;
  assert.ok(left > 0 && left < 30000, `left ${left}`);
  eaten.run(5000);
  for (const game of Object.values(eaten.games)) assert.equal(game.round.left, left);
});

// A round where the snake ('1') is out of the way and two Pinis stand in a line.
function standoff() {
  const set = table(['1', '2', '3']);
  set.games['1'].start(names, 60000, { freeze: 2000, reload: 5000 });
  set.run(COUNTDOWN);
  const spots = { 1: [400, 560], 2: [200, 200], 3: [400, 200] };
  for (const game of Object.values(set.games)) {
    for (const [id, [x, y]] of Object.entries(spots)) game.round.actors[id] = { x, y, dx: 0, dy: 0, at: game.round.startsAt };
  }
  return set;
}

test('a dart freezes a Pini for a while, and reloading stops spam', () => {
  const { games, run } = standoff();
  run(16, (id) => (id === '2' ? { dx: 1, dy: 0 } : still));
  assert.equal(games['2'].shoot(), true);
  assert.equal(games['2'].shoot(), false, 'still reloading');
  run(600);
  for (const game of Object.values(games)) assert.equal(game.isFrozen('3'), true);
  assert.equal(games['3'].shoot(), false, 'frozen players cannot shoot');
  const x = games['3'].round.actors['3'].x;
  run(500, (id) => (id === '3' ? { dx: 0, dy: 1 } : still));
  assert.equal(games['3'].round.actors['3'].x, x);
  assert.equal(games['3'].round.actors['3'].y, 200);
  run(1500, (id) => (id === '3' ? { dx: 0, dy: 1 } : still));
  assert.equal(games['1'].isFrozen('3'), false);
  assert.ok(games['3'].round.actors['3'].y > 200, 'moves again');
  run(3000);
  assert.equal(games['2'].shoot(), true);
});

test('a frozen snake cannot move or bite, and cannot shoot', () => {
  const { games, run } = standoff();
  for (const game of Object.values(games)) game.round.actors['1'] = { x: 320, y: 200, dx: 0, dy: 0, at: game.round.startsAt + 0 };
  assert.equal(games['1'].shoot(), false);
  // The Pini at x=200 faces the middle, towards the snake.
  games['2'].round.actors['2'] = { x: 120, y: 200, dx: 0, dy: 0, at: games['2'].round.startsAt };
  run(16, (id) => (id === '2' ? { dx: 1, dy: 0 } : still));
  games['1'].receive('shot', { round: games['1'].round.id, dart: { id: 'd', from: '2', x: 290, y: 200, dx: 1, dy: 0 } });
  run(100);
  assert.equal(games['1'].isFrozen('1'), true);
  const { x } = games['1'].round.actors['1'];
  games['1'].receive('move', { round: games['1'].round.id, id: '3', x: x + 20, y: 200, dx: 0, dy: 0 });
  games['1'].tick({ dx: 1, dy: 0 });
  assert.equal(games['1'].round.actors['1'].x, x);
  assert.deepEqual(games['1'].round.eaten, []);
});

test('the snake destroys the bush it touches, and nobody can hide there again', () => {
  const { games, run } = standoff();
  const bush = BUSHES[0];
  assert.equal(games['1'].chop(), false, 'no bush in reach');
  games['1'].round.actors['1'] = { x: bush.x, y: bush.y, dx: 0, dy: 0, at: games['1'].round.startsAt + 16 };
  assert.equal(games['2'].chop(), false, 'only the snake');
  assert.equal(games['1'].chop(), true);
  assert.equal(games['1'].chop(), false, 'already gone');
  run(700);
  for (const game of Object.values(games)) assert.deepEqual(game.round.broken, [0]);
  assert.equal(bushAt(bush, games['2'].round.broken), undefined);
  assert.equal(seenBySnake({ x: 400, y: 300 }, bush, games['1'].round.broken), true);
});

test('the snake has to reload between bushes', () => {
  const { games, run } = standoff();
  const snake = games['1'];
  const goTo = (bush) => (snake.round.actors['1'] = { x: bush.x, y: bush.y, dx: 0, dy: 0, at: snake.round.startsAt + 1e9 });
  goTo(BUSHES[0]);
  assert.equal(snake.chop(), true);
  goTo(BUSHES[1]);
  assert.equal(snake.chop(), false, 'still reloading');
  assert.equal(snake.smashing(), 5);
  run(5100);
  goTo(BUSHES[1]);
  assert.equal(snake.chop(), true);
});

test('a power-up appears, protects the Pini that takes it, and wears off', () => {
  const set = table(['1', '2']);
  const { games, run } = set;
  games['1'].start({ 1: 'Ana', 2: 'Bia' }, 60000, { every: 2000, shield: 3000 });
  const away = (id) => (id === '1' ? { dx: 0, dy: -1 } : still); // keeps the snake out of the way
  run(COUNTDOWN + 2100, away); // random() is 0, so it appears at the top left
  const [item] = games['2'].round.items;
  assert.deepEqual([item.x, item.y], [30, 50]);
  const stand = () => {
    for (const game of Object.values(games)) game.round.actors['2'] = { x: 30, y: 50, dx: 0, dy: 0, at: game.round.startsAt };
  };
  stand();
  run(700, away);
  assert.equal(games['2'].isShielded('2'), true);
  assert.equal(games['2'].round.items.length, 0);
  games['1'].round.every = 0; // no new one while the Pini stands there

  // The snake sits on top of the Pini and cannot bite.
  games['1'].round.actors['1'] = { x: 40, y: 50, dx: -1, dy: 0, at: games['1'].round.startsAt + 1e9 };
  games['1'].tick(still);
  assert.deepEqual(games['1'].round.eaten, []);
  run(3000);
  assert.equal(games['2'].isShielded('2'), false);
});

test('the snake destroys a power-up under its head', () => {
  const { games, run } = table(['1', '2']);
  games['1'].start({ 1: 'Ana', 2: 'Bia' }, 60000, { every: 2000 });
  run(COUNTDOWN + 2100, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  games['1'].round.actors['1'] = { x: 30, y: 50, dx: -1, dy: 0, at: games['1'].round.startsAt + 1e9 };
  assert.equal(games['1'].chop(), true);
  assert.equal(games['2'].round.items.length, 0);
  assert.deepEqual(games['1'].round.broken, []);
});

test('the round carries on to the end when the snake player leaves', () => {
  const { games, run, gone } = table(['1', '2', '3']);
  games['1'].start(names, 20000);
  run(COUNTDOWN + 1000, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  gone.add('1');
  run(3000);
  assert.equal(games['2'].isReferee(), true);
  assert.equal(games['3'].round.referee, '2');
  assert.equal(games['3'].round.away, true);
  const before = { ...games['3'].round.actors['1'] };
  run(1000);
  assert.notDeepEqual(games['3'].round.actors['1'], before, 'the absent snake keeps moving');
  run(20000);
  for (const id of ['2', '3']) assert.ok(['snake', 'santas'].includes(games[id].round.winner), games[id].round.winner);
  assert.equal(games['2'].round.winner, games['3'].round.winner);
});

test('a snake player who comes back steers again', () => {
  const { games, run, gone } = table(['1', '2']);
  games['1'].start({ 1: 'Ana', 2: 'Bia' }, 60000, {});
  const up = (id) => (id === '1' ? { dx: 0, dy: -1 } : still);
  run(COUNTDOWN + 1000, up);
  gone.add('1');
  run(2500);
  assert.equal(games['2'].round.away, true);
  gone.delete('1');
  run(100, (id) => (id === '1' ? { dx: -1, dy: 0 } : still));
  // It missed the messages while away, and catches up with the next heartbeat.
  run(1000, (id) => (id === '1' ? { dx: -1, dy: 0 } : still));
  assert.equal(games['2'].round.away, false);
  assert.equal(games['1'].round.referee, '2');
});

test('a Pini leaving changes nothing for the others', () => {
  const { games, run, gone } = table(['1', '2', '3']);
  games['1'].start(names, 10000);
  run(COUNTDOWN + 500, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  gone.add('3');
  run(10000, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  assert.equal(games['2'].round.winner, 'santas');
  assert.equal(games['1'].round.referee, '1');
});

test('a removed member leaves the round at once and cannot come back into it', () => {
  const { games, run } = table(['1', '2', '3']);
  games['1'].start(names, 10000);
  run(COUNTDOWN + 500, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  for (const id of ['1', '2']) games[id].drop('3');
  run(1000, (id) => (id === '1' ? { dx: 0, dy: -1 } : still)); // '3' is still sending
  assert.equal(games['1'].round.actors['3'], undefined);
  assert.equal(games['2'].round.names['3'], undefined);
  run(10000, (id) => (id === '1' ? { dx: 0, dy: -1 } : still));
  assert.equal(games['2'].round.winner, 'santas');
});
