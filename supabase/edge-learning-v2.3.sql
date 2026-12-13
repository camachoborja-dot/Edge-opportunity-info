create schema edge_learning_private;
revoke all on schema edge_learning_private from public,anon,authenticated;
-- EDGE Learning v2.3: public content labels only; individual feedback stays private.
-- No inference of medical conditions, protected traits, financial capacity or precise location.
alter table public.edge_swipes add column interest_features jsonb not null default '{}'::jsonb
 check (jsonb_typeof(interest_features)='object' and octet_length(interest_features::text)<=2048);

create function edge_learning_private.edge_clean_interest_features(v jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare t jsonb; d text; k text; g text;
begin
 if jsonb_typeof(v) is distinct from 'object' then return '{}'::jsonb; end if;
 d:=v->>'desk'; k:=v->>'type'; g:=v->>'scope';
 if d is null or not(d=any(array['travel','food','culture','sports','nature','wellbeing','pets','family','community','learning','technology','career','business','money','shopping','home','style','assets','mobility','collecting','hobbies','world']::text[])) then return '{}'::jsonb;end if;
 if k is null or not(k=any(array['recommendation','new_opening','new_rental','experience','launch','offer','resource','opportunity']::text[])) then k:=null;end if;
 if g is null or not(g=any(array['local','national','global','digital']::text[])) then g:=null;end if;
 if jsonb_typeof(v->'topics')='array' then
  select coalesce(jsonb_agg(topic order by topic),'[]'::jsonb) into t from (
   select distinct x #>> '{}' as topic from jsonb_array_elements(v->'topics') x
   where jsonb_typeof(x)='string' and (x #>> '{}')=any(array['restaurants','japanese-food','cafes','gastronomy','fine-dining','rentals','furnished','architecture','interior-design','housing','air-travel','beaches','city-breaks','international-travel','boutique-hotels','nature-travel','live-music','jazz','cinema','museums','exhibitions','astronomy','workshops','language-learning','ai','automation','software','data','photography','books','running','cycling','football','tennis','outdoors','pets','volunteering','community-events','design','fashion','watches','vehicles','real-estate','auctions','price-comparison','consumer-tools','personal-finance','training','professional-events','business-services','public-contracts','environment','water','retail','gadgets','creative-projects','live-events','courses-online']::text[])
   order by topic limit 6
  ) q;
 else t:='[]'::jsonb;end if;
 return jsonb_strip_nulls(jsonb_build_object('desk',d,'type',k,'scope',g,'topics',t));
end $$;
revoke all on function edge_learning_private.edge_clean_interest_features(jsonb) from public,anon;
grant execute on function edge_learning_private.edge_clean_interest_features(jsonb) to authenticated,service_role;
-- Trigger runs with the calling role and therefore sees only approved and current editorial briefs under RLS.
-- Client-submitted feature fields never determine the recorded labels.
create function edge_learning_private.edge_capture_swipe_features()
returns trigger language plpgsql security invoker set search_path='' as $$
declare v jsonb;
begin
 select brief->'interestFeatures' into v from public.edge_editorial_briefs where opportunity_id=new.opportunity_id;
 if v is null and tg_op='UPDATE' and old.opportunity_id=new.opportunity_id and old.user_id=new.user_id then
  v:=old.interest_features;
 end if;
 new.interest_features:=edge_learning_private.edge_clean_interest_features(v);
 return new;
end $$;
revoke all on function edge_learning_private.edge_capture_swipe_features() from public,anon;
grant execute on function edge_learning_private.edge_capture_swipe_features() to authenticated,service_role;
-- Allow authenticated role to invoke the sanitizer used in the trigger, not to access private data.
grant usage on schema edge_learning_private to authenticated,service_role;
create trigger edge_swipe_feature_capture before insert or update on public.edge_swipes
for each row execute function edge_learning_private.edge_capture_swipe_features();
-- Add editorial tags to already approved briefs. Do not extend review or source validity.
update public.edge_editorial_briefs b set brief=jsonb_set(b.brief,'{interestFeatures}',edge_learning_private.edge_clean_interest_features(v.features),true)
from (values ('indep-smm06-smi02-2026-12','{"desk":"mobility","type":"opportunity","topics":["vehicles","real-estate","auctions"],"scope":"national"}'::jsonb),
('wbproc-OP00484722','{"desk":"business","type":"opportunity","topics":["public-contracts","software","data","water"],"scope":"global"}'::jsonb),
('wbproc-OP00486344','{"desk":"business","type":"opportunity","topics":["public-contracts","software","environment"],"scope":"global"}'::jsonb),
('wbproc-OP00486595','{"desk":"business","type":"opportunity","topics":["public-contracts","software","business-services","water"],"scope":"global"}'::jsonb),
('life-unam-agentes-ia-2027-01','{"desk":"learning","type":"experience","topics":["ai","automation","training","courses-online"],"scope":"digital"}'::jsonb),
('life-volaris-puebla-conexiones-dic-2026','{"desk":"travel","type":"launch","topics":["air-travel","beaches","international-travel"],"scope":"national"}'::jsonb),
('life-lospinos-posadas-bosque-2026','{"desk":"culture","type":"experience","topics":["live-music","cinema","astronomy","outdoors"],"scope":"local"}'::jsonb),
('life-profeco-compara-precios-dic-2026','{"desk":"shopping","type":"resource","topics":["price-comparison","consumer-tools"],"scope":"digital"}'::jsonb),
('life-cdmx-luces-invierno-2026','{"desk":"culture","type":"experience","topics":["live-music","jazz","live-events"],"scope":"local"}'::jsonb)) v(id,features)
where b.opportunity_id=v.id and b.status='approved';
