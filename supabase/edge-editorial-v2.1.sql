-- EDGE Editorial 2.1. Explicit reviewed briefs, separate from raw feed.
-- The public can read only approved, current, matching, unexpired reviews.
create table public.edge_editorial_briefs(
 opportunity_id text primary key references public.edge_opportunities(id) on delete cascade,
 status text not null default 'draft' check(status in ('draft','approved','withdrawn')),
 reviewed_at timestamptz not null default now(),
 expires_at timestamptz not null check(expires_at>reviewed_at and expires_at<=reviewed_at+interval '7 days'),
 expected jsonb not null check(jsonb_typeof(expected)='object'),
 brief jsonb not null check(jsonb_typeof(brief)='object' and octet_length(brief::text)<=16000),
 check(status<>'approved' or (
  brief ?& array['version','headline','summary','whyOpportunity','audience','advantages','risks','unknowns','steps','cta','economicEvidence','basis']
  and brief->>'version'='1.0'
  and brief->>'economicEvidence'='not_verified'
  and jsonb_typeof(brief->'advantages')='array' and jsonb_typeof(brief->'risks')='array'
  and jsonb_typeof(brief->'unknowns')='array' and jsonb_typeof(brief->'steps')='array'
 ))
);
alter table public.edge_editorial_briefs enable row level security;
revoke all on public.edge_editorial_briefs from public,anon,authenticated;
grant select on public.edge_editorial_briefs to anon,authenticated;
grant select,insert,update,delete on public.edge_editorial_briefs to service_role;
create policy edge_editorial_public_read on public.edge_editorial_briefs for select to anon,authenticated
 using(status='approved' and reviewed_at<=now() and expires_at>now()
 and exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x
  where x->>'id'=opportunity_id
  and jsonb_build_object('title',x->'title','value',x->'value','description',x->'description','url',x->'url','deadlineDate',x->'deadlineDate','signal',x->'signal','source',x->'source','risk',x->'risk')=expected
  and (x->>'serverLastSeen')::timestamptz>=now()-interval '48 hours'
  and (coalesce(x->>'signal','') not in ('PROCUREMENT NOTICE','AUCTION NOTICE') or x->>'deadlineDate'>to_char(now() at time zone 'UTC','YYYY-MM-DD'))
 ));
