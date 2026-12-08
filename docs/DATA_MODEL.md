# Nexus — Modelo entidad-relación y diccionario de datos

Referencia: `apps/api/prisma/schema.prisma` y ocho migraciones en checkpoint `147366c`. Diez modelos de negocio; `_prisma_migrations` es una tabla de infraestructura mantenida por Prisma. Los campos de relación virtuales de Prisma no se enumeran como columnas SQL. `String` corresponde a texto, `Int` a entero, `DateTime` a fecha/hora y `Json` a JSONB en PostgreSQL. `?` indica campo opcional/nullable. Los valores `cuid()` y `@updatedAt` son mecanismos de Prisma; no suponer que son defaults SQL.

## 1. Relaciones

```mermaid
erDiagram
    User ||--o{ WorkspaceMember : membership
    Workspace ||--o{ WorkspaceMember : includes
    Workspace ||--o{ Api : owns
    User ||--o{ Api : creates
    Api ||--o{ ApiEndpoint : exposes
    Api ||--o{ Credential : scopes
    Workspace ||--o{ Workflow : owns
    User ||--o{ Workflow : creates
    Workflow ||--o{ WorkflowVersion : versions
    User ||--o{ WorkflowVersion : creates
    Workspace ||--o{ WorkflowExecution : records
    Workflow o|--o{ WorkflowExecution : historical_link
    WorkflowVersion o|--o{ WorkflowExecution : source_version
    User o|--o{ WorkflowExecution : triggers
    WorkflowExecution ||--o{ WorkflowExecutionStep : contains
```

Credential referencia la pareja única `(Api.id, Api.workspaceId)` mediante `(apiId, workspaceId)`; no existe una FK directa adicional a Workspace. Las relaciones opcionales de ejecución permiten conservar snapshots cuando la FK es nula. La política de aplicación restringe eliminación de workflows publicados o con historial.

## 2. Enumeraciones

| Tipo | Valores |
|---|---|
| `WorkspaceRole` | `OWNER`, `MEMBER` |
| `HttpMethod` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` |
| `CredentialKind` | `apiKey`, `bearerToken`, `basicAuth` |
| `WorkflowVersionStatus` | `DRAFT`, `PUBLISHED` |
| `ExecutionStatus` | `PENDING`, `RUNNING`, `COMPLETED`, `FAILED` |
| `ExecutionStepStatus` | `PENDING`, `RUNNING`, `SUCCESS`, `FAILED`, `SKIPPED` |

## 3. Diccionario de columnas

### User

Identidad de cuenta.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `name` | `String` | — | Nombre visible |
| `email` | `String` | `@unique` | Correo de cuenta, único |
| `passwordHash` | `String` | — | Hash de contraseña; no se devuelve al cliente |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

### Workspace

Espacio aislado de recursos.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `name` | `String` | — | Nombre visible |
| `slug` | `String` | `@unique` | Identificador único legible del workspace |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

### WorkspaceMember

Vínculo usuario–workspace y rol.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `userId` | `String` | — | FK a User |
| `workspaceId` | `String` | — | Identificador de workspace; FK directa o parte de FK compuesta |
| `role` | `WorkspaceRole` | `@default(MEMBER)` | Rol de membresía |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |

Restricciones/índices: `@@unique([userId, workspaceId])`, `@@index([userId])`, `@@index([workspaceId])`.

Relaciones declaradas:
- `user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)`
- `workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)`

### Api

Registro de API externa.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `name` | `String` | — | Nombre visible |
| `baseUrl` | `String` | — | Origen y ruta base registrados |
| `description` | `String?` | — | Descripción opcional |
| `workspaceId` | `String` | — | Identificador de workspace; FK directa o parte de FK compuesta |
| `createdById` | `String` | — | FK al usuario creador |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

Restricciones/índices: `@@unique([id, workspaceId])`, `@@index([workspaceId])`, `@@index([createdById])`.

Relaciones declaradas:
- `workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)`
- `createdBy User      @relation("ApiCreatedBy", fields: [createdById], references: [id])`

### Credential

Secreto cifrado vinculado a API y origen.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id` | Identificador de registro |
| `name` | `String` | — | Nombre visible |
| `kind` | `CredentialKind` | — | Tipo de credencial |
| `workspaceId` | `String` | — | Identificador de workspace; FK directa o parte de FK compuesta |
| `apiId` | `String` | — | Identificador de API; FK simple o parte de FK compuesta |
| `origin` | `String` | — | Origen canónico autorizado |
| `encryptedSecret` | `Json` | — | Envelope cifrado AES-256-GCM; dato privado |
| `revision` | `Int` | `@default(1)` | Control de revisión para operaciones concurrentes |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

