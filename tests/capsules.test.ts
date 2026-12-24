import { describe, expect, it } from "vitest";
import {
	assertCapsuleNoPiiLeak,
	canonicalCapsuleTopic,
	createSignedDiscoveryCapsule,
	fuzzGeohash,
	issueOneTimeDisclosureToken,
	redeemOneTimeDisclosureToken,
	verifySignedDiscoveryCapsule,
} from "../src/capsules/index.js";
import { identityKeygen, identitySign, identityVerify } from "../src/web/pq.js";

describe("@swal/edge-mesh capsules", () => {
	it("creates a canonical swal/ namespace signed capsule and audits PII leaks", async () => {
		const capsule = await createSignedDiscoveryCapsule({
			capsuleId: "cap-001",
			appId: "nido",
			domain: "listings",
			entityType: "rental_unit",
			fullGeohash: "d29e6x9z8q",
			publishedAt: "2026-12-24T00:00:00.000Z",
			expiresAt: "2027-01-24T00:00:00.000Z",
			metadata: { monthlyRent: 750_000, currency: "COP", areaM2: 22 },
			preview: { boundingWidthM: 4, boundingDepthM: 5.5 },
			signer: {
				deviceId: "dev-owner-01",
				publicKeyHint: "did:swal:owner01#mldsa",
				sign: async (bytes) => new Uint8Array([bytes.length % 255, 0xaa, 0xbb]),
			},
		});

		expect(fuzzGeohash("d29e6x9z8q")).toBe("d29e6x");
		expect(capsule.topic).toBe("swal/nido/listings/d29e");
		expect(canonicalCapsuleTopic("Hosteler IA", "Offers", "d29e6x")).toBe(
			"swal/hosteler-ia/offers/d29e",
		);
		expect(capsule.signatureAlgorithm).toBe("ML-DSA-65");
		expect(capsule.signatureHex.endsWith("aabb")).toBe(true);

		const audit = assertCapsuleNoPiiLeak(capsule, [
			"Calle 45 #12-34",
			"3005551234",
		]);
		expect(audit).toEqual({ clean: true, leakedTokens: [] });
	});

	it("enforces single-use, recipient-bound, expiring disclosure tokens", () => {
		const token = issueOneTimeDisclosureToken({
			tokenId: "tok-1",
			appId: "nido",
			capsuleId: "cap-001",
			recipientDid: "did:swal:visitor-1",
			createdAt: "2026-12-24T10:00:00.000Z",
			expiresAt: "2026-12-24T18:00:00.000Z",
			payload: { exactAddress: "Verified Street #10-25", pin: "4821" },
		});

		const wrongUser = redeemOneTimeDisclosureToken(
			token,
			"did:swal:other",
			"2026-12-24T12:00:00.000Z",
		);
		expect(wrongUser.accepted).toBe(false);

		const ok = redeemOneTimeDisclosureToken(
			token,
			"did:swal:visitor-1",
			"2026-12-24T12:00:00.000Z",
		);
		expect(ok.accepted).toBe(true);
		expect(ok.payload?.pin).toBe("4821");

		const replay = redeemOneTimeDisclosureToken(
			ok.updatedToken,
			"did:swal:visitor-1",
			"2026-12-24T12:05:00.000Z",
		);
		expect(replay.accepted).toBe(false);
	});

	it("verifies real ML-DSA-65 capsules and rejects anything altered, expired or malformed", async () => {
		const keys = identityKeygen();
		const capsule = await createSignedDiscoveryCapsule({
			capsuleId: "cap-1",
			appId: "nido",
			domain: "listings",
			entityType: "rental_unit",
			fullGeohash: "d29e6x9z8q",
			publishedAt: "2026-12-24T00:00:00.000Z",
			expiresAt: "2027-01-24T00:00:00.000Z",
			metadata: { rent: 750_000, note: undefined },
			preview: {},
			signer: {
				deviceId: "owner",
				publicKeyHint: "hint",
				sign: async (bytes) => identitySign(keys.secretKey, bytes),
			},
		});
		const now = "2026-12-25T00:00:00.000Z";
		const check = (c: unknown, publicKey = keys.publicKey, at = now) =>
			verifySignedDiscoveryCapsule(
				c as typeof capsule,
				(_signer, payload, signature) =>
					identityVerify(publicKey, payload, signature),
				at,
			);

		// Survives the wire, whatever the key order.
		const wire = JSON.parse(JSON.stringify(capsule));
		const reordered = Object.fromEntries(Object.entries(wire).reverse());
		expect(await check(wire)).toBe(true);
		expect(await check(reordered)).toBe(true);

		expect(await check({ ...wire, metadata: { rent: 1 } })).toBe(false);
		expect(await check({ ...wire, extra: 1 })).toBe(false);
		expect(await check({ ...wire, topic: "swal/other/listings/d29e" })).toBe(
			false,
		);
		expect(await check({ ...wire, signatureHex: "" })).toBe(false);
		expect(await check(wire, identityKeygen().publicKey)).toBe(false);
		expect(await check(wire, keys.publicKey, "2027-01-24T00:00:00.000Z")).toBe(
			false,
		);
		expect(await check(wire, keys.publicKey, "not a date")).toBe(false);
		expect(await check(null)).toBe(false);
		expect(
			await verifySignedDiscoveryCapsule(
				wire,
				() => {
					throw new Error("no key");
				},
				now,
			),
		).toBe(false);
	});

	it("rejects disclosure when a date cannot be read", () => {
		const token = issueOneTimeDisclosureToken({
			tokenId: "t",
			appId: "nido",
			capsuleId: "c",
			recipientDid: "r",
			createdAt: "2026-12-24T10:00:00.000Z",
			expiresAt: "never",
			payload: "address",
		});
		const result = redeemOneTimeDisclosureToken(
			token,
			"r",
			"2026-12-24T12:00:00.000Z",
		);
		expect(result.accepted).toBe(false);
		expect(result.payload).toBeUndefined();
	});

	it("rejects disclosure when the creation date is unreadable or in the future", () => {
		for (const createdAt of ["never", "2026-12-25T00:00:00.000Z"]) {
			const token = issueOneTimeDisclosureToken({
				tokenId: "t",
				appId: "nido",
				capsuleId: "c",
				recipientDid: "r",
				createdAt,
				expiresAt: "2026-12-30T00:00:00.000Z",
				payload: "address",
			});
			const result = redeemOneTimeDisclosureToken(
				token,
				"r",
				"2026-12-24T12:00:00.000Z",
			);
			expect(result.accepted).toBe(false);
			expect(result.payload).toBeUndefined();
		}
	});
});
