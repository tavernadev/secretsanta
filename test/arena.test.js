import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY, bushAt, BUSHES, COUNTDOWN, createGame, ROUND, seenBySnake } from '../lib/arena.js';

const still = { dx: 0, dy: 0 };

// Several players joined by a fake network with no delay.
function table(ids) {
  let time = 1000;
  const games = {};
  const sent = [];
  for (const me of ids) {
    games[me] = createGame({
      me,
      now: () => time,
      random: () => 0, // the first player is the snake
      send: (event, data) => {
        sent.push(event);
        for (const other of ids) if (other !== me) games[other].receive(event, structuredClone(data));
      },
    });
  }
  const run = (ms, input = () => still) => {
    for (let t = 0; t < ms; t += 16) {
      time += 16;
      for (const id of ids) games[id].tick(input(id, games[id].round));
    }
  };
  return { games, run, sent };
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
