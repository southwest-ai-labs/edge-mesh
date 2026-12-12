# AGENTS.md — SWAL Agent Instructions for Edge Mesh

Antes de trabajar, lee `../../AGENTS.md` (fuente única de verdad para Xavier PRE/POST, protocolo de delegación con contrato de 4 líneas, corte a 25 min, evidencia cruda y revisión adversarial).

This document specifies developer and AI agent instructions for the `@swal/edge-mesh` repository (Ring 0 core) within the SouthWest AI Labs (SWAL) ecosystem. Keep stable; modify only when required by the Commercial Quartet (`worldexams` / `saberparatodos.space` Campus #1, `hosteler-ia`, `shelf`, `gara-g`) or ecosystem security/protocol fixes.

---

## SWAL Canonical Goal

> **SWAL Mission & Goal:** To build a fully decentralized, post-quantum secure, offline-first AI & data mesh ecosystem ("SouthWest AI Labs"). All communication, CRDT synchronization, state management, and memory systems run peer-to-peer across edge nodes without cloud lock-in or centralized control.

---

## SWAL Project Map

```
@swal/edge-mesh
├── src/
│   ├── index.ts               # Canonical public entry point (re-exports core modules)
│   ├── edge-mesh.ts           # Primary EdgeMesh orchestrator class & YjsAdapter
│   ├── adapters/              # External integrations (e.g. gpu-agent)
│   ├── authz/                 # Granular capability-based namespace authorization
│   ├── chat/                  # Peer messaging primitives
│   ├── core/                  # Node lifecycle and state machine
│   ├── governance/            # Authority election, voting, failover
│   ├── identity/              # Post-Quantum Identity (ML-DSA-65 & ML-KEM-768)
│   ├── mesh/                  # Gossip sub-overlay & namespace routing
│   ├── namespaces/            # SWAL namespace parsing, IVN proofs, offers gossip
│   ├── node-memory/           # Offline-first agent memory & Xavier synchronization
│   ├── op-log/                # Append-only operation log
│   ├── presence/              # Post-quantum signed heartbeats & peer health
│   ├── protocol/              # Wire protocol definitions
│   ├── security/              # Security guards and validation
│   ├── snapshot/              # State snapshots
│   ├── storage/               # IndexedDB / InMemory persistence abstraction
│   ├── sync/                  # CRDT Sync Engine (Yjs + OpLog)
│   ├── transport/             # WebRTC / PeerJS / Node P2P transport
│   ├── trust/                 # Peer trust verification
│   ├── types/                 # Shared TypeScript types
│   └── web/                   # Browser/web entrypoints (`./web`, `./web/trust`, `./web/oplog`, `./web/merge`)
├── packages/
│   └── edge-mesh-react/       # React bindings (Provider, useEdgeMesh, useCollection)
├── docs/                      # SWAL documentation, ADRs, and SRS specifications
└── tests/                     # Unit and integration test suites
```

---

## Xavier Namespace & Mesh Integration Rules

- **Namespace Format:** All network channels MUST follow canonical SWAL namespace formatting (`swal/{appId}/{instanceId}` or `swal/{domain}/{subdomain}`). Use helper functions in `src/namespaces/index.ts` (`swalNamespace`, `parseSwalNamespace`, `namespacesAreIsolated`).
- **Xavier Pathing:** Default HTTP endpoints for Xavier synchronization resolve to `http://127.0.0.1:8006` with canonical path structure `app/{appId}/instance/{instanceId}`.
- **P2P Data Sync:** EdgeMesh handles transparent P2P encryption (AES-256-GCM) over ML-KEM-768 handshakes for sync messages under the `swal/` namespace hierarchy.

---

## GitCore & Development Rules

1. **Monorepo Architecture:** `@swal/edge-mesh` is the Single Source of Truth (SSOT). Do not create duplicate files in consumer projects.
2. **Post-Quantum Cryptography:** All identity signatures use ML-DSA-65 (`@noble/post-quantum`). Key exchanges use ML-KEM-768. Do not replace or fall back to legacy RSA or unhashed signatures for security payloads.
3. **Storage & Persistence:** Always use the `IStorage` interface (`StorageManager`, `IndexedDBStorage`, `InMemoryStorage`). Remember `put(key, val)` is an alias for `set(key, val)`.
4. **Testing & Verification Policy:** Run `pnpm run check` (`tsc --noEmit`), `pnpm run lint` (Biome), `pnpm test` (`node tests/run-tests.js`), and `pnpm run build` before committing; for packaging changes also run `pnpm run pack:smoke` and `pnpm run test:pack`. Ensure new features/fixes include tests in `tests/`.
5. **Pre-Commit Routine:** Follow GitCore v4.0.0 (`gitcore audit`) and paste the raw last 20 lines of test output per `../../AGENTS.md`.
