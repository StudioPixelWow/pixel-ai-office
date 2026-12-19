-- Tenders radar ("מכרזים"): open public tenders, RFQs and supplier pools relevant to Pixel Digital.
-- Filled every morning by the scheduled tender scan (pixel-tenders-il) through office.tender_upsert;
-- people only mark interest and notes here. A row is shown only after the scan verified it at the official source.
create table if not exists office.tenders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references office.organizations(id),
  tkey text not null,                       -- stable dedupe key: "<body>|<tender_no>" or "<body>|<title>"
  body text not null,                       -- the publishing body
  tender_no text,
  title text not null,
  kind text not null default 'tender' check (kind in ('tender', 'rfq', 'framework', 'pool', 'call')),
  service_group text,                       -- פרסום / דיגיטל / אתרים / וידאו / אוטומציה
  region text,
  cost_label text not null default 'unknown' check (cost_label in ('free', 'paid', 'unknown')),
  cost_amount numeric,                      -- document / participation fee in ILS
  cost_note text,
  guarantee text,                           -- bid guarantee, free text
  deadline timestamptz,                     -- submission deadline (Asia/Jerusalem)
  deadline_note text,                       -- e.g. "השעה לא פורסמה", "הוארך מ-17.12"
  mandatory_steps text,                     -- registration / meeting / document purchase and their dates
  next_mandatory_at timestamptz,            -- nearest future mandatory step, for sorting and alerts
  questions_until text,
  submission_method text,
  budget text,
  threshold text,                           -- threshold conditions summary
  fit_score integer check (fit_score between 0 and 100),
  recommendation text,
  next_step text,
  url text,                                 -- official publication
  verify_url text,                          -- document that verifies the deadline
  discovered_via text,                      -- mail / sources / search / portal
  status text not null default 'active' check (status in ('active', 'closed', 'cancelled', 'check')),
  change_note text,                         -- what changed in the latest scan
  first_seen date not null default current_date,
  last_verified timestamptz,
  interest text check (interest in ('interested', 'preparing', 'submitted', 'pass')),  -- Tal's decision
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (org_id, tkey)
);
alter table office.tenders enable row level security;
create index if not exists tenders_org_status_deadline on office.tenders (org_id, status, deadline);

-- Bodies the scan visits directly, in rotation (tier A daily, tier B weekly by day).
create table if not exists office.tender_sources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references office.organizations(id),
  body text not null,
  tier text not null default 'B' check (tier in ('A', 'B')),
  rotation_day text,                        -- א'..ש' for tier B
  tenders_url text,
  note text,
  last_checked timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, body)
);
alter table office.tender_sources enable row level security;

-- Read for the screen.
create or replace function public.office_tenders()
returns jsonb language plpgsql stable security definer set search_path to 'office', 'public' as $$
declare m office.memberships; begin
  m := office.ctx(); if m.role not in ('owner', 'admin', 'account_manager') then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(to_jsonb(t) - 'org_id' order by
              case t.status when 'active' then 0 when 'check' then 1 else 2 end,
              least(coalesce(t.next_mandatory_at, 'infinity'), coalesce(t.deadline, 'infinity')), t.fit_score desc nulls last), '[]')
            from office.tenders t where t.org_id = m.org_id and t.archived_at is null
              and (t.status in ('active', 'check') or t.updated_at > now() - interval '14 days')),
    'sources', (select jsonb_build_object('total', count(*), 'with_url', count(tenders_url), 'checked_today', count(*) filter (where last_checked > now() - interval '24 hours'))
            from office.tender_sources s where s.org_id = m.org_id),
    'last_scan', (select max(last_verified) from office.tenders t where t.org_id = m.org_id));
end $$;

-- People edit only their own decision and notes.
create or replace function public.office_tender_update(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path to 'office', 'public' as $$
declare m office.memberships; begin
  m := office.ctx(); if m.role not in ('owner', 'admin', 'account_manager') then raise exception 'forbidden' using errcode = '42501'; end if;
  update office.tenders t set
    interest   = case when p ? 'interest' then nullif(p->>'interest', '') else t.interest end,
    notes      = case when p ? 'notes' then nullif(trim(p->>'notes'), '') else t.notes end,
    updated_at = now()
  where t.id = p_id and t.org_id = m.org_id;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true, 'note', 'נשמר');
