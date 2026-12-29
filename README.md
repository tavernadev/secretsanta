# Secret Santa dos Danados (SSD)

The admin creates a group and shares its link (`/?group=...`). Each person adds their own name and Steam profile link, the admin draws, and each person refreshes to see only their own pick. A browser cookie remembers who is who, so use the same browser.

1. `npm install`
2. Put the Supabase "Transaction pooler" connection string in `.env.local` (see `.env.example`).
3. `npm run db:setup` creates the tables.
4. `npm run dev`, then open http://localhost:3000.

- `npm test` runs the tests (no database needed).
- `npm run db:reset` clears the draw and keeps the names.
- `npm run db:cleanup` deletes every group and member (asks first).
- On Vercel, set `DATABASE_URL` in the project's environment variables.

## Minigame
Snake Eat Pinis, shown next to the group. It needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (locally and on Vercel; redeploy after adding them).
