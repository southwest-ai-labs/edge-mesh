# Consumidores de `@swal/edge-mesh` — qué copia usa cada uno

> Foto 2026-12-11, tras la genericidad (0.2.0 local, sin publicar aún).
> El núcleo es solo mecanismo P2P genérico; el dominio vive en los paquetes
> destino (`@orionhealth/malla-medica`, `@swal/gos-client`,
> `@swal/maloca-bridge`, `@swal/maloca-mesh`, `@worldexams/salones-examen`).

| Consumidor | Fuente de la dependencia | Superficie que usa |
|---|---|---|
| `hosteler-ia` (vía `local-node`) | `file:` → `cores/edge-mesh` | `./web`, `./web/trust` (y `local-node`: `./web/oplog`, `./web/merge`) |
| `cores/swal-app-template/packages/local-node` | `file:` | `./web`, `./web/trust`, `./web/oplog`, `./web/merge` |
| `gara-g` (`app-pwa`) | npm `^0.1.1` (publicada) | Rutas profundas de `dist/` (`protocol`, `identity`, `transport/{memory,peerjs,types}`, `types`) vía alias `edge-mesh-dist`. Migración pendiente a los subpaths `./protocol` `./identity` `./types` `./transport` cuando publique 0.2.0 |
| `worldexams/saberparatodos` | `file:` → core local (interino hasta publicar) | Raíz `EdgeMesh`/`NodoId` + `@worldexams/salones-examen` (`file:`) |
| `@worldexams/salones-examen` | `file:` → core local | Raíz (`ChatChannel`, `EdgeMesh`, `YjsAdapter`, `generarId`), `./types` |
| `@swal/gos-client` (GOS) | `file:` → core local | Raíz (`EdgeMesh`, `PresenceManager`) |
| `@swal/gos-client` (copia vendorizada en hosteler-ia) | `file:../cores/gos-client` | Contrato GOS **sin** `mesh-bridge` ni dependencia edge-mesh (snapshot vendorizado previo al traslado) |
| `@orionhealth/malla-medica` | `file:` → core local | `./identity`, `./types`, `./protocol` |
| `@swal/maloca-bridge` | `file:` → core local | Raíz (`EdgeMesh`), `./identity`, `./types`, `./transport` (solo mocks en tests) |
| `@swal/maloca-mesh` | `file:` → core local | Raíz, `./types`, `./identity`, `./trust`, `./protocol`, `./node-memory` |
| `@swal/edge-mesh-react` (in-repo) | peer `^0.2.0` | Raíz (tipo `EdgeMesh`) |

No consumidores (copias separadas, no siguen a este core):

- `apps/shelf` — fork propio `packages/edge-mesh` (workspace), con su extraido `@shelf/maloca-bridge`.
- `apps/maloca/packages/edge-mesh` — fork vendored sin imports desde su propia app; convive con los
  paquetes `maloca-bridge`/`maloca-mesh`, que dependen del core real.
- `biohuman` — declara la dep pero no tiene imports activos del paquete.

Al publicar 0.2.0: `gara-g` y `saberparatodos` deben pasar a la versión de registro
(`^0.2.0`) y los `file:` destino migrar a esa misma versión; los casts transitorios
ya retirados en saberparatodos se verificaron con la copia local única.
