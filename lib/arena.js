// Snake Eat Pinis ("santa" in this file is a Pini). No browser or network code here, so a whole round can be tested.
//
// Each player moves their own character, so controls feel instant, and tells the others
// only when it changes direction (plus a heartbeat). The others predict the rest.
// The snake's player is the referee: it decides who was eaten and who won.

export const W = 800;
export const H = 600;
export const SPEED = { snake: 185, santa: 150 };
export const REACH = 34; // how far the mouth bites, only in front of the snake
export const BODY = 40; // how close two Pinis can get
export const FREEZE = 2000; // defaults the host can change
export const RELOAD = 5000;
export const SMASH = 5000; // the snake's wait between destroyed bushes
export const EVERY = 8000; // how often a power-up appears; 0 turns them off
export const SHIELD = 4000; // how long a power-up keeps a Pini safe
export const MAX_ITEMS = 3;
export const GRAB = 30;
export const DART = { speed: 420, life: 1500, reach: 24 };
export const BUSHES = [
  { x: 150, y: 120, r: 55 }, { x: 650, y: 130, r: 55 }, { x: 400, y: 110, r: 42 }, { x: 250, y: 300, r: 48 },
  { x: 560, y: 320, r: 48 }, { x: 140, y: 480, r: 55 }, { x: 660, y: 470, r: 55 }, { x: 400, y: 500, r: 45 },
];
// `broken` lists the bushes (by position in BUSHES) the snake destroyed this round.
export const bushAt = ({ x, y }, broken = []) =>
  BUSHES.find((bush, i) => !broken.includes(i) && Math.hypot(x - bush.x, y - bush.y) < bush.r - 8);
// The snake sees into a bush only while its head is in that same bush.
export function seenBySnake(head, spot, broken) {
  const bush = bushAt(spot, broken);
  return !bush || Math.hypot(head.x - bush.x, head.y - bush.y) < bush.r;
}
export const COUNTDOWN = 3000;
export const ROUND = 60000; // default length
const HEARTBEAT = 600;
const SILENCE = 5000;
const LOST = 2000; // a player silent this long is treated as gone
const AUTOPILOT = 0.85; // how hard an absent snake is steered

const clamp = (v, max, edge) => Math.min(Math.max(v, edge), max - edge);

export function predict(actor, speed, now) {
  const seconds = Math.min(Math.max(now - actor.at, 0), 1500) / 1000;
  const edge = 22;
  return {
    x: clamp(actor.x + actor.dx * speed * seconds, W, edge),
    y: clamp(actor.y + actor.dy * speed * seconds, H, edge),
  };
}

// The snake starts in the middle, the Santas on a ring around it.
function spawn(round, now) {
  const santas = Object.keys(round.names).filter((id) => id !== round.snake).sort();
  const actors = { [round.snake]: { x: W / 2, y: H / 2, dx: 0, dy: 0, at: now } };
  santas.forEach((id, i) => {
    const angle = (2 * Math.PI * i) / santas.length;
    actors[id] = { x: W / 2 + 320 * Math.cos(angle), y: H / 2 + 230 * Math.sin(angle), dx: 0, dy: 0, at: now };
  });
  return actors;
}

// A Pini walking into others is stopped by them and slides around. Standing still, it is never pushed.
function blocked(position, dir, others) {
  let { x, y } = position;
  let { dx, dy } = dir;
  if (dx || dy) {
    for (const other of others) {
      const distance = Math.hypot(x - other.x, y - other.y);
      if (distance >= BODY + 0.5 || !distance) continue;
      const [nx, ny] = [(x - other.x) / distance, (y - other.y) / distance];
      const inward = dx * nx + dy * ny;
      if (inward >= 0) continue;
      if (distance < BODY) [x, y] = [other.x + nx * BODY, other.y + ny * BODY];
      [dx, dy] = [dx - inward * nx, dy - inward * ny];
    }
  }
  if (Math.hypot(dx, dy) < 0.15) [dx, dy] = [0, 0];
  return { x, y, dx, dy };
}

// Is this spot in reach of the snake's mouth?
function bitten(head, heading, spot) {
  const [x, y] = [spot.x - head.x, spot.y - head.y];
  const distance = Math.hypot(x, y);
  return distance < 12 || (distance < REACH && (x * heading.dx + y * heading.dy) / distance > 0.5);
}

