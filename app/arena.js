'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { recordRound } from './actions.js';
import { bushAt, BUSHES, createGame, dartAt, H, predict, seenBySnake, SPEED, W } from '../lib/arena.js';
import { drawSnake } from '../lib/snake.js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const ARROWS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0],
};

function direction(x, y) {
  const length = Math.hypot(x, y);
  return length ? { dx: x / length, dy: y / length } : { dx: 0, dy: 0 };
}

const AWAY_AFTER = 2 * 60 * 1000; // no key, mouse or touch for this long counts as away

export default function Arena({ slug, me, onPresence, kick }) {
  const canvas = useRef(null);
  const start = useRef(() => {});
  const router = useRouter();
  const [seconds, setSeconds] = useState(60);
  const [settings, setSettings] = useState(false);
  const [freeze, setFreeze] = useState(2);
  const [reload, setReload] = useState(5);
  const [smash, setSmash] = useState(5);
  const [every, setEvery] = useState(8);
  const [shield, setShield] = useState(4);
  const [smashWait, setSmashWait] = useState(0);
  const [wait, setWait] = useState(null); // seconds to reload, null when there is no dart to shoot
  const shoot = useRef(() => {});
  const [chop, setChop] = useState(null); // is a bush in reach; null when this player is not the snake
  const [online, setOnline] = useState(0);
  const [running, setRunning] = useState(false);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!SUPABASE_URL || !KEY) return;
    const id = String(me.id);
    const client = createClient(SUPABASE_URL, KEY, { realtime: { params: { eventsPerSecond: 20 } } });
    const channel = client.channel(`arena:${slug}`, { config: { presence: { key: id } } });
    const game = createGame({ me: id, send: (event, payload) => channel.send({ type: 'broadcast', event, payload }) });
    let players = {};

    for (const event of ['start', 'move', 'end', 'shot', 'frozen', 'chop']) {
      channel.on('broadcast', { event }, ({ payload }) => game.receive(event, payload));
    }
    channel.on('broadcast', { event: 'score' }, () => router.refresh());
    // A member was removed. The server decides who is still in the group, so just ask it again.
    channel.on('broadcast', { event: 'removed' }, ({ payload }) => {
      game.drop(payload.id);
      router.refresh();
    });
    kick.current = (removed) => {
      game.drop(String(removed));
      channel.send({ type: 'broadcast', event: 'removed', payload: { id: String(removed) } });
    };
    // The referee's browser saves the points once per round, then tells the others.
    let saved = null;
    const save = async (round) => {
      if (!round || !game.isReferee() || round.id === saved || !['snake', 'santas'].includes(round.winner)) return;
      saved = round.id;
      try {
        // An absent snake's autopilot earns it no win.
        await recordRound(slug, round.snake, Object.keys(round.names), round.eaten, !round.away);
        channel.send({ type: 'broadcast', event: 'score', payload: {} });
      } catch (error) {
        console.error(error);
      }
    };
    channel
      .on('presence', { event: 'sync' }, () => {
        const state = Object.entries(channel.presenceState());
        // Active (green) if any of this person's tabs is being used. Only they join a round.
        const active = state.map(([key, tabs]) => [key, tabs.some((tab) => !tab.away)]);
        players = Object.fromEntries(state.filter((_, i) => active[i][1]).map(([key, [first]]) => [key, first.name]));
        setOnline(Object.keys(players).length);
        onPresence(Object.fromEntries(active));
      })
      .subscribe((status) => {
        setConnected(status === 'SUBSCRIBED');
        if (status === 'SUBSCRIBED') {
          away = document.hidden;
          channel.track({ name: me.name, away });
        }
      });
    // Tell the others when this player leaves the tab or stops touching anything, and when they return.
    let away = false;
    let idle;
    const setAway = (value) => {
      if (value === away) return;
      away = value;
      channel.track({ name: me.name, away });
    };
    const active = () => {
      clearTimeout(idle);
      idle = setTimeout(() => setAway(true), AWAY_AFTER);
      if (!document.hidden) setAway(false);
    };
    const visibility = () => (document.hidden ? setAway(true) : active());
    const signs = ['keydown', 'pointerdown', 'pointermove'];
    signs.forEach((sign) => window.addEventListener(sign, active));
    document.addEventListener('visibilitychange', visibility);
    active();

    // Everything comes from the settings in seconds; the game counts milliseconds.
    start.current = (length, rules) =>
      game.start(players, length * 1000, Object.fromEntries(Object.entries(rules).map(([name, value]) => [name, value * 1000])));
    shoot.current = () => game.shoot() || game.chop(); // Pinis shoot, the snake destroys bushes

    const held = new Set();
    let touch = null;
    let drag = { dx: 0, dy: 0 };
    const key = (event) => {
      if (event.code === 'Space') {
        // Only take the space bar over during a round, and never while typing.
        if (!game.round || game.round.winner || event.target.matches('input:not([type="range"]), textarea')) return;
        event.preventDefault();
        if (event.type === 'keydown' && !event.repeat) shoot.current();
        return;
      }
      if (!ARROWS[event.code] || event.target.tagName === 'INPUT') return;
      event.preventDefault();
      held[event.type === 'keydown' ? 'add' : 'delete'](event.code);
    };
    const down = (e) => { touch = [e.clientX, e.clientY]; e.target.setPointerCapture(e.pointerId); };
    const move = (e) => {
      if (touch && Math.hypot(e.clientX - touch[0], e.clientY - touch[1]) > 12) {
        drag = direction(e.clientX - touch[0], e.clientY - touch[1]);
      }
    };
    const up = () => { touch = null; drag = { dx: 0, dy: 0 }; };
    const blur = () => { held.clear(); up(); };
    const element = canvas.current;
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', blur);
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);

    const trail = { round: null, points: [] };
    const pini = new Image();
    pini.src = '/pini.png';
    const buff = new Image();
    buff.src = '/buff.png';
    const context = element.getContext('2d');
    let frame = requestAnimationFrame(function loop() {
      let x = 0;
      let y = 0;
      for (const code of held) { x += ARROWS[code][0]; y += ARROWS[code][1]; }
      game.tick(held.size ? direction(x, y) : drag);
      draw(context, game.round, id, me.admin, trail, pini);
      drawItems(context, game, id, buff);
      drawDarts(context, game, id);
      setWait(game.reloading());
      setChop(game.chopping());
      setSmashWait(game.smashing());
      save(game.round);
      setRunning(Boolean(game.round && !game.round.winner));
      frame = requestAnimationFrame(loop);
    });

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      signs.forEach((sign) => window.removeEventListener(sign, active));
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', blur);
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      client.removeChannel(channel);
    };
  }, [slug, me.id, me.name, me.admin, router, onPresence, kick]);

  if (!SUPABASE_URL || !KEY) {
    return <section className="arena"><p>O minigame ainda não foi configurado.</p></section>;
  }

  return (
    <section className="arena">
      <h3>🐍 Snake Eat Pinis 🐨</h3>
      <div className="stage">
        <canvas ref={canvas} width={W} height={H} />
        {wait !== null && (
          <button type="button" className="fire" aria-label="Atirar dardo congelante" disabled={wait > 0} onPointerDown={() => shoot.current()}>
            {wait > 0 ? wait : '❄️'}
          </button>
        )}
        {chop !== null && (
          <button type="button" className="fire" aria-label="Destruir" disabled={!chop} onPointerDown={() => shoot.current()}>
            {smashWait > 0 ? smashWait : '💥'}
          </button>
        )}
        {me.admin && (
          <>
            <button type="button" className="gear" aria-label="Configurações" aria-expanded={settings} onClick={() => setSettings(!settings)}>
              ⚙️
            </button>
            {settings && (
              <div className="settings">
                <b>Configurações</b>
                <label>
                  Tempo da partida: {seconds}s
                  <input type="range" min={10} max={60} step={5} value={seconds} disabled={running} onChange={(e) => setSeconds(Number(e.target.value))} />
                </label>
                <label>
                  Congelamento: {freeze}s
                  <input type="range" min={1} max={5} value={freeze} disabled={running} onChange={(e) => setFreeze(Number(e.target.value))} />
                </label>
                <label>
                  Recarga do dardo: {reload}s
                  <input type="range" min={2} max={15} value={reload} disabled={running} onChange={(e) => setReload(Number(e.target.value))} />
                </label>
                <label>
                  Recarga da cobra (destruir): {smash}s
                  <input type="range" min={1} max={15} value={smash} disabled={running} onChange={(e) => setSmash(Number(e.target.value))} />
                </label>
                <label>
                  {every ? `Poder aparece a cada ${every}s` : 'Poderes desligados'}
                  <input type="range" min={0} max={30} value={every} disabled={running} onChange={(e) => setEvery(Number(e.target.value))} />
                </label>
                <label>
                  Invulnerável por: {shield}s
                  <input type="range" min={1} max={10} value={shield} disabled={running} onChange={(e) => setShield(Number(e.target.value))} />
                </label>
                <button type="button" onClick={() => setSettings(false)}>OK</button>
              </div>
            )}
          </>
        )}
      </div>
      <p>Setas ou WASD para andar, Espaço: Pinis atiram, a cobra destrói arbustos. No celular, arraste o dedo e toque no botão.</p>
      {me.admin && (
        <button disabled={!connected || running || online < 2} onClick={() => start.current(seconds, { freeze, reload, smash, every, shield })}>
          {!connected ? 'Conectando...' : running ? 'Partida em andamento' : online < 2 ? 'Esperando mais alguém...' : `Jogar (${online} ativos)`}
        </button>
      )}
    </section>
  );
}

