# Nexus v1.0.0 — Academic release

Primera versión de entrega técnica del Trabajo de Grado del Instituto Tecnológico de las Américas (ITLA). Autor: Joharlyn Steven González Zabala. Alcance: integración y orquestación de APIs REST mediante workflows visuales acíclicos, HTTP/HTTPS y JSON.

## Funcionalidades

- Identidad, sesiones protegidas, workspaces y configuración de cuenta.
- Registro de APIs y endpoints, pruebas HTTP y credenciales cifradas (API Key, Bearer y Basic).
- Editor visual, validación estructural, borradores, publicación de versiones, referencias dinámicas y lógica condicional.
- Procesamiento asíncrono con BullMQ/Redis, worker independiente, reintentos GET acotados, historial de ejecuciones y métricas.
- Despliegue local Docker mediante Caddy HTTPS y recuperación lógica PostgreSQL verificada.

## Evidencias

- 982 casos controlados distintos aprobados en diferentes ejecuciones: 957 regulares, 19 integraciones independientes controladas y 6 escenarios Chromium. Dos diagnósticos externos separados; no se afirma 984/984 aprobadas.
- Cobertura de líneas de la API: 86.63 %. OpenAPI: 37 operaciones, 24 rutas y 58 esquemas.
- Diez ejecuciones CI consecutivas verdes observadas hasta `15cfb15` (7 de diciembre de 2026 AST); no equivalen a diez ejecuciones de toda la suite E2E/Docker.
- HTTPS local validado y restauración lógica con 11/11 tablas coincidentes y ocho migraciones preservadas.
- Cuatro alertas GitGuardian revisadas (dos falsos positivos y dos fixtures sintéticos), atendidas según confirmación del operador; no auditoría integral de secretos.

## Instalación y documentación

Consultar [README](../README.md), [despliegue](DEPLOYMENT.md), [manual de usuario](USER_MANUAL.md), [manual técnico](TECHNICAL_MANUAL.md), [modelo de datos](DATA_MODEL.md) e [informe de pruebas](RELEASE_EVIDENCE.md). La instalación requiere Docker con contenedores Linux y Node para los scripts de operación. La entrada local es `https://localhost:3443`. Generar claves propias con el procedimiento documentado y conservarlas fuera de Git. No confiar en certificados de prueba ni omitir la validación TLS.

## Límites y pendientes

Versión académica local, no certificación para producción pública. Evaluación independiente con usuarios y revisión/aprobación institucional pendientes. Rendimiento medido en entorno local acotado; no garantiza escalabilidad de producción. Restauración lógica de un conjunto sintético pequeño, no recuperación integral de Redis, CA y claves ni de credenciales cifradas pobladas. No soporte para SOAP, GraphQL, gRPC, código arbitrario ni API gateway público. El documento académico y cualquier material con datos privados se gestionan por separado; no incluir dumps, archivos `.env` ni claves reales en los artefactos de distribución.
