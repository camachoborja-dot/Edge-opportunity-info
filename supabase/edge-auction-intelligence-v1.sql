-- EDGE Auction Intelligence v1.0: historical government auction data, not live listings.
-- Official CKAN package resultado_eventos_comerciales_indep, CC BY 4.0.
-- September 2026 resource only. No buyer information, raw VIN/descriptions, credentials or payment.
create table edge_internal.indep_sales_reference(
 resource_id uuid not null,
 source_row_id bigint not null,
 imported_at timestamptz not null,
 decision_date date,
 event_name text,
 event_type text,
 asset_type text,
 asset_subtype text,
 asset_state text,
 result text,
 base_mxn numeric,
 sale_mxn numeric,
 primary key(resource_id,source_row_id)
);
alter table edge_internal.indep_sales_reference enable row level security;
revoke all on edge_internal.indep_sales_reference from public,anon,authenticated;
grant select,insert,update on edge_internal.indep_sales_reference to service_role;
create index indep_sales_reference_import_idx on edge_internal.indep_sales_reference(resource_id,imported_at);

create table public.edge_auction_reference_snapshot(
 id smallint primary key check(id=1),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 published_at timestamptz not null default now()
);
alter table public.edge_auction_reference_snapshot enable row level security;
revoke all on public.edge_auction_reference_snapshot from public,anon,authenticated;
grant select(payload) on public.edge_auction_reference_snapshot to anon,authenticated;
grant select,insert,update on public.edge_auction_reference_snapshot to service_role;
create policy edge_auction_reference_read on public.edge_auction_reference_snapshot for select to anon,authenticated using(id=1);

create function edge_internal.edge_import_indep_sales_reference()
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
 rid constant uuid:='66d88079-60bb-42cb-9612-40812a128eb6';
 base constant text:='https://www.datos.gob.mx/api/3/action/datastore_search?resource_id=66d88079-60bb-42cb-9612-40812a128eb6&limit=500&sort=_id%20asc&offset=';
 response edge_internal.http_response;
 body jsonb; page_rows jsonb; all_rows jsonb:='[]'::jsonb;
 offset_n integer:=0; total_n integer; page_total integer; page_count integer; unique_n integer;
 ts timestamptz:=clock_timestamp(); summary jsonb; stats jsonb; 
