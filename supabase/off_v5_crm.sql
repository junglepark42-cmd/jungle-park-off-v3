-- CRM V5: additive objects; do NOT activate the final CRM restriction until
-- verified employee emails have been inserted and magic-link login tested.
create table if not exists public.off_crm_access (
 email text primary key check (email=lower(email)), created_at timestamptz not null default now()
);
alter table public.off_crm_access enable row level security;
revoke all on public.off_crm_access from public, anon, authenticated;
grant select on public.off_crm_access to authenticated;
drop policy if exists off_crm_access_self on public.off_crm_access;
create policy off_crm_access_self on public.off_crm_access for select to authenticated using (email=lower(auth.jwt()->>'email') and auth.uid() is not null);
alter table public.off_partenaires add column if not exists details jsonb not null default '{}'::jsonb;
create table if not exists public.off_crm_campaigns (
 id text primary key, name text not null, owner_id text not null, filters jsonb not null default '{}'::jsonb,
 targets jsonb not null default '[]'::jsonb, task_ids jsonb not null default '[]'::jsonb,
 project_id text, mission_id text, created_at timestamptz not null default now(), off_version bigint not null default 0
);
alter table public.off_crm_campaigns enable row level security;
revoke all on public.off_crm_campaigns from public, anon, authenticated;
grant select, insert, update, delete on public.off_crm_campaigns to authenticated;
drop policy if exists off_crm_campaign_members on public.off_crm_campaigns;
create policy off_crm_campaign_members on public.off_crm_campaigns for all to authenticated using (exists(select 1 from public.off_crm_access where email=lower(auth.jwt()->>'email'))) with check (exists(select 1 from public.off_crm_access where email=lower(auth.jwt()->>'email')));
create or replace function public.off_crm_campaign_version() returns trigger language plpgsql security invoker set search_path='' as $$ begin new.off_version := old.off_version+1; return new; end $$;
drop trigger if exists off_crm_campaign_version on public.off_crm_campaigns;
create trigger off_crm_campaign_version before update on public.off_crm_campaigns for each row execute function public.off_crm_campaign_version();
-- Final cutover (separate transaction): enable RLS + whitelist policy on off_partenaires;
-- revoke anon access. Never execute before tested authentication and an approved whitelist.
-- A campaign response is one atomic change, recorded in both target and canonical history.
create or replace function public.off_crm_update_campaign_status(campaign_id text, partner_id text, new_status text, expected_version bigint)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.off_crm_campaigns%rowtype; old_status text; target_list jsonb; event jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.off_crm_access where email=lower(auth.jwt()->>'email')) then raise exception 'CRM accès refusé'; end if;
 if new_status not in ('a_contacter','attente','relance','positif','negatif','autre') then raise exception 'Statut non valide'; end if;
 select * into c from public.off_crm_campaigns where id=campaign_id and off_version=expected_version for update;
 if not found then raise exception 'Campagne modifiée ailleurs'; end if;
 select t->>'status' into old_status from jsonb_array_elements(c.targets) t where t->>'partnerId'=partner_id;
 if not found then raise exception 'Contact hors campagne'; end if;
 if old_status=new_status then return; end if;
 select jsonb_agg(case when t->>'partnerId'=partner_id then jsonb_set(t,'{status}',to_jsonb(new_status)) else t end order by ord)
 into target_list from jsonb_array_elements(c.targets) with ordinality as x(t,ord);
 event=jsonb_build_object('id','campaign:'||campaign_id||':'||partner_id||':'||expected_version,'type','campaign','date',(now() at time zone 'Europe/Paris')::date::text,'notes',c.name||' · '||new_status,'campaign_id',campaign_id,'status','confirme');
 update public.off_partenaires set interactions=coalesce(interactions,'[]'::jsonb)||jsonb_build_array(event) where id=partner_id;
 if not found then raise exception 'Contact introuvable'; end if;
 update public.off_crm_campaigns set targets=target_list where id=campaign_id;
end $$;
revoke all on function public.off_crm_update_campaign_status(text,text,text,bigint) from public, anon;
grant execute on function public.off_crm_update_campaign_status(text,text,text,bigint) to authenticated;
