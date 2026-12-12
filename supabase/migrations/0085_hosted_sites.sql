-- Hosted sites registry ("אתרים באחסון"): every site on our hosting (uPress) with status, owner, phone,
-- disk size and a cleanup decision. Separate from the clients list on purpose: most of these are past clients.
create table if not exists office.hosted_sites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references office.organizations(id),
  domain text not null,
  host text not null default 'uPress',
  server text,
  kind text not null default 'client' check (kind in ('client', 'ours', 'staging')),
  status text not null default 'unknown' check (status in ('active', 'down', 'error', 'hacked', 'empty', 'building', 'redirect', 'unknown')),
  status_note text,
  added_at date,
  owner_name text,
  phone text,
  contact_source text,               -- 'site' = from the live site, 'archive' = from an archived copy of the site
  disk_mb integer,
  traffic text,
  client_id uuid references office.clients(id),
  cleanup text check (cleanup in ('safe', 'check')),   -- our recommendation for freeing disk
  decision text check (decision in ('keep', 'delete', 'check', 'deleted')),  -- Tal's decision
  notes text,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (org_id, domain)
);
alter table office.hosted_sites enable row level security;

create or replace function public.office_hosted_sites()
returns jsonb language plpgsql stable security definer set search_path to 'office', 'public' as $$
declare m office.memberships; begin
  m := office.ctx(); if m.role not in ('owner', 'admin', 'account_manager') then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(s) - 'org_id' || jsonb_build_object('client_name', c.name)
            order by case s.status when 'hacked' then 0 when 'error' then 1 when 'down' then 2 when 'empty' then 3 when 'building' then 4 when 'redirect' then 5 else 6 end, s.domain), '[]')
          from office.hosted_sites s left join office.clients c on c.id = s.client_id
          where s.org_id = m.org_id and s.archived_at is null);
end $$;

-- Edit only the fields a person decides: decision, notes, owner, phone, linked client.
create or replace function public.office_hosted_site_update(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path to 'office', 'public' as $$
declare m office.memberships; begin
  m := office.ctx(); if m.role not in ('owner', 'admin', 'account_manager') then raise exception 'forbidden' using errcode = '42501'; end if;
  update office.hosted_sites s set
    decision   = case when p ? 'decision' then nullif(p->>'decision', '') else s.decision end,
    notes      = case when p ? 'notes' then nullif(trim(p->>'notes'), '') else s.notes end,
    owner_name = case when p ? 'owner_name' then nullif(trim(p->>'owner_name'), '') else s.owner_name end,
    phone      = case when p ? 'phone' then nullif(trim(p->>'phone'), '') else s.phone end,
    client_id  = case when p ? 'client_id' then (select c.id from office.clients c where c.id = nullif(p->>'client_id', '')::uuid and c.org_id = m.org_id) else s.client_id end,
    updated_at = now()
  where s.id = p_id and s.org_id = m.org_id;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true, 'note', 'נשמר');
end $$;

revoke all on function public.office_hosted_sites() from public, anon;
revoke all on function public.office_hosted_site_update(uuid, jsonb) from public, anon;
grant execute on function public.office_hosted_sites() to authenticated;
grant execute on function public.office_hosted_site_update(uuid, jsonb) to authenticated;
