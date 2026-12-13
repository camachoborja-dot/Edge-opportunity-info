-- EDGE Membership 0.7: catalog, private entitlements, opt-in interest, protected archive.
-- No payment integration, automatic trial, subscription charge or live membership is created.
create table public.edge_plans(
 id text primary key check(id in ('free','member')),
 label text not null,
 amount_minor integer not null check(amount_minor>=0),
 currency text not null check(currency='MXN'),
 interval_unit text not null check(interval_unit='month'),
 billing_enabled boolean not null default false check(not billing_enabled)
);
insert into public.edge_plans(id,label,amount_minor,currency,interval_unit) values
 ('free','EDGE Free',0,'MXN','month'),('member','EDGE Member',19900,'MXN','month');
alter table public.edge_plans enable row level security;
revoke all on public.edge_plans from public,anon,authenticated;
grant select on public.edge_plans to anon,authenticated,service_role;
create policy edge_plan_read on public.edge_plans for select to anon,authenticated using(true);

create table public.edge_memberships(
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan_id text not null references public.edge_plans(id) check(plan_id='member'),
 status text not null check(status in ('trialing','active','past_due','paused','canceled','expired')),
 period_start timestamptz not null,
 period_end timestamptz not null check(period_end>period_start),
 cancel_at_period_end boolean not null default false,
 updated_at timestamptz not null default now()
);
alter table public.edge_memberships enable row level security;
revoke all on public.edge_memberships from public,anon,authenticated;
grant select on public.edge_memberships to authenticated;
grant select,insert,update,delete on public.edge_memberships to service_role;
create policy edge_member_own on public.edge_memberships for select to authenticated
 using(user_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');
create table public.edge_membership_interest(
 user_id uuid primary key references auth.users(id) on delete cascade,
 requested_at timestamptz not null default now()
);
alter table public.edge_membership_interest enable row level security;
revoke all on public.edge_membership_interest from public,anon,authenticated;
grant select,delete on public.edge_membership_interest to authenticated;
grant insert(user_id) on public.edge_membership_interest to authenticated;
grant select,insert,update,delete on public.edge_membership_interest to service_role;
create policy edge_interest_own on public.edge_membership_interest for all to authenticated
 using(user_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false')
 with check(user_id=(select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false')='false');

create function public.edge_has_member_access()
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select auth.jwt())->>'is_anonymous','false')='false'
 and exists(select 1 from public.edge_memberships m where m.user_id=(select auth.uid())
 and m.plan_id='member' and m.status in ('active','trialing')
 and m.period_start<=now() and now()<m.period_end)
$$;
revoke all on function public.edge_has_member_access() from public,anon,authenticated;
grant execute on function public.edge_has_member_access() to authenticated,service_role;

create function public.edge_membership_status()
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'plan',case when public.edge_has_member_access() then 'member' else 'free' end,
 'premium',public.edge_has_member_access(),
 'status',coalesce((select m.status from public.edge_memberships m where m.user_id=(select auth.uid())),'none'),
 'periodEnd',(select m.period_end from public.edge_memberships m where m.user_id=(select auth.uid())),
 'cancelAtPeriodEnd',coalesce((select m.cancel_at_period_end from public.edge_memberships m where m.user_id=(select auth.uid())),false),
 'interested',exists(select 1 from public.edge_membership_interest i where i.user_id=(select auth.uid())),
 'billingEnabled',false)
$$;
revoke all on function public.edge_membership_status() from public,anon,authenticated;
grant execute on function public.edge_membership_status() to authenticated,service_role;

-- Separate private, bounded archive projection; public feed is unchanged.
create table public.edge_member_archive(
 id smallint primary key check(id=1),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 published_at timestamptz not null default now()
);
alter table public.edge_member_archive enable row level security;
revoke all on public.edge_member_archive from public,anon,authenticated;
grant select(payload) on public.edge_member_archive to authenticated;
grant select,insert,update,delete on public.edge_member_archive to service_role;
create policy edge_archive_entitlement on public.edge_member_archive for select to authenticated
 using(id=1 and (select public.edge_has_member_access()));

create function edge_internal.edge_publish_member_archive()
returns integer language plpgsql security invoker set search_path='' as $$
declare a jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',o.id,'category',o.category,'title',o.title,'signal',o.signal,'source',o.source_label,
 'value',o.value_text,'date',o.source_date,'url',o.source_url,
 'firstSeen',o.first_seen_at,'lastSeen',o.last_seen_at,
 'observationCount',coalesce(h.total,0),'observations',coalesce(h.history,'[]'::jsonb)
 ) order by o.last_seen_at desc,o.id),'[]'::jsonb) into a
 from (select * from public.edge_opportunities where source_id in ('worldbank','hackernews','gdelt','lever')
 and last_seen_at>=now()-interval '30 days' order by last_seen_at desc,id limit 200) o
 left join lateral(select (select count(*) from public.edge_observations where opportunity_id=o.id) total,
 (select jsonb_agg(jsonb_build_object('at',s.observed_at,'value',s.value_text) order by s.observed_at desc)
 from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 100) s) history) h on true;
 insert into public.edge_member_archive(id,payload,published_at)
 values(1,jsonb_build_object('version','1.0','publishedAt',now(),'windowDays',30,'maxRecords',200,'maxObservationsPerRecord',100,'items',a),now())
 on conflict(id) do update set payload=excluded.payload,published_at=excluded.published_at;
 return jsonb_array_length(a);
end $$;
revoke all on function edge_internal.edge_publish_member_archive() from public,anon,authenticated;
grant execute on function edge_internal.edge_publish_member_archive() to service_role;
create function edge_internal.edge_refresh_member_archive_trigger()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 perform edge_internal.edge_publish_member_archive();
 return new;
end $$;
revoke all on function edge_internal.edge_refresh_member_archive_trigger() from public,anon,authenticated;
grant execute on function edge_internal.edge_refresh_member_archive_trigger() to service_role;
create trigger edge_refresh_member_archive after insert or update of payload on public.edge_mvp_snapshot
 for each row execute function edge_internal.edge_refresh_member_archive_trigger();
select edge_internal.edge_publish_member_archive();
