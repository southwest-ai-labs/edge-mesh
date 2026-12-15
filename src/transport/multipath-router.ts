/**
 * multipath-router.ts — Anti-Correlation Multi-Protocol Router for @swal/edge-mesh.
 *
 * Enforces three strictly separated routing policies aligned with `crates/xavier-ports`:
 *   1. `ordered_fallback` — Resiliency with per-adapter circuit breaking (P2P -> HTTPS/BYO -> Tor -> Queue).
 *   2. `stealth_only`     — Strict Tor Onion v3 / LocalQueue ONLY. Blocks any clearnet adapter to prevent IP leaks.
 *   3. `split_multipath`  — GF(256) k-of-N dispersal with uniform padding and distinct wireEnvelopeId per protocol.
 *                           NEVER duplicates the same wire ID across clearnet and Tor.
 */

import {
	type PaddedWireShare,
	padUniform,
	splitMultipathShares,
} from "./multipath-dispersal.js";

export type MultipathTransportKind =
	| "p2p_edge_mesh"
	| "https_relay"
	| "tor_onion_v3"
	| "cloudflare_byo_r2"
	| "cpanel_byo_http"
	| "local_offline_queue";

export type RoutingMode =
	| { readonly type: "ordered_fallback" }
	| { readonly type: "stealth_only" }
	| {
			readonly type: "split_multipath";
			readonly thresholdK: number;
			readonly totalSharesN: number;
			readonly maxJitterMs?: number;
	  };

export interface RouteTransportAdapter {
	readonly adapterId: string;
	readonly kind: MultipathTransportKind;
	sendShare(destination: string, share: PaddedWireShare): Promise<void>;
}

export interface RouteDispatchResult {
	readonly mode: RoutingMode["type"];
	readonly deliveredVia: readonly string[];
	readonly degraded: boolean;
	readonly failures: readonly {
		readonly adapterId: string;
		readonly reason: string;
	}[];
}

export class PrivacyPolicyViolationError extends Error {
	readonly mode: string;
	constructor(mode: string, detail: string) {
		super(`Privacy policy violation (${mode}): ${detail}`);
		this.name = "PrivacyPolicyViolationError";
		this.mode = mode;
	}
}

/** Positive allowlist of privacy-preserving transports for stealth_only mode. */
export const STEALTH_ALLOWED_KINDS: ReadonlySet<MultipathTransportKind> =
	new Set<MultipathTransportKind>(["tor_onion_v3", "local_offline_queue"]);

export function isStealthTransportKind(kind: MultipathTransportKind): boolean {
	return STEALTH_ALLOWED_KINDS.has(kind);
}

export function exposesClearnetIp(kind: MultipathTransportKind): boolean {
	return !isStealthTransportKind(kind);
}

interface AdapterSlot {
	readonly adapter: RouteTransportAdapter;
	enabled: boolean;
	consecutiveFailures: number;
	circuitOpenUntilMs: number;
}

export interface RouterConfig {
	readonly failureThreshold?: number;
	readonly cooldownMs?: number;
	readonly sleepFn?: (ms: number) => Promise<void>;
}

export class MultipathTransportRouter {
	private readonly slots: AdapterSlot[];
	private readonly failureThreshold: number;
	private readonly cooldownMs: number;
	private readonly sleepFn: (ms: number) => Promise<void>;

