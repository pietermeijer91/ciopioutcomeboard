-- CIO Office PI Outcome Board — database-schema voor Supabase
-- Uitvoeren in een NIEUW Supabase-project: SQL Editor > New query > plak dit bestand > Run.
-- Veilig om opnieuw te draaien (create ... if not exists, policies worden opnieuw gezet).
--
-- Toegang: het bord vraagt een wachtwoord en logt dan in met één gedeeld account
-- (zie config.js). Alleen ingelogde gebruikers (authenticated) mogen lezen en schrijven; anon niets.
--
-- Begrippen (de kolomnamen komen van het LACE-bord, zodat de code gedeeld kan blijven):
--   ogsm.kind = 'objective'  ambitie van het CIO Office (één rij, id = 'objective')
--   ogsm.kind = 'goal'       CIO Office-doel, eerste kolom op het bord
--   ogsm.kind = 'cio'        team, tweede kolom op het bord
--   ogsm.kind = 'edsn'       EDSN-doel, bovenste laag van de cascadering; ogsm.parent_ref van een CIO Office-doel wijst ernaar
--   outcomes.ogsm_ref        het CIO Office-doel van een outcome
--   outcomes.cio_ref         het team van een outcome
--   outcomes.pi              de PI van een outcome ('' = de huidige PI uit settings.pi_name)
--   measures                 KPI's per CIO Office-doel (OGSM Measures), met een waarde per maand

-- 1. Tabellen
create table if not exists public.settings (
  id               text primary key default 'pi',
  pi_start         date not null default '2027-01-04',
  iteration_weeks  integer not null default 2 check (iteration_weeks between 1 and 4),
  pi_name          text not null default '',
  iteration_count  integer not null default 4 check (iteration_count between 2 and 6),
  ip_iteration     boolean not null default true,
  next_pi_name     text not null default '',
  updated_at       timestamptz not null default now(),
  updated_by       text
);

