import { type ReactNode, type SubmitEvent, useState } from "react";
import type { Connection, Settings as SettingsData } from "../../shared/types.ts";
import { api, messageOf } from "../lib/api.ts";
import { clearDrafts } from "../lib/drafts.ts";
import { createPasskey, deviceName } from "../lib/passkey.ts";
import { useSession, useTitle } from "../lib/session.ts";
import { toast } from "../lib/toast.ts";
import { type Loaded, useLoad } from "../lib/useLoad.ts";
import { Ago, Failed, FieldError, Loading, SwitchRow } from "../ui/bits.tsx";
import { Confirm } from "../ui/Confirm.tsx";
import { ConnectSteps } from "../ui/ConnectSteps.tsx";
import { TopBar } from "../ui/TopBar.tsx";

export default function Settings() {
	useTitle("Settings");
	return (
		<>
			<TopBar />
			<main className="gutter mx-auto max-w-[1248px] pb-24">
				<h1 className="mt-6 mb-10 text-heading-1">Settings</h1>
				<Section title="New share links" note="Each link can still be changed when you make it.">
					<ShareDefaults />
				</Section>
				<Section
					title="Connected apps"
					note="Every connected app can read all your pages. Choose what else each one can do."
				>
					<Connections />
				</Section>
				<Section title="Connect an agent" note="Give your agent this address, then approve it here.">
					<ConnectSteps />
				</Section>
				<Section title="Passkeys" note="Add one for each device you sign in from.">
					<Passkeys />
				</Section>
				<Section title="This browser">
					<SignOut />
				</Section>
			</main>
		</>
	);
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
	return (
		<section className="grid gap-x-12 gap-y-4 border-t border-border-strong py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
			<div>
				<h2 className="text-heading-2">{title}</h2>
				{note && <p className="mt-2 max-w-[36ch] text-body-sm text-text-secondary">{note}</p>}
			</div>
			<div className="min-w-0 max-w-[640px]">{children}</div>
		</section>
	);
}

/** Shows a change at once and puts the old value back if the server says no. */
async function optimistic<T>(res: Loaded<T>, next: T, save: () => Promise<T>) {
	const before = res.data;
	res.set(next);
	try {
		res.set(await save());
	} catch (e) {
		if (before !== null) res.set(before);
		toast(messageOf(e));
	}
}

function ShareDefaults() {
	const res = useLoad<SettingsData>(api.settings);
	const { data, error, reload } = res;
	if (!data) return error ? <Failed error={error} onRetry={reload} /> : <Loading />;
	const change = (patch: Partial<SettingsData>) =>
		void optimistic(res, { ...data, ...patch }, () => api.updateSettings(patch));
	const days = [1, 7, 30];
	const custom = data.shareExpiresDays !== null && !days.includes(data.shareExpiresDays);
	return (
		<div className="divide-y divide-border">
			<SwitchRow
				label="Show on Google"
				hint="Search engines can find new links. Links with a password never appear."
				checked={data.shareGoogle}
				onChange={(shareGoogle) => change({ shareGoogle })}
			/>
			<div className="flex min-h-[60px] items-center justify-between gap-4">
				<label htmlFor="expires" className="text-body-sm font-medium">
					Links expire
				</label>
				<select
					id="expires"
					className="field w-auto"
					value={data.shareExpiresDays ?? ""}
					onChange={(e) => change({ shareExpiresDays: e.target.value ? Number(e.target.value) : null })}
				>
					<option value="">Never</option>
					<option value="1">After 1 day</option>
					<option value="7">After 7 days</option>
					<option value="30">After 30 days</option>
					{custom && <option value={data.shareExpiresDays ?? ""}>After {data.shareExpiresDays} days</option>}
				</select>
			</div>
		</div>
	);
}

