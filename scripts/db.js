import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { cleanup } from '../lib/cleanup.js';
import { db } from '../lib/db.js';

const sql = db();
const command = process.argv[2];

if (command === 'setup') {
  await sql.unsafe(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
  console.log('Tables ready.');
} else if (command === 'reset') {
  await sql`update members set drawn_id = null`;
  console.log('Draw cleared. Names kept.');
} else if (command === 'cleanup') {
  const [{ groups, members }] = await sql`
    select (select count(*) from groups)::int as groups, (select count(*) from members)::int as members`;
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await ask.question(`Delete ALL data (${groups} groups, ${members} members)? This cannot be undone. Type "yes": `);
  ask.close();
  if (answer.trim().toLowerCase() === 'yes') {
    await cleanup(sql);
    console.log('Tables are empty.');
  } else {
    console.log('Nothing changed.');
  }
}
await sql.end();
