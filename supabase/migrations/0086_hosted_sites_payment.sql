-- Hosting payment per site: a year of hosting from the day the site was added to uPress.
-- Sites under a year old: the first year is covered, the next payment is added_at + 1 year.
-- Older client sites: Tal says whether the current year was paid; until then they are 'ask'.
alter table office.hosted_sites add column if not exists payment_status text check (payment_status in ('paid', 'unpaid', 'ask', 'none'));
alter table office.hosted_sites add column if not exists renewal_date date;

-- The anniversary of the added date that falls on or after the given day.
create or replace function office.hosting_next_anniversary(p_added date, p_from date)
returns date language sql immutable as $$
  select min((p_added + n * interval '1 year')::date) from generate_series(1, 60) n where (p_added + n * interval '1 year')::date >= p_from
$$;

create or replace function public.office_hosted_site_update(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path to 'office', 'public' as $$
declare m office.memberships; s office.hosted_sites; v_next date; begin
  m := office.ctx(); if m.role not in ('owner', 'admin', 'account_manager') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from office.hosted_sites where id = p_id and org_id = m.org_id for update;
  if not found then raise exception 'not_found'; end if;
  update office.hosted_sites x set
    decision   = case when p ? 'decision' then nullif(p->>'decision', '') else x.decision end,
    notes      = case when p ? 'notes' then nullif(trim(p->>'notes'), '') else x.notes end,
    owner_name = case when p ? 'owner_name' then nullif(trim(p->>'owner_name'), '') else x.owner_name end,
    phone      = case when p ? 'phone' then nullif(trim(p->>'phone'), '') else x.phone end,
    client_id  = case when p ? 'client_id' then (select c.id from office.clients c where c.id = nullif(p->>'client_id', '')::uuid and c.org_id = m.org_id) else x.client_id end,
    updated_at = now()
  where x.id = p_id;
  if p ? 'payment' and s.added_at is not null then
    v_next := office.hosting_next_anniversary(s.added_at, current_date);
    update office.hosted_sites x set
      payment_status = nullif(p->>'payment', ''),
      -- paid: covered until the next anniversary; unpaid: the payment was due on the last anniversary
      renewal_date = case p->>'payment' when 'paid' then v_next when 'unpaid' then (v_next - interval '1 year')::date else x.renewal_date end,
      updated_at = now()
    where x.id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'note', 'נשמר');
end $$;

-- Initial values: first-year sites get added_at + 1 year; older client sites wait for Tal's answer; staging and ours have no payment.
update office.hosted_sites set
  payment_status = case when kind <> 'client' then 'none' when added_at > current_date - interval '1 year' then 'paid' else 'ask' end,
  renewal_date = case when kind = 'client' and added_at > current_date - interval '1 year' then (added_at + interval '1 year')::date end
where payment_status is null;
