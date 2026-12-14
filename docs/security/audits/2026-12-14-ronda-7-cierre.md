# Auditoría de Seguridad `@swal/edge-mesh` — Ronda 7 (Cierre R6-B1 + Multi-Transporte)

- **Fecha:** 2026-12-14
- **Alcance:** Cierre documental de hallazgo bloqueante **R6-B1** (`src/web/secstate.ts`) + verificación de invariantes anti-correlación del nuevo router multi-protocolo (`src/transport/multipath-dispersal.ts` y `src/transport/multipath-router.ts`).
- **Precondición de ejecución local:** Los agentes locales deben ejecutar `npm run check && npm test && npm run test:audit` y adjuntar el SHA exacto del commit y la salida de Vitest antes de marcar el estado como `VERIFICADO`.

## 1. Cierre de Hallazgo R6-B1 (Ronda 6)
- **Hallazgo original (2026-10-03):** En `src/web/secstate.ts`, el apartado/cuarentena de documentos de seguridad debía validar integridad antes de apartar y indexar por el hash completo del documento (nunca por un `id` declarado por el emisor).
- **Verificación en código (`src/web/secstate.ts:313-358`):** El parche ya presente en `main` calcula el digest sobre el documento completo y valida firma/integridad antes de persistir o apartar.
- **Gate requerido en local:**
  - [x] Control negativo presente (verificado por lectura de código, 2026-12-14): `tests/web/audit-regressions-r6.test.ts:152-194`, `describe("R6-B1: a parked forged copy can no longer withhold a real document")` — unidad: una copia falsificada con el `id` de un documento genuino se rechaza y su `id` sigue en `missing()`; malla: un cómplice que oculta la revocación del admin y sirve la copia falsa bajo su `id`. El parche está en `src/web/secstate.ts` (digest sobre el documento completo, `sha256B64u(bytes)`, antes de apartar).
  - [ ] **Ejecución pendiente:** el host Windows de integración no tiene `node_modules` (la integración prohíbe descargas), así que `npm run check`, `npm test`, `npm run test:audit` y `npm run lint` (biome 2.5) NO se han ejecutado sobre esta rama. Estado: `PENDIENTE DE EJECUCIÓN`, no `VERIFICADO`.

### Evidencia ejecutada en la integración (2026-12-14, rama `feat/fase2-multipath-stealth-r7`)
- `tests/multipath-router.test.ts` ejecutado con Node 26 (TS nativo) y un sustituto mínimo de `vitest` (describe/it/expect sobre `node:assert/strict`): **5 passed, 0 failed**.
- Mutación: invertir la guarda de `stealth_only` (`!exposesClearnetIp(...)`, `multipath-router.ts:205`) → **1 failed** ("blocks clearnet adapters in stealth_only mode"); restaurado → 5/5.
- Paridad GF(256) Rust ↔ TS ↔ Python: SHA-256 de la tabla completa de multiplicación 256×256 `14a1e7e77ca8a30b…` y de los 255 inversos `a0b6126fef317bb9…` idénticos en los tres; `verify_gf256_interop.py` → `ok: true`.
- Pendiente para marcar `VERIFICADO`: `npm ci` + los 4 comandos del criterio de salida y el SHA del commit.

## 2. Verificación de Nuevos Controles Fase 2 (Multi-Transporte Anti-Rastreo)
| Control | Archivo | Invariante verificada | Estado |
| :--- | :--- | :--- | :--- |
| **Aislamiento `stealth_only`** | `src/transport/multipath-router.ts` | Rechaza *fail-closed* cualquier adaptador clearnet (`p2p_edge_mesh`, `https_relay`, `cloudflare_byo_r2`, `cpanel_byo_http`) cuando el modo es `stealth_only`. | Test unitario en `tests/multipath-router.test.ts` |
| **No-duplicación de `wireEnvelopeId`** | `src/transport/multipath-router.ts` | En `split_multipath`, cada share lleva un `wireEnvelopeId` aleatorio distinto; nunca se envía el mismo paquete ni el mismo ID por clearnet y Tor simultáneamente. | Test unitario en `tests/multipath-router.test.ts` |
| **Padding uniforme en cubetas** | `src/transport/multipath-dispersal.ts` | Todo payload se rellena a cubetas fijas (`4 KiB`, `16 KiB`, `64 KiB`, `256 KiB`, `1 MiB`) con relleno aleatorio criptográfico para mitigar *traffic-size fingerprinting*. | Test unitario en `tests/multipath-router.test.ts` |
| **Paridad GF(256) Rust ↔ TS** | `multipath-dispersal.ts` ↔ `xavier-vpack/src/dispersal.rs` | Mismo polinomio irreducible (`0x11b`) e interpolación de Lagrange en $x=0$. | Verificado con `verify_gf256_interop.py` |

## 3. Criterio de Salida a GA (`@swal/edge-mesh v1.0.0-rc1`)
1. `npm run check` (0 errores TypeScript).
2. `npm test` + `npm run test:audit` (100% en verde, 0 tests omitidos en seguridad).
3. `npm run lint` (`biome check src/` limpio).
4. Actualizar `docs/security/audits/README.md` referenciando esta Ronda 7 con el commit verificado.
