import type { PasskeyInfo } from "../../shared/types.ts";
import { ApiError, api } from "./api.ts";

function toBase64Url(buf: ArrayBuffer): string {
	let s = "";
	for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
	return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}

const refs = (list?: { type: "public-key"; id: string }[] | null) =>
	(list ?? []).map((c) => ({ type: c.type, id: fromBase64Url(c.id) }));

/** Turns the browser's technical passkey errors into something a person can act on. */
function explain(e: unknown): never {
	if (e instanceof ApiError) throw e;
	const name = e instanceof DOMException ? e.name : "";
	if (name === "NotAllowedError") throw new Error("The passkey prompt was closed or timed out. Try again.");
	if (name === "InvalidStateError") throw new Error("This device already has a passkey for Folio.");
	if (name === "SecurityError") throw new Error("Passkeys only work on Folio's own address.");
	throw new Error("This browser could not use a passkey. Try another browser or device.");
}

function requireSupport() {
	if (!("PublicKeyCredential" in window)) {
		throw new Error("This browser does not support passkeys. Try another browser or device.");
	}
}

export async function signInWithPasskey() {
	requireSupport();
	const o = await api.loginBegin();
	let cred: PublicKeyCredential;
	try {
		cred = (await navigator.credentials.get({
			publicKey: {
				challenge: fromBase64Url(o.challenge),
				rpId: o.rpId,
				userVerification: "required",
				allowCredentials: refs(o.allowCredentials),
			},
		})) as PublicKeyCredential;
	} catch (e) {
		return explain(e);
	}
	const r = cred.response as AuthenticatorAssertionResponse;
	return api.loginFinish({
		challengeId: o.challengeId,
		credentialId: cred.id,
		authenticatorData: toBase64Url(r.authenticatorData),
		clientDataJSON: toBase64Url(r.clientDataJSON),
		signature: toBase64Url(r.signature),
	});
}

export async function createPasskey(name: string): Promise<PasskeyInfo[]> {
	requireSupport();
	const o = await api.passkeyBegin();
	let cred: PublicKeyCredential;
	try {
		cred = (await navigator.credentials.create({
			publicKey: {
				challenge: fromBase64Url(o.challenge),
				rp: o.rp,
				user: { ...o.user, id: fromBase64Url(o.user.id) },
				pubKeyCredParams: o.pubKeyCredParams,
				excludeCredentials: refs(o.excludeCredentials),
				authenticatorSelection: o.authenticatorSelection,
				attestation: "none",
			},
		})) as PublicKeyCredential;
	} catch (e) {
		return explain(e);
	}
	const r = cred.response as AuthenticatorAttestationResponse;
	return api.passkeyFinish({
		challengeId: o.challengeId,
		credentialId: cred.id,
		name,
		authenticatorData: toBase64Url(r.getAuthenticatorData()),
		clientDataJSON: toBase64Url(r.clientDataJSON),
	});
}

/** A sensible default name, so nobody has to type one. */
export function deviceName(): string {
	const ua = navigator.userAgent;
	if (/iPhone/.test(ua)) return "iPhone";
	if (/iPad/.test(ua)) return "iPad";
	if (/Android/.test(ua)) return "Android phone";
	if (/Mac/.test(ua)) return "Mac";
	if (/Windows/.test(ua)) return "Windows PC";
	return "Passkey";
}
