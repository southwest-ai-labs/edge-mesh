// ─── CHAT P2P ────────────────────────────────────────────────────────────
// Canales de chat sincronizados via Yjs para comunicación en vivo entre peers.
// Soporta mensajes, historial persistente y estados de conexión.
//

import * as Y from "yjs";
import type { YjsAdapter } from "../edge-mesh.js";
import { generarId } from "../protocol/utils.js";
import { TokenBucketRateLimiter } from "../security/rate-limiter.js";
import type { NodoId } from "../types/index.js";
import {
	type ChatMessage,
	MeshPresence,
	type OfflineMessageQueue,
	PersistentOfflineQueue,
} from "./offline-queue.js";

// ─── CONST OBJECT PATTERNS ────────────────────────────────────────────────

export const TIPO_MENSAJE_CHAT = {
	TEXTO: "texto",
	SISTEMA: "sistema",
	ARCHIVO: "archivo",
	EXAMEN: "examen",
	SALON: "salon",
} as const;

export type TipoMensajeChat =
	(typeof TIPO_MENSAJE_CHAT)[keyof typeof TIPO_MENSAJE_CHAT];

export const TIPO_CANAL = {
	PUBLICO: "publico",
	PRIVADO: "privado",
	SALON_VIRTUAL: "salon_virtual",
} as const;

export type TipoCanal = (typeof TIPO_CANAL)[keyof typeof TIPO_CANAL];

// ─── TYPES ────────────────────────────────────────────────────────────────

export interface Mensaje {
	readonly id: string;
	readonly sender: string;
	readonly text: string;
	readonly timestamp: number;
	readonly type: TipoMensajeChat;
	readonly canal: string;
	readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ChatEventMap {
	mensaje: CustomEvent<{ readonly mensaje: Mensaje }>;
	historial: CustomEvent<{ readonly mensajes: readonly Mensaje[] }>;
	usuarioConectado: CustomEvent<{
		readonly usuarioId: string;
		readonly canal: string;
	}>;
	usuarioDesconectado: CustomEvent<{
		readonly usuarioId: string;
		readonly canal: string;
	}>;
	error: CustomEvent<{ readonly mensaje: string; readonly error?: Error }>;
	rate_limited: CustomEvent<{
		readonly peerId: string;
		readonly resource: string;
	}>;
}

// ─── CHAT CHANNEL ─────────────────────────────────────────────────────────

export class ChatChannel extends EventTarget {
	readonly nodoId: NodoId;
	readonly nombreCanal: string;
	readonly tipoCanal: TipoCanal;
	readonly yjsAdapter: YjsAdapter;
	readonly offlineQueue?: OfflineMessageQueue;
	peerId?: string;
	private readonly yjsText: Y.Text;
	private readonly yjsMeta: Y.Map<unknown>;
	private readonly yjsUsuarios: Y.Array<unknown>;
	private readonly yjsMensajes: Y.Array<unknown>;
	private historialCache: Mensaje[] = [];
	private usuariosConectados: Set<string> = new Set();
	private readonly rateLimiter = new TokenBucketRateLimiter({
		tokensPerInterval: 10,
		intervalMs: 1000,
		maxTokens: 20,
	});

	constructor(
		nodoId: NodoId,
		nombreCanal: string,
		yjsAdapter: YjsAdapter,
		tipoCanal: TipoCanal = TIPO_CANAL.PUBLICO,
		offlineQueue?: OfflineMessageQueue,
	) {
		super();
		this.nodoId = nodoId;
		this.nombreCanal = nombreCanal;
		this.tipoCanal = tipoCanal;
		this.yjsAdapter = yjsAdapter;
		this.offlineQueue = offlineQueue;

		// Detect peerId for private channel
		if (tipoCanal === TIPO_CANAL.PRIVADO) {
			if (nombreCanal.startsWith("private:")) {
				this.peerId = nombreCanal.slice("private:".length);
			} else {
				this.peerId = nombreCanal;
			}
		}

		// Cada canal usa su propio namespace Yjs
		const prefijo = `chat:${nombreCanal}`;
		this.yjsText = this.yjsAdapter.getText(`${prefijo}:texto`);
		this.yjsMeta = this.yjsAdapter.getMap(`${prefijo}:meta`);
		this.yjsUsuarios = this.yjsAdapter.getArray(`${prefijo}:usuarios`);
		this.yjsMensajes = this.yjsAdapter.getArray(`${prefijo}:mensajes`);

		this.inicializar();

		if (this.offlineQueue instanceof PersistentOfflineQueue) {
			this.offlineQueue.registerChannel(
				this.nombreCanal,
				this.peerId ?? this.nombreCanal,
				async (msg) => {
					await this.enviarMensajeDirecto(msg);
				},
			);
		}
	}

