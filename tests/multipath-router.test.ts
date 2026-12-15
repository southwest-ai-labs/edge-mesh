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
  type RoutingMode,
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

  it("spreads split_multipath shares across protocol kinds instead of taking the first N adapters", async () => {
    const httpsA: PaddedWireShare[] = [];
    const httpsB: PaddedWireShare[] = [];
    const tor: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter([
      makeMockAdapter("https-a", "https_relay", { sink: httpsA }),
      makeMockAdapter("https-b", "https_relay", { sink: httpsB }),
      makeMockAdapter("tor-v3", "tor_onion_v3", { sink: tor }),
    ]);

    const payload = new TextEncoder().encode("spread-across-protocol-kinds");
    const res = await router.dispatchSealedPack("peer-dest", payload, {
      type: "split_multipath",
      thresholdK: 2,
      totalSharesN: 2,
    });

    expect(res.deliveredVia).toHaveLength(2);
    expect(res.deliveredVia).toContain("tor-v3");
    expect(res.deliveredVia.filter((id) => id.startsWith("https-"))).toHaveLength(1);
    expect(httpsA.length + httpsB.length).toBe(1);
    expect(tor).toHaveLength(1);
    const restored = reconstructMultipathShares([...httpsA, ...httpsB, ...tor]);
    expect(new TextDecoder().decode(restored)).toBe("spread-across-protocol-kinds");
  });

  it("spreads shares so no protocol gets k shares when distinct kinds can avoid it", async () => {
    const received: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter([
      makeMockAdapter("https-a", "https_relay", { sink: received }),
      makeMockAdapter("tor-v3", "tor_onion_v3", { sink: received }),
      makeMockAdapter("local-q", "local_offline_queue", { sink: received }),
      makeMockAdapter("p2p-mesh", "p2p_edge_mesh", { sink: received }),
    ]);

    const res = await router.dispatchSealedPack("peer-dest", new Uint8Array([4, 5, 6]), {
      type: "split_multipath",
      thresholdK: 2,
      totalSharesN: 4,
    });

    expect(res.deliveredVia).toHaveLength(4);
    expect(new Set(res.deliveredVia).size).toBe(4);
    expect(received).toHaveLength(4);
  });

  it("rejects split_multipath when K-1 shares per protocol is impossible (fail-closed)", async () => {
    const sent: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter([
      makeMockAdapter("https-only", "https_relay", { sink: sent }),
      makeMockAdapter("tor-1", "tor_onion_v3", { sink: sent }),
      makeMockAdapter("tor-2", "tor_onion_v3", { sink: sent }),
      makeMockAdapter("tor-3", "tor_onion_v3", { sink: sent }),
    ]);

    await expect(
      router.dispatchSealedPack("peer-dest", new Uint8Array([1, 2, 3]), {
        type: "split_multipath",
        thresholdK: 2,
        totalSharesN: 4,
      }),
    ).rejects.toBeInstanceOf(PrivacyPolicyViolationError);
    expect(sent).toHaveLength(0);
  });

  it("rejects k=2/n=3 when only 2 transport kinds are available (a kind would carry K shares)", async () => {
    const sent: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter([
      makeMockAdapter("https-a", "https_relay", { sink: sent }),
      makeMockAdapter("https-b", "https_relay", { sink: sent }),
      makeMockAdapter("tor-v3", "tor_onion_v3", { sink: sent }),
    ]);

    await expect(
      router.dispatchSealedPack("peer-dest", new Uint8Array([1, 2, 3]), {
        type: "split_multipath",
        thresholdK: 2,
        totalSharesN: 3,
      }),
    ).rejects.toBeInstanceOf(PrivacyPolicyViolationError);
    expect(sent).toHaveLength(0);
  });

  it("accepts k=2/n=3 with 3 kinds and no kind receives K shares", async () => {
    const kinds = new Map<string, RouteTransportAdapter["kind"]>();
    const sent: PaddedWireShare[] = [];
    const adopter = (id: string, kind: RouteTransportAdapter["kind"]) => {
      kinds.set(id, kind);
      return makeMockAdapter(id, kind, { sink: sent });
    };
    const router = new MultipathTransportRouter([
      adopter("p2p-mesh", "p2p_edge_mesh"),
      adopter("https-cf", "https_relay"),
      adopter("tor-v3", "tor_onion_v3"),
    ]);

    const res = await router.dispatchSealedPack("peer-dest", new Uint8Array([7, 8, 9]), {
      type: "split_multipath",
      thresholdK: 2,
      totalSharesN: 3,
    });

    expect(res.deliveredVia).toHaveLength(3);
    expect(sent).toHaveLength(3);
    const perKind = new Map<string, number>();
    for (const id of res.deliveredVia) {
      const kind = kinds.get(id)!;
      perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
    }
    expect(perKind.size).toBe(3);
    for (const count of perKind.values()) {
      expect(count).toBeLessThan(2);
    }
  });

  it("rejects unknown routing modes without dispatching anything (fail-closed)", async () => {
    const sent: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter([
      makeMockAdapter("https-cf", "https_relay", { sink: sent }),
      makeMockAdapter("tor-v3", "tor_onion_v3", { sink: sent }),
    ]);

    await expect(
      router.dispatchSealedPack(
        "peer-x",
        new Uint8Array([1, 2, 3]),
        { type: "bogus" } as unknown as RoutingMode,
      ),
    ).rejects.toBeInstanceOf(PrivacyPolicyViolationError);
    expect(sent).toHaveLength(0);
  });

  it("stealth_only positively allowlists Tor/local queue and rejects any other kind", async () => {
    const torSink: PaddedWireShare[] = [];
    const queueSink: PaddedWireShare[] = [];
    const router = new MultipathTransportRouter([
      makeMockAdapter("tor-v3", "tor_onion_v3", { sink: torSink }),
      makeMockAdapter("local-q", "local_offline_queue", { sink: queueSink }),
      makeMockAdapter(
        "bogus-transport",
        "bogus_transport" as RouteTransportAdapter["kind"],
      ),
    ]);

    await expect(
      router.dispatchSealedPack("peer-x", new Uint8Array([1]), {
        type: "stealth_only",
      }),
    ).rejects.toBeInstanceOf(PrivacyPolicyViolationError);
    expect(torSink).toHaveLength(0);
    expect(queueSink).toHaveLength(0);

    expect(router.setAdapterEnabled("bogus-transport", false)).toBe(true);
    const res = await router.dispatchSealedPack("peer-x", new Uint8Array([1, 2, 3]), {
      type: "stealth_only",
    });
    expect(["tor-v3", "local-q"]).toContain(res.deliveredVia[0]);
    expect(res.deliveredVia).toHaveLength(1);
    expect(torSink.length + queueSink.length).toBe(1);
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
