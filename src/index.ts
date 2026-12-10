// ─── EDGE MESH ─────────────────────────────────────────────────────────────
// Re-export completo de todo el paquete

// ─── GPU AGENT ────────────────────────────────────────────────────────────
export type {
	GpuKernelType,
	GpuTask,
	GpuTaskResult,
} from "./adapters/gpu-agent/index.js";
export {
	GpuAgentPlugin,
	runCpuDot,
	runCpuMatrixScale,
	runCpuVectorSum,
} from "./adapters/gpu-agent/index.js";
export type { AuthzEventMap, CapacidadEstandar } from "./authz/index.js";
// ─── AUTHZ ────────────────────────────────────────────────────────────────
export {
	CAPACIDAD_ESTANDAR,
	createNamespaceAuthorizer,
	NamespaceAuthorizer,
} from "./authz/index.js";
export type {
	ChatEventMap,
	ChatMessage,
	ExamenEventMap,
	Mensaje,
	OfflineMessageQueue,
	Pregunta,
	TipoCanal,
	TipoMensajeChat,
	TipoPregunta,
} from "./chat/index.js";
// ─── CHAT P2P ─────────────────────────────────────────────────────────────
export {
	ChatChannel,
	ExamenCompartido,
	PersistentOfflineQueue,
	TIPO_CANAL,
	TIPO_MENSAJE_CHAT,
	TIPO_PREGUNTA,
} from "./chat/index.js";
export type { EdgeMeshNode } from "./core/node.js";
export { createEdgeMeshNode, ESTADO_TRANSICIONES } from "./core/node.js";
export type { MutationGuardFn } from "./edge-mesh.js";
// ─── CORE ─────────────────────────────────────────────────────────────────
export { EdgeMesh, MUTATION_REVERT_ORIGIN, YjsAdapter } from "./edge-mesh.js";
export type {
	AuthorityEventMap,
	EstadoPropuesta,
	GovernanceEventMap,
	Propuesta,
} from "./governance/index.js";
// ─── GOVERNANCE ───────────────────────────────────────────────────────────
export {
	AuthorityManager,
	createAuthorityManager,
	createGovernanceManager,
	ESTADO_PROPUESTA,
	GovernanceManager,
} from "./governance/index.js";
export type {
	PostQuantumIdentity,
	PostQuantumKeypair,
	TipoIdentidad,
} from "./identity/index.js";
// ─── IDENTITY ─────────────────────────────────────────────────────────────
export {
	createPostQuantumIdentity,
	deserializeKeypair,
	generateKeypair,
	identityFromSecret,
	serializeKeypair,
	TIPO_IDENTIDAD,
} from "./identity/index.js";
export type {
	Evidentia,
	EvidentiaFirmada,
	Leaf,
	MerkleMergeResult,
	Procedencia,
	VerificacionEvidencia,
} from "./trust/evidentia.js";
export {
	canonicalEvidentiaBytes,
	cuerpoFirmado,
	EvidentiaManager,
	hashLeaf,
	MerkleTree,
	mergeMerkleTrees,
} from "./trust/evidentia.js";
export type { MotivoRechazo } from "./trust/karma.js";
export {
	DELTA_MAX_ABS,
	FACTOR_DECAY_MIN,
	KarmaManager,
} from "./trust/karma.js";
export type {
	Anchor,
	Karma,
	PolygonBridge,
	PolygonBridgeConfig,
	TransaccionKarma,
} from "./trust/types.js";
export type {
	EstrategiaFanOut,
	GossipMessage,
	MeshConfig,
	MeshEventMap,
	PeerInfo,
} from "./mesh/index.js";
// ─── MESH ESCALABLE ───────────────────────────────────────────────────────
export { ESTRATEGIA_FAN_OUT, MeshManager } from "./mesh/index.js";
export type { NamespaceEventMap } from "./namespaces/index.js";
// ─── NAMESPACES ───────────────────────────────────────────────────────────
export {
	NAMESPACE_POR_DEFECTO,
	NamespaceManager,
	namespacesAreIsolated,
	parseSwalNamespace,
	swalNamespace,
} from "./namespaces/index.js";
// ─── NODE MEMORY ──────────────────────────────────────────────────────────
export type {
	MemoryEvent,
	MemoryKind,
	MemoryRecord,
	NodeMemory,
	NodeMemoryOptions,
} from "./node-memory/index.js";
export { createNodeMemory } from "./node-memory/index.js";
export type { OpLogConfig, OpLogEventMap } from "./op-log/index.js";
// ─── OP LOG ───────────────────────────────────────────────────────────────
export { OpLog } from "./op-log/index.js";
export type { HealthCheckerConfig, HealthEventMap } from "./presence/health.js";
// ─── PRESENCE ─────────────────────────────────────────────────────────────
export { HealthChecker } from "./presence/health.js";
export type {
	PresenceEventMap,
	PresenceManagerConfig,
} from "./presence/index.js";
export { MeshPresence, PresenceManager } from "./presence/index.js";
export type {
	PeerHealthMonitor,
	PeerHealthMonitorOptions,
	PeerHealthState,
	PeerHealthStatus,
	ReconnectDelayOptions,
} from "./presence/peer-health.js";
export {
	createPeerHealthMonitor,
	getReconnectDelay,
} from "./presence/peer-health.js";
// ─── PROTOCOL ─────────────────────────────────────────────────────────────
export { canonicalStringify } from "./protocol/canonical.js";
export type { DeduplicatorConfig } from "./protocol/index.js";
export {
	canonicalEnvelopeBytes,
	createEnvelope,
	MessageDeduplicator,
	signEnvelope,
	validateEnvelope,
	verifyEnvelopeSignature,
} from "./protocol/index.js";
export {
	bytesAHex,
	generarId,
	generarNonce,
	hexABytes,
} from "./protocol/utils.js";
export type {
	EstadoSalon,
	SalonConfig,
	SalonEventMap,
	SalonInfo,
	TipoSalon,
} from "./salones/manager.js";
// ─── SALONES VIRTUALES ────────────────────────────────────────────────────
export {
	ESTADO_SALON,
	SalonesManager,
	SalonVirtual,
	TIPO_SALON,
} from "./salones/manager.js";
export type {
	Snapshot,
	SnapshotEventMap,
	SnapshotManagerConfig,
	SnapshotMetadata,
	SnapshotProfileEntry,
} from "./snapshot/index.js";
// ─── SNAPSHOT ─────────────────────────────────────────────────────────────
export {
	createSnapshotManager,
	SnapshotManager,
} from "./snapshot/index.js";
export type { IStorage, StorageManagerConfig } from "./storage/index.js";
// ─── STORAGE ──────────────────────────────────────────────────────────────
export {
	InMemoryStorage,
	StorageError,
	StorageManager,
	YDocPersistence,
	type YDocPersistenceOptions,
} from "./storage/index.js";
export type {
	SyncDirection,
	SyncEngineConfig,
	SyncEngineEventMap,
	SyncResult,
} from "./sync/engine.js";
// ─── SYNC ─────────────────────────────────────────────────────────────────
export { SyncEngine } from "./sync/engine.js";
export { MemoryTransport } from "./transport/memory.js";
export type {
	PeerJSTransportOptions,
	TransportEventMap,
} from "./transport/peerjs.js";
export { PeerJSTransport } from "./transport/peerjs.js";
export type { ParsedRelayConfig } from "./transport/relay-config.js";
export {
	getRelayConfig,
	parseRelayUrl,
	resolveRelayUrl,
} from "./transport/relay-config.js";
export type {
	IceServerConfig,
	RelayServerOptions,
} from "./transport/relay-server.js";
export { RelayServer } from "./transport/relay-server.js";
// ─── TRANSPORT ────────────────────────────────────────────────────────────
export type { TorTransportAdapterOptions } from "./transport/TorTransportAdapter.js";
export { TorTransportAdapter } from "./transport/TorTransportAdapter.js";
export type { TorConfig } from "./transport/tor.js";
export {
	generateTorrc,
	getTorDataDir,
	TorOnionTransport,
} from "./transport/tor.js";
export { TorUnavailableError } from "./transport/tor-errors.js";
export type { ITransport } from "./transport/types.js";
// ─── SECURITY ─────────────────────────────────────────────────────────────
export type { RateLimiterConfig } from "./security/rate-limiter.js";
export { TokenBucketRateLimiter } from "./security/rate-limiter.js";
// ─── TYPES ────────────────────────────────────────────────────────────────
export * from "./types/index.js";
