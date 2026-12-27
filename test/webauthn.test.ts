import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { b64url, sha256, unb64url } from "../worker/lib/util.ts";
import { assert, type Credential, decodeCBOR, derToRaw, register } from "../worker/lib/webauthn.ts";

const SETUP = "test-setup-token-0123456789";

/** A software authenticator: ES256 key, COSE public key, DER signatures. */
class Authenticator {
	count = 0;
	constructor(
		public keys: CryptoKeyPair,
		public id: Uint8Array = new TextEncoder().encode("credential-id-123"),
	) {}

	static async create(id?: Uint8Array) {
		const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
			"sign",
			"verify",
		])) as CryptoKeyPair;
		return new Authenticator(keys, id);
	}

	async authData(rpID: string, flags: number, attested: boolean): Promise<Uint8Array> {
		const out: number[] = [
			...(await sha256(rpID)),
			flags,
			(this.count >>> 24) & 255,
			(this.count >>> 16) & 255,
			(this.count >>> 8) & 255,
			this.count & 255,
		];
		if (attested) {
			out.push(...new Uint8Array(16), this.id.length >> 8, this.id.length & 255, ...this.id);
			const jwk = (await crypto.subtle.exportKey("jwk", this.keys.publicKey)) as JsonWebKey;
			// COSE_Key map {1:2, 3:-7, -1:1, -2:x, -3:y}
			out.push(
				0xa5,
				0x01,
				0x02,
				0x03,
				0x26,
				0x20,
				0x01,
				0x21,
				0x58,
				0x20,
				...unb64url(jwk.x!)!,
				0x22,
				0x58,
				0x20,
				...unb64url(jwk.y!)!,
			);
		}
		return new Uint8Array(out);
	}

	async sign(authData: Uint8Array, cd: Uint8Array, der = true): Promise<Uint8Array> {
		const msg = new Uint8Array([...authData, ...(await sha256(cd))]);
		const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.keys.privateKey, msg));
		return der ? rawToDer(raw) : raw;
	}
}

function rawToDer(raw: Uint8Array): Uint8Array {
	const int = (b: Uint8Array) => {
		let i = 0;
		while (i < b.length - 1 && b[i] === 0) i++;
		const v = [...b.subarray(i)];
		if (v[0] & 0x80) v.unshift(0);
		return [0x02, v.length, ...v];
	};
	const body = [...int(raw.subarray(0, 32)), ...int(raw.subarray(32))];
	return new Uint8Array([0x30, body.length, ...body]);
}

const clientData = (type: string, challenge: string, origin: string) =>
	new TextEncoder().encode(JSON.stringify({ type, challenge, origin }));