	private inicializar(): void {
		// Escuchar cambios en los mensajes Yjs
		this.yjsMensajes.observe((_eventos) => {
			void this.actualizarDesdeYjs();
		});

		// Escuchar cambios en usuarios
		this.yjsUsuarios.observe((_eventos) => {
			void this.actualizarUsuarios();
		});

		// Cargar historial inicial
		void this.cargarHistorialInicial();
	}

	private async cargarHistorialInicial(): Promise<void> {
		const raw = this.yjsMensajes.toArray();
		const mensajes = raw
			.filter((m): m is Mensaje => esMensajeValido(m))
			.sort((a, b) => a.timestamp - b.timestamp);
		this.historialCache = mensajes;

		this.dispatchEvent(new CustomEvent("historial", { detail: { mensajes } }));
	}

	private async actualizarDesdeYjs(): Promise<void> {
		const raw = this.yjsMensajes.toArray();
		const mensajes = raw.filter((m): m is Mensaje => esMensajeValido(m));

		// Detectar nuevos mensajes
		if (mensajes.length > this.historialCache.length) {
			const nuevos = mensajes.slice(this.historialCache.length);
			for (const m of nuevos) {
				if (m.sender !== this.nodoId) {
					this.dispatchEvent(
						new CustomEvent("mensaje", { detail: { mensaje: m } }),
					);
				}
			}
		}

		this.historialCache = mensajes;
	}

	private async actualizarUsuarios(): Promise<void> {
		const usuariosActualesArr = this.yjsUsuarios.toArray() as string[];
		const usuariosActuales = new Set(usuariosActualesArr);

		// Detectar nuevos
		for (const uid of usuariosActualesArr) {
			if (uid !== this.nodoId && !this.usuariosConectados.has(uid)) {
				this.dispatchEvent(
					new CustomEvent("usuarioConectado", {
						detail: { usuarioId: uid, canal: this.nombreCanal },
					}),
				);
			}
		}

		// Detectar desconexiones
		for (const uid of this.usuariosConectados) {
			if (!usuariosActuales.has(uid)) {
				this.dispatchEvent(
					new CustomEvent("usuarioDesconectado", {
						detail: { usuarioId: uid, canal: this.nombreCanal },
					}),
				);
			}
		}

		this.usuariosConectados = usuariosActuales;
	}

	// ─── METODOS PUBLICOS ────────────────────────────────────────────────

	setPeerId(peerId: string): void {
		this.peerId = peerId;
		if (this.offlineQueue instanceof PersistentOfflineQueue) {
			this.offlineQueue.registerChannel(
				this.nombreCanal,
				peerId,
				async (msg) => {
					await this.enviarMensajeDirecto(msg);
				},
			);
		}
	}

	async enviarMensajeDirecto(mensaje: ChatMessage): Promise<void> {
		Y.transact(this.yjsAdapter.doc, () => {
			this.yjsMensajes.push([mensaje]);
			this.yjsText.insert(
				this.yjsText.length,
				`\n[${mensaje.sender}] ${mensaje.text}`,
			);
		});
	}

