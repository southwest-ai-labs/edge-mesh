// ─── TRUST (generico) ──────────────────────────────────────────────────────
// Hogar generico de karma y evidentia/Merkle, extraidos de src/maloca/.
// Sin logica de negocio de dominio: cada adapter registra sus propias reglas.

export type {
	Evidentia,
	EvidentiaFirmada,
	Leaf,
	MerkleMergeResult,
	Procedencia,
	VerificacionEvidencia,
} from "./evidentia.js";
export {
	canonicalEvidentiaBytes,
	cuerpoFirmado,
	EvidentiaManager,
	hashLeaf,
	MerkleTree,
	mergeMerkleTrees,
} from "./evidentia.js";
export type { MotivoRechazo, ResolvedorClavePublica } from "./karma.js";
export {
	DELTA_MAX_ABS,
	FACTOR_DECAY_MIN,
	KarmaManager,
} from "./karma.js";
export type {
	Anchor,
	Karma,
	PolygonBridge,
	PolygonBridgeConfig,
	TransaccionKarma,
} from "./types.js";
