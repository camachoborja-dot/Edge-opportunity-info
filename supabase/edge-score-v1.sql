-- EDGE Score v1: heuristic review priority, not verified return, bargain or safety.
-- Only known source classes and observed facts receive points. Missing origin dates get zero.
create or replace function edge_internal.edge_score_v1(o public.edge_opportunities, p_at timestamptz)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 e int:=0; f int:=0; d int:=0; a int:=0; c int:=0; total int;
 origin_age interval; obs_age interval; yr int; origin_at timestamptz;
 profile text; origin_note text:='Fecha de origen no disponible';
 action_note text:='No se acredita una acción directa';
 evidence_note text:='Fuente sin clasificación específica';
 freshness_note text:='Última observación no evaluable';
 completeness_note text; econ_note text;
 has_link boolean:=coalesce(o.source_url ~ '^https://[^/]+/',false);
begin
 if o.id is null or p_at is null then return null; end if;
 profile:=case when o.signal in ('ECONOMIC DATA','OFFICIAL DATA','NEWS SIGNAL') then 'context'
               when o.signal='OPEN POSITION' then 'career'
               when o.signal='NEW PRODUCT' then 'discovery'
               else 'opportunity' end;
 if has_link then
  e:=case o.source_id when 'worldbank' then 30 when 'lever' then 25 when 'hackernews' then 15 when 'gdelt' then 12 else 10 end;
 end if;
 evidence_note:=case o.source_id when 'worldbank' then 'Serie del organismo estadístico original'
 when 'lever' then 'Anuncio del empleador en su portal de empleo'
 when 'hackernews' then 'Publicación de una comunidad; no es validación independiente'
 when 'gdelt' then 'Referencia indexada a una noticia; no es validación independiente'
 else 'Fuente registrada, sin verificación adicional' end;
 if not has_link then evidence_note:='Sin enlace HTTPS de origen utilizable'; end if;
 if o.last_seen_at is not null and o.last_seen_at<=p_at then
  obs_age:=p_at-o.last_seen_at;
  f:=case when obs_age<=case when o.source_id='worldbank' then interval '48 hours' else interval '6 hours' end then 25
           when obs_age<=case when o.source_id='worldbank' then interval '7 days' else interval '24 hours' end then 15
           when obs_age<=case when o.source_id='worldbank' then interval '14 days' else interval '72 hours' end then 5 else 0 end;
  freshness_note:='Última observación de EDGE: '||to_char(o.last_seen_at at time zone 'UTC','YYYY-MM-DD HH24:MI')||' UTC; no garantiza vigencia comercial';
 end if;
 if coalesce(o.source_date,'') ~ '^[0-9]{4}$' then
  yr:=extract(year from p_at at time zone 'UTC')::int-(o.source_date)::int;
  d:=case when yr=0 then 15 when yr=1 then 10 when yr between 2 and 3 then 5 else 0 end;
  origin_note:='Periodo anual de origen: '||o.source_date||'; no es un dato intradía';
 elsif coalesce(o.source_date,'') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})?)?$' then
  begin
   origin_at:=o.source_date::timestamptz;
   if origin_at<=p_at then
    origin_age:=p_at-origin_at;
    d:=case when origin_age<=interval '24 hours' then 15 when origin_age<=interval '7 days' then 10 when origin_age<=interval '30 days' then 5 else 0 end;
    origin_note:='Fecha de origen informada: '||o.source_date;
   else origin_note:='Fecha futura informada; no se usa como señal de actualidad';end if;
  exception when datetime_field_overflow or invalid_datetime_format then origin_note:='Fecha de origen inválida'; end;
 end if;
 if has_link then
  a:=case when o.signal='OPEN POSITION' and o.source_id='lever' then 15
          when o.signal in ('AUTHORIZED LISTING','PRESALE','EVENT') then 12
          when profile='discovery' then 8 when profile='context' then 4 else 5 end;
  action_note:=case when o.signal='OPEN POSITION' then 'Se puede revisar y solicitar la vacante; vigencia no garantizada'
        when profile='discovery' then 'Se puede investigar el proyecto; no acredita ventas ni demanda'
        when profile='context' then 'Se puede consultar el contexto original; no es una oferta comercial'
        else 'Se puede consultar la publicación; condiciones por verificar' end;
 end if;
 c:=3*(case when nullif(btrim(o.title),'') is not null then 1 else 0 end+
        case when nullif(btrim(o.value_text),'') is not null then 1 else 0 end+
        case when nullif(btrim(o.source_label),'') is not null then 1 else 0 end+
        case when nullif(btrim(o.source_date),'') is not null and origin_note not in ('Fecha de origen inválida','Fecha de origen no disponible') then 1 else 0 end+
        case when nullif(btrim(o.risk),'') is not null then 1 else 0 end);
 completeness_note:='Presencia de título, valor informado, fuente, fecha de origen y advertencia; no acredita exactitud';
 total:=e+f+d+a+c;
 econ_note:=case when profile='context' then 'Indicador o noticia; no es una oferta económica comparable'
                 when profile='career' then 'Sin remuneración y comparables salariales verificados'
                 when profile='discovery' then 'Sin ingresos, demanda ni valoración comparable verificados'
                 else 'Sin comparables homogéneos, precio final, costes y disponibilidad verificados' end;
 return jsonb_build_object('version','1.0','score',total,'scoredAt',p_at,'profile',profile,
 'band',case when total>=80 then 'high' when total>=60 then 'medium' else 'low' end,
 'dimensions',jsonb_build_array(
 jsonb_build_object('key','evidence','label','Trazabilidad','points',e,'max',30,'note',evidence_note),
 jsonb_build_object('key','freshness','label','Observación reciente','points',f,'max',25,'note',freshness_note),
 jsonb_build_object('key','origin','label','Actualidad del origen','points',d,'max',15,'note',origin_note),
 jsonb_build_object('key','action','label','Accionabilidad','points',a,'max',15,'note',action_note),
 jsonb_build_object('key','completeness','label','Datos disponibles','points',c,'max',15,'note',completeness_note)),
 'economicScore',null,'economicStatus','insufficient_evidence','economicNote',econ_note,
 'riskStatus','not_assessed','availabilityStatus','not_independently_verified',
 'disclaimer','Índice heurístico de prioridad de revisión. No mide rentabilidad, seguridad, autenticidad ni probabilidad de éxito.');
