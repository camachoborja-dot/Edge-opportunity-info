-- EDGE Live Network MX 3.1. Source discovery only: no automatic approvals.
create table edge_admin_private.mx_source_runs(
 id uuid primary key default gen_random_uuid(),
 source_id text not null check(source_id in ('sic_museos','sic_galerias','sic_librerias','sic_artesanias')),
 state_id text not null,
 observed_at timestamptz not null default now(),
 http_status integer,
 returned integer not null default 0,
 staged integer not null default 0,
 duplicates integer not null default 0,
 status text not null check(status in ('ok','empty','error','limit')),
 detail text not null default ''
);
alter table edge_admin_private.mx_source_runs enable row level security;
revoke all on edge_admin_private.mx_source_runs from public,anon,authenticated,service_role;
create index edge_mx_source_runs_recent on edge_admin_private.mx_source_runs(source_id,observed_at desc);
create function edge_admin_private.mx_sic_scout()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 cfg record; state_codes text[]:=array['9','14','19','21','22','31','2','11','23','15'];
 day_index int:=((now() at time zone 'America/Mexico_City')::date-date '2026-12-13');
 state_code text; page_offset integer; request_url text; h record; doc jsonb; x jsonb; source_key text;
 title text; region text; municipality text; link text; payload jsonb; out jsonb;
 returned int; staged int; duplicates int; status_text text; detail_text text;
 totals jsonb:='[]'::jsonb;
