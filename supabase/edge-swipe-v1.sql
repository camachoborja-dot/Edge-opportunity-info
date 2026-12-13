-- EDGE Swipe: private explicit preference signals. No payment or purchase intent.
create table public.edge_swipes(
 user_id uuid not null references auth.users(id) on delete cascade,
 opportunity_id text not null references public.edge_opportunities(id) on delete cascade,
 category text not null references public.edge_categories(id),
 decision text not null check(decision in ('like','pass')),
 decided_at timestamptz not null default now(),
 primary key(user_id,opportunity_id)
);
alter table public.edge_swipes enable row level security;
revoke all on table public.edge_swipes from public,anon,authenticated;
grant select,insert,update,delete on table public.edge_swipes to authenticated,service_role;
create index edge_swipes_owner_recent_idx on public.edge_swipes(user_id,decided_at desc);
create index edge_swipes_opportunity_idx on public.edge_swipes(opportunity_id);
create policy edge_swipes_read on public.edge_swipes for select to authenticated using(
 (select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
);
create policy edge_swipes_insert on public.edge_swipes for insert to authenticated with check(
 (select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
 and exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x
 where x->>'id'=opportunity_id and x->>'category'=edge_swipes.category
 and (coalesce(x->>'signal','') not in ('PROCUREMENT NOTICE','AUCTION NOTICE') or (
  x->>'deadlineDate'>to_char(now() at time zone 'UTC','YYYY-MM-DD')
  and (x->>'serverLastSeen')::timestamptz >= now()-interval '48 hours')))
);
create policy edge_swipes_update on public.edge_swipes for update to authenticated using(
 (select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
) with check(
 (select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
 and exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x
 where x->>'id'=opportunity_id and x->>'category'=edge_swipes.category
 and (coalesce(x->>'signal','') not in ('PROCUREMENT NOTICE','AUCTION NOTICE') or (
  x->>'deadlineDate'>to_char(now() at time zone 'UTC','YYYY-MM-DD')
  and (x->>'serverLastSeen')::timestamptz >= now()-interval '48 hours')))
);
create policy edge_swipes_delete on public.edge_swipes for delete to authenticated using(
 (select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
);
