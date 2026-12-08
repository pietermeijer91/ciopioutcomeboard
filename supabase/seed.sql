-- Startinhoud: de 9 teams van het CIO Office en een lege PI.
-- Optioneel; voer uit na schema.sql. Kan veilig opnieuw draaien (maakt geen dubbelingen).
-- De CIO Office-doelen en de ambitie vul je daarna in het bord in (PI-instellingen > OGSM).

insert into public.settings (id) values ('pi') on conflict (id) do nothing;

insert into public.ogsm (id, kind, code, title, measure, color, sort_order) values
  ('tarc', 'cio', 'ARC',  'Architectuur',             '', 3, 1),
  ('tpri', 'cio', 'PRI',  'Privacy',                  '', 5, 2),
  ('tsec', 'cio', 'SEC',  'Security',                 '', 6, 3),
  ('tita', 'cio', 'ITF',  'IT Foundation ART',        'PI-objectives van de ART; features staan op het ART-bord', 4, 4),
  ('tdat', 'cio', 'DATA', 'Data Office',              '', 1, 5),
  ('tai',  'cio', 'AI',   'AI Hub',                   '', 2, 6),
  ('tka',  'cio', 'KA',   'Kantoorautomatisering',    '', 3, 7),
  ('tlac', 'cio', 'LACE', 'LACE',                     '', 5, 8),
  ('tbso', 'cio', 'BSO',  'Business Strategy Office', '', 6, 9)
on conflict (id) do nothing;