end $$;

-- Used by the scheduled scan only (service role through SQL). Upserts one verified tender by tkey;
-- never touches interest/notes, and records a change note when deadline or cost changed.
create or replace function office.tender_upsert(p jsonb)
returns text language plpgsql security definer set search_path to 'office', 'public' as $$
declare v_org uuid := coalesce((p->>'org_id')::uuid, (select id from office.organizations order by created_at limit 1));
        v_old office.tenders; v_note text; begin
  select * into v_old from office.tenders where org_id = v_org and tkey = p->>'tkey';
  if found then
    v_note := nullif(concat_ws(' · ',
      case when (p->>'deadline')::timestamptz is distinct from v_old.deadline then 'מועד הגשה עודכן' end,
      case when coalesce(p->>'cost_label', 'unknown') is distinct from v_old.cost_label then 'עלות עודכנה' end,
      case when coalesce(p->>'status', 'active') is distinct from v_old.status then 'סטטוס: ' || coalesce(p->>'status', 'active') end), '');
  end if;
  insert into office.tenders as t (org_id, tkey, body, tender_no, title, kind, service_group, region, cost_label, cost_amount, cost_note, guarantee,
      deadline, deadline_note, mandatory_steps, next_mandatory_at, questions_until, submission_method, budget, threshold, fit_score,
      recommendation, next_step, url, verify_url, discovered_via, status, change_note, first_seen, last_verified)
  values (v_org, p->>'tkey', p->>'body', p->>'tender_no', p->>'title', coalesce(p->>'kind', 'tender'), p->>'service_group', p->>'region',
      coalesce(p->>'cost_label', 'unknown'), (p->>'cost_amount')::numeric, p->>'cost_note', p->>'guarantee',
      (p->>'deadline')::timestamptz, p->>'deadline_note', p->>'mandatory_steps', (p->>'next_mandatory_at')::timestamptz, p->>'questions_until',
      p->>'submission_method', p->>'budget', p->>'threshold', (p->>'fit_score')::int, p->>'recommendation', p->>'next_step', p->>'url', p->>'verify_url',
      p->>'discovered_via', coalesce(p->>'status', 'active'), coalesce(p->>'change_note', v_note), coalesce((p->>'first_seen')::date, current_date), now())
  on conflict (org_id, tkey) do update set
    body = excluded.body, tender_no = excluded.tender_no, title = excluded.title, kind = excluded.kind, service_group = excluded.service_group,
    region = excluded.region, cost_label = excluded.cost_label, cost_amount = excluded.cost_amount, cost_note = excluded.cost_note,
    guarantee = excluded.guarantee, deadline = excluded.deadline, deadline_note = excluded.deadline_note, mandatory_steps = excluded.mandatory_steps,
    next_mandatory_at = excluded.next_mandatory_at, questions_until = excluded.questions_until, submission_method = excluded.submission_method,
    budget = excluded.budget, threshold = excluded.threshold, fit_score = excluded.fit_score, recommendation = excluded.recommendation,
    next_step = excluded.next_step, url = excluded.url, verify_url = excluded.verify_url,
    discovered_via = coalesce(excluded.discovered_via, t.discovered_via), status = excluded.status,
    change_note = excluded.change_note, first_seen = t.first_seen, last_verified = now(), updated_at = now();
  return case when v_old.id is null then 'new' when v_note is not null then 'changed' else 'same' end;
end $$;

revoke all on function public.office_tenders() from public, anon;
revoke all on function public.office_tender_update(uuid, jsonb) from public, anon;
revoke all on function office.tender_upsert(jsonb) from public, anon, authenticated;
grant execute on function public.office_tenders() to authenticated;
grant execute on function public.office_tender_update(uuid, jsonb) to authenticated;
