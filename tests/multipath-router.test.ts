import { describe, expect, it } from "vitest";
import {
  gf256Inv,
  gf256Mul,
  type PaddedWireShare,
  reconstructMultipathShares,
  splitMultipathShares,
} from "../src/transport/multipath-dispersal.js";
import {
  MultipathTransportRouter,
  PrivacyPolicyViolationError,
  type RouteTransportAdapter,
} from "../src/transport/multipath-router.js";

function makeMockAdapter(
  adapterId: string,
  kind: RouteTransportAdapter["kind"],
  opts: { fail?: boolean; sink?: PaddedWireShare[] } = {},
): RouteTransportAdapter {
  return {
    adapterId,
    kind,
    async sendShare(_destination, share) {
      if (opts.fail) {
        throw new Error(`${adapterId} down`);
      }
      opts.sink?.push(share);
    },
  };
}

describe("GF(256) SplitMultipath Dispersal & Anti-Correlation Router", () => {
  it("satisfies GF(256) multiplicative inverse invariants", () => {
    for (let x = 1; x <= 255; x++) {
      expect(gf256Mul(x, gf256Inv(x))).toBe(1);
    }
    expect(() => gf256Inv(0)).toThrow();
  });

  it("splits into uniform padded shares and reconstructs from any k-of-N subset", () => {
    const secret = new TextEncoder().encode("SealedVectorPack-v2-opaque-ciphertext-payload");
    const shares = splitMultipathShares(secret, 2, 3);

    expect(shares).toHaveLength(3);
    // Uniform bucket length (4096 B minimum) defeats packet-size fingerprinting
    expect(shares[0]!.paddedPayload.length).toBe(4096);
    expect(shares[1]!.paddedPayload.length).toBe(4096);
    expect(shares[2]!.paddedPayload.length).toBe(4096);

    // Distinct wireEnvelopeId per share
    const ids = new Set(shares.map((s) => s.wireEnvelopeId));
    expect(ids.size).toBe(3);

    const recovered = reconstructMultipathShares([shares[0]!, shares[2]!]);
    expect(new TextDecoder().decode(recovered)).toBe(
      "SealedVectorPack-v2-opaque-ciphertext-payload",
    );
    expect(() => reconstructMultipathShares([shares[0]!])).toThrow();
  });

  it("blocks clearnet adapters in stealth_only mode (fail-closed)", async () => {
    const router = new MultipathTransportRouter([
      makeMockAdapter("https-cf", "https_relay"),
      makeMockAdapter("tor-v3", "tor_onion_v3"),
    ]);

    await expect(
      router.dispatchSealedPack("peer-x", new Uint8Array([1, 2, 3]), {
        type: "stealth_only",
      }),
    ).rejects.toBeInstanceOf(PrivacyPolicyViolationError);

    // Hot-disconnect clearnet -> stealth_only succeeds strictly over Tor
    expect(router.setAdapterEnabled("https-cf", false)).toBe(true);
    const res = await router.dispatchSealedPack("peer-x", new Uint8Array([1, 2, 3]), {
      type: "stealth_only",
    });
    expect(res.deliveredVia).toEqual(["tor-v3"]);
    expect(res.degraded).toBe(false);
  });

  it("delivers split_multipath k=2/n=3 across P2P + HTTPS + Tor even when 1 protocol drops", async () => {
    const received: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter([
      makeMockAdapter("p2p-mesh", "p2p_edge_mesh", { sink: received }),
      makeMockAdapter("cf-byo", "cloudflare_byo_r2", { fail: true }),
      makeMockAdapter("tor-v3", "tor_onion_v3", { sink: received }),
    ]);

    const payload = new TextEncoder().encode("xavier-encrypted-vector-batch-epoch-42");
    const res = await router.dispatchSealedPack("peer-dest", payload, {
      type: "split_multipath",
      thresholdK: 2,
      totalSharesN: 3,
      maxJitterMs: 0,
    });

    expect(res.deliveredVia).toHaveLength(2);
    expect(res.degraded).toBe(true);
    expect(res.failures).toHaveLength(1);
    expect(received).toHaveLength(2);

    // Receiver reconstructs exact sealed pack from the 2 surviving routes
    const restored = reconstructMultipathShares(received);
    expect(new TextDecoder().decode(restored)).toBe("xavier-encrypted-vector-batch-epoch-42");
  });

  it("fails over cleanly in ordered_fallback and trips circuit breaker", async () => {
    const sink: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter(
      [
        makeMockAdapter("p2p-primary", "p2p_edge_mesh", { fail: true }),
        makeMockAdapter("cpanel-fallback", "cpanel_byo_http", { sink }),
      ],
      { failureThreshold: 2, cooldownMs: 10_000 },
    );

    const r1 = await router.dispatchSealedPack(
      "peer-1",
      new Uint8Array([9, 8, 7]),
      { type: "ordered_fallback" },
      1000,
    );
    expect(r1.deliveredVia).toEqual(["cpanel-fallback"]);
    expect(r1.degraded).toBe(true);

    await router.dispatchSealedPack(
      "peer-1",
      new Uint8Array([9, 8, 7]),
      { type: "ordered_fallback" },
      1100,
    );
    const snap = router.healthSnapshot(1200);
    expect(snap[0]!.state).toBe("open");
    expect(snap[1]!.state).toBe("closed");
  });
});
