-- EDGE Account v0.6: strict preferences and private, unique radars.
alter table public.edge_preferences add constraint edge_preferences_valid_categories
 check (cardinality(categories)<=14 and array_position(categories,null) is null and
 categories <@ array['Business','Trends','Real Estate','Automotive','Auctions','Luxury','Travel','Shopping','Markets','Money','Access','Career','Startups','Global']::text[]);
alter table public.edge_preferences add constraint edge_preferences_locale_check check (locale in ('es-MX','en-US'));
create unique index edge_radars_unique_definition on public.edge_radars(user_id,coalesce(category,''),lower(btrim(query)));
-- Only a record in the published MVP feed can be added as a favorite.
-- Owners can continue reading/deleting older favorites that disappear from the feed.
alter policy edge_own_rows on public.edge_saved
 using ((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false')
 with check ((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')='false'
 and exists(select 1 from public.edge_mvp_snapshot s cross join lateral jsonb_array_elements(s.payload->'items') x where x->>'id'=opportunity_id));
