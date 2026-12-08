-- 001: OGSM Measures (KPI's per doel, per maand) en meerdere PI's (jaaroverzicht)
-- Alleen nodig voor een database die al met een eerdere schema.sql is aangemaakt. Veilig om opnieuw te draaien.
alter table public.outcomes add column if not exists pi text not null default '';

create table if not exists public.measures (
  id          text primary key,
  goal_ref    text not null default '',
  title       text not null default '',
  unit        text not null default '',
  start       numeric,
  target      numeric,
  owner       text not null default '',
  year        integer not null default extract(year from now())::int,
  "values"    jsonb not null default '{}'::jsonb,
  sort_order  double precision not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create index if not exists measures_goal_ref_idx on public.measures (goal_ref);

revoke all on public.measures from anon;
grant select, insert, update, delete on public.measures to authenticated;
alter table public.measures enable row level security;
drop policy if exists "bord measures" on public.measures;
create policy "bord measures" on public.measures for all to authenticated using (true) with check (true);
alter table public.measures replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.measures; exception when duplicate_object then null; end;
end $$;
-- De tabel tasks (Planner) wordt niet meer gebruikt. Hij blijft staan, zodat er geen gegevens verloren gaan.