Restricciones/índices: `@@index([workspaceId, apiId])`.

Relaciones declaradas:
- `api Api @relation(fields: [apiId, workspaceId], references: [id, workspaceId], onDelete: Cascade, onUpdate: Restrict)`

### ApiEndpoint

Ruta y configuración estática de una API.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `name` | `String` | — | Nombre visible |
| `method` | `HttpMethod` | — | Método HTTP |
| `path` | `String` | — | Ruta relativa del endpoint |
| `description` | `String?` | — | Descripción opcional |
| `requestConfig` | `Json?` | — | Defaults estáticos opcionales; JSON |
| `apiId` | `String` | — | Identificador de API; FK simple o parte de FK compuesta |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

Restricciones/índices: `@@unique([apiId, method, path])`, `@@index([apiId])`.

Relaciones declaradas:
- `api Api @relation(fields: [apiId], references: [id], onDelete: Cascade)`

### Workflow

Recurso de diseño visual.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `name` | `String` | — | Nombre visible |
| `description` | `String?` | — | Descripción opcional |
| `workspaceId` | `String` | — | Identificador de workspace; FK directa o parte de FK compuesta |
| `createdById` | `String` | — | FK al usuario creador |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

Restricciones/índices: `@@index([workspaceId])`, `@@index([createdById])`.

Relaciones declaradas:
- `workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)`
- `createdBy User      @relation("WorkflowCreatedBy", fields: [createdById], references: [id])`

### WorkflowVersion

Definición versionada, revisión y publicación.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `workflowId` | `String` | — | FK a workflow; opcional en ejecución histórica |
| `createdById` | `String` | — | FK al usuario creador |
| `version` | `Int` | — | Número de versión por workflow |
| `status` | `WorkflowVersionStatus` | `@default(DRAFT)` | Estado según enum correspondiente |
| `schemaVersion` | `Int` | `@default(1)` | Versión del contrato de grafo |
| `revision` | `Int` | `@default(0)` | Control de revisión para operaciones concurrentes |
| `definition` | `Json` | — | Grafo JSON (snapshot independiente en ejecución) |
| `publishedAt` | `DateTime?` | — | Fecha de publicación, nula en borrador |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

Restricciones/índices: `@@unique([workflowId, version])`, `@@index([workflowId])`, `@@index([createdById])`, `@@index([workflowId, status])`.

Relaciones declaradas:
- `workflow  Workflow @relation(fields: [workflowId], references: [id], onDelete: Cascade)`
- `createdBy User     @relation("WorkflowVersionCreatedBy", fields: [createdById], references: [id])`

### WorkflowExecution

Instancia ejecutada y snapshot.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `workflowId` | `String?` | — | FK a workflow; opcional en ejecución histórica |
| `workflowVersionId` | `String?` | — | FK opcional a versión ejecutada |
| `workspaceId` | `String` | — | Identificador de workspace; FK directa o parte de FK compuesta |
| `triggeredById` | `String?` | — | FK opcional a usuario iniciador |
| `status` | `ExecutionStatus` | `@default(PENDING)` | Estado según enum correspondiente |
| `definition` | `Json` | — | Grafo JSON (snapshot independiente en ejecución) |
| `input` | `Json?` | — | Entrada persistida opcional |
| `output` | `Json?` | — | Salida persistida opcional |
| `error` | `String?` | — | Diagnóstico persistido opcional |
| `startedAt` | `DateTime?` | — | Inicio de proceso o paso |
| `finishedAt` | `DateTime?` | — | Fin de proceso o paso |
| `durationMs` | `Int?` | — | Duración medida en milisegundos; null si desconocida |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

