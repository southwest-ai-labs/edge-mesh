import { canonicalStringify } from "../protocol/canonical.js";

export interface CapsuleSigner {
	deviceId: string;
	publicKeyHint: string;
	algorithm?: "ML-DSA-65" | "ED25519";
	sign(payload: Uint8Array): Promise<Uint8Array>;
}

export interface SignedDiscoveryCapsule<TMeta, TPreview> {
	schemaVersion: "swal-capsule/1.0";
	capsuleId: string;
	appId: string;
	domain: string;
	topic: string;
	entityType: string;
	publishedAt: string;
	expiresAt: string;
	geohashApprox: string;
	metadata: TMeta;
	preview: TPreview;
	signerDeviceId: string;
	signerPublicKeyHint: string;
	signatureAlgorithm: "ML-DSA-65" | "ED25519";
	signatureHex: string;
}

export interface CreateDiscoveryCapsuleInput<TMeta, TPreview> {
	capsuleId: string;
	appId: string;
	domain: string;
	entityType: string;
	fullGeohash: string;
	geohashPrecision?: number;
	publishedAt: string;
	expiresAt: string;
	metadata: TMeta;
	preview: TPreview;
	signer: CapsuleSigner;
}

export interface PiiLeakAudit {
	clean: boolean;
	leakedTokens: string[];
}

export interface OneTimeDisclosureToken<TPayload> {
	tokenId: string;
	appId: string;
	capsuleId: string;
	recipientDid: string;
	createdAt: string;
	expiresAt: string;
	payload: TPayload;
	usedAt: string | null;
}

export interface DisclosureRedemptionResult<TPayload> {
	accepted: boolean;
	reason?: string;
	payload?: TPayload;
	updatedToken: OneTimeDisclosureToken<TPayload>;
}

function bytesToHex(bytes: Uint8Array): string {
	let hex = "";
	for (const byte of bytes) {
		hex += byte.toString(16).padStart(2, "0");
	}
	return hex;
}

