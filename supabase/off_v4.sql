-- V4 : colonnes additives, aucun changement des droits ni des données existantes.
alter table public.off_taches add column if not exists agenda jsonb not null default '{}'::jsonb;
alter table public.off_projets add column if not exists cover_url text;
notify pgrst, 'reload schema';