// Power-ups on the ground, and the time left above whoever is invulnerable.
function drawItems(context, game, me, buff) {
  const round = game.round;
  if (!round || round.winner) return;
  const now = Date.now();
  const head = round.actors[round.snake] && predict(round.actors[round.snake], SPEED.snake, now);
  const unseen = (spot) => round.snake === me && head && !seenBySnake(head, spot, round.broken);

  for (const item of round.items) {
    if (unseen(item)) continue;
    // Faint inside a bush, like a hidden Pini.
    context.globalAlpha = bushAt(item, round.broken) ? 0.6 : 1;
    circle(context, item.x, item.y, 20 + Math.sin(now / 200) * 2, '#ffd23f');
    if (buff.complete && buff.naturalWidth) context.drawImage(buff, item.x - 17, item.y - 17, 34, 34);
    context.globalAlpha = 1;
  }

  for (const [id, actor] of Object.entries(round.actors)) {
    if (!game.isShielded(id) || round.eaten.includes(id)) continue;
    const spot = predict(actor, SPEED.santa, now);
    if (unseen(spot)) continue;
    label(context, `🛡️ ${game.shieldLeft(id)}s`, spot.x, spot.y - 34, 15);
  }
}

// Darts in flight, ice over whoever is frozen, and the reload notice.
function drawDarts(context, game, me) {
  const round = game.round;
  if (!round) return;
  const now = Date.now();
  if (!round.winner) {
    for (const dart of round.darts) {
      const { x, y } = dartAt(dart, now);
      context.strokeStyle = '#bdf3fb';
      context.lineWidth = 5;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(x - dart.dx * 20, y - dart.dy * 20);
      context.lineTo(x, y);
      context.stroke();
      circle(context, x, y, 6, '#fff');
    }
  }
  const head = round.actors[round.snake];
  for (const [id, actor] of Object.entries(round.actors)) {
    if (!game.isFrozen(id) || round.eaten.includes(id)) continue;
    const spot = predict(actor, id === round.snake ? SPEED.snake : SPEED.santa, now);
    // Ice must not give away a Pini hidden from the snake.
    if (round.snake === me && !round.winner && head && !seenBySnake(predict(head, SPEED.snake, now), spot, round.broken)) continue;
    circle(context, spot.x, spot.y, 30, '#bdf3fb88');
    label(context, '❄️', spot.x, spot.y - 28, 22);
  }
  if (game.chopping() !== null) {
    const smashing = game.smashing();
    if (smashing > 0) label(context, `💥 recarregando ${smashing}s`, 110, H - 16, 15);
    else if (game.chopping()) label(context, '💥 Espaço destrói', 110, H - 16, 15);
  }
  const wait = game.reloading();
  if (wait !== null) label(context, wait > 0 ? `❄️ recarregando ${wait}s` : '❄️ pronto (Espaço)', 100, H - 16, 15);
}

