# EDGE 4.7: investigación por horizonte temporal

Corte editorial: **13 de diciembre de 2026, Ciudad de México**. Las horas UTC de las trazas corresponden a la noche de ese día local. Esta revisión amplía la investigación y prepara cambios en `feature/edge-life-engine-4`; no equivale a un despliegue en producción.

## Resultado de la ronda

| Medida | Resultado |
|---|---:|
| Direcciones oficiales incluidas en la extracción | 88 |
| Dominios distintos, eliminando el prefijo www | 39 |
| Respuestas descargadas correctamente por HTTP | 68 |
| Respuestas con evidencia extraída de fechas/precios o agenda JSON | 65 |
| Respuestas sin evidencia de fechas suficiente | 3 |
| Propuestas distintas revisadas en fuentes primarias | 56 |
| Pistas adicionales pendientes de confirmación | 7 |
| Candidatos nuevos aceptados por el staging privado | 20 |
| Duplicados devueltos por staging en esta ronda | 0 |
| Nuevas publicaciones realizadas por esta ronda | 0 |

Las otras 20 direcciones tuvieron acceso restringido (13), robots que no permitía el acceso (2), robots no comprobable (3), error de descarga (1) o revisión web sin descarga automática (1). Una fuente bloqueada no se registra como una búsqueda vacía. Las lecturas web de páginas primarias complementaron el HTTP cuando estaban disponibles; no se usaron credenciales ni se eludieron bloqueos.

Los 56 registros excluyen Backstreet Boys como descubrimiento, porque el ejemplo vino del usuario. Tours, temporadas, programas y campañas con variantes se agrupan; no se multiplica una oportunidad por cada función, opción de alojamiento o fuente repetida.

## Qué fallaba en el sistema anterior

El refresco del catálogo cada cuatro horas leía el snapshot aprobado. No demostraba que una nueva ronda hubiera extraído oferta de los proveedores. El recolector mundial estaba centrado en noticias GDELT y en consultas opcionales a Ticketmaster sin paginación completa; el registro de nombres de fuentes incluía referencias editoriales y conexiones pendientes. La auditoría distinguió esas referencias de recolectores ejecutados.

La cola inicial observada tenía 51 pendientes y el catálogo 29 fichas vigentes. Después de esta ronda se confirmaron 71 pendientes y las mismas 29 fichas vigentes. Se crearon 20 borradores privados, respetando el máximo de la ronda y los límites existentes de 120 altas diarias y 100 pendientes. La revisión editorial y de imágenes sigue siendo un paso distinto de investigar. El esquema de staging no conserva las nuevas listas de funciones como campos estructurados; se conservan en la evidencia y en el JSON de investigación.

## Modelo temporal

| Filtro | Relación con el día local de consulta | Corte del 13/12/2026 |
|---|---|---|
| Corto | 0–30 días | 13 diciembre–12 enero |
| Medio | 31–90 días | 13 enero–13 marzo |
| Largo | 91 días o más | Desde el 14 marzo |
| Sin fecha de uso | No hay precisión suficiente | No se inventa una fecha |
| Permanente | Solo si la fuente lo establece explícitamente | No se deduce de la ausencia de fecha |

La fecha del plan y el plazo de compra se guardan por separado. La carrera Fundación UNAM ocurre el 25 de abril de 2027; su tarifa de 350 MXN termina el 31 de diciembre de 2026. Clasifica como largo plazo con una acción próxima. El Gold Pass de Six Flags empieza a utilizarse con la compra: se conserva esa regla en lugar de atribuir a la fuente una fecha de inicio fabricada.

Las temporadas o ventanas de estancia pueden pertenecer a más de un filtro. Los 56 registros dan 26 coincidencias de corto, 22 de medio, 18 de largo y 7 sin fecha de uso precisa. Estas cifras no se suman: las temporadas que atraviesan varios intervalos se cuentan una sola vez en el total. Hay 13 registros con apertura o cierre de compra/inscripción en los siguientes 30 días. Ese filtro de plazos no pretende incluir todas las promociones ya abiertas.

La revisión elimina fechas pasadas y conserva huecos entre funciones. Los precios y la gratuidad se vinculan a la modalidad y función correspondientes; una función gratuita no convierte toda una temporada en gratuita. Cursos digitales no reciben enlaces de hotel. Una campaña hotelera requiere elegir estancia dentro de su ventana; no crea una reserva de varios meses.

## Fuentes y extracción reproducible

