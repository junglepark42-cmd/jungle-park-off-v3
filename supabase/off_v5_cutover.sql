-- RUN ONLY after all authorized employee emails have been inserted in
-- public.off_crm_access, CRM magic-link login has been verified, and the new UI
-- is deployed. This cutover deliberately rejects anonymous CRM access.
begin;
do $$ begin
  if not exists (select 1 from public.off_crm_access) then
    raise exception 'CRM cutover refused: no approved email addresses';
  end if;
end $$;
alter table public.off_partenaires enable row level security;
revoke all on public.off_partenaires from anon, public;
grant select,insert,update,delete on public.off_partenaires to authenticated;
drop policy if exists off_crm_members on public.off_partenaires;
create policy off_crm_members on public.off_partenaires for all to authenticated
using (exists (select 1 from public.off_crm_access where email=lower(auth.jwt()->>'email')))
with check (exists (select 1 from public.off_crm_access where email=lower(auth.jwt()->>'email')));
-- Check no older permissive policies coexist before allowing import.
do $$ begin
  if exists(select 1 from pg_policies where schemaname='public' and tablename='off_partenaires' and policyname<>'off_crm_members') then
    raise exception 'CRM cutover refused: review existing policies before proceeding';
  end if;
end $$;
-- Existing project links must not block agenda/project edits by PIN-only users.
-- The old trigger checked all previous CRM IDs on every project save; only NEW
-- links require CRM permission and validation. Duplicate checks still run.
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
      if TG_OP='UPDATE' and exists(
        select 1 from jsonb_array_elements(case when jsonb_typeof(old.missions)='array' then old.missions else '[]'::jsonb end) om
        cross join lateral jsonb_array_elements(case when jsonb_typeof(om->'projectContacts')='array' then om->'projectContacts' else '[]'::jsonb end) oc
        where om->>'id'=m->>'id' and oc->>'partnerId'=linked
      ) then continue; end if;
      perform 1 from public.off_partenaires where id=linked for key share;
      if not found then raise exception 'Contact CRM introuvable' using errcode='23503'; end if;
    end loop;
  end loop;
  return new;
end;
$$;
revoke all on function off_internal.check_project_links() from public, anon, authenticated;
-- When ready, insert genuinely new contacts from private staging only. Existing
-- rows are updated in place only if their version has not changed since staging.
with prep as (
 select id,payload from off_crm_private.prepared_contacts
 where not coalesce((payload->>'existing')::boolean,false)
)
insert into public.off_partenaires(id,name,cat,ville,pipeline,contact,tel,email,notes,lastcontact,nextcontact,resp,crm_projects,interactions,details)
select id,payload->>'name',payload->>'cat',payload->>'ville',payload->>'pipeline',payload->>'contact',
 payload->>'tel',payload->>'email',payload->>'notes',payload->>'lastcontact',payload->>'nextcontact',
 payload->>'resp',coalesce(payload->'crm_projects','[]'::jsonb),coalesce(payload->'interactions','[]'::jsonb),coalesce(payload->'details','{}'::jsonb)
from prep on conflict do nothing;
update public.off_partenaires p set
 ville=coalesce(nullif(p.ville,''),s.payload->>'ville'),contact=coalesce(nullif(p.contact,''),s.payload->>'contact'),
 tel=coalesce(nullif(p.tel,''),s.payload->>'tel'),email=coalesce(nullif(p.email,''),s.payload->>'email'),
 lastcontact=greatest(nullif(p.lastcontact,''),nullif(s.payload->>'lastcontact','')),
 interactions=coalesce(s.payload->'interactions','[]'::jsonb), details=coalesce(s.payload->'details','{}'::jsonb)
from off_crm_private.prepared_contacts s
where p.id=s.id and (s.payload->>'existing')::boolean and p.off_version=(s.payload->>'off_version')::bigint;
-- Import categories without substituting existing category IDs.
insert into public.off_crm_categories(id,name)
select 'bible-category-'||md5(cat),cat from (select distinct cat from public.off_partenaires where nullif(cat,'') is not null) q
where not exists(select 1 from public.off_crm_categories c where lower(trim(c.name))=lower(trim(q.cat))) on conflict do nothing;
commit;
