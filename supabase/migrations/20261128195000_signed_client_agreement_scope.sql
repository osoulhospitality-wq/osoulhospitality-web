begin;

-- Signed documents supplement the legacy client/umbrella relation. An umbrella
-- attestation represents the same agreement and must not create a second fee.
create table private.fm_signed_agreements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  client_id uuid not null,
  is_umbrella boolean not null default false,
  agreement_number text not null check (length(btrim(agreement_number)) > 0),
  name text not null check (length(btrim(name)) > 0),
  evidence_reference text not null check (length(btrim(evidence_reference)) > 0),
  signed_on date not null,
  status public.contract_status not null check (status in ('review','active','expired','terminated')),
  annual_value numeric(14,2) check (annual_value >= 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  check ((annual_value is null) = (currency is null)),
  unique (organization_id,client_id,id),
  foreign key (organization_id,client_id) references private.fm_clients(organization_id,id)
);
create unique index fm_signed_document_per_client on private.fm_signed_agreements
  (organization_id,client_id,lower(btrim(agreement_number)));
create unique index fm_signed_umbrella_per_client on private.fm_signed_agreements(organization_id,client_id) where is_umbrella;

create table private.fm_signed_agreement_sites (
  organization_id uuid not null,
  client_id uuid not null,
  agreement_id uuid not null,
  facility_id uuid not null,
  site_code text not null,
  primary key (agreement_id,facility_id),
  foreign key (organization_id,client_id,agreement_id) references private.fm_signed_agreements(organization_id,client_id,id),
  foreign key (organization_id,client_id,facility_id,site_code) references private.fm_client_sites(organization_id,client_id,facility_id,code)
);
alter table private.fm_signed_agreements enable row level security;
alter table private.fm_signed_agreement_sites enable row level security;
revoke all on private.fm_signed_agreements,private.fm_signed_agreement_sites from public,anon,authenticated;
grant select on private.fm_signed_agreements,private.fm_signed_agreement_sites to authenticated;
create policy owner_read on private.fm_signed_agreements for select to authenticated using (
  (select auth.jwt()->>'aal') = 'aal2' and private.current_org_role(organization_id) = 'owner'
);
create policy owner_read on private.fm_signed_agreement_sites for select to authenticated using (
  (select auth.jwt()->>'aal') = 'aal2' and private.current_org_role(organization_id) = 'owner'
);

create function public.fm_signed_client_agreements(p_organization uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'client_id',a.client_id,'is_umbrella',a.is_umbrella,'name',a.name,'status',a.status,
    'annual_value',a.annual_value,'currency',a.currency,'signed_on',a.signed_on,
    'facility_ids',(select coalesce(jsonb_agg(s.facility_id order by s.facility_id),'[]'::jsonb)
      from private.fm_signed_agreement_sites s where (s.organization_id,s.client_id,s.agreement_id)=(a.organization_id,a.client_id,a.id))
  ) order by a.client_id,a.signed_on,a.id),'[]'::jsonb)
  from private.fm_signed_agreements a where a.organization_id=p_organization;
$$;
revoke all on function public.fm_signed_client_agreements(uuid) from public,anon,authenticated;
grant execute on function public.fm_signed_client_agreements(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
