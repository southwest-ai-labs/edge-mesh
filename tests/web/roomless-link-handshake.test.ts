import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
	type LinkTransport,
	type PeerLink,
	createLoopbackHub,
	createMesh,
} from "../../src/web/index.js";
import { makeDev, makeVault, pair, until } from "./helpers.js";

/**
 * A link transport with no rooms, like qr-sdp: `join()` does nothing and the one physical link (the data channel)
 * appears on both sides at the same time, outside any room. This is the path where the mesh has to authenticate a
 * link that already exists when it starts.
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

describe("roomless links (qr-sdp): pairing over the physical link, then sync", () => {
	it("both meshes authenticate the link that existed before start and replicate the Y.Doc both ways", async () => {
		const net = roomlessNet();
		const hostVault = await makeVault("qr-host");
		const guestVault = await makeVault("qr-guest");
		const hostDoc = new Y.Doc();
		const guestDoc = new Y.Doc();
		const host = createMesh({
			appId: "fize",
			topic: "fize/data/r1",
			doc: hostDoc,
			vault: hostVault,
			signaling: [net.a],
			deviceName: "qr-host",
		});
		const guest = createMesh({
			appId: "fize",
			topic: "fize/data/r1",
			doc: guestDoc,
			vault: guestVault,
			signaling: [net.b],
			deviceName: "qr-guest",
		});
		await host.ready;
		await guest.ready;
		// nothing is paired yet: no room to join and nothing running
		expect(host.status).toBe("off");
		expect(guest.status).toBe("off");

		host.on("sas", (p) => p.confirm());
		const offer = await host.pairHost();
		const joined = guest.pairJoin(offer.payload, { confirmSas: () => true });
		// the QR/SDP exchange completes while both meshes are still off: the link is wired before start()
		await net.connect(hostVault.deviceId, guestVault.deviceId);
		await joined;

		// after the paired event both meshes start; the link that predates the start must be authenticated
		await until(
			() =>
				host.peers.includes(guestVault.deviceId) &&
				guest.peers.includes(hostVault.deviceId),
			10_000,
		);
		expect(host.status).toBe("online");
		expect(guest.status).toBe("online");

		hostDoc.getMap("meta").set("from-host", "h");
		await until(() => guestDoc.getMap("meta").get("from-host") === "h", 10_000);
		guestDoc.getMap("meta").set("from-guest", "g");
		await until(() => hostDoc.getMap("meta").get("from-guest") === "g", 10_000);

		host.destroy();
		guest.destroy();
	});

	it("keeps the K_HELLO an online peer sent while this mesh was still off", async () => {
		const hub = createLoopbackHub();
		const net = roomlessNet();
		const owner = await makeDev("live-owner", hub, undefined, {
			signaling: [hub.transport(), net.a],
		});
		const member = await makeDev("live-member", hub);
		await pair(owner, member); // the owner's SAS listener confirms every later prompt too
		await until(
			() => owner.mesh.status === "online" && member.mesh.status === "online",
			10_000,
		);

		const lateVault = await makeVault("qr-late");
		const lateDoc = new Y.Doc();
		const late = createMesh({
			appId: "fize",
			topic: "fize/data/r1",
			doc: lateDoc,
			vault: lateVault,
			signaling: [net.b],
			deviceName: "qr-late",
		});
		await late.ready;
		expect(late.status).toBe("off");

		const offer = await owner.mesh.pairHost();
		const joined = late.pairJoin(offer.payload, { confirmSas: () => true });
		// the owner is online: it challenges this roomless link (K_HELLO) while the late mesh is still off
		await net.connect(owner.vault.deviceId, lateVault.deviceId);
		await joined;

		await until(
			() =>
				owner.mesh.peers.includes(lateVault.deviceId) &&
				late.peers.includes(owner.vault.deviceId),
			10_000,
		);
		owner.doc.getMap("meta").set("owner-value", "o");
		await until(
			() => lateDoc.getMap("meta").get("owner-value") === "o",
			10_000,
		);
		lateDoc.getMap("meta").set("late-value", "l");
		await until(
			() => owner.doc.getMap("meta").get("late-value") === "l",
			10_000,
		);

		owner.mesh.destroy();
		member.mesh.destroy();
		late.destroy();
	});
});
