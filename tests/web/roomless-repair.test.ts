import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
	createMesh,
	type LinkTransport,
	type PeerLink,
} from "../../src/web/index.js";
import { makeVault, until } from "./helpers.js";

/**
 * A link transport with no rooms, like qr-sdp: `join()` does nothing and the one physical link (the data channel)
 * appears on both sides at the same time, outside any room. A reloaded device that re-pairs over one of these links
 * has no second chance: whatever the mesh closes here never comes back from `join()`.
 */
function roomlessNet() {
	const subsA = new Set<(l: PeerLink, rid: string) => void>();
	const subsB = new Set<(l: PeerLink, rid: string) => void>();
	const mk = (
		subs: Set<(l: PeerLink, rid: string) => void>,
		name: string,
	): LinkTransport => ({
		kind: "link",
		name,
		async join() {}, // no rooms: links never come from joining
		onLink(cb) {
			subs.add(cb);
			return () => void subs.delete(cb);
		},
		leave() {},
		close() {
			subs.clear();
		},
	});
	const linkPair = (aId: string, bId: string): [PeerLink, PeerLink] => {
		type End = {
			id: string;
			msg: Array<(d: Uint8Array) => void>;
			close: Array<() => void>;
			closed: boolean;
		};
		const end = (id: string): End => ({
			id,
			msg: [],
			close: [],
			closed: false,
		});
		// each end sees the id of its remote peer
		const a = end(bId);
		const b = end(aId);
		const link = (me: End, other: End): PeerLink => ({
			id: me.id,
			send(data) {
				if (me.closed) return;
				const copy = data.slice();
				queueMicrotask(() => {
					for (const cb of other.msg) cb(copy);
				});
			},
			onMessage: (cb) => void me.msg.push(cb),
			onClose: (cb) => void me.close.push(cb),
			close() {
				if (me.closed) return;
				me.closed = true;
				other.closed = true;
				queueMicrotask(() => {
					for (const cb of me.close) cb();
					for (const cb of other.close) cb();
				});
			},
		});
		return [link(a, b), link(b, a)];
	};
	return {
		a: mk(subsA, "roomless-a"),
		b: mk(subsB, "roomless-b"),
		/** The physical channel opens: both sides get the same link, with rid "". */
		async connect(aId: string, bId: string) {
			const seen = () => subsA.size > 0 && subsB.size > 0;
			for (let i = 0; !seen(); i++) {
				if (i > 2000)
					throw new Error("meshes never registered a link subscriber");
				await new Promise((r) => setTimeout(r, 1));
			}
			const [la, lb] = linkPair(aId, bId);
			for (const cb of subsA) cb(la, "");
			for (const cb of subsB) cb(lb, "");
		},
	};
}

describe("roomless re-pairing (Fi'ze #94): a reloaded, already-paired device pairs again over a new physical link", () => {
	it("keeps the link that carried the pairing: both sides keep 1 peer and the Y.Doc replicates both ways", async () => {
		const net = roomlessNet();
		const hostVault = await makeVault("repair-host");
		const guestVault = await makeVault("repair-guest");
		const hostDoc = new Y.Doc();
		const guestDoc = new Y.Doc();
		const host = createMesh({
			appId: "fize",
			topic: "fize/data/r1",
			doc: hostDoc,
			vault: hostVault,
			signaling: [net.a],
			deviceName: "repair-host",
		});
		const guest = createMesh({
			appId: "fize",
			topic: "fize/data/r1",
			doc: guestDoc,
			vault: guestVault,
			signaling: [net.b],
			deviceName: "repair-guest",
		});
		await host.ready;
		await guest.ready;

		// first pairing, over the roomless link
		host.on("sas", (p) => p.confirm());
		const offer = await host.pairHost();
		const joined = guest.pairJoin(offer.payload, { confirmSas: () => true });
		await net.connect(hostVault.deviceId, guestVault.deviceId);
		await joined;
		await until(
			() =>
				host.peers.length === 1 &&
				guest.peers.length === 1 &&
				host.peers[0] === guestVault.deviceId,
			10_000,
		);
		hostDoc.getMap("meta").set("before-repair", "h");
		await until(
			() => guestDoc.getMap("meta").get("before-repair") === "h",
			10_000,
		);

		// "reload": the guest's process goes away and a new mesh instance comes up on the SAME vault (same identity,
		// pinned root and trust state). A device that is already paired starts its network on its own, before pairing.
		guest.destroy();
		const reloaded = createMesh({
			appId: "fize",
			topic: "fize/data/r1",
			doc: guestDoc,
			vault: guestVault,
			signaling: [net.b],
			deviceName: "repair-guest",
		});
		await reloaded.ready;
		expect(reloaded.status).toBe("connecting"); // running, no links yet

		// re-pair over a NEW roomless link (qr-sdp: joining creates nothing, the channel is the only path)
		const offer2 = await host.pairHost();
		const rejoined = reloaded.pairJoin(offer2.payload, {
			confirmSas: () => true,
		});
		await net.connect(hostVault.deviceId, guestVault.deviceId);
		await rejoined;

		// the pairing link must survive the re-pair: no transport event will ever bring it back
		await until(
			() =>
				host.peers.length === 1 &&
				reloaded.peers.length === 1 &&
				reloaded.peers[0] === hostVault.deviceId,
			10_000,
		);
		expect(reloaded.status).toBe("online");
		expect(host.status).toBe("online");

		hostDoc.getMap("meta").set("after-repair-host", "h2");
		await until(
			() => guestDoc.getMap("meta").get("after-repair-host") === "h2",
			10_000,
		);
		guestDoc.getMap("meta").set("after-repair-guest", "g2");
		await until(
			() => hostDoc.getMap("meta").get("after-repair-guest") === "g2",
			10_000,
		);

		host.destroy();
		reloaded.destroy();
	});
});
