# Nexus — Informe consolidado de validación

**Fecha de evidencia:** 7 de diciembre de 2026 (AST, UTC−4). **Referencia:** `147366c` (despliegue), `fbf3dcb` (QA), `ab267b8` (UI/UX). Resultados del operador/desarrollador; no se presentan como evaluación independiente ni certificación.

## 1. Regresión y calidad

| Grupo | Casos distintos | Evidencia |
|---|---:|---|
| Engine | 422 | Regresión posterior al fix HTTP |
| Database | 9 | Regresión posterior al fix HTTP |
| Worker | 58 | Regresión posterior al fix HTTP; incluye 11 unitarias de transporte |
| Web | 134 | Regresión posterior al fix HTTP |
| API | 334 | 35 suites, regresión posterior al fix HTTP |
| Integraciones de recuperación/cola/claim | 5 | Antes de corrección acotada de transporte |
| Red y límites HTTP | 9 | Repetidas después del fix |
| Lifecycle/TLS deterministas | 5 | Después del fix; CI en Linux también aprobado |
| Browser E2E y release checks | 6 | Después del fix, 17.5 s |
| **Total controlado** | **982** | Suma de casos distintos entre ejecuciones, no de una sola corrida |

`pnpm run verify`: 957/957 casos regulares, seis compilaciones, lint sin errores/advertencias reportadas, ambas auditorías sin vulnerabilidades conocidas. Cobertura API: statements 85.90%, branches 81.51%, functions 87.12%, lines 86.63%. No extrapolar cobertura al monorepo. OpenAPI: 37 operaciones, 24 rutas, 58 schemas (inventario, no conformance exhaustiva). El starter `apps/api/test/app.e2e-spec.ts` no forma parte del conteo ni sustituye Playwright.

