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
export const BUSHES = [
  { x: 150, y: 120, r: 55 }, { x: 650, y: 130, r: 55 }, { x: 400, y: 110, r: 42 }, { x: 250, y: 300, r: 48 },
  { x: 560, y: 320, r: 48 }, { x: 140, y: 480, r: 55 }, { x: 660, y: 470, r: 55 }, { x: 400, y: 500, r: 45 },
];
export const bushAt = ({ x, y }) => BUSHES.find((bush) => Math.hypot(x - bush.x, y - bush.y) < bush.r - 8);
// The snake sees into a bush only while its head is in that same bush.
export function seenBySnake(head, spot) {
  const bush = bushAt(spot);
  return !bush || Math.hypot(head.x - bush.x, head.y - bush.y) < bush.r;
}
export const COUNTDOWN = 3000;
export const ROUND = 60000; // default length
const HEARTBEAT = 600;
const SILENCE = 5000;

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

export function createGame({ me, send, now = Date.now, random = Math.random }) {
  let round = null;
  let lastSent = 0;
  let lastReferee = 0;

  const begin = (info) => {
    const t = now();
    round = { ...info, eaten: [], corpses: {}, winner: null, startsAt: t + COUNTDOWN, endsAt: t + COUNTDOWN + info.duration, actors: spawn(info, t), trail: [] };
    lastReferee = t;
  };

  const tellMove = () => {
    const a = round.actors[me];
    const message = { round: round.id, id: me, x: a.x, y: a.y, dx: a.dx, dy: a.dy };
    if (me === round.snake) {
      // Lets late arrivals and anyone who missed a message catch up.
      message.sync = { id: round.id, snake: round.snake, names: round.names, eaten: round.eaten, corpses: round.corpses, left: round.endsAt - now() };
    }
    lastSent = now();
    send('move', message);
  };

  // The clock stops here.
  const stop = (winner, left = Math.max(round.endsAt - Math.max(now(), round.startsAt), 0)) => {
    round.winner = winner;
    round.left = left;
  };

  const finish = (winner) => {
    stop(winner);
    send('end', { round: round.id, winner, left: round.left, eaten: round.eaten, corpses: round.corpses });
  };

  return {
    get round() {
      return round;
    },

    // players: { id: name } of everyone online.
    start(players, duration = ROUND) {
      const ids = Object.keys(players);
      if (ids.length < 2 || (round && !round.winner)) return false;
      const info = { id: `${now()}-${me}`, snake: ids[Math.floor(random() * ids.length)], names: players, duration };
      begin(info);
      send('start', info);
      return true;
    },

    receive(event, data) {
      if (event === 'start') return begin(data);
      if (event === 'end') {
        if (round?.id === data.round) {
          stop(data.winner, data.left);
          Object.assign(round, { eaten: data.eaten, corpses: data.corpses });
        }
        return;
      }
      if (data.sync && round?.id !== data.sync.id) {
        const { left, eaten, corpses, ...info } = data.sync;
        begin(info);
        Object.assign(round, { eaten, corpses, startsAt: now() + left - info.duration, endsAt: now() + left });
      }
      if (round?.id !== data.round || data.id === me) return;
      round.actors[data.id] = { x: data.x, y: data.y, dx: data.dx, dy: data.dy, at: now() };
      if (data.sync) {
        round.eaten = data.sync.eaten;
        round.corpses = data.sync.corpses;
        lastReferee = now();
      }
    },

    // Call every frame with the direction the player is holding (length 1, or 0 for none).
    tick(input) {
      if (!round || round.winner) return;
      const t = now();
      const isSnake = me === round.snake;
      const playing = Boolean(round.actors[me]) && !round.eaten.includes(me);

      if (playing && t >= round.startsAt) {
        const a = round.actors[me];
        const speed = isSnake ? SPEED.snake : SPEED.santa;
        const position = predict(a, speed, t);
        // The snake never stops: with no input it keeps its course.
        const dir = isSnake && !input.dx && !input.dy ? (a.dx || a.dy ? a : { dx: 1, dy: 0 }) : input;
        const others = Object.keys(round.actors)
          .filter((id) => id !== me && id !== round.snake && !round.eaten.includes(id))
          .map((id) => predict(round.actors[id], SPEED.santa, t));
        const next = isSnake ? { ...position, dx: dir.dx, dy: dir.dy } : blocked(position, dir, others);
        const stopped = (v) => !v.dx && !v.dy;
        const turned = stopped(next) !== stopped(a) || Math.hypot(next.dx - a.dx, next.dy - a.dy) > 0.2;
        // Small changes are kept as the old heading, so everyone predicts the same thing.
        round.actors[me] = { x: next.x, y: next.y, dx: turned ? next.dx : a.dx, dy: turned ? next.dy : a.dy, at: t };
        if (turned || t - lastSent >= HEARTBEAT) tellMove();
      } else if (isSnake && t - lastSent >= HEARTBEAT) {
        tellMove();
      }

      if (isSnake) {
        if (t < round.startsAt) return;
        const head = round.actors[me];
        const santas = Object.keys(round.actors).filter((id) => id !== me);
        const caught = santas.filter((id) => {
          if (round.eaten.includes(id)) return false;
          const s = predict(round.actors[id], SPEED.santa, t);
          return bitten(head, head, s);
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
      } else if (t - lastReferee > SILENCE || t > round.endsAt + SILENCE) {
        stop('cancelled');
      }
    },
  };
}
