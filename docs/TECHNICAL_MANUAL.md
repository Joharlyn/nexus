# Nexus — Manual técnico

**Referencia de implementación:** `147366ce270ec536b78e5f59f73c2d55aebd5a42` · ITLA · Joharlyn Steven González Zabala · 7 de diciembre de 2026

## 1. Objetivo y estructura

Nexus centraliza el registro de APIs REST y la configuración, ejecución y observación de workflows. Es un monorepo TypeScript con frontend, API modular y worker independiente. El servidor valida y autoriza; el frontend no es una frontera de seguridad. La fuente de verdad de las ejecuciones es PostgreSQL; Redis transporta trabajos, no sustituye el historial persistido.

| Componente | Directorio | Responsabilidad |
|---|---|---|
| Web | `apps/web` | Next.js 16.4.5, App Router, React, Tailwind, React Flow, sessionFetch y editor visual |
| API | `apps/api` | NestJS 12.6.3, controladores REST, DTO, autorización y persistencia |
| Worker | `apps/worker` | BullMQ, adquisición atómica, interpretación de grafos y persistencia de resultados |
| Database | `packages/database` | Cliente generado Prisma 7.10.1 y adaptadores |
| Execution engine | `packages/execution-engine` | Contratos de grafo, referencias, condiciones, reintentos y cifrado server-side |
| Secure HTTP | `packages/secure-http` | Política de destinos, resolución DNS, transporte y límites de recursos |
| Datos | PostgreSQL 17 | Diez tablas funcionales, relaciones, restricciones y snapshots |
| Cola | Redis 7 | Cola `nexus-workflow-executions`, entrega asíncrona |
| Gateway | Caddy 2 | Terminación TLS y proxy inverso local |

La compilación raíz genera Prisma y construye database → execution-engine → secure-http → worker → api → web. La instalación se basa en `pnpm-lock.yaml`, Node 24.21.0, pnpm 12.8.1, TypeScript 6.0.3. No modifique migraciones aplicadas ni el cliente generado manualmente.

## 2. Arquitectura de despliegue

```mermaid
flowchart TB
    B[Browser HTTPS localhost:3443] --> G[Caddy gateway]
    G -->|Web routes| W[Next.js web:3000]
    G -->|/backend prefix stripped| A[NestJS API:127.0.0.1:3001]
    A --> P[(PostgreSQL 17)]
    A --> R[(Redis 7 / BullMQ)]
    R --> K[Execution worker]
    K --> P
    A -->|Secure HTTP endpoint test| E[Public REST APIs]
    K -->|Secure HTTP execution| E
    M[Prisma migrate: one shot] --> P
```

En Compose, API comparte el namespace de red del gateway; Caddy alcanza el listener loopback sin publicar API al host. Web y datos no publican puertos en entrega. El proceso de migración finaliza con código 0 antes de arrancar API y worker. Cuatro volúmenes persistentes: PostgreSQL, Redis y datos/config de Caddy. Desarrollo, QA y entrega tienen recursos separados. Consulte `compose.release.yml`, `Dockerfile.release`, `deploy/Caddyfile.release` y DEPLOYMENT.md.

## 3. Módulos de negocio

| Módulo NestJS | Dominio | Operaciones |
|---|---|---|
| Identity / Workspace | Cuenta y membresía | Registro transaccional, login/session/logout, perfil, ajustes de nombre |
| ApiRegistry | Catálogo | CRUD APIs/endpoints, defaults, test explícito de endpoint |
| Credentials | Secretos | Crear, listar metadatos, reemplazar, eliminar con scope y rol |
| Workflow | Diseño | CRUD de recursos, validación, guardar con revisión, publicar y copiar borrador |
| Execution | Orquestación | Crear ejecución y pasos, enqueue, consultar historial/detalle |
| Observability | Métricas | Agregados por workspace, ventanas UTC, intentos y cobertura |
| Prisma | Persistencia | Cliente y ciclo de vida de conexión |

