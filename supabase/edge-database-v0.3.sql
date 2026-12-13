-- EDGE Database v0.3. Apply ONLY to a dedicated EDGE Supabase project.
-- One transaction. No synthetic offers, no secrets, no changes to existing projects.
begin;
create table public.edge_categories (
  id text primary key,
  label text not null
);
insert into public.edge_categories (id,label) values
 ('Business','Negocios'),('Trends','Tendencias'),('Real Estate','Inmuebles'),
 ('Automotive','Autos'),('Auctions','Subastas'),('Luxury','Lujo'),('Travel','Viajes'),
 ('Shopping','Compras'),('Markets','Mercados'),('Money','Dinero'),('Access','Acceso'),
 ('Career','Carrera'),('Startups','Startups'),('Global','Global');

create table public.edge_sources (
  id text primary key,
  label text not null,
  item_prefix text not null unique,
  enabled boolean not null default true,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_status text,
  last_count integer not null default 0 check (last_count >= 0)
);
insert into public.edge_sources(id,label,item_prefix) values
 ('worldbank','Banco Mundial','wb-'),
 ('hackernews','Hacker News','hn-'),
 ('gdelt','GDELT','gdelt-'),
 ('lever','Lever (4 empresas)','lever-'),
 ('banxico','Banxico','banxico-'),
 ('easybroker','EasyBroker','eb-'),
 ('ticketmaster','Ticketmaster','tm-'),
 ('inegi','INEGI','inegi-');

create table public.edge_ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  fetched_at timestamptz not null unique,
  created_at timestamptz not null default now(),
  statuses jsonb not null check (jsonb_typeof(statuses) = 'array'),
  items_count integer not null default 0 check (items_count >= 0)
);
create table public.edge_opportunities (
  id text primary key check (length(id) between 1 and 250),
  source_id text not null references public.edge_sources(id),
  category text not null references public.edge_categories(id),
  signal text not null check (length(signal) between 1 and 80),
  title text not null check (length(title) between 1 and 500),
  value_text text not null,
  description text not null,
  source_label text not null,
  source_date text,
  source_url text check (source_url is null or source_url ~ '^https?://'),
  image_url text check (image_url is null or image_url ~ '^https?://'),
  image_attribution text,
  risk text not null,
  -- Numeric prices only when a future connector supplies an explicit amount and currency.
  price_amount numeric(18,2) check (price_amount is null or price_amount >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  last_run_id uuid not null references public.edge_ingestion_runs(id),
  check (first_seen_at <= last_seen_at),
  check ((price_amount is null) = (currency is null))
);
create index edge_opportunities_run_idx on public.edge_opportunities(last_run_id,category);
create index edge_opportunities_source_idx on public.edge_opportunities(source_id,last_seen_at desc);
create table public.edge_observations (
  id uuid primary key default gen_random_uuid(),
  opportunity_id text not null references public.edge_opportunities(id) on delete cascade,
  run_id uuid not null references public.edge_ingestion_runs(id),
  observed_at timestamptz not null,
  value_text text not null,
  price_amount numeric(18,2),
  currency text,
  unique(opportunity_id,run_id)
);
create index edge_observations_history_idx on public.edge_observations(opportunity_id,observed_at desc);

create table public.edge_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  categories text[] not null default '{}'::text[],
  locale text not null default 'es-MX',
  timezone text not null default 'America/Mexico_City',
  created_at timestamptz not null default now()
);
create table public.edge_radars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text references public.edge_categories(id),
  query text not null default '' check (length(query)<=100),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  check (category is not null or length(btrim(query))>0)
);
create index edge_radars_user_idx on public.edge_radars(user_id);
create table public.edge_saved (
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id text not null references public.edge_opportunities(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id,opportunity_id)
);
create index edge_saved_opportunity_idx on public.edge_saved(opportunity_id);

-- Explicit grants; public and signed-in clients cannot write/read shared raw data.
-- The MVP serves a sanitized feed via its server; no service key reaches the browser.
do $$
declare t text;
begin
  foreach t in array array['edge_categories','edge_sources','edge_ingestion_runs','edge_opportunities','edge_observations','edge_preferences','edge_radars','edge_saved']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on table public.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update, delete on table public.%I to service_role',t);
  end loop;
  foreach t in array array['edge_preferences','edge_radars','edge_saved']
  loop
    execute format('grant select, insert, update, delete on table public.%I to authenticated',t);
    execute format('create policy edge_own_rows on public.%I for all to authenticated using ((select auth.uid()) = user_id and coalesce((select auth.jwt())->>''is_anonymous'',''false'') = ''false'') with check ((select auth.uid()) = user_id and coalesce((select auth.jwt())->>''is_anonymous'',''false'') = ''false'')',t);
  end loop;
end $$;