function ground(context) {
  context.fillStyle = '#5b6b2f';
  context.fillRect(0, 0, W, H);
  // The same scattered soil and grass every frame.
  for (let i = 0; i < 260; i++) {
    const [x, y] = [(i * 137.5) % W, (i * 271.3 + (i % 7) * 41) % H];
    if (i % 9 === 0) circle(context, x, y, 14 + (i % 4) * 6, '#6e5530aa');
    else circle(context, x, y, 2 + (i % 3), i % 2 ? '#738a3a' : '#4a5825');
  }
}

// What is left of a destroyed bush.
function drawStump(context, { x, y, r }) {
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.4;
    const distance = r * (0.25 + (i % 4) * 0.2);
    circle(context, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, 3 + (i % 3), i % 3 ? '#2f5a25' : '#6e4a24');
  }
}

// A dead fried chicken: what is left of an eaten Pini.
function drawChicken(context, x, y) {
  const oval = (cx, cy, rx, ry, color, tilt = 0) => {
    context.beginPath();
    context.ellipse(x + cx, y + cy, rx, ry, tilt, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
  };
  oval(0, 14, 28, 9, '#e8e4da'); // plate
  for (const side of [-1, 1]) {
    context.strokeStyle = '#fff6e0';
    context.lineWidth = 5;
    context.beginPath();
    context.moveTo(x + side * 12, y);
    context.lineTo(x + side * 23, y - 15);
    context.stroke();
    circle(context, x + side * 21, y - 18, 3.5, '#fff6e0');
    circle(context, x + side * 26, y - 15, 3.5, '#fff6e0');
    oval(side * 12, 1, 7, 11, '#a85a14', -side * 0.8);
  }
  oval(0, 4, 18, 13, '#7a3d0c');
  oval(0, 3, 16, 11, '#c9761f');
  for (const [cx, cy] of [[-8, 0], [6, -3], [9, 6], [-4, 8], [1, 2]]) circle(context, x + cx, y + cy, 2.2, '#e9a23b');
}

function drawBush(context, { x, y, r }) {
  const leaves = (spread, size, color) => {
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2;
      circle(context, x + Math.cos(angle) * r * spread, y + Math.sin(angle) * r * spread, r * size, color);
    }
    circle(context, x, y, r * size * 1.3, color);
  };
  leaves(0.62, 0.42, '#22401c');
  leaves(0.45, 0.36, '#2f5a25');
  leaves(0.22, 0.24, '#417a2f');
}

