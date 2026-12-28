import postgres from 'postgres';

let client;

export function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  // Supabase's transaction pooler needs prepare: false, and hangs if two queries are sent
  // at once on one connection, so max_pipeline: 0 sends them one at a time.
  client ??= postgres(process.env.DATABASE_URL, { prepare: false, max: 1, max_pipeline: 0, connect_timeout: 10 });
  return client;
}