-- A single transaction per ingestion. Preserve first detection, deduplicate snapshots,
-- track value changes (not fictional market prices). Missing samples do not mean expired.
create function public.edge_ingest_feed(p_feed jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  t timestamptz;
  rid uuid;
  n integer := 0;
  v jsonb;
  s jsonb;
  src text;
  old_value text;
  old_found boolean;
  new_value text;
begin
  if jsonb_typeof(p_feed->'items') is distinct from 'array' or
     jsonb_typeof(p_feed->'statuses') is distinct from 'array' then
    raise exception 'Invalid EDGE feed';
  end if;
  if jsonb_array_length(p_feed->'items') > 500 or jsonb_array_length(p_feed->'statuses') > 40 then
    raise exception 'EDGE feed too large';
  end if;
  t := (p_feed->>'fetchedAt')::timestamptz;
  if t is null or t > now()+interval '5 minutes' then raise exception 'Invalid fetch timestamp'; end if;
  perform pg_catalog.pg_advisory_xact_lock(749321,1);
  select id,items_count into rid,n from public.edge_ingestion_runs where fetched_at=t;
  if found then return jsonb_build_object('runId',rid,'items',n,'duplicate',true); end if;
  if exists (select 1 from public.edge_ingestion_runs where fetched_at>t) then
    raise exception 'Older snapshots must not overwrite newer data';
  end if;
  n:=0;
  insert into public.edge_ingestion_runs(fetched_at,statuses) values(t,p_feed->'statuses') returning id into rid;
  for v in select distinct on (x->>'id') x from jsonb_array_elements(p_feed->'items') as q(x)
    where jsonb_typeof(x)='object' and coalesce(x->>'demo','false')='false'
    order by x->>'id'
  loop
    select id into src from public.edge_sources where left(v->>'id',length(item_prefix))=item_prefix and enabled;
    if not found or coalesce(length(v->>'id'),0) not between 1 and 250
       or coalesce(length(v->>'title'),0) not between 1 and 500
       or coalesce(length(v->>'signal'),0) not between 1 and 80
       or not exists(select 1 from public.edge_categories where id=v->>'category') then continue; end if;
    new_value:=left(coalesce(v->>'value',''),1000);
    select value_text into old_value from public.edge_opportunities where id=v->>'id';
    old_found:=found;
    insert into public.edge_opportunities(id,source_id,category,signal,title,value_text,description,source_label,source_date,source_url,image_url,image_attribution,risk,first_seen_at,last_seen_at,last_run_id)
    values(v->>'id',src,v->>'category',v->>'signal',v->>'title',new_value,
      left(coalesce(v->>'description',''),4000),left(coalesce(v->>'source',src),300),
      left(v->>'date',100),case when v->>'url' ~ '^https?://' then left(v->>'url',3000) end,
      case when v->>'image' ~ '^https?://' then left(v->>'image',3000) end,
      left(v->>'imageAttribution',300),left(coalesce(v->>'risk',''),2000),t,t,rid)
    on conflict(id) do update set category=excluded.category,signal=excluded.signal,title=excluded.title,
      value_text=excluded.value_text,description=excluded.description,source_label=excluded.source_label,
      source_date=excluded.source_date,source_url=excluded.source_url,image_url=excluded.image_url,
      image_attribution=excluded.image_attribution,risk=excluded.risk,last_seen_at=excluded.last_seen_at,last_run_id=excluded.last_run_id;
    if not old_found or old_value is distinct from new_value then
      insert into public.edge_observations(opportunity_id,run_id,observed_at,value_text) values(v->>'id',rid,t,new_value);
    end if;
    n:=n+1;
  end loop;
  update public.edge_ingestion_runs set items_count=n where id=rid;
  for s in select x from jsonb_array_elements(p_feed->'statuses') as q(x) loop
    update public.edge_sources e set last_attempt_at=t,
      last_success_at=case when s->>'ok'='true' then t else e.last_success_at end,
      last_status=left(coalesce(s->>'status','sin estado'),200),
      last_count=(select count(*) from public.edge_opportunities o where o.last_run_id=rid and o.source_id=e.id)
    where e.label=s->>'name';
  end loop;
  return jsonb_build_object('runId',rid,'items',n,'duplicate',false);
end $$;

-- Return the last successful nonempty sample, never pretend a failed run was fresh.
-- Source date can be a year or a period, distinct from the observation timestamp.
create function public.edge_read_feed()
returns jsonb language sql stable security invoker set search_path = '' as $$
with latest as (select * from public.edge_ingestion_runs order by fetched_at desc limit 1),
good as (select * from public.edge_ingestion_runs where items_count>0 order by fetched_at desc limit 1),
items as (
 select jsonb_build_object(
  'id',o.id,'category',o.category,'signal',o.signal,'title',o.title,'value',o.value_text,
  'description',o.description,'source',o.source_label,'date',o.source_date,'url',o.source_url,
  'image',o.image_url,'imageAttribution',o.image_attribution,'risk',o.risk,
  'serverFirstSeen',o.first_seen_at,'serverLastSeen',o.last_seen_at,
  'serverObservations',coalesce(h.history,'[]'::jsonb)) item
 from public.edge_opportunities o join good g on o.last_run_id=g.id
 left join lateral (select jsonb_agg(jsonb_build_object('at',a.observed_at,'value',a.value_text) order by a.observed_at) history
    from (select observed_at,value_text from public.edge_observations where opportunity_id=o.id order by observed_at desc limit 20) a) h on true
 order by o.category,o.id limit 500
)
select jsonb_build_object(
 'storage','supabase','fetchedAt',(select fetched_at from good),
 'lastAttemptAt',(select fetched_at from latest),
 'stale',coalesce((select fetched_at from latest)>(select fetched_at from good),false) or coalesce((select fetched_at from good)<now()-interval '24 hours',true),
 'items',coalesce((select jsonb_agg(item) from items),'[]'::jsonb),
 'statuses',coalesce((select statuses from latest),'[]'::jsonb));
$$;
revoke all on function public.edge_ingest_feed(jsonb) from public, anon, authenticated;
revoke all on function public.edge_read_feed() from public, anon, authenticated;
grant execute on function public.edge_ingest_feed(jsonb) to service_role;
grant execute on function public.edge_read_feed() to service_role;
commit;