end $$;
revoke all on function edge_internal.edge_score_v1(public.edge_opportunities,timestamptz) from public,anon,authenticated;
grant execute on function edge_internal.edge_score_v1(public.edge_opportunities,timestamptz) to service_role;

CREATE OR REPLACE FUNCTION public.edge_publish_mvp_snapshot()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 s jsonb;
 a jsonb;
 st jsonb;
begin
 s:=public.edge_read_feed();
 -- Publish only fields and records from the existing public-source allowlist.
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',x->'id','category',x->'category','signal',x->'signal','title',x->'title',
   'value',x->'value','description',x->'description','source',x->'source',
   'date',x->'date','url',x->'url','risk',x->'risk',
   'serverFirstSeen',x->'serverFirstSeen','serverLastSeen',x->'serverLastSeen',
   'serverObservations',coalesce(x->'serverObservations','[]'::jsonb),
   'edgeScore',edge_internal.edge_score_v1(o,now())
  ) order by x->>'category',x->>'id'),'[]'::jsonb) into a
 from jsonb_array_elements(s->'items') x
 join public.edge_opportunities o on o.id=x->>'id'
 where o.source_id in ('worldbank','hackernews','gdelt','lever');
 select coalesce(jsonb_agg(jsonb_build_object('name',x->'name','ok',x->'ok','status',x->'status')),'[]'::jsonb)
 into st from jsonb_array_elements(s->'statuses') x
 where x->>'name' in ('Banco Mundial','Hacker News','GDELT','Lever (4 empresas)');
 insert into public.edge_mvp_snapshot(id,payload,published_at)
 values(1,jsonb_build_object('storage','supabase','fetchedAt',s->'fetchedAt',
 'lastAttemptAt',s->'lastAttemptAt','stale',s->'stale','items',a,'statuses',st),now())
 on conflict(id) do update set payload=excluded.payload,published_at=excluded.published_at;
 return jsonb_array_length(a);
end $function$

;
revoke all on function public.edge_publish_mvp_snapshot() from public,anon,authenticated;
grant execute on function public.edge_publish_mvp_snapshot() to service_role;
select public.edge_publish_mvp_snapshot();
