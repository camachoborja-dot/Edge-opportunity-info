# EDGE — importación Vercel
Equipo: camachoborja-dot. Proyecto nuevo: edge-opportunity-intelligence.
Descomprime este paquete e importa la carpeta edge-vercel-import en https://vercel.com/new/import desde la sesión del propietario. Selecciona Other, sin build, salida public. No hay dependencias externas. Si el importador no admite funciones al subir carpetas, usa una importación Git o Vercel CLI con tus credenciales locales; no compartas tokens.
El frontend está en public/index.html y la función GET /api/feed en api/feed.js. No introducir claves en el código. Variables opcionales: BANXICO_TOKEN, EASYBROKER_API_KEY (requiere además EDGE_ALLOW_PROPERTY_PUBLICATION=true y derechos de publicación), TICKETMASTER_API_KEY, EDGE_ALLOW_EVENT_IMAGES (solo con licencia), INEGI_TOKEN, INEGI_INDICATOR_ID, INEGI_INDICATOR_LABEL. Configúralas en el panel cuando corresponda. La versión es un MVP, no habilita cobros ni autenticación ni radares en segundo plano. No se muestran ejemplos ficticios.
Una vez desplegado, comprobar la página principal y /api/feed: deben responder correctamente y la segunda debe mostrar items y statuses. La conexión externa todavía no se ha comprobado en Vercel.

## EDGE Swipe (rama de revisión)
`public/index.html` es la nueva experiencia móvil de swipe vertical. `public/dashboard.html` conserva el MVP original. Ejecuta `npm run dev` y abre `http://127.0.0.1:3000`; `npm test` verifica los adaptadores y la lógica anterior. `python test/swipe-smoke.py` prueba la experiencia móvil con datos simulados. No hay modo Laboratorio; solo publicaciones reales y señales informativas. El script `node scripts/build-review-snapshot.js` crea una copia HTML autónoma a partir de las fuentes públicas, sin credenciales ni GPS en la copia. No se habilita producción desde esta rama.

### Gestos de descubrimiento
- Arriba: siguiente oportunidad, sin guardarla ni descartarla.
- Abajo: abre el detalle de la tarjeta actual sin alterar la posición, el guardado o los descartes. La ficha se puede cerrar para seguir explorando.
- Izquierda: no me interesa; oculta la tarjeta del feed y de Explorar (preferencia local, reversible en Filtros → Restaurar descartadas).
- Derecha: me interesa; guarda la oportunidad de forma idempotente y avanza. En la última tarjeta permanece disponible para consultar Guardadas. Una tarjeta previamente guardada no se elimina por un descarte accidental.
- Botones equivalentes y flechas del teclado. Sin envío de las decisiones al servidor.

### EDGE solo datos reales
La selección editorial de 13/12/2026 (`lib/editorial-opportunities.json`) enlaza publicaciones originales revisadas manualmente. Las fechas se interpretan en hora de México centro. Cada selección deja de aparecer al vencer su vigencia o su ventana de revisión, lo que ocurra primero. No garantiza stock, descuentos ejecutables ni plazas disponibles. El filtro Solo ofertas excluye indicadores y señales informativas; Todo real los conserva etiquetados. La UI no presenta demos o registros sin fuente y enlace; las ilustraciones son editoriales. Las pruebas usan datos simulados únicamente en el entorno de test.
