-- 002: cascadering (EDSN-doelen boven de CIO Office-doelen) en KPI's gevuld uit key results
-- Alleen nodig voor een database die al met een eerdere schema.sql is aangemaakt. Veilig om opnieuw te draaien.
alter table public.ogsm add column if not exists parent_ref text not null default '';
alter table public.ogsm drop constraint if exists ogsm_kind_check;
alter table public.ogsm add constraint ogsm_kind_check check (kind in ('objective','goal','cio','edsn'));
alter table public.measures add column if not exists kr_refs jsonb not null default '[]'::jsonb;
alter table public.measures add column if not exists kr_mode text not null default 'pct';