Captura final GitHub Actions del 7 de diciembre (AST): diez ejecuciones verdes; `fbf3dcb` (#8) y `147366c` (#9) completaron en 2m 9s cada una; `15cfb15` (#10) en 2m 11s. La configuración CI incluye las cinco nuevas pruebas deterministas; no ejecuta los seis E2E, los 19 standalone completos ni el smoke Docker. La documentación se publicó sin cambios funcionales. Se investigaron cuatro alertas GitGuardian (dos falsos positivos de sintaxis y dos credenciales sintéticas exclusivas de pruebas); el operador confirmó que las atendió. No constituye una auditoría exhaustiva del historial.

## 2. Escenarios de extremo a extremo

| Escenario | Resultado final | Duración |
|---|---|---:|
| Registro, protección, settings y logout | Aprobado | 2.4 s |
| API, endpoint real, secreto y aislamiento | Aprobado | 2.8 s |
| Grafo direccional, guardar/recargar/publicar, worker y analytics | Aprobado | 6.6 s |
| Seguridad HTTP, origen, sanitización, rate limit | Aprobado | 660 ms |
| Benchmark acotado de analytics | Aprobado | 1.4 s |
| Navegación estrecha, teclado, movimiento reducido | Aprobado | 2.9 s |

Primer E2E 1/3: fallaron un selector de credenciales y una lectura por ID/ruta; corrección de automatización sin cambios de producto; 3/3 en 12.5 s. La extensión 6/6 pasó en 17.9 s y nuevamente tras la corrección del transporte en 17.5 s. Ocho migraciones aplicadas desde cero en infraestructura desechable. Los escenarios son automatizados y no constituyen una auditoría WCAG completa.

## 3. Rendimiento observado

Endpoint `GET /observability/summary?range=90d`, workspace sintético vacío, Node 24.21.0, localhost, 30 solicitudes medidas por nivel, tres calentamientos por ensayo. Duración de solicitud desde cliente. Dos ensayos separados, 90 solicitudes exitosas por ensayo; no se midió una carga real de producción.

| Ensayo | Concurrencia | Media ms | P50 ms | P95 ms | Máx ms | req/s | Errores |
|---|---:|---:|---:|---:|---:|---:|---:|
| Inicial | 1 | 13.29 | 13.10 | 14.38 | 15.44 | 75.14 | 0 |
| Inicial | 5 | 26.53 | 24.53 | 52.31 | 52.47 | 165.32 | 0 |
| Inicial | 10 | 66.28 | 65.40 | 82.39 | 82.54 | 133.74 | 0 |
| Final | 1 | 13.47 | 13.21 | 15.50 | 15.72 | 74.18 | 0 |
| Final | 5 | 28.00 | 26.38 | 54.91 | 55.06 | 157.50 | 0 |
| Final | 10 | 54.63 | 48.07 | 79.13 | 79.36 | 167.25 | 0 |

Ambos ensayos P95 <100 ms en estos niveles. Variabilidad entre ensayos; no concluir capacidad máxima ni mejora causal del transporte. Faltan datos poblados, escenarios prolongados, uso de recursos y escalabilidad.

## 4. Fiabilidad y TLS

Las 14 integraciones controladas iniciales verificaron caída Redis (86 ms, sin POST), adquisición atómica (un POST), reconciliación PENDING/RUNNING, interrupción worker, transacciones, destinos privados, redirección, abort y límites HTTP. El diagnóstico público de DummyJSON fue exitoso; `wrong.host.badssl.com` falló formalmente dos veces sin el código esperado. El diagnóstico posterior reveló un `ERR_INVALID_STATE` al cancelar el body. Se sustituyó el adaptador de streams por lectura bajo demanda con guard de cancelación; cinco pruebas deterministas nuevas verificaron cancelación y TLS real con CA sintética (hostname correcto, incorrecto y CA no confiable). 25/25 pruebas específicas después del cambio (19 integraciones menos cinco de recuperación/cola + 11 unitarias incluidas en worker). En el diagnóstico posterior Nexus rechazó el hostname incorrecto con `ERR_TLS_CERT_ALTNAME_INVALID`; la conectividad a BadSSL mostró timeouts intermitentes también en Node nativo. No se afirma causa exacta. Dos diagnósticos públicos permanecen separados del total 982; inventario 984, no 984/984 aprobadas. No se relajó la política TLS.

## 5. Despliegue y restauración

Docker build desde lockfile: 134.1 s. Siete servicios (seis persistentes/en ejecución, migrate exit 0). Cuatro healthy, worker/gateway running. Único puerto publicado 127.0.0.1:3443; cuatro contenedores previos preservados. Smoke HTTPS verifica CA local, web, API, cookie Secure/HttpOnly/SameSite, CSRF, publicación y ejecución Start→End, analytics y logout. No es una nueva prueba Chromium. El ensayo de recuperación posterior: 35,414 bytes, 11 tablas, 16 filas, ocho migraciones, una ejecución completada y dos pasos, todas las huellas iguales y origen intacto. SHA-256 del dump `15a15cdfca8153fddd169f432d07e30f9d9841cda6a85d64c6e76d54bc701a8d`. Las tablas Api, ApiEndpoint y Credential estaban vacías. No se verificó restauración de secretos cifrados, Redis, CA o recuperación integral. Evidencia detallada en DEPLOYMENT.md y QA_RELEASE_VALIDATION.md.

## 6. Trazabilidad de alcance

| Capacidad de propuesta | Evidencia |
|---|---|
| Gestión y acceso de usuarios | Identity API y E2E 1 |
| Administración de APIs | E2E 2 y CRUD |
| Configurar y probar endpoints | E2E 2; integraciones HTTP/PostgreSQL |
| Diseño visual | E2E 3, validación de grafo y persistencia direccional |
| Datos entre nodos | Contratos/referencias y casos del engine |
| Validación | Graph validator, revisión y publicación |
| Motor | Condiciones y ejecución snapshot, E2E 3 |
| Procesamiento asíncrono | Redis/BullMQ, worker y smoke Docker |
| Errores/reintentos | Integraciones de recuperación, engine y TLS |
| Historia y observabilidad | E2E 3, API de analytics, historial de pasos |
| Pruebas y validación | Regresión, CI, smoke, restauración; evaluación independiente pendiente |

## 7. Evidencia pendiente y límites

No hay resultados de encuesta ni evaluación independiente suministrados en esta entrega técnica. No inventar satisfacción, productividad, aceptación ni ahorro de tiempo. El protocolo DEMO_AND_ACCEPTANCE.md permite recopilar observaciones posteriormente. La aprobación institucional, resultados de investigación, guía completa y rúbrica requieren fuentes reales. La entrega es local y controlada; publicarla exige hardening adicional. No afirmar cero riesgos por auditoría de dependencias sin advisories.
