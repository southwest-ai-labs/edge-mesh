/**
 * multipath-dispersal.ts — Pure-TS GF(256) Shamir k-of-N Information Dispersal
 * + Uniform Bucket Padding for @swal/edge-mesh.
 *
 * Byte-for-byte compatible with Rust `crates/xavier-vpack/src/dispersal.rs`:
 *   - Field: GF(2^8) with AES irreducible polynomial 0x11b
 *   - Uniform padding buckets: 4 KiB, 16 KiB, 64 KiB, 256 KiB, 1 MiB
 *   - Distinct random `wireEnvelopeId` per share to prevent cross-protocol correlation
 */

const PADDING_BUCKETS = [4_096, 16_384, 65_536, 262_144, 1_048_576] as const;

export interface PaddedWireShare {
	readonly wireEnvelopeId: string;
	readonly shareIndex: number;
	readonly thresholdK: number;
	readonly totalSharesN: number;
	readonly paddedPayload: Uint8Array;
}

export function gf256Mul(aInput: number, bInput: number): number {
	let a = aInput & 0xff;
	let b = bInput & 0xff;
	let p = 0;
	for (let i = 0; i < 8; i++) {
		if ((b & 1) !== 0) {
			p ^= a;
		}
		const hiBit = (a & 0x80) !== 0;
		a = (a << 1) & 0xff;
		if (hiBit) {
			a ^= 0x1b;
		}
		b >>= 1;
	}
	return p;
}

export function gf256Inv(aInput: number): number {
	const a = aInput & 0xff;
	if (a === 0) {
		throw new RangeError("Division by zero in GF(256)");
	}
	let res = 1;
	let base = a;
	let exp = 254;
	while (exp > 0) {
		if ((exp & 1) !== 0) {
			res = gf256Mul(res, base);
		}
		base = gf256Mul(base, base);
		exp >>= 1;
	}
	return res;
}

function randomBytes(len: number): Uint8Array {
	const out = new Uint8Array(len);
	globalThis.crypto.getRandomValues(out);
	return out;
}

function bytesToHex(bytes: Uint8Array): string {
	let hex = "";
	for (let i = 0; i < bytes.length; i++) {
		hex += bytes[i]!.toString(16).padStart(2, "0");
	}
	return hex;
}

export function padUniform(data: Uint8Array): Uint8Array {
	const minLen = 4 + data.length;
	let targetLen: number | undefined;
	for (const bucket of PADDING_BUCKETS) {
		if (bucket >= minLen) {
			targetLen = bucket;
			break;
		}
	}
	if (targetLen === undefined) {
		targetLen = Math.ceil(minLen / 65_536) * 65_536;
	}

	const out = new Uint8Array(targetLen);
	const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
	view.setUint32(0, data.length, false);
	out.set(data, 4);
	if (targetLen > 4 + data.length) {
		out.set(randomBytes(targetLen - (4 + data.length)), 4 + data.length);
	}
	return out;
}

export function unpadUniform(padded: Uint8Array): Uint8Array {
	if (padded.length < 4) {
		throw new Error("Padded share payload too short");
	}
	const view = new DataView(
		padded.buffer,
		padded.byteOffset,
		padded.byteLength,
	);
	const len = view.getUint32(0, false);
	if (4 + len > padded.length) {
		throw new Error("Invalid length prefix in padded payload");
	}
	return padded.slice(4, 4 + len);
}

/**
 * Deterministic polynomial evaluation helper (also usable for cross-language test vectors).
 */
export function splitMultipathShares(
	sealedBytes: Uint8Array,
	thresholdK: number,
	totalN: number,
): PaddedWireShare[] {
	if (
		!Number.isInteger(thresholdK) ||
		!Number.isInteger(totalN) ||
		thresholdK < 2 ||
		totalN < thresholdK ||
		totalN > 255
	) {
		throw new RangeError(
			`Invalid k-of-N parameters: k=${thresholdK}, n=${totalN}`,
		);
	}

	const padded = padUniform(sealedBytes);
	const buffers = Array.from(
		{ length: totalN },
		() => new Uint8Array(padded.length),
	);
	const coeffs = new Uint8Array(thresholdK);

	for (let byteIdx = 0; byteIdx < padded.length; byteIdx++) {
		coeffs[0] = padded[byteIdx]!;
		if (thresholdK > 1) {
			const rand = randomBytes(thresholdK - 1);
			coeffs.set(rand, 1);
		}
		for (let i = 0; i < totalN; i++) {
			const x = i + 1;
			let y = 0;
			for (let c = thresholdK - 1; c >= 0; c--) {
				y = gf256Mul(y, x) ^ coeffs[c]!;
			}
			buffers[i]![byteIdx] = y;
		}
	}

	return buffers.map((buf, idx) => ({
		wireEnvelopeId: `sws-${bytesToHex(randomBytes(16))}`,
		shareIndex: idx + 1,
		thresholdK,
		totalSharesN: totalN,
		paddedPayload: buf,
	}));
}

export function reconstructMultipathShares(
	shares: readonly PaddedWireShare[],
): Uint8Array {
	if (shares.length === 0) {
		throw new Error("No shares provided for reconstruction");
	}
	const k = shares[0]!.thresholdK;
	if (k < 2 || shares.length < k) {
		throw new Error(`Need at least ${k} shares, got ${shares.length}`);
	}

	const selected = shares.slice(0, k);
	const payloadLen = selected[0]!.paddedPayload.length;
	for (const s of selected) {
		if (
			s.paddedPayload.length !== payloadLen ||
			s.shareIndex <= 0 ||
			s.shareIndex > 255
		) {
			throw new Error(
				"Inconsistent share payload length or invalid shareIndex",
			);
		}
	}

	const lagrange = new Uint8Array(k);
	for (let j = 0; j < k; j++) {
		const xj = selected[j]!.shareIndex;
		let num = 1;
		let den = 1;
		for (let m = 0; m < k; m++) {
			if (m === j) continue;
			const xm = selected[m]!.shareIndex;
			if (xm === xj) {
				throw new Error(`Duplicate shareIndex ${xj}`);
			}
			num = gf256Mul(num, xm);
			den = gf256Mul(den, xj ^ xm);
		}
		lagrange[j] = gf256Mul(num, gf256Inv(den));
	}

	const padded = new Uint8Array(payloadLen);
	for (let byteIdx = 0; byteIdx < payloadLen; byteIdx++) {
		let acc = 0;
		for (let j = 0; j < k; j++) {
			acc ^= gf256Mul(selected[j]!.paddedPayload[byteIdx]!, lagrange[j]!);
		}
		padded[byteIdx] = acc;
	}

	return unpadUniform(padded);
}
