-- Run only in a new dedicated EDGE database after applying the schema.
-- Transactional synthetic fixture: no test records are persisted or published.
begin;
do $$
declare
  t timestamptz := clock_timestamp();
  p jsonb;
  r jsonb;
  test_id text := 'wb-edge-integration-test-'||gen_random_uuid()::text;
begin
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and c.relname in
      ('edge_categories','edge_sources','edge_ingestion_runs','edge_opportunities','edge_observations','edge_preferences','edge_radars','edge_saved') and c.relrowsecurity) <> 8 then
    raise exception 'RLS/table check failed';
  end if;
  if has_function_privilege('anon','public.edge_ingest_feed(jsonb)','EXECUTE') or
     has_function_privilege('authenticated','public.edge_ingest_feed(jsonb)','EXECUTE') or
     not has_function_privilege('service_role','public.edge_ingest_feed(jsonb)','EXECUTE') or
     has_table_privilege('anon','public.edge_preferences','SELECT') or
     has_table_privilege('authenticated','public.edge_opportunities','INSERT') then
    raise exception 'Grant isolation failed';
  end if;
  p:=jsonb_build_object('fetchedAt',t,'items',jsonb_build_array(jsonb_build_object(
   'id',test_id,'category','Markets','signal','ECONOMIC DATA','title','ROLLBACK TEST ONLY',
   'value','1','source','Banco Mundial','description','Test fixture; never publish')),
   'statuses',jsonb_build_array(jsonb_build_object('name','Banco Mundial','ok',true,'status','1 resultado')));
  r:=public.edge_ingest_feed(p);
  if (r->>'items')::int<>1 then raise exception 'First ingestion failed'; end if;
  r:=public.edge_ingest_feed(p);
  if r->>'duplicate'<>'true' then raise exception 'Duplicate ingestion failed'; end if;
  p:=jsonb_set(p,'{fetchedAt}',to_jsonb(t+interval '1 millisecond'));
  perform public.edge_ingest_feed(p);
  if (select count(*) from public.edge_observations where opportunity_id=test_id)<>1 then
    raise exception 'Unchanged value created an observation'; end if;
  p:=jsonb_set(jsonb_set(p,'{fetchedAt}',to_jsonb(t+interval '2 milliseconds')),'{items,0,value}','"2"'::jsonb);
  perform public.edge_ingest_feed(p);
  if (select count(*) from public.edge_observations where opportunity_id=test_id)<>2 then
    raise exception 'Changed value not recorded'; end if;
  if (select first_seen_at from public.edge_opportunities where id=test_id)<>t then
    raise exception 'First observation lost'; end if;
  r:=public.edge_read_feed();
  if r->>'storage'<>'supabase' or r#>>'{items,0,value}'<>'2' then raise exception 'Feed read failed'; end if;
  perform public.edge_ingest_feed(jsonb_build_object('fetchedAt',t+interval '3 milliseconds','items','[]'::jsonb,'statuses','[]'::jsonb));
  r:=public.edge_read_feed();
  if r->>'stale'<>'true' or r#>>'{items,0,value}'<>'2' then raise exception 'Failed snapshot retention'; end if;
end $$;
select 'EDGE transactional checks passed; rollback follows' as result;
rollback;