function Connections() {
	const res = useLoad<Connection[]>(api.connections);
	const { data, error, reload } = res;
	if (!data) return error ? <Failed error={error} onRetry={reload} /> : <Loading />;
	if (data.length === 0) {
		return (
			<p className="text-body-sm text-text-secondary">No apps yet. Use the address below to connect the first one.</p>
		);
	}
	const change = (c: Connection, patch: Partial<Connection>) =>
		void optimistic(
			res,
			data.map((x) => (x.id === c.id ? { ...x, ...patch } : x)),
			() => api.updateConnection(c.id, patch),
		);
	const disconnect = async (c: Connection) => {
		try {
			res.set(await api.deleteConnection(c.id));
			toast(`${c.name} disconnected`);
		} catch (e) {
			toast(messageOf(e));
		}
	};
	return (
		<ul className="space-y-8">
			{data.map((c) => (
				<li key={c.id}>
					<h3 className="text-body font-semibold [overflow-wrap:anywhere]">{c.name}</h3>
					<p className="text-body-sm text-text-secondary">
						{c.lastUsedAt ? (
							<>
								Last used <Ago at={c.lastUsedAt} />
							</>
						) : (
							"Not used yet"
						)}
						, connected <Ago at={c.createdAt} />
					</p>
					<fieldset className="mt-2 divide-y divide-border">
						<legend className="sr-only">What {c.name} can do</legend>
						<SwitchRow label="Publish" checked={c.canPublish} onChange={(canPublish) => change(c, { canPublish })} />
						<SwitchRow label="Share" checked={c.canShare} onChange={(canShare) => change(c, { canShare })} />
						<SwitchRow label="Delete" checked={c.canDelete} onChange={(canDelete) => change(c, { canDelete })} />
					</fieldset>
					<Confirm
						label="Disconnect"
						ariaLabel={`Disconnect ${c.name}`}
						question="It loses access at once."
						yes="Disconnect"
						onYes={() => void disconnect(c)}
					/>
				</li>
			))}
		</ul>
	);
}

function Passkeys() {
	const res = useLoad(api.passkeys);
	const { data, error, reload } = res;
	const { setMe } = useSession();
	const [name, setName] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState("");
	if (!data) return error ? <Failed error={error} onRetry={reload} /> : <Loading />;

	const add = async (e: SubmitEvent) => {
		e.preventDefault();
		setBusy(true);
		setFailed("");
		try {
			res.set(await createPasskey(name?.trim() || deviceName()));
			setMe({ signedIn: true, needsSetup: false });
			setName(null);
			toast("Passkey added");
		} catch (e) {
			setFailed(messageOf(e));
		}
		setBusy(false);
	};
	const remove = async (id: string) => {
		try {
			res.set(await api.passkeyDelete(id));
			toast("Passkey removed");
		} catch (e) {
			toast(messageOf(e));
		}
	};
	return (
		<>
			<ul className="divide-y divide-border">
				{data.map((p) => (
					<li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
						<span className="py-1.5">
							<span className="block text-body-sm font-medium">{p.name}</span>
							<span className="block text-body-sm text-text-secondary">
								Added <Ago at={p.createdAt} />
							</span>
						</span>
						{data.length > 1 ? (
							<Confirm
								label="Remove"
								ariaLabel={`Remove ${p.name}`}
								question="It will stop working."
								yes="Remove"
								onYes={() => void remove(p.id)}
							/>
						) : (
							<span className="text-body-sm text-text-secondary">Your only passkey</span>
						)}
					</li>
				))}
			</ul>
			{name === null ? (
				<button type="button" className="btn mt-4" onClick={() => setName(deviceName())}>
					Add a passkey
				</button>
			) : (
				<form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={add}>
					<div className="min-w-[200px] flex-1">
						<label htmlFor="passkey" className="mb-2 block text-body-sm font-medium">
							Name for this passkey
						</label>
						<input
							id="passkey"
							className="field"
							maxLength={60}
							// biome-ignore lint/a11y/noAutofocus: they just asked for this field.
							autoFocus
							value={name}
							onChange={(e) => setName(e.target.value)}
						/>
					</div>
					<button type="submit" className="btn btn-primary" disabled={busy}>
						{busy ? "Waiting for your device" : "Create passkey"}
					</button>
					<button type="button" className="link" onClick={() => setName(null)}>
						Cancel
					</button>
				</form>
			)}
			{failed && <FieldError>{failed}</FieldError>}
		</>
	);
}

function SignOut() {
	const { me, setMe } = useSession();
	const [busy, setBusy] = useState(false);
	return (
		<button
			type="button"
			className="btn"
			disabled={busy}
			onClick={async () => {
				setBusy(true);
				try {
					await api.logout();
					clearDrafts();
					setMe({ ...me, signedIn: false });
				} catch (e) {
					toast(messageOf(e));
					setBusy(false);
				}
			}}
		>
			Sign out
		</button>
	);
}