export function dartAt(dart, time) {
  const seconds = Math.min(Math.max(time - dart.at, 0), DART.life) / 1000;
  return { x: dart.x + dart.dx * DART.speed * seconds, y: dart.y + dart.dy * DART.speed * seconds };
}

// Did the dart pass close to this spot between two moments?
function struck(dart, from, to, spot) {
  const [a, b] = [dartAt(dart, from), dartAt(dart, to)];
  const [x, y] = [b.x - a.x, b.y - a.y];
  const along = Math.min(Math.max(((spot.x - a.x) * x + (spot.y - a.y) * y) / (x * x + y * y || 1), 0), 1);
  return Math.hypot(spot.x - a.x - x * along, spot.y - a.y - y * along) < DART.reach;
}

export function createGame({ me, send, now = Date.now, random = Math.random }) {
  let round = null;
  let lastSent = 0;
  let lastReferee = 0;
  let heard = {}; // when each player was last heard from
  let facing = { dx: 1, dy: 0 }; // the last direction this player moved
  let readyAt = 0;
  let smashAt = 0;
  let spawnAt = 0;
  let lastTick = 0;

  const begin = (info) => {
    const t = now();
    round = { freeze: FREEZE, reload: RELOAD, smash: SMASH, every: EVERY, shield: SHIELD, items: [], shields: {}, ...info, darts: [], broken: [], frozen: {}, eaten: [], corpses: {}, winner: null, startsAt: t + COUNTDOWN, endsAt: t + COUNTDOWN + info.duration, actors: spawn(info, t), trail: [] };
    // The referee decides who was eaten and who won. It is the snake's player until that one leaves.
    round.referee = info.referee ?? info.snake;
    round.term = info.term ?? 0;
    round.away = false;
    heard = {};
    lastReferee = t;
    lastTick = t;
    readyAt = 0;
    smashAt = 0;
    spawnAt = round.startsAt + round.every;
    // Start by facing the middle of the arena.
    const mine = round.actors[me];
    const distance = mine ? Math.hypot(W / 2 - mine.x, H / 2 - mine.y) : 0;
    facing = distance ? { dx: (W / 2 - mine.x) / distance, dy: (H / 2 - mine.y) / distance } : { dx: 1, dy: 0 };
  };

  const isFrozen = (id) => (round?.frozen[id] ?? 0) > now();
  const isShielded = (id) => (round?.shields[id] ?? 0) > now();
  // Shields travel as time left, because the phones' clocks may differ.
  const shieldsLeft = () => Object.fromEntries(Object.entries(round.shields).map(([id, until]) => [id, until - now()]));
  const shieldsUntil = (left) => Object.fromEntries(Object.entries(left).map(([id, ms]) => [id, now() + ms]));

  // The snake's player places the power-ups and hands each one to the first Pini that walks over it.
  const runItems = (t) => {
    let changed = false;
    if (round.every && t >= spawnAt) {
      spawnAt = t + round.every;
      if (round.items.length < MAX_ITEMS) {
        round.items = [...round.items, { id: `item-${t}`, x: 30 + random() * (W - 60), y: 50 + random() * (H - 80) }];
        changed = true;
      }
    }
    for (const item of round.items) {
      const taker = Object.keys(round.actors).find((id) => {
        if (id === round.snake || round.eaten.includes(id)) return false;
        const spot = predict(round.actors[id], SPEED.santa, t);
        return Math.hypot(spot.x - item.x, spot.y - item.y) < GRAB;
      });
      if (!taker) continue;
      round.items = round.items.filter((other) => other !== item);
      round.shields = { ...round.shields, [taker]: t + round.shield };
      changed = true;
    }
    if (changed) tellMove();
  };

  // The power-up right under the snake's head.
  const itemInReach = () => {
    const head = predict(round.actors[me], SPEED.snake, now());
    return round.items.find((item) => Math.hypot(head.x - item.x, head.y - item.y) < GRAB + 8);
  };

  const canPlay = () => round && !round.winner && round.actors[me] && !round.eaten.includes(me) && now() >= round.startsAt;

  // The standing bush the snake's head is touching, or -1.
  const bushInReach = () => {
    const head = predict(round.actors[me], SPEED.snake, now());
    return BUSHES.findIndex((bush, i) => !round.broken.includes(i) && Math.hypot(head.x - bush.x, head.y - bush.y) < bush.r + 15);
  };

  // Each player decides for itself whether a dart hit it, so a dodge on screen is a dodge.
  const checkDarts = (t) => {
    const a = round.actors[me];
    const speed = me === round.snake ? SPEED.snake : SPEED.santa;
    const spot = predict(a, speed, t);
    const dart = round.darts.find((d) => d.from !== me && struck(d, lastTick, t, spot));
    if (!dart || isShielded(me)) return;
    round.darts = round.darts.filter((d) => d !== dart);
    round.frozen[me] = t + round.freeze;
    round.actors[me] = { ...spot, dx: 0, dy: 0, at: t };
    send('frozen', { round: round.id, id: me, dart: dart.id, x: spot.x, y: spot.y });
  };

  const tellMove = () => {
    const a = round.actors[me];
    const message = { round: round.id, id: me, x: a.x, y: a.y, dx: a.dx, dy: a.dy };
    if (me === round.referee) {
      if (round.away) message.bot = round.actors[round.snake];
      // Lets late arrivals and anyone who missed a message catch up.
      message.sync = { id: round.id, snake: round.snake, referee: round.referee, term: round.term, names: round.names, eaten: round.eaten, items: round.items, shields: shieldsLeft(), broken: round.broken, corpses: round.corpses, left: round.endsAt - now() };
    }
    lastSent = now();
    send('move', message);
  };

  // The clock stops here.
  const stop = (winner, left = Math.max(round.endsAt - Math.max(now(), round.startsAt), 0)) => {
    round.winner = winner;
    round.left = left;
  };

  // The referee went quiet (closed or hid the tab): the first player still here takes over.
  const takeOver = (t) => {
    const since = (id) => t - Math.max(heard[id] ?? 0, round.startsAt);
    if (me === round.referee || !round.actors[me] || t - Math.max(lastReferee, round.startsAt) <= LOST) return;
    const next = Object.keys(round.names).sort().find((id) => id !== round.referee && (id === me || since(id) <= LOST));
    if (next !== me) return;
    round.referee = me;
    round.term += 1;
    spawnAt = t + round.every;
  };

  // Plays an absent snake: it goes for the nearest Pini it can see.
  const autopilot = (t) => {
    const id = round.snake;
    round.away = me !== id && t - Math.max(heard[id] ?? 0, round.startsAt) > LOST;
    if (!round.away) return;
    const actor = round.actors[id];
    const head = predict(actor, SPEED.snake, t);
    if (isFrozen(id)) {
      round.actors[id] = { ...head, dx: 0, dy: 0, at: t };
      return;
    }
    const dart = round.darts.find((d) => d.from !== id && struck(d, lastTick, t, head));
    if (dart) {
      round.darts = round.darts.filter((d) => d !== dart);
      round.frozen[id] = t + round.freeze;
      round.actors[id] = { ...head, dx: 0, dy: 0, at: t };
      send('frozen', { round: round.id, id, dart: dart.id, x: head.x, y: head.y });
      return;
    }
    const [prey] = Object.keys(round.actors)
      .filter((other) => other !== id && !round.eaten.includes(other) && !isShielded(other))
      .map((other) => predict(round.actors[other], SPEED.santa, t))
      .filter((spot) => seenBySnake(head, spot, round.broken))
      .map((spot) => ({ x: spot.x - head.x, y: spot.y - head.y }))
      .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
    // With nobody in sight, wander back towards the middle.
    const goal = prey ?? { x: W / 2 - head.x, y: H / 2 - head.y };
    const length = Math.hypot(goal.x, goal.y) || 1;
    round.actors[id] = { ...head, dx: (goal.x / length) * AUTOPILOT, dy: (goal.y / length) * AUTOPILOT, at: t };
  };

  const finish = (winner) => {
    stop(winner);
    send('end', { round: round.id, winner, left: round.left, away: round.away, eaten: round.eaten, corpses: round.corpses });
  };

  return {
    get round() {
      return round;
    },

    isReferee: () => round?.referee === me,

    // The host removed this member from the group. A Pini leaves the round at once; a removed
    // snake is left to the autopilot, so the others can finish.
    drop(id) {
      if (!round || id === round.snake || !round.names[id]) return;
      const without = (object) => Object.fromEntries(Object.entries(object).filter(([key]) => key !== id));
      round.names = without(round.names);
      round.actors = without(round.actors);
      round.corpses = without(round.corpses);
      round.shields = without(round.shields);
      round.eaten = round.eaten.filter((other) => other !== id);
    },

    // players: { id: name } of everyone online.
    isFrozen,
    isShielded,

    // Seconds of safety left.
    shieldLeft(id) {
      return Math.ceil(Math.max((round?.shields[id] ?? 0) - now(), 0) / 1000);
    },

    // Seconds until this Pini can shoot again; null if it cannot shoot at all.
    reloading() {
      return canPlay() && me !== round.snake ? Math.ceil(Math.max(readyAt - now(), 0) / 1000) : null;
    },

    // For the snake: is there a bush to destroy right here? null if this player is not a live snake.
    chopping() {
      return canPlay() && me === round.snake ? !isFrozen(me) && now() >= smashAt && Boolean(itemInReach() || bushInReach() >= 0) : null;
    },

    // Seconds until the snake can destroy another bush.
    smashing() {
      return Math.ceil(Math.max(smashAt - now(), 0) / 1000);
    },

    // The snake destroys the power-up under it, or else the bush it is touching.
    chop() {
      if (!canPlay() || me !== round.snake || isFrozen(me) || now() < smashAt) return false;
      const item = itemInReach();
      const bush = item ? -1 : bushInReach();
      if (!item && bush < 0) return false;
      smashAt = now() + round.smash;
      if (item) {
        round.items = round.items.filter((other) => other !== item);
        send('chop', { round: round.id, item: item.id });
        return true;
      }
      round.broken = [...round.broken, bush];
      send('chop', { round: round.id, bush });
      return true;
    },

    // Fires a frozen dart the way this Pini is facing.
    shoot() {
      const t = now();
      if (!canPlay() || me === round.snake || isFrozen(me) || t < readyAt) return false;
      const from = predict(round.actors[me], SPEED.santa, t);
      const dart = { id: `${me}-${t}`, from: me, x: from.x, y: from.y, ...facing };
      readyAt = t + round.reload;
      round.darts.push({ ...dart, at: t });
      send('shot', { round: round.id, dart });
      return true;
    },

    // rules: freeze, reload, smash, every and shield, all in milliseconds.
    start(players, duration = ROUND, rules = {}) {
      const ids = Object.keys(players);
      if (ids.length < 2 || (round && !round.winner)) return false;
      const info = { id: `${now()}-${me}`, snake: ids[Math.floor(random() * ids.length)], names: players, duration, ...rules };
      begin(info);
      send('start', info);
      return true;
    },

    receive(event, data) {
      if (event === 'start') return begin(data);
      if (event === 'shot') {
        if (round?.id === data.round) round.darts.push({ ...data.dart, at: now() });
        return;
      }
      if (event === 'chop') {
        if (round?.id !== data.round) return;
        if (data.item) round.items = round.items.filter((item) => item.id !== data.item);
        else if (!round.broken.includes(data.bush)) round.broken = [...round.broken, data.bush];
        return;
      }
      if (event === 'frozen') {
        if (round?.id !== data.round) return;
        round.darts = round.darts.filter((d) => d.id !== data.dart);
        round.frozen[data.id] = now() + round.freeze;
        round.actors[data.id] = { x: data.x, y: data.y, dx: 0, dy: 0, at: now() };
        return;
      }
      if (event === 'end') {
        if (round?.id === data.round) {
          stop(data.winner, data.left);
          Object.assign(round, { away: data.away, eaten: data.eaten, corpses: data.corpses });
        }
        return;
      }
      if (data.sync && round?.id !== data.sync.id) {
        const { left, eaten, items, shields, broken, corpses, ...info } = data.sync;
        begin(info);
        Object.assign(round, { eaten, items, shields: shieldsUntil(shields), broken, corpses, startsAt: now() + left - info.duration, endsAt: now() + left });
      }
      // Ignore anyone who is not in the round, such as a member just removed.
      if (round?.id !== data.round || data.id === me || !round.names[data.id]) return;
      heard[data.id] = now();
      // A referee that was replaced may still be talking: only its own position counts.
      const { sync } = data;
      const current = sync && (sync.term > round.term || (sync.term === round.term && sync.referee <= round.referee));
      // An absent snake stays where the autopilot put it until its player moves again.
      round.actors[data.id] = { x: data.x, y: data.y, dx: data.dx, dy: data.dy, at: now() };
      if (current) {
        round.referee = sync.referee;
        round.term = sync.term;
        round.away = Boolean(data.bot);
        if (data.bot) round.actors[round.snake] = { ...data.bot, at: now() };
        round.eaten = sync.eaten;
        round.corpses = sync.corpses;
        round.broken = sync.broken;
        round.items = sync.items;
        round.shields = shieldsUntil(sync.shields);
        lastReferee = now();
      }
    },

    // Call every frame with the direction the player is holding (length 1, or 0 for none).
    tick(input) {
      if (!round || round.winner) return;
      const t = now();
      const isSnake = me === round.snake;
      const playing = Boolean(round.actors[me]) && !round.eaten.includes(me);

      round.darts = round.darts.filter((d) => t - d.at < DART.life);
      if (playing && t >= round.startsAt) checkDarts(t);
      lastTick = t;

      if (playing && t >= round.startsAt && isFrozen(me)) {
        if (t - lastSent >= HEARTBEAT) tellMove();
      } else if (playing && t >= round.startsAt) {
        if (input.dx || input.dy) facing = { dx: input.dx, dy: input.dy };
        const a = round.actors[me];
        const speed = isSnake ? SPEED.snake : SPEED.santa;
        const position = predict(a, speed, t);
        // The snake never stops: with no input it keeps its course.
        const dir = isSnake && !input.dx && !input.dy ? facing : input;
        const others = Object.keys(round.actors)
          .filter((id) => id !== me && id !== round.snake && !round.eaten.includes(id))
          .map((id) => predict(round.actors[id], SPEED.santa, t));
        const next = isSnake ? { ...position, dx: dir.dx, dy: dir.dy } : blocked(position, dir, others);
        const stopped = (v) => !v.dx && !v.dy;
        const turned = stopped(next) !== stopped(a) || Math.hypot(next.dx - a.dx, next.dy - a.dy) > 0.2;
        // Small changes are kept as the old heading, so everyone predicts the same thing.
        round.actors[me] = { x: next.x, y: next.y, dx: turned ? next.dx : a.dx, dy: turned ? next.dy : a.dy, at: t };
        if (turned || t - lastSent >= HEARTBEAT) tellMove();
      } else if (t >= round.startsAt && round.actors[me] && t - lastSent >= HEARTBEAT) {
        // Eaten players stay in touch: one of them may have to take over as referee.
        tellMove();
      }

      takeOver(t);
      if (me === round.referee) {
        if (t < round.startsAt) return;
        autopilot(t);
        runItems(t);
        // A frozen snake cannot bite, but the clock keeps running.
        const snake = round.snake;
        const santas = Object.keys(round.actors).filter((id) => id !== snake);
        if (!santas.length) return finish('cancelled');
        if (isFrozen(snake)) {
          if (t >= round.endsAt) finish('santas');
          return;
        }
        const actor = round.actors[snake];
        const head = { ...predict(actor, SPEED.snake, t), dx: actor.dx, dy: actor.dy };
        const caught = santas.filter((id) => {
          if (round.eaten.includes(id) || isShielded(id)) return false;
          const s = predict(round.actors[id], SPEED.santa, t);
          return bitten(head, head.dx || head.dy ? head : { dx: 1, dy: 0 }, s);
        });
        if (caught.length) {
          // Where each one fell, the same for everyone.
          for (const id of caught) {
            const { x, y } = predict(round.actors[id], SPEED.santa, t);
            round.corpses = { ...round.corpses, [id]: { x, y } };
          }
          round.eaten = [...round.eaten, ...caught];
          tellMove();
        }
        if (santas.every((id) => round.eaten.includes(id))) finish('snake');
        else if (t >= round.endsAt) finish('santas');
      } else if (!round.actors[me] && (t - lastReferee > SILENCE || t > round.endsAt + SILENCE)) {
        // Only someone watching gives up; players carry the round to the end.
        stop('cancelled');
      }
    },
  };
}
