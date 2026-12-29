'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createGroup, joinGroup, removeMember, runDraw, setSteam } from './actions.js';
import Arena from './arena.js';

function useRun() {
  const [error, setError] = useState(null);
  const [busy, start] = useTransition();
  const run = (work) =>
    start(async () => {
      try {
        setError((await work()) ?? null);
      } catch {
        setError('Algo deu errado. Tente de novo.');
      }
    });
  return { busy, run, error: error && <p className="error">{error}</p> };
}

const submit = (action) => (event) => {
  event.preventDefault();
  action();
};

const TUTORIAL = 'vuCn1cW2ZaU';

function Tutorial() {
  return (
    <section className="tutorial">
      <h3>Como pegar o link do seu perfil Steam</h3>
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${TUTORIAL}`}
        title="Como pegar o link do seu perfil Steam"
        allow="encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        loading="lazy"
        allowFullScreen
      />
    </section>
  );
}

function SteamInput({ value, onChange }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Link do seu perfil Steam"
      aria-label="Link do seu perfil Steam"
      maxLength={200}
      inputMode="url"
      required
    />
  );
}

export function Create({ header }) {
  const [group, setGroup] = useState('');
  const [name, setName] = useState('');
  const [steam, setProfile] = useState('');
  const { busy, run, error } = useRun();
  const router = useRouter();
  const create = async () => {
    const made = await createGroup(group, name, steam);
    if (made.error) return made.error;
    router.push(`/?group=${made.slug}`);
  };
  return (
    <div className="intro">
      <div>
        {header}
        <form className="stack" onSubmit={submit(() => run(create))}>
          <p>Crie um grupo e mande o link para a galera.</p>
          <input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Nome do grupo" maxLength={40} required />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" maxLength={40} required />
          <SteamInput value={steam} onChange={setProfile} />
          <button disabled={busy}>Criar grupo</button>
          {error}
        </form>
      </div>
      <Tutorial />
    </div>
  );
}

const COLUMNS = [
  { key: 'deaths', icon: '💀', title: 'Mortes como Pini' },
  { key: 'piniWins', icon: '🐨', title: 'Vitórias como Pini' },
  { key: 'snakeWins', icon: '🐍', title: 'Vitórias como cobra' },
];

function Leaderboard({ people, me }) {
  const wins = (p) => p.piniWins + p.snakeWins;
  const ranking = [...people].sort((a, b) => wins(b) - wins(a) || a.deaths - b.deaths || a.name.localeCompare(b.name));
  return (
    <section className="board">
      <h3>🏆 Placar</h3>
      <table>
        <thead>
          <tr>
            <th>Jogador</th>
            {COLUMNS.map((c) => (
              <th key={c.key} title={c.title} aria-label={c.title}>{c.icon}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ranking.map((p) => (
            <tr key={p.id} className={p.id === me.id ? 'you' : undefined}>
              <td>{p.name}</td>
              {COLUMNS.map((c) => (
                <td key={c.key}>{p[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>{COLUMNS.map((c) => `${c.icon} ${c.title}`).join(' · ')}</p>
    </section>
  );
}

export function Room({ slug, name, people, drawn, me, pick, min, header }) {
  const [myName, setMyName] = useState('');
  const [steam, setProfile] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [presence, setPresence] = useState({}); // member id -> true if active, false if away
  const kick = useRef(() => {}); // tells every browser that someone was removed
  const { busy, run, error } = useRun();
  useEffect(() => setLink(window.location.href), []);

  // Every 30s, fetch the group again and update the page in place (the game keeps running).
  // Nothing changes after the draw, so it stops there.
  const router = useRouter();

  // Someone who was in the group and no longer is goes back to the main page.
  const wasMember = useRef(false);
  useEffect(() => {
    if (me) wasMember.current = true;
    else if (wasMember.current) router.replace('/');
  }, [me, router]);

  useEffect(() => {
    if (drawn) return;
    const timer = setInterval(() => router.refresh(), 30000);
    return () => clearInterval(timer);
  }, [drawn, router]);

  const copy = () => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {});

  return (
    <div className={me ? 'split' : drawn ? undefined : 'intro'}>
      <aside>
        {header}
        <h2>{name}</h2>

        {drawn && me && (
          <section className="card">
            <p>{me.name}, você tirou:</p>
            <p className="result">{pick?.name}</p>
          {pick?.steam ? (
            <a className="steam" href={pick.steam} target="_blank" rel="noopener noreferrer">
              {pick.steam}
            </a>
          ) : (
            <p>Essa pessoa ainda não colocou o perfil Steam.</p>
          )}
          </section>
        )}
        {drawn && !me && <p>O sorteio já foi feito. Abra o link no mesmo navegador em que você entrou.</p>}

        {!drawn && !me && (
        <form className="stack" onSubmit={submit(() => run(() => joinGroup(slug, myName, steam)))}>
          <input value={myName} onChange={(e) => setMyName(e.target.value)} placeholder="Seu nome" maxLength={40} required />
          <SteamInput value={steam} onChange={setProfile} />
          <button disabled={busy}>Entrar</button>
        </form>
      )}
      {me && !me.steam && (
        <form className="stack" onSubmit={submit(() => run(() => setSteam(slug, steam)))}>
          <p>
            Falta o seu perfil Steam, para quem te tirar.{' '}
            <a className="steam" href={`https://www.youtube.com/watch?v=${TUTORIAL}`} target="_blank" rel="noopener noreferrer">
              Como pegar o link
            </a>
          </p>
          <SteamInput value={steam} onChange={setProfile} />
          <button disabled={busy}>Salvar</button>
        </form>
      )}
      {!drawn && me && <p>Você entrou como <b>{me.name}</b>. O resultado aparece aqui depois do sorteio.</p>}
        {error}

        {!drawn && me?.admin && (
          <form onSubmit={submit(copy)}>
            <input readOnly value={link} aria-label="Link do grupo" onFocus={(e) => e.target.select()} />
            <button>{copied ? 'Copiado!' : 'Copiar link'}</button>
          </form>
        )}

        <h3>Quem está no grupo ({people.length})</h3>
        <ul>
          {people.map((p) => (
            <li key={p.id}>
              {me && (
                <i
                  className={presence[p.id] ? 'dot on' : 'dot'}
                  title={presence[p.id] ? 'Online' : p.id in presence ? 'Ausente' : 'Offline'}
                />
              )}
              <span>{p.name}</span>
              {!drawn && me?.admin && p.id !== me.id && (
                <button className="secondary" disabled={busy} onClick={() =>
                    run(async () => {
                      const problem = await removeMember(slug, p.id);
                      if (!problem) kick.current(p.id);
                      return problem;
                    })
                  }
                >
                  Remover
                </button>
              )}
            </li>
          ))}
        </ul>

        {!drawn && me?.admin && (
          <button
            disabled={busy || people.length < min}
            onClick={() => { if (window.confirm('Sortear agora? Ninguém mais poderá entrar.')) run(() => runDraw(slug)); }}
          >
            Sortear ({people.length} pessoas)
          </button>
        )}
      </aside>
      {!me && !drawn && <Tutorial />}
      {me && <Arena slug={slug} me={me} onPresence={setPresence} kick={kick} />}
      {me && <Leaderboard people={people} me={me} />}
    </div>
  );
}
