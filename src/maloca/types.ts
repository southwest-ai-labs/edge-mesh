import type { NodoId, ParPublico } from "../types/index.js";
import type { Karma } from "../trust/types.js";

export interface PerfilHumano {
	readonly id: string;
	readonly identidad: ParPublico;
	readonly alias: string;
	readonly nodos: readonly NodoId[];
	readonly proyectos: readonly string[];
	readonly karma?: Karma | number;
	readonly metadatos: Readonly<Record<string, unknown>>;
}

export interface PerfilServicio {
	readonly id: string;
	readonly tipo: string;
	readonly version: string;
	readonly capacidades: readonly string[];
}

export interface MetadatosCompartidos {
	readonly red: {
		readonly nombre: string;
		readonly version: string;
		readonly nodosActivos: number;
	};
	readonly perfiles: number; // contador o algo similar
	readonly repositorios: readonly string[];
	readonly plugins: readonly string[];
}
