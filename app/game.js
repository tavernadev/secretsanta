'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createGroup, joinGroup, removeMember, runDraw } from './actions.js';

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

export function Create() {
  const [group, setGroup] = useState('');
  const [name, setName] = useState('');
  const { busy, run, error } = useRun();
  const router = useRouter();
  const create = async () => {
    const made = await createGroup(group, name);
    if (made.error) return made.error;
    router.push(`/?group=${made.slug}`);
  };
  return (
    <form className="stack" onSubmit={submit(() => run(create))}>
      <p>Crie um grupo e mande o link para a galera.</p>
      <input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Nome do grupo" maxLength={40} />
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" maxLength={40} />
      <button disabled={busy}>Criar grupo</button>
      {error}
    </form>
  );
}

export function Room({ slug, name, people, drawn, me, pick, min }) {
  const [myName, setMyName] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const { busy, run, error } = useRun();
  useEffect(() => setLink(window.location.href), []);

  const copy = () => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {});

  return (
    <>
      <h2>{name}</h2>

      {drawn && me && (
        <section className="card">
          <p>{me.name}, você tirou:</p>
          <p className="result">{pick}</p>
        </section>
      )}
      {drawn && !me && <p>O sorteio já foi feito. Abra o link no mesmo navegador em que você entrou.</p>}

      {!drawn && !me && (
        <form onSubmit={submit(() => run(() => joinGroup(slug, myName)))}>
          <input value={myName} onChange={(e) => setMyName(e.target.value)} placeholder="Seu nome" maxLength={40} />
          <button disabled={busy}>Entrar</button>
        </form>
      )}
      {!drawn && me && <p>Você entrou como <b>{me.name}</b>. Depois do sorteio, atualize esta página.</p>}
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
            <span>{p.name}</span>
            {!drawn && me?.admin && p.id !== me.id && (
              <button className="secondary" disabled={busy} onClick={() => run(() => removeMember(slug, p.id))}>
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
    </>
  );
}