Restricciones/índices: `@@index([workflowId])`, `@@index([workflowVersionId])`, `@@index([workspaceId])`, `@@index([triggeredById])`, `@@index([workspaceId, status])`, `@@index([createdAt])`.

Relaciones declaradas:
- `workflow        Workflow?        @relation(fields: [workflowId], references: [id], onDelete: SetNull)`
- `workflowVersion WorkflowVersion? @relation(fields: [workflowVersionId], references: [id], onDelete: SetNull)`
- `workspace       Workspace        @relation(fields: [workspaceId], references: [id], onDelete: Cascade)`
- `triggeredBy     User?            @relation("ExecutionTriggeredBy", fields: [triggeredById], references: [id], onDelete: SetNull)`

### WorkflowExecutionStep

Evidencia de cada nodo ejecutado.

| Campo | Tipo Prisma | Atributos Prisma | Significado |
|---|---|---|---|
| `retryAttempts` | `Json?` | — | Historial JSON de intentos HTTP, opcional |
| `id` | `String` | `@id @default(cuid())` | Identificador de registro |
| `executionId` | `String` | — | FK a ejecución |
| `nodeId` | `String` | — | ID del nodo en la definición |
| `nodeType` | `String` | — | Tipo del nodo |
| `nodeLabel` | `String?` | — | Etiqueta histórica del nodo |
| `sequence` | `Int` | — | Orden de paso |
| `status` | `ExecutionStepStatus` | `@default(PENDING)` | Estado según enum correspondiente |
| `method` | `String?` | — | Método HTTP |
| `url` | `String?` | — | URL efectiva registrada cuando aplica |
| `statusCode` | `Int?` | — | Código HTTP cuando existe respuesta |
| `input` | `Json?` | — | Entrada persistida opcional |
| `output` | `Json?` | — | Salida persistida opcional |
| `error` | `String?` | — | Diagnóstico persistido opcional |
| `startedAt` | `DateTime?` | — | Inicio de proceso o paso |
| `finishedAt` | `DateTime?` | — | Fin de proceso o paso |
| `durationMs` | `Int?` | — | Duración medida en milisegundos; null si desconocida |
| `createdAt` | `DateTime` | `@default(now())` | Fecha de creación |
| `updatedAt` | `DateTime` | `@updatedAt` | Fecha de última actualización gestionada por Prisma |

Restricciones/índices: `@@unique([executionId, nodeId])`, `@@index([executionId])`, `@@index([executionId, sequence])`, `@@index([status])`.

Relaciones declaradas:
- `execution WorkflowExecution @relation(fields: [executionId], references: [id], onDelete: Cascade)`

## 4. Restricciones y migraciones adicionales

La migración `20261204044500_workflow_revision_and_single_draft` añade revisión no negativa y unicidad parcial del borrador por workflow. Las restricciones SQL gestionadas fuera del esquema declarativo deben preservarse. No usar `db push` como sustituto de `migrate deploy`.

| Migración | Propósito |
|---|---|
| `20261013182028_init_core` | Identidad y catálogo inicial |
| `20261111174920_add_api_endpoints` | Endpoints |
| `20261118152009_add_workflow_foundation` | Fundación de workflows |
| `20261118185044_add_execution_foundation` | Fundación de ejecuciones |
| `20261203003238_add_step_retry_attempts` | Historial de intentos |
| `20261203023548_add_credentials` | Credenciales |
| `20261203213000_add_endpoint_request_config` | Defaults de endpoints |
| `20261204044500_workflow_revision_and_single_draft` | Revisión y borrador único |

## 5. Privacidad e historial

`passwordHash` y `encryptedSecret` son privados; las proyecciones públicas excluyen esos campos. La definición de una ejecución es una copia de la versión seleccionada; no leer la definición actual como historial. JSON de entradas, salidas y URLs puede contener datos sensibles de negocio; no compartir dumps. Nulos en retryAttempts o durationMs no prueban ausencia de intentos ni duración cero. El ensayo de restauración validó los datos presentes en las 11 tablas públicas; tres tablas estaban vacías. Consulte DEPLOYMENT.md para alcance.
