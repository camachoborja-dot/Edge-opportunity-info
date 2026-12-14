# Conector público: Cartelera Cultural CDMX

`scripts/edge-cdmx-events.py` toma una fotografía de la agenda pública y escribe
un JSON sanitizado. No publica ofertas, escribe en bases de datos ni programa
tareas. Requiere Python 3.9+ con la zona `America/Mexico_City` disponible.

## Fuente y acceso

La página https://carteleracultural.cdmx.gob.mx/ enlaza `/js/api.js`, que llama a
`GET https://carteleracultural.cdmx.gob.mx/api/events` sin autenticación.
El conector usa exclusivamente ese endpoint y `robots.txt`. Reutiliza las
comprobaciones de HTTPS público, proxy y redirecciones de `edge-public-scan.py`.
Respeta el intervalo indicado por robots, con un mínimo de un segundo; si robots
no permite el acceso o no puede comprobarse, se detiene. No reintenta bloqueos,
inicia sesiones ni usa credenciales. El tiempo de espera de robots es 18 segundos;
el de la agenda es configurable entre 1 y 60 segundos. Cada respuesta se limita
a 3 MB. Un intervalo de robots superior a 60 segundos detiene esta ronda.

```bash
python scripts/edge-cdmx-events.py snapshot \
  --output snapshots/cdmx.json
```

La salida guarda fuente, momento de lectura, estado HTTP, ETag, tamaño y SHA-256.
El cuerpo original se procesa en memoria y **no se guarda**. Los campos
administrativos, correos, nombres de quienes cargan/revisan registros y URLs de
backend se descartan mediante una lista explícita de campos del evento. El ETag
se conserva como evidencia; este comando todavía realiza una lectura completa,
sin usar `If-None-Match`.

## Reproducción sin red

`--input` procesa un JSON guardado con la estructura pública
`{"success": true, "data": [...]}`. No hace solicitudes, ni siquiera de robots.

```bash
python scripts/edge-cdmx-events.py snapshot \
  --input /ruta/events.sanitized.json \
  --as-of 2026-12-13T22:49:07-06:00 \
  --output snapshots/cdmx-2026-12-13.json
```

`--as-of 2026-12-13` representa las **00:00 de ese día en Ciudad de México**:
incluye las funciones de esa fecha. Para reproducir un corte posterior se debe
dar la hora. Un datetime sin zona se interpreta en Ciudad de México; uno con
zona se convierte a esa ciudad. Sin `--as-of`, se usa el momento actual local.
Se excluyen funciones cuyo inicio ya pasó; no se supone su hora de finalización.

Puede añadirse `--source-metadata /ruta/events_fetch.json` para asociar evidencia
HTTP histórica con el archivo local. Debe identificar el endpoint exacto y el
SHA-256 del archivo (`storedBodySha256` para una copia sanitizada, o `sha256` para
el cuerpo original). Si no coincide, el comando falla. Se distingue siempre
`method: offline_snapshot` de una consulta actual; sin ese archivo, no se atribuyen
un estado HTTP o ETag inexistentes al procesamiento local.

## Contrato de salida y revisión

- `source`: procedencia de la lectura y hashes; `rawResponseStored` siempre es falso.
- `summary`: corte local, conteos, estado y cero publicaciones. Los conteos de
  funciones pueden superar los de filas porque una fila puede anunciar dos horas.
- `events`: grupos con fechas y horas futuras reconocidas y sin contradicciones
  detectadas. Se agrupan título, recinto y créditos artísticos; los precios y la
  gratuidad permanecen ligados a cada función.
- `review`: registros con fecha/hora ambigua, día de la semana contradictorio,
  año del cartel distinto, campos esenciales incompletos o condiciones diferentes
  entre duplicados de la misma función. No se corrige su fecha ni se les asigna
  un horizonte confirmado.

Se reconocen fechas completas `DD/MM/YYYY` o `YYYY-MM-DD` y listas explícitas;
horas de 24 horas individuales o listas como `13:00 y 19:00`. Los rangos ambiguos
y las combinaciones de varias fechas con varias horas requieren revisión.
El plazo se calcula sobre la fecha de experiencia: corto 0–30 días, medio 31–90,
largo 91 o más. **No se convierte la fecha del evento en un límite de compra.**

Todos los grupos conservan `editorialReviewRequired: true`, `publishable: false`
y disponibilidad/reserva sin verificar. Una fecha coherente no demuestra que
haya lugares ni que una inscripción siga abierta. En el corte investigado, el
taller «Urgencias feministas» del 27 de febrero entra en `events` por coherencia
temporal, pero su modalidad e incorporación a un curso ya iniciado siguen
pendientes de revisión editorial.

Los precios, descuentos y condiciones se guardan como texto de origen. No se
calculan descuentos, se infieren cargos ni se extiende la gratuidad a otras
funciones. El feed ofrece nombres de carteles; `imageUrl` queda en `null`.
El conector no resuelve esos nombres con claves de una API de imágenes externa.

## Verificación y límites observados

```bash
python -m unittest discover -s tests -p 'test_edge_cdmx_events.py'
```

El parser se verificó también contra la agenda sanitizada de 316 filas, con corte
del 13 de diciembre de 2026 a las 22:49:07: **6 grupos temporalmente coherentes,
13 funciones, un duplicado agrupado y 2 funciones en revisión**. Cinco grupos
corresponden a espectáculos del 15–20 de diciembre y uno al taller de febrero.
El registro de Ricardo III permanece en revisión por contradicción de año/día;
la segunda fecha del taller también, por día de la semana incorrecto.

La fuente incluye muchos eventos pasados. No se extienden exposiciones ni cursos
a partir de la descripción, ni se proyecta una temporada anterior al año siguiente.
Las pruebas no vuelven a descargar la agenda. La integración de registro de
fuentes, frecuencia de rondas y eventual aprobación/publicación pertenece a EDGE,
fuera de este comando.

En caso de bloqueo, error HTTP, cambio de esquema o fallo de análisis, se escribe
un JSON con el estado/error, sin datos de respuesta originales, y se devuelve
código de salida 2. Una extracción válida devuelve 0.