	async sendMessage(
		texto: string,
		tipo?: TipoMensajeChat,
		metadata?: Readonly<Record<string, unknown>>,
	): Promise<string> {
		if (!this.rateLimiter.consume(this.nodoId)) {
			console.warn(
				`Rate limit exceeded for peer: ${this.nodoId} in chat channel`,
			);
			this.dispatchEvent(
				new CustomEvent("rate_limited", {
					detail: { peerId: this.nodoId, resource: "chat" },
				}),
			);
			throw new Error("Rate limit exceeded");
		}

		const targetPeer =
			this.peerId ??
			(this.tipoCanal === TIPO_CANAL.PRIVADO ? this.nombreCanal : undefined);

		if (targetPeer && !MeshPresence.isOnline(targetPeer) && this.offlineQueue) {
			const mensaje: ChatMessage = {
				id: generarId(),
				sender: this.nodoId,
				text: texto,
				timestamp: Date.now(),
				type: tipo ?? TIPO_MENSAJE_CHAT.TEXTO,
				canal: this.nombreCanal,
				metadata,
			};
			await this.offlineQueue.enqueue(this.nombreCanal, mensaje);
			return mensaje.id;
		}

		const mensaje: ChatMessage = {
			id: generarId(),
			sender: this.nodoId,
			text: texto,
			timestamp: Date.now(),
			type: tipo ?? TIPO_MENSAJE_CHAT.TEXTO,
			canal: this.nombreCanal,
			metadata,
		};

		return Y.transact(this.yjsAdapter.doc, () => {
			this.yjsMensajes.push([mensaje]);
			// También actualizar el Y.Text para sincronización en vivo
			this.yjsText.insert(
				this.yjsText.length,
				`\n[${mensaje.sender}] ${mensaje.text}`,
			);
			return mensaje.id;
		});
	}

	async enviarMensaje(
		texto: string,
		tipo?: TipoMensajeChat,
		metadata?: Readonly<Record<string, unknown>>,
	): Promise<string> {
		return this.sendMessage(texto, tipo, metadata);
	}

	async unirseAlCanal(): Promise<void> {
		const yaEnLista = this.yjsUsuarios.toArray().includes(this.nodoId);
		if (!yaEnLista) {
			Y.transact(this.yjsAdapter.doc, () => {
				this.yjsUsuarios.push([this.nodoId]);
			});
		}
		this.usuariosConectados.add(this.nodoId);
	}

	async abandonarCanal(): Promise<void> {
		const idx = this.yjsUsuarios.toArray().indexOf(this.nodoId);
		if (idx !== -1) {
			Y.transact(this.yjsAdapter.doc, () => {
				this.yjsUsuarios.delete(idx, 1);
			});
		}
		this.usuariosConectados.delete(this.nodoId);
	}

	async obtenerHistorial(limite?: number): Promise<readonly Mensaje[]> {
		const raw = this.yjsMensajes.toArray();
		const mensajes = raw
			.filter((m): m is Mensaje => esMensajeValido(m))
			.sort((a, b) => a.timestamp - b.timestamp);

		if (limite !== undefined && limite > 0) {
			return mensajes.slice(-limite);
		}
		return mensajes;
	}

	obtenerUsuariosConectados(): readonly string[] {
		return Array.from(this.usuariosConectados) as string[];
	}

	async limpiarHistorial(): Promise<void> {
		Y.transact(this.yjsAdapter.doc, () => {
			const len = this.yjsMensajes.length;
			if (len > 0) {
				this.yjsMensajes.delete(0, len);
			}
			this.yjsText.delete(0, this.yjsText.length);
		});
		this.historialCache = [];
	}
}

// ─── TYPE GUARDS ──────────────────────────────────────────────────────────

function esMensajeValido(valor: unknown): valor is Mensaje {
	if (typeof valor !== "object" || valor === null) return false;
	const m = valor as Record<string, unknown>;
	return (
		typeof m.id === "string" &&
		typeof m.sender === "string" &&
		typeof m.text === "string" &&
		typeof m.timestamp === "number" &&
		typeof m.type === "string"
	);
}

export * from "./offline-queue.js";
