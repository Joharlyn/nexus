# Nexus

**Visual API orchestration and workflow execution platform** · Trabajo de Grado, ITLA · Joharlyn Steven González Zabala

Nexus permite centralizar APIs REST, probar endpoints, diseñar flujos visuales con intercambio de datos y condiciones, publicar versiones, ejecutarlas de forma asíncrona y consultar su historial y métricas. Los recursos se organizan en espacios de trabajo autenticados.

## Estado de entrega

Implementación funcional y visual completada dentro del alcance V1. Checkpoint técnico `147366c` (7 de diciembre de 2026): despliegue Docker HTTPS local y recuperación lógica de PostgreSQL verificados. QA `fbf3dcb`, despliegue `147366c` y documentación `15cfb15` aprobados en CI Linux; diez ejecuciones consecutivas exitosas según la captura del 7 de diciembre. Versión de entrega académica prevista: `v1.0.0`. Consulte [notas de versión](docs/RELEASE_NOTES.md). 957 casos regulares, 19 integraciones controladas y 6 escenarios Chromium aprobados en distintas ejecuciones (982 casos distintos controlados); 2 diagnósticos externos separados. No constituye certificación de producción ni evaluación independiente de usuarios. Consulte [evidencias QA](docs/QA_RELEASE_VALIDATION.md).

## Inicio rápido — entrega local

Requisitos: Git, Node 24.21.0, Docker Desktop con contenedores Linux y Compose v2, conexión para construir la imagen y espacio en disco. Desde la raíz:

```sh
node scripts/release-compose.cjs init
node scripts/release-compose.cjs up
node scripts/release-compose.cjs smoke
node scripts/release-compose.cjs status
```

Entrada HTTPS: `https://localhost:3443`. El smoke verifica TLS mediante la CA local y crea datos sintéticos exclusivamente en la base de entrega. Para usar el navegador, configure confianza en esa CA solo en un entorno de prueba autorizado; no ignore advertencias de certificados. Consulte [despliegue](docs/DEPLOYMENT.md) antes de instalar. Conserve `.env.release` de forma privada; no regenere claves ni elimine volúmenes. Detenga la entrega con `node scripts/release-compose.cjs down` (conserva volúmenes).

## Desarrollo y QA

La [guía de instalación local](docs/LOCAL_SETUP.md) detalla las variables, migraciones y bases aisladas. El entorno de desarrollo usa `http://localhost:3000` y `http://localhost:3001`. Instale con `pnpm install --frozen-lockfile`, genere y compile con `pnpm run build`. Aplique las migraciones explícitamente sobre la base correcta antes de ejecutar los servicios. Use `pnpm run dev:web`, `pnpm run dev:api` y `pnpm run dev:worker` en terminales separadas. `pnpm run verify` requiere la base de pruebas dedicada migrada; `pnpm run test:e2e` provisiona otros contenedores desechables y requiere Chromium, compilación local y puertos libres. No ejecute pruebas sobre datos reales.

## Arquitectura

Monorepo pnpm: Next.js/React y React Flow (`apps/web`), NestJS (`apps/api`), worker BullMQ (`apps/worker`), paquetes compartidos `database`, `execution-engine` y `secure-http`. TypeScript 6.0.3, Node 24.21.0, pnpm 12.8.1, Prisma 7.10.1, PostgreSQL 17 y Redis 7. En la entrega, Caddy termina TLS y enruta `/backend/*` a la API. JWT de 15 minutos, cookie HttpOnly y protección CSRF; secretos de credenciales cifrados mediante AES-256-GCM. No se exponen los puertos de datos al host en el despliegue de entrega.

## Documentación de entrega

| Documento | Contenido |
|---|---|
| [Manual de usuario](docs/USER_MANUAL.md) | Registro, APIs, endpoints, credenciales, workflows, ejecuciones, métricas y configuración |
| [Manual técnico](docs/TECHNICAL_MANUAL.md) | Arquitectura, ejecución, seguridad, mantenimiento y verificación |
| [Modelo y diccionario de datos](docs/DATA_MODEL.md) | Relaciones, campos, tipos, restricciones y migraciones |
| [Instalación y despliegue](docs/DEPLOYMENT.md) | HTTPS local, servicios, respaldo y restauración |
| [API](docs/API_DOCUMENTATION.md) · [OpenAPI 3.1](docs/openapi.json) | 37 operaciones, 24 rutas, 58 esquemas |
| [Informe de validación](docs/RELEASE_EVIDENCE.md) | Resultados medidos, trazabilidad y límites |
| [Demostración y aceptación](docs/DEMO_AND_ACCEPTANCE.md) | Recorrido reproducible y protocolo pendiente para evaluadores |
| [Roadmap](docs/ROADMAP.md) · [Trazabilidad académica](docs/ACADEMIC_TRACEABILITY.md) | Evolución y evidencias históricas |

**Alcance:** APIs REST HTTP/HTTPS, JSON y flujos acíclicos; no es un API gateway público, una plataforma de código arbitrario ni un conector universal SOAP/GraphQL/gRPC. No se afirma escalabilidad de producción, recuperación integral de infraestructura ni aceptación institucional.
