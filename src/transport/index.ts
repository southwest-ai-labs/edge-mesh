// transport/index.ts — barrel browser-safe del transporte.
//
// Solo lo que puede correr en un bundler de navegador: memoria, PeerJS,
// relay-config y los tipos. Lo que arrastra node:* (tor via child_process,
// relay-server, tor-errors y el handshake PQ con node:crypto) queda fuera a
// proposito: importarlo desde aqui romperia cualquier bundle web que use el
// subpath `./transport` — el defecto exacto que obligaba a gara-g a importar
// por rutas de dist/.
export * from "./memory.js";
export * from "./peerjs.js";
export * from "./relay-config.js";
export * from "./types.js";
