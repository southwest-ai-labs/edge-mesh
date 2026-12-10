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
