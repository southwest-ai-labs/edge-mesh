import type { NodoId } from "../types/index.js";

export interface TransaccionKarma {
	readonly id: string;
	readonly tipo: string;
	readonly proyecto: string;
	readonly sujeto: NodoId;
	readonly delta: number;
	readonly razon: string;
	readonly emisor: NodoId;
	readonly timestamp: number;
	readonly firma: Uint8Array;
}

export interface Karma {
	readonly total: number;
	readonly historial: readonly TransaccionKarma[];
	readonly pesosPorProyecto: Readonly<Record<string, number>>;
	readonly ultimoDecay: number;
}

// ─── PUENTE DE ANCLAJE (interfaz generica) ────────────────────────────────
// Definiciones de tipo del puente de anclaje on-chain que consume
// EvidentiaManager. Viven aqui (superficie de trust) porque son la interfaz
// que cualquier implementacion de dominio debe cumplir; la implementacion
// concreta (PolygonBridgeImpl, con ethers) es dominio y vive fuera del core.

export interface Anchor {
	merkleRoot: string; // 32-byte hex string (0x...)
	cid: string; // IPFS/Content Identifier
	timestamp?: number;
}

export interface PolygonBridgeConfig {
	rpcUrl: string; // Polygon Mumbai/Amoy testnet
	contractAddress: string; // EvidentiaAnchor smart contract
	privateKey?: string; // Opcional: wallet del nodo
}

export interface PolygonBridge {
	submitAnchor(anchor: Anchor): Promise<string>; // returns txHash
	getAnchor(txHash: string): Promise<Anchor | null>;
	verifyOnChain(
		merkleRoot: string,
		proof: string[],
		leaf?: string,
	): Promise<boolean>;
	getLastAnchorBlock(): Promise<number>;
	getQueue(): Anchor[];
	clearQueue(): void;
	flushQueue(): Promise<string | null>;
}