function circle(context, x, y, radius, color) {
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

function label(context, text, x, y, size = 14) {
  context.font = `600 ${size}px system-ui, sans-serif`;
  context.textAlign = 'center';
  context.fillStyle = '#fff';
  context.fillText(text, x, y);
}

function draw(context, round, me, host, trail, pini) {
  ground(context);
  if (!round) {
    BUSHES.forEach((bush) => drawBush(context, bush));
    const text = host ? 'Aperte Jogar: um de vocês vira a cobra!' : 'Esperando o host começar a partida...';
    return label(context, text, W / 2, H / 2, 24);
  }

  const now = Date.now();
  if (trail.round !== round.id) Object.assign(trail, { round: round.id, points: [] });

  BUSHES.forEach((bush, i) => (round.broken.includes(i) ? drawStump(context, bush) : drawBush(context, bush)));

  for (const [id, actor] of Object.entries(round.actors)) {
    if (id === round.snake || round.eaten.includes(id)) continue;
    const { x, y } = predict(actor, SPEED.santa, now);
    const inBush = bushAt({ x, y }, round.broken);
    // Hidden from the snake unless it is in that bush too; Pinis see each other faintly.
    if (round.snake === me && !round.winner && !seenBySnake(predict(round.actors[me], SPEED.snake, now), { x, y }, round.broken)) continue;
    context.globalAlpha = inBush ? 0.5 : 1;
    const golden = (round.shields[id] ?? 0) > now;
    circle(context, x, y, golden ? 27 : 22, golden ? '#ffd23f' : '#fff');
    if (pini.complete && pini.naturalWidth) context.drawImage(pini, x - 20, y - 20, 40, 40);
    label(context, id === me ? 'VOCÊ' : round.names[id], x, y + 38);
    context.globalAlpha = 1;
  }

  // Drawn above the bushes, so everyone sees who was eaten.
  for (const [id, spot] of Object.entries(round.corpses)) {
    drawChicken(context, spot.x, spot.y);
    label(context, id === me ? 'VOCÊ' : round.names[id], spot.x, spot.y + 34);
  }

  const snake = round.actors[round.snake];
  if (snake) {
    const head = round.winner ? trail.points[0] ?? snake : predict(snake, SPEED.snake, now);
    if (!round.winner) trail.points.unshift({ x: head.x, y: head.y });
    let length = 45 + 22 * round.eaten.length;
    const body = [trail.points[0] ?? head];
    for (let i = 1; i < trail.points.length && length > 0; i++) {
      const [a, b] = [trail.points[i - 1], trail.points[i]];
      length -= Math.hypot(a.x - b.x, a.y - b.y);
      body.push(b);
    }
    if (length <= 0) trail.points.length = body.length;
    drawSnake(context, body, snake, !round.winner && now % 500 < 180);
    label(context, round.snake === me ? 'VOCÊ' : round.names[round.snake], head.x, head.y + 28);
  }

  const santas = Object.keys(round.names).length - 1;
  const left = Math.ceil((round.winner ? round.left : round.endsAt - Math.max(now, round.startsAt)) / 1000);
  label(context, `${Math.max(left, 0)}s  ·  comidos ${round.eaten.length}/${santas}`, W / 2, 24, 16);

  let title = null;
  if (round.winner === 'snake') title = `🐍 ${round.names[round.snake]} comeu todo mundo!`;
  else if (round.winner === 'santas') title = '🐨 Os Pinis escaparam!';
  else if (round.winner) title = 'Partida cancelada.';
  else if (now < round.startsAt) {
    const role = !round.actors[me] ? 'Você entra na próxima' : round.snake === me ? 'Você é a COBRA!' : 'Você é um Pini. CORRA!';
    title = `${role}  ${Math.ceil((round.startsAt - now) / 1000)}`;
  } else if (round.eaten.includes(me)) title = 'Você foi comido! 😵';
  if (title) label(context, title, W / 2, H / 2 - 60, 30);
}