begin
 if not pg_try_advisory_xact_lock(749323,1) then raise exception 'Reference import already running';end if;
 loop
  select * into response from edge_internal.http_get(base||offset_n::text);
  if response.status<>200 or length(response.content)>3000000 or left(ltrim(response.content),1)<>'{' then raise exception 'Government API unavailable or oversized';end if;
  body:=response.content::jsonb;
  if body->'success' is distinct from 'true'::jsonb or jsonb_typeof(body#>'{result,records}') is distinct from 'array' or coalesce(body#>>'{result,total}','') !~ '^[0-9]{1,5}$' then raise exception 'Invalid CKAN response';end if;
  page_total:=(body#>>'{result,total}')::integer;
  if total_n is null then total_n:=page_total;end if;
  if total_n<>page_total or total_n<1 or total_n>10000 then raise exception 'Dataset changed during import or exceeds safe bound';end if;
  page_rows:=body#>'{result,records}';page_count:=jsonb_array_length(page_rows);
  if page_count<>least(500,total_n-offset_n) then raise exception 'Incomplete page: no publication';end if;
  all_rows:=all_rows||page_rows;offset_n:=offset_n+page_count;
  exit when offset_n=total_n;
 end loop;
 if exists(select 1 from jsonb_array_elements(all_rows) v where coalesce(v->>'_id','') !~ '^[0-9]{1,12}$' or coalesce(v->>'anio','')<>'2026' or nullif(btrim(v->>'tipo_bien'),'') is null or nullif(btrim(v->>'resultado'),'') is null) then raise exception 'Unexpected source schema or year';end if;
 select count(distinct (v->>'_id')::bigint) into unique_n from jsonb_array_elements(all_rows) v;
 if unique_n<>total_n then raise exception 'Duplicate or incomplete source rows';end if;
 insert into edge_internal.indep_sales_reference(resource_id,source_row_id,imported_at,decision_date,event_name,event_type,asset_type,asset_subtype,asset_state,result,base_mxn,sale_mxn)
 select rid,(v->>'_id')::bigint,ts,
  case when coalesce(v->>'fecha_fallo','')~'^[0-9]{4}-[0-9]{2}-[0-9]{2}' then left(v->>'fecha_fallo',10)::date end,
  left(v->>'evento',300),left(v->>'tipo_evento',100),left(v->>'tipo_bien',100),left(coalesce(nullif(btrim(v->>'subtipo_bien'),''),'Sin subtipo'),100),left(v->>'estado',100),left(v->>'resultado',100),
  case when jsonb_typeof(v->'precio_salida_monto_mxn')='number' then (v->>'precio_salida_monto_mxn')::numeric end,
  case when jsonb_typeof(v->'precio_venta_monto_mxn')='number' then (v->>'precio_venta_monto_mxn')::numeric end
 from jsonb_array_elements(all_rows) v
 on conflict(resource_id,source_row_id) do update set
 imported_at=excluded.imported_at,decision_date=excluded.decision_date,event_name=excluded.event_name,
 event_type=excluded.event_type,asset_type=excluded.asset_type,asset_subtype=excluded.asset_subtype,
 asset_state=excluded.asset_state,result=excluded.result,base_mxn=excluded.base_mxn,sale_mxn=excluded.sale_mxn;

 with sample as (
  select *,lower(btrim(result))='vendido' as sold,
   lower(btrim(result))='vendido' and base_mxn>0 and sale_mxn>0 as pair
  from edge_internal.indep_sales_reference where resource_id=rid and imported_at=ts
 ), grouped as (
  select asset_type,asset_subtype,count(*) n,count(*) filter(where sold) sold_count,count(*) filter(where pair) paired,
   percentile_cont(0.5) within group(order by base_mxn) filter(where pair) med_base,
   percentile_cont(0.5) within group(order by sale_mxn) filter(where pair) med_sale,
   percentile_cont(0.5) within group(order by (sale_mxn/nullif(base_mxn,0)-1)*100) filter(where pair) med_change
  from sample group by asset_type,asset_subtype
 )
 select jsonb_build_object(
  'version','1.0','dataset','Resultado de ventas INDEP (a septiembre 2026)',
  'resourceId',rid,'cutoff','2026-09','importedAt',ts,'currency','MXN',
  'source','INDEP / Datos Abiertos del Gobierno de México',
  'sourceUrl','https://www.datos.gob.mx/dataset/resultado_eventos_comerciales_indep/resource/66d88079-60bb-42cb-9612-40812a128eb6',
  'apiUrl','https://www.datos.gob.mx/api/3/action/datastore_search?resource_id=66d88079-60bb-42cb-9612-40812a128eb6',
  'license','CC BY 4.0','rows',(select count(*) from sample),
  'sold',(select count(*) from sample where sold),
  'paired',(select count(*) from sample where pair),
  'firstDecision',(select min(decision_date) from sample),'lastDecision',(select max(decision_date) from sample),
  'groups',coalesce((select jsonb_agg(jsonb_build_object('type',asset_type,'subtype',asset_subtype,'rows',n,'sold',sold_count,'paired',paired,
    'medianBase',case when paired>=10 then round(med_base::numeric,2) end,
    'medianSale',case when paired>=10 then round(med_sale::numeric,2) end,
    'medianPremiumPct',case when paired>=10 then round(med_change::numeric,2) end) order by n desc,asset_subtype) from grouped),'[]'::jsonb),
  'method','Registros, no unidades ni lotes únicos. Se comparan únicamente filas Vendido con precio de salida y venta positivos. Se informa la mediana de (venta/salida - 1) por fila, no una rentabilidad. Mínimo 10 pares por grupo; categorías y eventos heterogéneos.',
  'disclaimer','Datos históricos agregados y adaptados por EDGE. No son ofertas vigentes, comparables de mercado homogéneos, precios finales de una nueva subasta ni garantías de ahorro.'
 ) into summary;
 if (summary->>'rows')::integer<>total_n then raise exception 'Reference row count mismatch';end if;
 insert into public.edge_auction_reference_snapshot(id,payload,published_at) values(1,summary,ts)
 on conflict(id) do update set payload=excluded.payload,published_at=excluded.published_at;
 return jsonb_build_object('rows',summary->'rows','sold',summary->'sold','paired',summary->'paired','groups',jsonb_array_length(summary->'groups'),'importedAt',ts);
end $$;
revoke all on function edge_internal.edge_import_indep_sales_reference() from public,anon,authenticated;
grant execute on function edge_internal.edge_import_indep_sales_reference() to service_role;