begin
 if not pg_try_advisory_xact_lock(749323,31) then return jsonb_build_object('ok',false,'reason','already_running');end if;
 for cfg in select * from (values
 ('sic_museos','91a091a4-7f94-4a2c-88ba-4bcb5dc79b1d','museo','museos','culture','museums',0),
 ('sic_galerias','93218de0-43f4-44b3-90d7-d8a3fc00bd9b','galeria','galerías','culture','exhibitions',1),
 ('sic_librerias','8e91816b-3a65-4643-a867-3a242ac8d527','libreria','librerías','hobbies','books',2),
 ('sic_artesanias','eee35e26-d132-41d8-9b79-2917d1084540','casa_artesania','casas de artesanías','home','design',3)
 ) v(source_id,resource_id,prefix,source_label,desk,topic,idx) loop
  -- CDMX plus rotating Mexican states; no foreign physical venues.
  state_code:=case when cfg.idx=0 then '9' else state_codes[1+mod(greatest(0,day_index)+cfg.idx-1,cardinality(state_codes))] end;
  page_offset:=mod(greatest(0,day_index)/cardinality(state_codes),8)*6;
  returned:=0;staged:=0;duplicates:=0;status_text:='ok';detail_text:='';h:=null;
  begin
   if exists(select 1 from edge_admin_private.mx_source_runs r where r.source_id=cfg.source_id and (r.observed_at at time zone 'America/Mexico_City')::date=(now() at time zone 'America/Mexico_City')::date and r.status in ('ok','empty','limit')) then
    totals:=totals||jsonb_build_array(jsonb_build_object('source',cfg.source_id,'status','already_checked_today'));continue;
   end if;
   request_url:='https://www.datos.gob.mx/api/3/action/datastore_search?resource_id='||cfg.resource_id||'&limit=6&offset='||page_offset::text||'&filters=%7B%22estado_id%22%3A%22'||state_code||'%22%7D&sort=_id%20asc';
   select * into h from edge_internal.http_get(request_url::varchar);
   if h.status<>200 or octet_length(h.content)>1500000 then raise exception 'Unexpected source status or size';end if;
   doc:=h.content::jsonb;
   if doc->'success' is distinct from 'true'::jsonb or jsonb_typeof(doc#>'{result,records}') is distinct from 'array' then raise exception 'Unexpected source schema';end if;
   returned:=jsonb_array_length(doc#>'{result,records}');
   if returned>6 then raise exception 'Unexpected page size';end if;
   for x in select value from jsonb_array_elements(doc#>'{result,records}') loop
    source_key:=x->>(cfg.prefix||'_id');
    title:=left(btrim(coalesce(x->>(cfg.prefix||'_nombre'),'')),300);
    region:=left(btrim(coalesce(x->>'nom_ent',x->>'nom_ent_corto','')),100);
    municipality:=left(btrim(coalesce(x->>'nom_mun','')),100);
    if x->>'estado_id' is distinct from state_code or source_key is null or source_key!~'^[0-9]{1,12}$' or length(title)<3 or length(region)<2 or length(municipality)<2 then continue;end if;
    -- Store only venue name, Mexican region/municipality and stable official directory identity.
    -- No personal contacts, emails, coordinates, social profiles or untrusted URLs are copied.
    link:='https://sic.cultura.gob.mx/ficha.php?table='||cfg.prefix||'&table_id='||source_key;
    payload:=jsonb_build_object(
     'item',jsonb_build_object('category',case when cfg.desk='home' then 'Shopping' when cfg.desk='hobbies' then 'Trends' else 'Access' end,'signal','RECOMMENDATION','title',title,'value','Directorio histórico · condiciones pendientes','description','El Sistema de Información Cultural registra este espacio en '||municipality||', '||region||'. Se requiere una revisión actual de la ficha y del establecimiento antes de recomendarlo.','source','Secretaría de Cultura · SIC','url',link,'date',null,'deadlineDate',null,'risk','Directorio de referencia, no prueba de apertura actual. Comprobar existencia, acceso, horarios, precios y actividad reciente.'),
     'brief',jsonb_build_object('version','1.0','economicEvidence','not_verified','headline','Por investigar: '||title,'summary','Referencia de '||cfg.source_label||' en '||municipality||', '||region||'. Pendiente de investigación editorial.','whyOpportunity','Puede servir como punto de partida para investigar una experiencia local; todavía no se ha establecido una razón específica para recomendarla.','audience','Personas interesadas en descubrir espacios mexicanos.','advantages',jsonb_build_array('El espacio figura en un directorio oficial de la Secretaría de Cultura.'),'risks',jsonb_build_array('La ficha histórica puede estar desactualizada.','No existe confirmación de horarios, precios, apertura ni disponibilidad.'),'unknowns',jsonb_build_array('Actividad reciente, estado del recinto y motivo editorial diferencial.'),'steps',jsonb_build_array('Abrir la ficha oficial del SIC y comprobar la fuente actual del establecimiento.','Confirmar qué experiencia concreta merece recomendarse y completar la ficha antes de aprobar.'),'cta','Investigar ficha original','basis','BORRADOR AUTOMÁTICO: consulta al directorio de datos abiertos, no revisión del establecimiento. No aprobar sin nueva comprobación y tesis editorial concreta. Datos adaptados de Secretaría de Cultura, CC BY 4.0.','interestFeatures',jsonb_build_object('desk',cfg.desk,'type','recommendation','scope','local','topics',jsonb_build_array(cfg.topic)))||
     case when state_code='9' then jsonb_build_object('contextFeatures',jsonb_build_object('cities',jsonb_build_array('cdmx'))) else '{}'::jsonb end,
     'evidence','PENDIENTE DE VERIFICACIÓN: consulta del recurso abierto https://www.datos.gob.mx/dataset/sistema_informacion_cultural_espacios_culturales/resource/'||cfg.resource_id||' (CC BY 4.0). Identidad SIC '||source_key||', municipio '||municipality||', entidad '||region||'. No se comprobó la ficha individual ni la operación. Debe actualizarse y confirmarse antes de publicar.',
     'sourceCheckedAt',clock_timestamp());
    out:=edge_admin_private.editorial_stage_research(payload);
    if coalesce((out->>'limitReached')::boolean,false) then status_text:='limit';exit;end if;
    if coalesce((out->>'duplicate')::boolean,false) then duplicates:=duplicates+1;continue;end if;
    if out->>'state'='pending' and out->>'ok'='true' then staged:=staged+1;exit;end if;
   end loop;
   if returned=0 then status_text:='empty';end if;
  exception when others then
   status_text:='error';detail_text:=left(sqlerrm,300);staged:=0;duplicates:=0;
  end;
  insert into edge_admin_private.mx_source_runs(source_id,state_id,http_status,returned,staged,duplicates,status,detail)
  values(cfg.source_id,state_code,h.status,returned,staged,duplicates,status_text,detail_text);
  totals:=totals||jsonb_build_array(jsonb_build_object('source',cfg.source_id,'state',state_code,'status',status_text,'returned',returned,'staged',staged,'duplicates',duplicates));
 end loop;
 return jsonb_build_object('ok',true,'results',totals);
end $$;
revoke all on function edge_admin_private.mx_sic_scout() from public,anon,authenticated,service_role;
