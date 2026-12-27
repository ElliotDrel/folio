import { type SubmitEvent, useState } from "react";
import { useSearchParams } from "react-router";
import { api, messageOf } from "../lib/api.ts";
import { safeNext } from "../lib/format.ts";
import { createPasskey, deviceName } from "../lib/passkey.ts";
import { useSession, useTitle } from "../lib/session.ts";
import { FieldError } from "../ui/bits.tsx";
import { Next } from "../ui/Next.tsx";

export default function Setup() {
	useTitle("Set up");
	const { me, setMe } = useSession();
	const [params] = useSearchParams();
	const recovered = params.has("recovered");
	const next = safeNext(params.get("next"));
	const [code, setCode] = useState("");
	const [name, setName] = useState(deviceName);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [done, setDone] = useState(false);

	if (done || (me.signedIn && !me.needsSetup && !recovered) || (!me.signedIn && !me.needsSetup)) {
		return <Next to={next} />;
	}

	const attempt = async (e: SubmitEvent, work: () => Promise<void>) => {
		e.preventDefault();
		setBusy(true);
		setError("");
		try {
			await work();
		} catch (e) {
			setError(messageOf(e));
		}
		setBusy(false);
	};
	const enterCode = (e: SubmitEvent) => attempt(e, async () => setMe(await api.setup(code.trim())));
	const addPasskey = (e: SubmitEvent) =>
		attempt(e, async () => {
			await createPasskey(name.trim() || deviceName());
			setDone(true);
			setMe({ signedIn: true, needsSetup: false });
		});
	const later = () => {
		sessionStorage.setItem("folio:passkey-later", "1");
		setDone(true);
	};

	return (
		<main className="gutter mx-auto flex min-h-dvh max-w-[1248px] flex-col justify-center py-16">
			<div className="max-w-[440px]">
				{me.signedIn ? (
					<form onSubmit={addPasskey}>
						<h1 className="text-heading-1">Create a passkey</h1>
						<p className="mt-3 text-body text-text-secondary">
							{recovered
								? "You are in. Add a new passkey now so you will not need the code next time."
								: "You will use it to sign in from now on, with your face, fingerprint or device PIN."}
						</p>
						<label htmlFor="name" className="mt-8 mb-2 block text-body-sm font-medium">
							Name for this passkey
						</label>
						<input id="name" className="field" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
						<div className="mt-4 flex items-center gap-6">
							<button type="submit" className="btn btn-primary" disabled={busy}>
								{busy ? "Waiting for your device" : "Create passkey"}
							</button>
							<button type="button" className="link" onClick={later}>
								Do this later
							</button>
						</div>
					</form>
				) : (
					<form onSubmit={enterCode}>
						<h1 className="text-heading-1">Set up Folio</h1>
						<p className="mt-3 text-body text-text-secondary">
							Enter the setup code you chose when you installed Folio. It proves this site is yours.
						</p>
						<label htmlFor="code" className="mt-8 mb-2 block text-body-sm font-medium">
							Setup code
						</label>
						<input
							id="code"
							type="password"
							autoComplete="off"
							className="field"
							required
							value={code}
							onChange={(e) => setCode(e.target.value)}
						/>
						<button type="submit" className="btn btn-primary mt-4" disabled={busy}>
							{busy ? "Checking" : "Continue"}
						</button>
					</form>
				)}
				<div className="mt-4 min-h-6">{error && <FieldError>{error}</FieldError>}</div>
			</div>
		</main>
	);
}