create table if not exists public.ogsm (
  id          text primary key,
  kind        text not null default 'goal' check (kind in ('objective','goal','cio','edsn')),
  code        text not null default '',   -- bijv. D1 voor een doel, SEC voor een team
  title       text not null default '',
  strategy    text not null default '',
  measure     text not null default '',
  owner       text not null default '',
  parent_ref  text not null default '',             -- CIO Office-doel: id van het EDSN-doel waar het aan bijdraagt
  color       integer not null default 1 check (color between 1 and 6),
  sort_order  double precision not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.outcomes (
  id          text primary key,
  title       text not null default '',
  sort_order  integer not null default 0,
  owner       text not null default '',
  krs         jsonb not null default '[]'::jsonb,   -- [{id, text, kind, curve, start, target, current, unit}]
  contribs    jsonb not null default '[]'::jsonb,   -- niet meer getoond; blijft voor compatibiliteit
  hypothesis  text not null default '',             -- niet meer getoond; blijft voor compatibiliteit
  commitment  text not null default 'committed',     -- committed of stretch
  bv_planned  integer,
  bv_actual   integer,
  checkins    jsonb not null default '[]'::jsonb,   -- [{id, date, confidence 1-5, note, by}]
  ogsm_ref    text not null default '',             -- CIO Office-doel ('' = niet gekoppeld)
  ogsm_extra  jsonb not null default '[]'::jsonb,   -- extra doelen
  cio_ref     text not null default '',             -- team ('' = nog geen team)
  checks      jsonb not null default '{}'::jsonb,   -- haalbaarheid: invloed, termijn, meetbaar, capaciteit, eerstestap
  parked      boolean not null default false,        -- true = op de parkeerplaats voor de volgende PI
  pi          text not null default '',             -- naam van de PI ('' = huidige PI); oude PI's blijven zichtbaar in het jaaroverzicht
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.milestones (
  id          text primary key,
  row_ref     text not null,                         -- id van de outcome
  contrib_ref text not null default '',              -- niet meer gebruikt
  iter        integer not null default 0 check (iter between 0 and 9),
  title       text not null default '',
  type        text not null default 'learn' check (type in ('fixed','learn','sync','release')),
  status      text not null default 'planned' check (status in ('planned','done','risk','missed')),
  learning    text not null default '',
  decision    text not null default '',              -- '', continue, adjust, stop
  depends_on  jsonb not null default '[]'::jsonb,   -- mijlpaal-id's waar deze op wacht (ook van andere teams)
  committed   boolean not null default true,        -- false = uncommitted
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create index if not exists milestones_row_ref_idx on public.milestones (row_ref);

create table if not exists public.measures (
  id          text primary key,
  goal_ref    text not null default '',             -- id van het CIO Office-doel (ogsm, kind = 'goal')
  title       text not null default '',             -- naam van de KPI
  unit        text not null default '',
  start       numeric,                              -- waarde begin van het jaar
  target      numeric,                              -- doel eind van het jaar
  owner       text not null default '',
  year        integer not null default extract(year from now())::int,
  "values"    jsonb not null default '{}'::jsonb,   -- {"2027-01": 12, "2027-02": 14, ...}
  kr_refs     jsonb not null default '[]'::jsonb,   -- [{"o": outcome-id, "k": key-result-id}]: huidige maand automatisch uit deze key results
  kr_mode     text not null default 'pct',           -- pct = gemiddeld % gerealiseerd, sum = som van de huidige waarden
  sort_order  double precision not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create index if not exists measures_goal_ref_idx on public.measures (goal_ref);

create table if not exists public.decisions (
  id           text primary key,
  kind         text not null default 'needed' check (kind in ('needed','risk','confirmed','action')),
  title        text not null default '',
  notes        text not null default '',
  owner        text not null default '',
  due          date,
  outcome_ref  text not null default '',            -- optioneel: id van een PI-outcome
  sort_order   double precision not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create index if not exists decisions_outcome_ref_idx on public.decisions (outcome_ref);

create table if not exists public.absences (
  id          text primary key,
  kind        text not null default 'vakantie' check (kind in ('vakantie','afwezig','feestdag','schoolvakantie')),
  name        text not null default '',          -- naam van de persoon, of van de feestdag/vakantie
  start_date  date not null,
  end_date    date not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text,
  check (end_date >= start_date)
);
create index if not exists absences_dates_idx on public.absences (start_date, end_date);

-- 2. Toegang: alleen het gedeelde, ingelogde account
do $$
declare t text;
begin
  foreach t in array array['settings','ogsm','outcomes','milestones','measures','decisions','absences'] loop
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "bord %s" on public.%I', t, t);
    execute format('create policy "bord %s" on public.%I for all to authenticated using (true) with check (true)', t, t);
    execute format('alter table public.%I replica identity full', t);
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- 3. Feestdagen (doordeweeks) en schoolvakanties regio Midden 2026-2027
insert into public.absences (id, kind, name, start_date, end_date, updated_by) values
  ('fd-2026-kerst',      'feestdag', 'Kerst',              '2026-12-25', '2026-12-26', 'Claude'),
  ('fd-2027-nieuwjaar',  'feestdag', 'Nieuwjaarsdag',      '2027-01-01', '2027-01-01', 'Claude'),
  ('fd-2027-goedevr',    'feestdag', 'Goede Vrijdag',      '2027-03-26', '2027-03-26', 'Claude'),
  ('fd-2027-pasen',      'feestdag', 'Tweede Paasdag',     '2027-03-29', '2027-03-29', 'Claude'),
  ('fd-2027-koningsdag', 'feestdag', 'Koningsdag',         '2027-04-27', '2027-04-27', 'Claude'),
  ('fd-2027-bevrijding', 'feestdag', 'Bevrijdingsdag',     '2027-05-05', '2027-05-05', 'Claude'),
  ('fd-2027-hemelvaart', 'feestdag', 'Hemelvaartsdag',     '2027-05-06', '2027-05-06', 'Claude'),
  ('fd-2027-pinksteren', 'feestdag', 'Tweede Pinksterdag', '2027-05-17', '2027-05-17', 'Claude'),
  ('sv-2026-kerst',      'schoolvakantie', 'Kerstvakantie',     '2026-12-19', '2027-01-03', 'Claude'),
  ('sv-2027-voorjaar',   'schoolvakantie', 'Voorjaarsvakantie', '2027-02-20', '2027-02-28', 'Claude'),
  ('sv-2027-mei',        'schoolvakantie', 'Meivakantie',       '2027-04-24', '2027-05-02', 'Claude'),
  ('sv-2027-zomer',      'schoolvakantie', 'Zomervakantie',     '2027-07-17', '2027-08-29', 'Claude')
on conflict (id) do nothing;
