import postgres from 'postgres';

let client;

export function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  // prepare: false is required by Supabase's transaction pooler.
  client ??= postgres(process.env.DATABASE_URL, { prepare: false, max: 1, connect_timeout: 10 });
  return client;
}