describe("webauthn verification (port of the Go tests)", () => {
	const rp = { id: "art.example.com", origin: "https://art.example.com" };

	it("registers and asserts, enforcing the counter and every check", async () => {
		const a = await Authenticator.create();
		const credID = b64url(a.id);
		const cred: Credential = await register(
			rp,
			"chal-1",
			credID,
			await a.authData(rp.id, 0x45, true),
			clientData("webauthn.create", "chal-1", rp.origin),
		);
		expect(cred.id).toBe(credID);

		a.count = 5;
		let ad = await a.authData(rp.id, 0x05, false);
		const cd = clientData("webauthn.get", "chal-2", rp.origin);
		expect(await assert(rp, cred, "chal-2", ad, cd, await a.sign(ad, cd))).toBe(5);
		// Raw r||s signatures are accepted too.
		expect(await assert(rp, cred, "chal-2", ad, cd, await a.sign(ad, cd, false))).toBe(5);
		cred.signCount = 5;
		await expect(assert(rp, cred, "chal-2", ad, cd, await a.sign(ad, cd))).rejects.toThrow(/counter/);

		a.count = 6;
		ad = await a.authData(rp.id, 0x05, false);
		const cases: Record<string, () => Promise<unknown>> = {
			"wrong origin": async () => {
				const cd = clientData("webauthn.get", "c", "https://evil.example.com");
				return assert(rp, cred, "c", ad, cd, await a.sign(ad, cd));
			},
			"wrong challenge": async () => {
				const cd = clientData("webauthn.get", "other", rp.origin);
				return assert(rp, cred, "c", ad, cd, await a.sign(ad, cd));
			},
			"wrong rpId": async () => {
				const bad = await a.authData("evil.example.com", 0x05, false);
				const cd = clientData("webauthn.get", "c", rp.origin);
				return assert(rp, cred, "c", bad, cd, await a.sign(bad, cd));
			},
			"no user verification": async () => {
				const bad = await a.authData(rp.id, 0x01, false);
				const cd = clientData("webauthn.get", "c", rp.origin);
				return assert(rp, cred, "c", bad, cd, await a.sign(bad, cd));
			},
			"bad signature": async () => {
				const cd = clientData("webauthn.get", "c", rp.origin);
				const sig = await a.sign(ad, cd);
				sig[sig.length - 1] ^= 1;
				return assert(rp, cred, "c", ad, cd, sig);
			},
			"create used for get": async () => {
				const cd = clientData("webauthn.create", "c", rp.origin);
				return assert(rp, cred, "c", ad, cd, await a.sign(ad, cd));
			},
		};
		for (const [name, fn] of Object.entries(cases)) await expect(fn(), name).rejects.toThrow();
	});

	it("rejects a mismatched credential id and counter rollback", async () => {
		const lrp = { id: "localhost", origin: "http://localhost:8080" };
		const a = await Authenticator.create();
		await expect(
			register(
				lrp,
				"c",
				"not-the-id",
				await a.authData(lrp.id, 0x45, true),
				clientData("webauthn.create", "c", lrp.origin),
			),
		).rejects.toThrow(/mismatch/);
		const cred = await register(
			lrp,
			"c",
			b64url(a.id),
			await a.authData(lrp.id, 0x45, true),
			clientData("webauthn.create", "c", lrp.origin),
		);
		cred.signCount = 7;
		const ad = await a.authData(lrp.id, 0x05, false);
		const cd = clientData("webauthn.get", "c", lrp.origin);
		await expect(assert(lrp, cred, "c", ad, cd, await a.sign(ad, cd))).rejects.toThrow(/counter/);
	});

	it("CBOR decoding has limits", () => {
		for (const input of [[], [0x5f], [0x59, 0xff, 0xff], [0xa1], [0xa1, 0xa0, 0x01]]) {
			expect(() => decodeCBOR(new Uint8Array(input), 0, 0), JSON.stringify(input)).toThrow();
		}
		expect(derToRaw(new Uint8Array([0x30, 0x02, 0x05, 0x00]))).toBeNull();
	});
});

it("registers, logs in once per challenge and ends sessions on passkey deletion", async () => {
	const origin = env.PUBLIC_URL;
	const send = (path: string, body: object, cookie = "", method = "POST") =>
		exports.default.fetch(`${origin}/api/${path}`, { method, headers: { origin, cookie }, body: JSON.stringify(body) });
	const setup = await send("auth/setup", { token: SETUP });
	const owner = setup.headers.get("set-cookie")!.split(";")[0];
	const a = await Authenticator.create();
	type Options = { challenge: string; challengeId: string };
	async function add(key: Authenticator) {
		const b = await (await send("passkeys/begin", {}, owner)).json<Options>();
		const response = await send(
			"passkeys/finish",
			{
				challengeId: b.challengeId,
				credentialId: b64url(key.id),
				authenticatorData: b64url(await key.authData("localhost", 0x45, true)),
				clientDataJSON: b64url(clientData("webauthn.create", b.challenge, origin)),
				name: "Laptop",
			},
			owner,
		);
		expect(response.status).toBe(200);
	}
	await add(a);
	const path = `passkeys/${b64url(a.id)}`;
	expect((await send(path, {}, owner, "DELETE")).status).toBe(409);
	const b = await (await send("auth/login/begin", {})).json<Options>();
	a.count++;
	const ad = await a.authData("localhost", 5, false);
	const cd = clientData("webauthn.get", b.challenge, origin);
	const payload = {
		challengeId: b.challengeId,
		credentialId: b64url(a.id),
		authenticatorData: b64url(ad),
		clientDataJSON: b64url(cd),
		signature: b64url(await a.sign(ad, cd)),
	};
	const login = await send("auth/login/finish", payload);
	expect(login.status).toBe(200);
	expect((await send("auth/login/finish", payload)).status).toBe(400);
	const cookie = login.headers.get("set-cookie")!.split(";")[0];
	const me = async () => (await exports.default.fetch(`${origin}/api/me`, { headers: { cookie } })).json();
	expect(await me()).toEqual({ signedIn: true, needsSetup: false });
	await add(await Authenticator.create(new Uint8Array([2])));
	expect((await send(path, {}, owner, "DELETE")).status).toBe(200);
	expect(await me()).toEqual({ signedIn: false, needsSetup: false });
	expect((await send("auth/setup", { token: SETUP })).status).toBe(200);
});
