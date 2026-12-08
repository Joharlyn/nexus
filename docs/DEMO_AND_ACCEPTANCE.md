# Nexus — Demostración y protocolo de aceptación

**Referencia:** `147366c`. Este documento es una guía de ejecución y un instrumento propuesto; no contiene resultados de usuarios independientes.

## 1. Preparación

Use un workspace sintético y un entorno aislado. Si se presenta la entrega Docker, compruebe `node scripts/release-compose.cjs status` y el resultado de smoke ya registrado. La interfaz HTTPS requiere confianza explícita en CA local en navegador autorizado; no desactive TLS. Puede usar la interfaz de desarrollo con infraestructura aislada para la parte visual, identificándola claramente como tal. Verifique que no hay datos personales, secretos, tokens ni contraseñas visibles. Guarde evidencia de pruebas y capturas locales como alternativa si el servicio público de ejemplo falla. No borre datos históricos para preparar la demo.

## 2. Guion sugerido (8–10 minutos, ajustar al tiempo del jurado)

| Tiempo | Acción | Mensaje clave |
|---|---|---|
| 0–1 min | Presentar problema, objetivo y alcance | Centralizar integración REST sin escribir un script separado por cada flujo |
| 1–2 min | Registro/Login y Dashboard | Cuenta/workspace, autorización, métricas de actividad |
| 2–3 min | APIs → API de demostración → GET /products | Registro reusable y test independiente; respuesta pública sin secretos |
| 3–5 min | Workflow Studio Start → HTTP Request → End | Conectar nodos, seleccionar endpoint, Validate, Save, Publish |
| 5–6 min | Run → Executions | Worker independiente, estado, pasos, código HTTP, snapshot |
| 6–7 min | Dashboard y versiones | Actualización de métricas, borrador versus publicación; no mutar versión publicada |
| 7–8 min | Mostrar evidencia técnica | 982 controlados en distintas ejecuciones, Docker HTTPS y restauración; explicar límites |
| 8–10 min | Preguntas, extensiones y cierre | No es SaaS público ni gateway universal; aceptación independiente pendiente |

Ruta de contingencia: si DummyJSON no responde, muestre un workflow Start → End (puede crearlo y publicarlo en vivo sin upstream). Explique que las pruebas controladas HTTP usaron un fixture real local en otro entorno y presente sus evidencias, no una respuesta externa inventada. Si no hay navegador HTTPS confiado, utilice el entorno de desarrollo identificado y muestre el resultado de smoke TLS por separado. No introduzca una nueva funcionalidad durante la demostración.

## 3. Protocolo de aceptación independiente (propuesto, no ejecutado)

Objetivo: observar si usuarios objetivo con conocimientos básicos de REST pueden completar tareas representativas y comprender resultados. Seleccionar participantes reales, con consentimiento informado y datos anonimizados; registrar experiencia previa y entorno. No inducir respuestas ni confundir guía asistida con éxito autónomo. Utilizar datos ficticios. No solicitar contraseñas reales.

| ID | Tarea | Criterio observable |
|---|---|---|
| T1 | Registrar cuenta de prueba e iniciar sesión | Acceso al workspace propio |
| T2 | Registrar API y endpoint GET; realizar test | Respuesta observada o diagnóstico claro de indisponibilidad |
| T3 | Crear Start → End, guardar y validar | Dos nodos conectados, grafo persistido |
| T4 | Publicar y ejecutar | Versión publicada, ejecución COMPLETED con dos SUCCESS |
| T5 | Localizar ejecución y explicar estado | Identifica ejecución y sus pasos correctamente |
| T6 | Consultar Dashboard y cambiar período | Identifica tasa y rango UTC; distingue sin datos de cero |
| T7 | Salir | Regresa a Login; ruta protegida no accesible sin sesión |

Registrar para cada tarea: ID anónimo, inicio/fin, éxito autónomo/asistido/fallo/no evaluable, cantidad de ayudas, dificultades y comentarios literales autorizados. Si falla una dependencia externa, marcar no evaluable o usar el flujo de contingencia con registro explícito. No asignar puntuación favorable por anticipado. Medir tasa autónoma como completadas sin ayuda / tareas evaluables, informar denominador y tamaño real. Los tiempos son descriptivos de esta muestra; no afirmar ahorro comparativo sin línea base.

### Cuestionario posterior (propuesto)

Escala 1–5 (1 = totalmente en desacuerdo; 5 = totalmente de acuerdo), opción no aplica. Ítems: navegación comprensible; registro de API claro; editor comprensible; distinción guardar/publicar clara; resultados de ejecución interpretables; utilidad percibida para su trabajo. Pregunta abierta: ¿qué obstáculo encontró y qué mejoraría? Reportar distribución por ítem, número de respuestas válidas y observaciones, no inventar promedios ni extrapolar a toda la población. No es una escala SUS validada.

### Registro vacío de observación

| Participante | Tarea | Resultado | Tiempo | Ayudas | Observación |
|---|---|---|---|---|---|
| — | — | Pendiente de ejecución | — | — | — |

## 4. Evidencias para anexos del Trabajo de Grado

Capturar Login/registro (sin contraseña), Dashboard, catálogo API, test GET, Credentials solo metadatos, Workflow Studio con borrador, versión publicada, ejecución completa y detalle de paso, Settings sin datos personales. Incluir una captura del CI con el estado definitivo, `RELEASE HTTPS SMOKE PASSED`, el resumen de restauración y tablas del informe de QA. Registrar fecha, commit y descripción de cada captura; no presentar capturas de versiones anteriores como finales. Anexar instrumentos aplicados y resultados reales solo si se obtienen. No divulgar dumps, secretos ni archivos `.env`.
