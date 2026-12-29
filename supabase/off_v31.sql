-- Additive, backward-compatible migration. Apply only to Jungle Park OFF (eyafmqvgxlaqskbwcrdq).
-- Before applying, create a private data snapshot; production data is not deleted.
begin;
create schema if not exists off_internal;
revoke all on schema off_internal from public, anon, authenticated;

create or replace function off_internal.bump_version() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  new.off_version := old.off_version + 1;
  return new;
end;
$$;
revoke all on function off_internal.bump_version() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['off_crm_categories','off_membres','off_partenaires','off_projets','off_publications','off_taches','off_task_states'] loop
    execute format('alter table public.%I add column if not exists off_version bigint not null default 0',t);
    execute format('create or replace trigger off_v31_bump_version before update on public.%I for each row execute function off_internal.bump_version()',t);
  end loop;
end $$;

-- Existing categories and standard choices, no overwriting existing labels.
create unique index if not exists off_v31_cat_name_unique on public.off_crm_categories (lower(btrim(name)));
with names(name) as (
  values ('Sou des Écoles'),('CE / Comité'),('Club Sportif'),('Hôtel / Camping'),('Crèche / IME'),('Centres sociaux'),('Partenariat'),('Autre')
  union select btrim(cat) from public.off_partenaires where nullif(btrim(cat),'') is not null
), dedup as (
  select distinct on (lower(btrim(name))) btrim(name) as name from names order by lower(btrim(name)),name
)
insert into public.off_crm_categories(id,name)
select 'cat-'||md5(lower(name)),name from dedup
on conflict do nothing;

-- Prevent exact organization/city duplicates, but don't automatically merge existing contacts.
create unique index if not exists off_v31_partner_name_city_unique on public.off_partenaires (lower(btrim(name)), lower(btrim(coalesce(ville,'')))) where nullif(btrim(name),'') is not null;

-- Protect project links against missing/deleted CRM records. Legacy contacts are retained.
create or replace function off_internal.check_project_links() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
declare m jsonb; c jsonb; linked text; ids text[];
begin
  for m in select value from jsonb_array_elements(case when jsonb_typeof(new.missions)='array' then new.missions else '[]'::jsonb end) loop
    ids := array[]::text[];
    for c in select value from jsonb_array_elements(case when jsonb_typeof(m->'projectContacts')='array' then m->'projectContacts' else '[]'::jsonb end) loop
      linked := nullif(c->>'partnerId','');
      if linked is null then continue; end if;
      if linked = any(ids) then raise exception 'Contact déjà lié à cette mission' using errcode='23505'; end if;
      ids := array_append(ids,linked);
      perform 1 from public.off_partenaires where id=linked for key share;
      if not found then raise exception 'Contact CRM introuvable' using errcode='23503'; end if;
    end loop;
  end loop;
  return new;
end;
$$;
revoke all on function off_internal.check_project_links() from public, anon, authenticated;
create or replace trigger off_v31_check_project_links before insert or update of missions on public.off_projets for each row execute function off_internal.check_project_links();

create or replace function off_internal.protect_linked_partner() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  if exists (
    select 1 from public.off_projets p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.missions)='array' then p.missions else '[]'::jsonb end) m
    cross join lateral jsonb_array_elements(case when jsonb_typeof(m->'projectContacts')='array' then m->'projectContacts' else '[]'::jsonb end) c
    where c->>'partnerId'=old.id
  ) then raise exception 'Contact CRM lié à une mission' using errcode='23503';
  end if;
  return old;
end;
$$;
revoke all on function off_internal.protect_linked_partner() from public, anon, authenticated;
create or replace trigger off_v31_protect_linked_partner before delete on public.off_partenaires for each row execute function off_internal.protect_linked_partner();

-- No change to existing access policies; current legacy PIN login needs a separate Auth migration.
commit;
