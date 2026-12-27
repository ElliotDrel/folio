import { type SubmitEvent, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { api, messageOf } from "../lib/api.ts";
import { safeNext } from "../lib/format.ts";
import { signInWithPasskey } from "../lib/passkey.ts";
import { useSession, useTitle } from "../lib/session.ts";
import { FieldError } from "../ui/bits.tsx";
import { Next } from "../ui/Next.tsx";

export default function Login() {
	useTitle("Sign in");
	const { me, setMe } = useSession();
	const [params] = useSearchParams();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [recovering, setRecovering] = useState(false);
	const [recovered, setRecovered] = useState(false);
	const [code, setCode] = useState("");
	const next = safeNext(params.get("next"));

	if (recovered) return <Navigate replace to={`/setup?recovered=1&next=${encodeURIComponent(next)}`} />;
	if (me.signedIn) return <Next to={next} />;
	if (me.needsSetup) return <Navigate replace to={`/setup?next=${encodeURIComponent(next)}`} />;

	const attempt = async (work: () => Promise<void>) => {
		setBusy(true);
		setError("");
		try {
			await work();
		} catch (e) {
			setError(messageOf(e));
		}
		setBusy(false);
	};
	const withPasskey = () => attempt(async () => setMe(await signInWithPasskey()));
	const withCode = (e: SubmitEvent) => {
		e.preventDefault();
		void attempt(async () => {
			const signedIn = await api.setup(code.trim());
			setRecovered(true);
			setMe(signedIn);
		});
	};

	return (
		<main className="gutter mx-auto flex min-h-dvh max-w-[1248px] flex-col justify-center py-16">
			<h1 className="text-search">Folio</h1>
			<p className="mt-4 max-w-[40ch] text-body text-text-secondary">
				A private home for the pages my AI agents write.
			</p>
			{recovering ? (
				<form className="mt-8 max-w-[360px]" onSubmit={withCode}>
					<label htmlFor="code" className="block text-body-sm font-medium">
						Recovery code
					</label>
					<p id="code-hint" className="mb-2 text-body-sm text-text-secondary">
						The setup code from when Folio was first installed.
					</p>
					<input
						id="code"
						type="password"
						autoComplete="off"
						className="field"
						aria-describedby="code-hint"
						// biome-ignore lint/a11y/noAutofocus: they just asked for this field.
						autoFocus
						required
						value={code}
						onChange={(e) => setCode(e.target.value)}
					/>
					<div className="mt-4 flex items-center gap-6">
						<button type="submit" className="btn btn-primary" disabled={busy}>
							{busy ? "Checking" : "Continue"}
						</button>
						<button type="button" className="link" onClick={() => setRecovering(false)}>
							Use a passkey
						</button>
					</div>
				</form>
			) : (
				<div className="mt-8 flex flex-wrap items-center gap-6">
					<button type="button" className="btn" disabled={busy} onClick={() => void withPasskey()}>
						{busy ? "Waiting for your passkey" : "Sign in"}
					</button>
					<button type="button" className="link" onClick={() => setRecovering(true)}>
						Lost your passkey?
					</button>
				</div>
			)}
			<div className="mt-4 min-h-6">{error && <FieldError>{error}</FieldError>}</div>
		</main>
	);
}