La API está documentada en `openapi.json` (OpenAPI 3.1): 37 operaciones, 24 rutas y 58 esquemas. Es un contrato estático; no hay Swagger UI montado. La raíz Hello World no es una comprobación de readiness. Para cambios de contrato actualice controladores, DTOs, tests, especificación e inventario en conjunto.

## 4. Ciclo de ejecución y consistencia

```mermaid
sequenceDiagram
    participant U as Web
    participant A as API
    participant P as PostgreSQL
    participant Q as Redis/BullMQ
    participant W as Worker
    participant X as API externa
    U->>A: POST executions (published version ID)
    A->>P: Validar y persistir snapshot y pasos PENDING
    A->>Q: Enqueue execution ID
    A-->>U: 201 persisted execution
    Q->>W: Deliver job
    W->>P: Conditional claim PENDING → RUNNING
    W->>X: HTTP según grafo y política
    X-->>W: Respuesta o error
    W->>P: Resultados, intentos y estado terminal
    U->>A: GET execution detail
    A->>P: Scoped read
    A-->>U: Estado y pasos
```

La validación del grafo exige un Start, al menos un End, IDs únicos, aristas válidas, ausencia de ciclos, alcanzabilidad y sin ramas muertas. Los nodos soportados son Start, HTTP Request, Condition y End. Condition acepta seis operadores (eq, neq, gt, gte, lt, lte), operandos escalares o referencias exactas, comparación sin coerción y dos ramas. El contexto de ejecución solo entrega salidas de ancestros disponibles. Las referencias no se evalúan recursivamente ni permiten código arbitrario. Los pasos omitidos conservan estado y motivo; una rama FALSE válida no falla.

El workflow tiene un borrador editable y publicaciones inmutables. `revision` y `expectedRevision` permiten actualización compare-and-set; la publicación verifica la revisión exacta. SQL aplica unicidad parcial para un borrador por workflow. No reescribir snapshots históricos ni inferir estado antiguo a partir del estado actual de una versión. La creación de ejecución valida nuevamente versión publicada, referencias, scope y configuración. No se reintentan automáticamente las escrituras HTTP: GET puede activar una política acotada; los intentos se persisten antes de la siguiente espera. La revocación se reevalúa en cada intento autenticado.

La adquisición atómica evita procesamiento duplicado de una misma ejecución en los escenarios ensayados. Una caída de cola puede compensarse marcando ejecución FAILED/pasos SKIPPED cuando se confirma ausencia de entrega. Un resultado ambiguo conserva el ID y exige inspección; no repetir automáticamente POST. La reconciliación de PENDING/RUNNING es explícita y conservadora, con comprobación de cola, antigüedad y compare-and-set transaccional. Un worker interrumpido después de un POST puede dejar resultado remoto desconocido; nunca afirmar exactamente una vez en todos los casos ni reenviar para resolver incertidumbre. Véase EXECUTION_RELIABILITY.md y código de mantenimiento del worker.

## 5. Seguridad y límites

| Control | Implementación y alcance |
|---|---|
| Identidad | bcryptjs, mínimo 8 caracteres y máximo 72 bytes UTF-8; JWT 15 min; login con rate limit |
| Sesión | HttpOnly, SameSite=Strict, Secure y prefijo `__Host-` en HTTPS; encabezado `X-Nexus-Session: 1` y Origin autorizado; sin token en localStorage |
| Acceso | Workspace derivado de membresía por servidor; OWNER para secretos, cambio de origen y eliminación de API, edición de nombre de workspace |
| Secretos | AES-256-GCM, nonce 12 bytes, tag 16 bytes, AAD vincula credential/workspace/API/origen/tipo; clave compartida API/worker de 32 bytes, Base64 canónica |
| Egress | HTTP/HTTPS públicos, DNS validado para todas las respuestas, conexión fijada a IP, SNI/hostname original, TLS verificado; bloqueo destinos privados/especiales, redirecciones prohibidas |
| Recursos | 1 MiB cuerpo codificado, 2 MiB decodificado, timeout incluye consumo del cuerpo; límites por respuesta, no presupuesto global |
| Diagnóstico | Errores filtrados, sin secretos en metadatos; salida autenticada filtrada de valores conocidos; no garantiza descubrir todo secreto introducido en campos ordinarios |
| Test endpoint | Una solicitud; sin retry ni historia de ejecuciones; confirmación no GET; límites por proceso (1 usuario, 2 workspace, 8 global) |

