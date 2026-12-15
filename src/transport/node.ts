// transport/node.ts — barrel node-only del transporte.
//
// Tor y el servidor de relay arrastran node:child_process/fs/http: no pueden
// vivir en el barrel `./transport` browser-safe ni en la raíz. Se importan
// desde `@swal/edge-mesh/transport/node` en procesos Node.

export type { IceServerConfig, RelayServerOptions } from "./relay-server.js";
export { RelayServer } from "./relay-server.js";
export type { TorTransportAdapterOptions } from "./TorTransportAdapter.js";
export { TorTransportAdapter } from "./TorTransportAdapter.js";
export type { TorConfig } from "./tor.js";
export { generateTorrc, getTorDataDir, TorOnionTransport } from "./tor.js";
export { TorUnavailableError } from "./tor-errors.js";