function sanitizeSegment(raw: string): string {
	return raw
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/**
 * Truncates a geohash to 4..6 characters (~1.2 km privacy radius at 6 chars)
 * so exact coordinates are never disclosed in public P2P discovery.
 */
export function fuzzGeohash(fullGeohash: string, maxPrecision = 6): string {
	const clean = fullGeohash.trim().toLowerCase();
	const clamped = Math.max(4, Math.min(6, Math.trunc(maxPrecision)));
	return clean.slice(0, clamped);
}

/**
 * Builds a canonical SWAL namespace topic (`swal/{appId}/{domain}/{cell}`)
 * compliant with @swal/edge-mesh namespace isolation rules.
 */
export function canonicalCapsuleTopic(
	appId: string,
	domain: string,
	geohashApprox: string,
): string {
	const safeApp = sanitizeSegment(appId) || "app";
	const safeDomain = sanitizeSegment(domain) || "listings";
	const cell = sanitizeSegment(geohashApprox.slice(0, 4)) || "global";
	return `swal/${safeApp}/${safeDomain}/${cell}`;
}

/**
 * Wraps any business entity (rental unit, room, workshop slot, local offer)
 * into a geohash-fuzzed, canonical-namespace, ML-DSA-65 signed P2P capsule.
 */
export async function createSignedDiscoveryCapsule<TMeta, TPreview>(
	input: CreateDiscoveryCapsuleInput<TMeta, TPreview>,
): Promise<SignedDiscoveryCapsule<TMeta, TPreview>> {
	const geohashApprox = fuzzGeohash(
		input.fullGeohash,
		input.geohashPrecision ?? 6,
	);
	const topic = canonicalCapsuleTopic(input.appId, input.domain, geohashApprox);
	const signatureAlgorithm = input.signer.algorithm ?? "ML-DSA-65";

	const unsignedBody = {
		schemaVersion: "swal-capsule/1.0" as const,
		capsuleId: input.capsuleId,
		appId: sanitizeSegment(input.appId),
		domain: sanitizeSegment(input.domain),
		topic,
		entityType: input.entityType,
		publishedAt: input.publishedAt,
		expiresAt: input.expiresAt,
		geohashApprox,
		metadata: input.metadata,
		preview: input.preview,
		signerDeviceId: input.signer.deviceId,
		signerPublicKeyHint: input.signer.publicKeyHint,
		signatureAlgorithm,
	};

	const sigBytes = await input.signer.sign(capsuleSigningBytes(unsignedBody));

	return {
		...unsignedBody,
		signatureHex: bytesToHex(sigBytes),
	};
}

/**
 * Bytes covered by the signature: every field except `signatureHex`, key-sorted.
 * The JSON round trip makes the signer cover exactly what travels on the wire
 * (JSON drops `undefined`, `canonicalStringify` would write it as null).
 */
function capsuleSigningBytes(capsule: object): Uint8Array {
	const wire: unknown = JSON.parse(
		JSON.stringify({ ...capsule, signatureHex: undefined }),
	);
	return new TextEncoder().encode(canonicalStringify(wire));
}

/**
 * Checks a received capsule. `verify` must resolve the signer's public key from
 * `signerDeviceId` through a source the app trusts: the hint inside the capsule
 * is chosen by the sender. Any malformed, expired or unverifiable input is false.
 */
export async function verifySignedDiscoveryCapsule<TMeta, TPreview>(
	capsule: SignedDiscoveryCapsule<TMeta, TPreview>,
	verify: (
		signer: Pick<
			SignedDiscoveryCapsule<TMeta, TPreview>,
			"signerDeviceId" | "signerPublicKeyHint" | "signatureAlgorithm"
		>,
		payload: Uint8Array,
		signature: Uint8Array,
	) => boolean | Promise<boolean>,
	nowIso: string,
): Promise<boolean> {
	try {
		const now = Date.parse(nowIso);
		if (
			capsule.schemaVersion !== "swal-capsule/1.0" ||
			!/^(?:[0-9a-f]{2})+$/.test(capsule.signatureHex) ||
			!(Date.parse(capsule.publishedAt) <= now) ||
			!(now < Date.parse(capsule.expiresAt)) ||
			capsule.topic !==
				canonicalCapsuleTopic(
					capsule.appId,
					capsule.domain,
					capsule.geohashApprox,
				)
		) {
			return false;
		}
		const signature = Uint8Array.from(
			capsule.signatureHex.match(/../g) ?? [],
			(pair) => Number.parseInt(pair, 16),
		);
		return (
			(await verify(capsule, capsuleSigningBytes(capsule), signature)) === true
		);
	} catch {
		return false;
	}
}

/**
 * Verifies that none of the forbidden private secrets (exact address, phone,
 * legal ID, private notes) appear anywhere in a serialized capsule payload.
 */
export function assertCapsuleNoPiiLeak(
	capsule: unknown,
	forbiddenSecrets: string[],
): PiiLeakAudit {
	const serialized = JSON.stringify(capsule).toLowerCase();
	const leakedTokens: string[] = [];

	for (const secret of forbiddenSecrets) {
		const trimmed = secret.trim();
		if (trimmed.length >= 3 && serialized.includes(trimmed.toLowerCase())) {
			leakedTokens.push(trimmed);
		}
	}

	return {
		clean: leakedTokens.length === 0,
		leakedTokens,
	};
}

/**
 * Issues a generic, single-use, recipient-bound, expiring disclosure token
 * (usable for exact visit addresses, pickup codes, check-in PINs, etc.).
 */
export function issueOneTimeDisclosureToken<TPayload>(params: {
	tokenId: string;
	appId: string;
	capsuleId: string;
	recipientDid: string;
	createdAt: string;
	expiresAt: string;
	payload: TPayload;
}): OneTimeDisclosureToken<TPayload> {
	return {
		...params,
		usedAt: null,
	};
}

/**
 * Pure state transition: single use only holds if the issuer persists
 * `updatedToken` atomically before disclosing `payload`.
 */
export function redeemOneTimeDisclosureToken<TPayload>(
	token: OneTimeDisclosureToken<TPayload>,
	recipientDid: string,
	nowIso: string,
): DisclosureRedemptionResult<TPayload> {
	if (token.usedAt !== null) {
		return {
			accepted: false,
			reason: "Token has already been redeemed.",
			updatedToken: token,
		};
	}
	if (token.recipientDid !== recipientDid) {
		return {
			accepted: false,
			reason: "Token is bound to a different recipient identity.",
			updatedToken: token,
		};
	}
	if (!(Date.parse(token.createdAt) <= Date.parse(nowIso))) {
		return {
			accepted: false,
			reason: "Token is not valid yet.",
			updatedToken: token,
		};
	}
	if (!(Date.parse(nowIso) <= Date.parse(token.expiresAt))) {
		return {
			accepted: false,
			reason: "Token has expired.",
			updatedToken: token,
		};
	}

	return {
		accepted: true,
		payload: token.payload,
		updatedToken: {
			...token,
			usedAt: nowIso,
		},
	};
}