La clave de cifrado no se rota automáticamente; no sustituirla en una instalación con datos. El logout invalida la cookie en el navegador, no revoca globalmente JWT copiados antes de expirar. La excepción local de pruebas HTTP solo funciona con flags explícitos no productivos y origen exacto 127.0.0.1:4100; no habilitar en entrega. El TLS del gateway no sustituye el TLS de destinos remotos. La política de aplicación no sustituye firewall/egress de infraestructura. No confiar en `X-Forwarded-For` sin política de proxy; en entrega el rate limit agrupa por proxy. Las medidas verificadas son locales, no auditoría de penetración, WCAG completo ni garantía de ausencia de vulnerabilidades.

## 6. Datos y observabilidad

Consulte DATA_MODEL.md para relaciones, tipos y constraints. El Dashboard usa GET `/observability/summary?range=7d|30d|90d`, agregados scoped, UTC y ventana inclusiva/exclusiva por creación. La tasa terminal es COMPLETED/(COMPLETED+FAILED); null sin terminales. Los tiempos sin medida quedan nulos, no cero. Retry analytics distingue intentos persistidos de historias ausentes/inválidas, sin cargar secretos o cuerpos en agregados. El detalle de ejecución conserva el snapshot; la interfaz consulta periódicamente los estados, sin WebSocket obligatorio.

## 7. Operación y verificación

- Instalación limpia, migraciones y configuración: LOCAL_SETUP.md (desarrollo) y DEPLOYMENT.md (entrega). Conserve las variables de entorno originales. No use `docker compose down -v`, `prisma migrate reset` ni `db push` sobre datos que deban mantenerse.
- Para entrega: `node scripts/release-compose.cjs status`, `smoke`, `down`, `up`. Smoke crea una cuenta y flujo sintéticos nuevos; no usar repetidamente con datos de producción. El estado healthy de cuatro servicios, worker/gateway en ejecución y migración exit 0 son esperados.
- Verifique build/QA con `pnpm run verify` sobre el target aislado; el runner `pnpm run test:e2e` crea su propio PostgreSQL/Redis y upstream local. CI ejecuta instalación congelada, inventario OpenAPI, migraciones, verify, recuento/no skips, cinco pruebas TLS/lifecycle y revisión del árbol. No ejecuta automáticamente todos los E2E ni Docker release. Vea RELEASE_EVIDENCE.md.
- Para incidencias, inspeccione logs limitados de servicios afectados; no envíe `docker compose config` ni `.env`. Redacte valores de negocio, credenciales y tokens. Si el error es de certificado, conserve verificación y diagnostique DNS, conectividad y causa TLS por separado.
- Respaldo: `node scripts/release-backup.cjs` con entrega inactiva (sin modificaciones ni ejecuciones). Crea dump privado, restaura en contenedor aislado sin red, compara conteos y SHA-256 por tabla, elimina solo su propio contenedor. Retenga dump y clave original en almacenamiento protegido. No restaure en origen ni reenvíe trabajos históricos. El ensayo no abarca Redis, CA, roles ni recuperación de secretos cifrados.

## 8. Mantenimiento y límites de evolución

Mantener el lockfile, contratos compartidos, pruebas y documentos sincronizados. Revisar dependencias, riesgos y parches sin actualizaciones masivas no verificadas. Para publicar en Internet: dominio real y certificado confiable, aislamiento de red y firewall egress, segmentación, límites globales y por usuario detrás de proxy, gestión/rotación de claves, observabilidad de infraestructura, backups y restauración de secretos/colas, carga con datos representativos y aceptación de usuarios. V1 no incorpora recuperación automática, alta disponibilidad, publicación SaaS, ejecución de scripts arbitrarios o protocolos ajenos a REST. La validación independiente y la aprobación académica se deben registrar con evidencia real.