	constructor(
		adapters: readonly RouteTransportAdapter[],
		config: RouterConfig = {},
	) {
		this.slots = adapters.map((adapter) => ({
			adapter,
			enabled: true,
			consecutiveFailures: 0,
			circuitOpenUntilMs: 0,
		}));
		this.failureThreshold = config.failureThreshold ?? 3;
		this.cooldownMs = config.cooldownMs ?? 15_000;
		this.sleepFn =
			config.sleepFn ??
			((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
	}

	/** Hot connect/disconnect of any protocol adapter at runtime. */
	setAdapterEnabled(adapterId: string, enabled: boolean): boolean {
		const slot = this.slots.find((s) => s.adapter.adapterId === adapterId);
		if (!slot) return false;
		slot.enabled = enabled;
		if (enabled) {
			slot.consecutiveFailures = 0;
			slot.circuitOpenUntilMs = 0;
		}
		return true;
	}

	healthSnapshot(nowMs = Date.now()): Array<{
		adapterId: string;
		kind: MultipathTransportKind;
		state: "closed" | "open" | "disabled";
		consecutiveFailures: number;
	}> {
		return this.slots.map((s) => ({
			adapterId: s.adapter.adapterId,
			kind: s.adapter.kind,
			state: !s.enabled
				? "disabled"
				: s.circuitOpenUntilMs > nowMs
					? "open"
					: "closed",
			consecutiveFailures: s.consecutiveFailures,
		}));
	}

	async dispatchSealedPack(
		destination: string,
		sealedPackBytes: Uint8Array,
		mode: RoutingMode,
		nowMs = Date.now(),
	): Promise<RouteDispatchResult> {
		switch (mode.type) {
			case "stealth_only":
				return this.dispatchStealthOnly(destination, sealedPackBytes, nowMs);
			case "split_multipath":
				return this.dispatchSplitMultipath(
					destination,
					sealedPackBytes,
					mode,
					nowMs,
				);
			case "ordered_fallback":
				return this.dispatchOrderedFallback(
					destination,
					sealedPackBytes,
					nowMs,
				);
			default: {
				const exhaustiveCheck: never = mode;
				const unknownMode = exhaustiveCheck as { readonly type?: unknown };
				const unknownType = String(unknownMode.type ?? "unknown");
				throw new PrivacyPolicyViolationError(
					unknownType,
					`Unknown routing mode '${unknownType}' rejected (fail-closed)`,
				);
			}
		}
	}

	private async dispatchOrderedFallback(
		destination: string,
		sealedPackBytes: Uint8Array,
		nowMs: number,
	): Promise<RouteDispatchResult> {
		const failures: Array<{ adapterId: string; reason: string }> = [];
		const padded = padUniform(sealedPackBytes);

		for (let idx = 0; idx < this.slots.length; idx++) {
			const slot = this.slots[idx]!;
			if (!slot.enabled || slot.circuitOpenUntilMs > nowMs) continue;

			const share: PaddedWireShare = {
				wireEnvelopeId: `sws-fb-${idx}-${nowMs}`,
				shareIndex: 1,
				thresholdK: 1,
				totalSharesN: 1,
				paddedPayload: padded,
			};
			try {
				await slot.adapter.sendShare(destination, share);
				slot.consecutiveFailures = 0;
				slot.circuitOpenUntilMs = 0;
				return {
					mode: "ordered_fallback",
					deliveredVia: [slot.adapter.adapterId],
					degraded: idx > 0,
					failures,
				};
			} catch (err) {
				this.recordFailure(slot, nowMs);
				failures.push({
					adapterId: slot.adapter.adapterId,
					reason: err instanceof Error ? err.message : String(err),
				});
			}
		}

		throw new Error(
			`All adapters failed in ordered_fallback: ${failures.map((f) => `${f.adapterId}=${f.reason}`).join("; ")}`,
		);
	}

	private async dispatchStealthOnly(
		destination: string,
		sealedPackBytes: Uint8Array,
		nowMs: number,
	): Promise<RouteDispatchResult> {
		const enabled = this.slots.filter((s) => s.enabled);
		const clearnetViolation = enabled.find(
			(s) => !isStealthTransportKind(s.adapter.kind),
		);
		if (clearnetViolation) {
			throw new PrivacyPolicyViolationError(
				"stealth_only",
				`Non-stealth adapter '${clearnetViolation.adapter.adapterId}' (${clearnetViolation.adapter.kind}) must be disconnected in stealth_only mode`,
			);
		}

		const stealthSlots = enabled.filter(
			(s) =>
				isStealthTransportKind(s.adapter.kind) && s.circuitOpenUntilMs <= nowMs,
		);
		if (stealthSlots.length === 0) {
			throw new PrivacyPolicyViolationError(
				"stealth_only",
				"No Tor Onion v3 or local queue adapter available (fail-closed, refusing clearnet fallback)",
			);
		}

		const padded = padUniform(sealedPackBytes);
		const failures: Array<{ adapterId: string; reason: string }> = [];
		for (let i = 0; i < stealthSlots.length; i++) {
			const slot = stealthSlots[i]!;
			const share: PaddedWireShare = {
				wireEnvelopeId: `sws-tor-${i}-${nowMs}`,
				shareIndex: 1,
				thresholdK: 1,
				totalSharesN: 1,
				paddedPayload: padded,
			};
			try {
				await slot.adapter.sendShare(destination, share);
				slot.consecutiveFailures = 0;
				return {
					mode: "stealth_only",
					deliveredVia: [slot.adapter.adapterId],
					degraded: i > 0,
					failures,
				};
			} catch (err) {
				this.recordFailure(slot, nowMs);
				failures.push({
					adapterId: slot.adapter.adapterId,
					reason: err instanceof Error ? err.message : String(err),
				});
			}
		}

		throw new PrivacyPolicyViolationError(
			"stealth_only",
			`All stealth adapters failed: ${failures.map((f) => f.adapterId).join(", ")}`,
		);
	}

	private async dispatchSplitMultipath(
		destination: string,
		sealedPackBytes: Uint8Array,
		mode: Extract<RoutingMode, { type: "split_multipath" }>,
		nowMs: number,
	): Promise<RouteDispatchResult> {
		const active = this.slots.filter(
			(s) => s.enabled && s.circuitOpenUntilMs <= nowMs,
		);
		const distinctKinds = new Set(active.map((s) => s.adapter.kind));
		if (distinctKinds.size < 2) {
			throw new PrivacyPolicyViolationError(
				"split_multipath",
				"SplitMultipath requires at least 2 distinct active transport protocols",
			);
		}
		if (active.length < mode.totalSharesN) {
			throw new PrivacyPolicyViolationError(
				"split_multipath",
				`Need ${mode.totalSharesN} active adapters for k=${mode.thresholdK}/n=${mode.totalSharesN}, found ${active.length}`,
			);
		}

		const shares = splitMultipathShares(
			sealedPackBytes,
			mode.thresholdK,
			mode.totalSharesN,
		);

		// Anti-correlation invariant: every share MUST carry a unique wireEnvelopeId
		const seenIds = new Set(shares.map((s) => s.wireEnvelopeId));
		if (seenIds.size !== shares.length) {
			throw new PrivacyPolicyViolationError(
				"split_multipath",
				"Duplicate wireEnvelopeId detected across multipath shares",
			);
		}

		const selected = this.selectSpreadSlots(
			active,
			mode.totalSharesN,
			mode.thresholdK,
		);

		const deliveredVia: string[] = [];
		const failures: Array<{ adapterId: string; reason: string }> = [];
		const maxJitter = mode.maxJitterMs ?? 0;

		await Promise.all(
			shares.map(async (share, idx) => {
				const slot = selected[idx]!;
				if (maxJitter > 0 && idx > 0) {
					const jitterMs = Math.floor(Math.random() * maxJitter);
					await this.sleepFn(jitterMs);
				}
				try {
					await slot.adapter.sendShare(destination, share);
					slot.consecutiveFailures = 0;
					deliveredVia.push(slot.adapter.adapterId);
				} catch (err) {
					this.recordFailure(slot, nowMs);
					failures.push({
						adapterId: slot.adapter.adapterId,
						reason: err instanceof Error ? err.message : String(err),
					});
				}
			}),
		);

		if (deliveredVia.length < mode.thresholdK) {
			throw new Error(
				`SplitMultipath delivered only ${deliveredVia.length}/${mode.thresholdK} required shares`,
			);
		}

		return {
			mode: "split_multipath",
			deliveredVia,
			degraded: deliveredVia.length < mode.totalSharesN,
			failures,
		};
	}

	/**
	 * Selects exactly totalSharesN adapters, spread round-robin across transport
	 * kinds in first-seen order. Documented anti-correlation invariant:
	 *   - the selected set spans at least 2 distinct kinds, and
	 *   - no single kind carries K or more shares (max K-1 per kind), so
	 *     compromising one transport protocol never reconstructs the pack.
	 * Fail-closed: if adapter capacities make either invariant impossible, throw
	 * instead of silently concentrating shares on one protocol.
	 */
	private selectSpreadSlots(
		active: readonly AdapterSlot[],
		totalSharesN: number,
		thresholdK: number,
	): AdapterSlot[] {
		const groupsByKind = new Map<MultipathTransportKind, AdapterSlot[]>();
		const groups: AdapterSlot[][] = [];
		for (const slot of active) {
			const kind = slot.adapter.kind;
			let group = groupsByKind.get(kind);
			if (!group) {
				group = [];
				groupsByKind.set(kind, group);
				groups.push(group);
			}
			group.push(slot);
		}

		const cursors = groups.map(() => 0);
		const selected: AdapterSlot[] = [];
		let progressed = true;
		while (selected.length < totalSharesN && progressed) {
			progressed = false;
			for (
				let g = 0;
				g < groups.length && selected.length < totalSharesN;
				g++
			) {
				const group = groups[g]!;
				const cursor = cursors[g]!;
				if (cursor < group.length) {
					selected.push(group[cursor]!);
					cursors[g] = cursor + 1;
					progressed = true;
				}
			}
		}

		if (selected.length < totalSharesN) {
			throw new PrivacyPolicyViolationError(
				"split_multipath",
				`Need ${totalSharesN} active adapters spread across transport kinds, selected ${selected.length}`,
			);
		}

		const counts = new Map<MultipathTransportKind, number>();
		for (const slot of selected) {
			const kind = slot.adapter.kind;
			counts.set(kind, (counts.get(kind) ?? 0) + 1);
		}
		if (counts.size < 2) {
			throw new PrivacyPolicyViolationError(
				"split_multipath",
				"SplitMultipath selected adapters must span at least 2 distinct transport protocols",
			);
		}
		// Threshold concentration: K shares over one protocol would let an
		// attacker who compromises that protocol reconstruct the pack.
		const maxPerKind = thresholdK - 1;
		for (const [kind, count] of counts) {
			if (count > maxPerKind) {
				throw new PrivacyPolicyViolationError(
					"split_multipath",
					`Protocol '${kind}' would carry ${count}/${totalSharesN} shares (max ${maxPerKind}=K-1 per protocol for k=${thresholdK}); cannot avoid threshold concentration`,
				);
			}
		}
		return selected;
	}

	private recordFailure(slot: AdapterSlot, nowMs: number): void {
		slot.consecutiveFailures += 1;
		if (slot.consecutiveFailures >= this.failureThreshold) {
			slot.circuitOpenUntilMs = nowMs + this.cooldownMs;
		}
	}
}