- `public/edge-official-sources.json`: directorio de 88 direcciones, acceso, categoría y adaptador. Es un registro de cobertura, no una declaración de conexión a inventario.
- `scripts/edge-public-scan.py`: descarga pública limitada, robots, restricciones de redirección, huellas SHA-256, texto y eventos JSON-LD. El HTML es evidencia pendiente de validación, no publicación automática. Identifica truncamientos y fuentes aplazadas por el presupuesto. `--offset` permite rotar la parte del directorio que se visita.
- `scripts/edge-cdmx-events.py`: adaptador de la agenda pública enlazada desde el propio sitio de Cartelera CDMX. Conserva solo campos públicos del evento y omite datos administrativos. El otro colector deriva esta fuente al adaptador específico.
- `review/edge-research-2026-12-13.json`: 56 propuestas, fuentes, fechas, ventanas, funciones, condiciones, 7 pistas y registro de extracción. No sustituye una consulta actual de disponibilidad.
- `public/edge-horizons.js`: clasificación compartida de fechas, intervalos, funciones y plazos de acción, con zona horaria explícita.

Ejecutar desde la raíz del repositorio:

```bash
npm run scan:official -- --max-pages 80 --offset 0
npm run scan:official -- --max-pages 80 --offset 80
npm run scan:cdmx
npm run test:sources
node --test tests/edge-horizons.test.cjs
```

La segunda instrucción ejemplifica la rotación de una ronda posterior, no un reintento inmediato de fuentes bloqueadas. El registro actual supera el presupuesto de 80 páginas; la salida informa qué direcciones quedaron aplazadas. La agenda CDMX se procesa con su adaptador y permite reproducción offline.

### Hallazgo de Cartelera CDMX

La respuesta pública contenía 316 filas. La revisión editorial conservó 5 espectáculos distintos con 12 funciones futuras entre el 15 y el 20 de diciembre. Tres planes tienen alguna función gratuita. El Cascanueces del Teatro de la Ciudad es gratis el 17, mientras las funciones del 18–20 publican 200 MXN. No se confunde con El Cascanueces del Auditorio Nacional, que es otro recinto y programa.

El parser reproducible identifica además un taller de febrero con fecha coherente, pero su inscripción/modalidad no está suficientemente clara para incluirlo en los cinco planes. Dos funciones contradictorias quedaron en revisión: año del cartel/día de la semana incompatibles. No se corrigieron automáticamente para inflar oferta futura. Ver `docs/EDGE-CDMX-SOURCE.md`.

## Frecuencia confirmada y alcance

La automatización existente «Radar editorial EDGE 360» se actualizó con instrucciones 4.7 y confirmó que conserva seis rondas diarias, a las 00:00, 04:00, 08:00, 12:00, 16:00 y 20:00 en Ciudad de México. Cada ronda deberá consultar fuentes primarias y cubrir los tres horizontes, registrar accesos fallidos, agrupar variantes y usar el staging privado autorizado. La recepción exitosa de la configuración no prueba que ya se haya ejecutado una ronda futura.

No se desplegó un nuevo cron de producción ni se activó publicación automática. La tarea periódica prepara investigación para revisión; las fotografías y derechos también se revisan antes de publicar. Booking y Airbnb son portales de búsqueda para las fechas elegidas, no integraciones verificadas de precio o inventario. Las tarifas de vuelos sin cotización completa quedan como pistas.

## Validación

- 16 pruebas de horizontes: días 30/31/90/91, zona horaria, intervalos, funciones discretas, ventanas exactas, datos incompletos, cancelaciones y uso desde la compra.
- 9 pruebas offline de extracción: privacidad, calendario, duplicados, precio por función, evidencia repetida, truncamiento y derivación al adaptador adecuado.
- Compilación de los dos scripts inline del índice y comprobación aislada de los controles temporales.
- La vista HTML tiene comprobaciones de sintaxis y flujos funcionales aislados. La verificación de pantalla con navegador quedó pendiente: Chromium no estaba disponible y la descarga estándar devolvió un bloqueo 403. No se presentan capturas ni se afirma una prueba visual que no se completó. Las lecturas de fuentes y su evidencia sí se realizaron en esta ronda.

La cobertura es concreta y auditable. Persisten huecos en proveedores con acceso restringido, inventarios que requieren APIs autorizadas y territorios todavía poco representados; no se promete cobertura de todas las fuentes de México ni 50 publicaciones diarias sin evidencia de aprobación y vigencia.
