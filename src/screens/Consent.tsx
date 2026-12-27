import { useState } from "react";
import { useLocation } from "react-router";
import { api, messageOf } from "../lib/api.ts";
import { useTitle } from "../lib/session.ts";
import { useLoad } from "../lib/useLoad.ts";
import { Failed, FieldError, Loading, SwitchRow } from "../ui/bits.tsx";

export default function Consent() {
	const { search } = useLocation();
	const { data, error, reload } = useLoad((signal) => api.consentRequest(search, signal));
	const [allow, setAllow] = useState({ canPublish: true, canShare: true, canDelete: false });
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState("");
	const [left, setLeft] = useState(false);
	useTitle(data ? `Connect ${data.clientName}` : "Connect an app");

	const decide = async (approve: boolean) => {
		if (!data) return;
		setBusy(true);
		setFailed("");
		try {
			const { redirect } = await api.consentDecision({ handle: data.handle, approve, ...allow });
			if (/^(javascript|data|vbscript|blob):/i.test(redirect.trim()))
				throw new Error("That app gave an unsafe return address.");
			location.assign(redirect);
			// Desktop apps open from the link and leave this tab behind.
			setTimeout(() => setLeft(true), 1500);
		} catch (e) {
			setFailed(messageOf(e));
			setBusy(false);
		}
	};

	return (
		<main className="gutter mx-auto flex min-h-dvh max-w-[1248px] flex-col justify-center py-12">
			<div className="max-w-[480px]">
				{left ? (
					<>
						<h1 className="text-heading-1">Back to {data?.clientName}</h1>
						<p className="mt-3 text-body text-text-secondary">You can close this tab.</p>
					</>
				) : data ? (
					<>
						<h1 className="text-heading-1 [overflow-wrap:anywhere]">Connect {data.clientName} to Folio?</h1>
						<p className="mt-3 text-body text-text-secondary">
							It will be able to read all your pages. Choose what else it can do. You can change this in settings.
						</p>
						<div className="mt-8 divide-y divide-border border-y border-border">
							<SwitchRow
								label="Publish"
								hint="Add pages, update them and comment."
								checked={allow.canPublish}
								onChange={(canPublish) => setAllow({ ...allow, canPublish })}
							/>
							<SwitchRow
								label="Share"
								hint="Make public links to pages."
								checked={allow.canShare}
								onChange={(canShare) => setAllow({ ...allow, canShare })}
							/>
							<SwitchRow
								label="Delete"
								hint="Move pages to the trash."
								checked={allow.canDelete}
								onChange={(canDelete) => setAllow({ ...allow, canDelete })}
							/>
						</div>
						<div className="mt-8 flex gap-3">
							<button
								type="button"
								className="btn btn-primary flex-1"
								disabled={busy}
								onClick={() => void decide(true)}
							>
								Allow
							</button>
							<button type="button" className="btn flex-1" disabled={busy} onClick={() => void decide(false)}>
								Deny
							</button>
						</div>
						<p className="mt-4 text-body-sm text-text-secondary">
							Either way, you will return to{" "}
							<strong className="font-semibold text-text-primary [overflow-wrap:anywhere]">{data.redirectHost}</strong>.
							Deny if you do not recognize it.
						</p>
						{failed && <FieldError>{failed}</FieldError>}
					</>
				) : error ? (
					<>
						<h1 className="text-heading-1">This app cannot connect</h1>
						<Failed error={error} onRetry={reload} />
						<p className="text-body-sm text-text-secondary">If it keeps failing, start again from the app.</p>
					</>
				) : (
					<Loading />
				)}
			</div>
		</main>
	);
}
