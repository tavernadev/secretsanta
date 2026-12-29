create table if not exists groups (
  slug text primary key,
  name text not null
);
create table if not exists members (
  id serial primary key,
  group_slug text not null references groups (slug) on delete cascade,
  name text not null,
  token text not null unique,
  is_admin boolean not null default false,
  drawn_id integer references members (id)
);
alter table members add column if not exists deaths integer not null default 0;
alter table members add column if not exists pini_wins integer not null default 0;
alter table members add column if not exists snake_wins integer not null default 0;
alter table members add column if not exists steam text;
create unique index if not exists members_name on members (group_slug, lower(name));
-- Blocks Supabase's public API from reading the tables; the app connects directly and is not affected.
alter table groups enable row level security;
alter table members enable row level security;
