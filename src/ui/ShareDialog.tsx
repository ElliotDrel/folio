import { type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import type { PageDetail, ScanFinding, ShareInfo, ShareInput } from "../../shared/types.ts";
import { api, blockedFindings, messageOf } from "../lib/api.ts";
import { copyText } from "../lib/clipboard.ts";
import { ago, dateInputValue, daysFromNow, endOfDay, expiryText, plural } from "../lib/format.ts";
import { toast } from "../lib/toast.ts";
import { FieldError, SwitchRow } from "./bits.tsx";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./icons.tsx";

interface Blocked {
	findings: ScanFinding[];
	go: () => Promise<void>;
}
/** Runs a share change. If the scan holds it back, the dialog shows why and can run it again. */
type Attempt = (work: (accept: ShareInput) => Promise<ShareInfo>, done?: (s: ShareInfo) => void) => Promise<boolean>;

export default function ShareDialog({
	page,
	shown,
	onShare,
	onClose,
}: {
	page: PageDetail;
	shown: number;
	onShare: (s: ShareInfo) => void;
	onClose: () => void;
}) {
	const [blocked, setBlocked] = useState<Blocked | null>(null);
	const [busy, setBusy] = useState(false);

	const attempt: Attempt = async (work, done) => {
		const run = async (accept: ShareInput) => {
			const share = await work(accept);
			onShare(share);
			done?.(share);
		};
		try {
			await run({});
			return true;
		} catch (e) {
			const findings = blockedFindings(e);
			if (findings) setBlocked({ findings, go: () => run({ acceptFindings: true }) });
			else toast(messageOf(e));
			return false;
		}
	};

	const create = async () => {
		setBusy(true);
		await attempt(
			(accept) => api.createShare(page.id, { version: shown, ...accept }),
			(s) => void copyText(s.url, "Link created and copied"),
		);
		setBusy(false);
	};

	if (blocked) {
		return (
			<Dialog key="blocked" title="Check before you share" onClose={() => setBlocked(null)}>
				<Findings blocked={blocked} onDone={() => setBlocked(null)} />
			</Dialog>
		);
	}

	const shares = [...page.shares].sort((a, b) => b.createdAt - a.createdAt);
	const first = shares.length === 0;
	return (
		<Dialog key="share" title="Share" onClose={onClose}>
			<p className="max-w-[56ch] text-body-sm text-text-secondary">
				A link shows one version to anyone who has it. {first ? "This one" : "A new one"} will show v{shown}
				{shown === page.version ? ", even after the page changes" : ", the version on your screen"}.
			</p>
			<button
				type="button"
				className={`btn mt-4 w-full sm:w-auto ${first ? "btn-primary" : ""}`}
				disabled={busy}
				onClick={() => void create()}
			>
				{busy ? "Checking the page" : `${first ? "Create link" : "Create another link"} to v${shown}`}
			</button>
			{!first && (
				<ul className="mt-6 divide-y divide-border-strong border-t border-border-strong">
					{shares.map((s) => (
						<Share key={s.id} share={s} latest={page.version} attempt={attempt} onShare={onShare} />
					))}
				</ul>
			)}
		</Dialog>
	);
}

const KIND: Record<ScanFinding["kind"], string> = {
	secret: "Key or password",
	email: "Email address",
	phone: "Phone number",
	"local-path": "File path on a computer",
	"private-address": "Private network address",
};

function Findings({ blocked, onDone }: { blocked: Blocked; onDone: () => void }) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const { findings } = blocked;
	return (
		<>
			<p className="text-body-sm">
				The link is not public yet. This version contains {plural(findings.length, "thing", "things")} you may want to
				keep private.
			</p>
			<ul className="mt-4 divide-y divide-border border-y border-border-strong">
				{findings.map((f, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list, where one line can repeat the same finding.
					<li key={i} className="py-3 text-body-sm">
						<span className="flex flex-wrap items-baseline justify-between gap-x-4">
							<strong className={`font-semibold ${f.kind === "secret" ? "text-accent-hover" : ""}`}>
								{KIND[f.kind] ?? "Private detail"}
							</strong>
							<span className="text-text-secondary [overflow-wrap:anywhere]">
								{f.file}, line {f.line}
							</span>
						</span>
						<code className="mt-0.5 block font-mono text-[0.8125rem] [overflow-wrap:anywhere]">{f.preview}</code>
					</li>
				))}
			</ul>
			{error && <FieldError>{error}</FieldError>}
			<div className="mt-6 flex flex-col gap-3 sm:flex-row">
				<button type="button" className="btn btn-primary" onClick={onDone}>
					Keep it private
				</button>
				<button
					type="button"
					className="btn btn-danger"
					disabled={busy}
					onClick={async () => {
						setBusy(true);
						setError("");
						try {
							await blocked.go();
							onDone();
						} catch (e) {
							setError(messageOf(e));
							setBusy(false);
						}
					}}
				>
					Make it public anyway
				</button>
			</div>
		</>
	);
}

const STATE = { live: "Live", expired: "Expired", off: "Off" };

function Share({
	share: s,
	latest,
	attempt,
	onShare,
}: {
	share: ShareInfo;
	latest: number;
	attempt: Attempt;
	onShare: (s: ShareInfo) => void;
}) {
	const [busy, setBusy] = useState(false);
	const live = s.state === "live";
	const change = async (patch: ShareInput, said?: string) => {
		setBusy(true);
		const ok = await attempt(
			(accept) => api.updateShare(s.id, { ...patch, ...accept }),
			() => said && toast(said),
		);
		setBusy(false);
		return ok;
	};
	const setGoogle = async (google: boolean) => {
		onShare({ ...s, google });
		if (!(await change({ google }))) onShare(s);
	};

	return (
		<li className="py-4">
			<div className="flex items-baseline justify-between gap-4">
				<h3 className="text-body-sm font-semibold [overflow-wrap:anywhere]">{s.name || `Link to v${s.version}`}</h3>
				<span className={`flex-none text-body-sm font-medium ${live ? "" : "text-text-secondary"}`}>
					{STATE[s.state]}
				</span>
			</div>
			<p className="font-mono text-[0.8125rem] text-text-secondary select-all [overflow-wrap:anywhere]">
				{s.url.replace(/^https?:\/\//, "")}
			</p>
			<p className="mt-1 text-body-sm text-text-secondary">
				Shows v{s.version}. {plural(s.views, "view", "views")}
				{s.views > 0 && ` from about ${plural(s.visitors, "person", "people")}`}
				{s.lastViewedAt ? `, last opened ${ago(s.lastViewedAt)}` : ""}. {expiryText(s.expiresAt)}.
				{s.hasPassword && " Needs a password."}
			</p>
			<div className="flex flex-wrap items-center gap-x-5">
				{live && (
					<button type="button" className="link text-text-primary" onClick={() => void copyText(s.url, "Link copied")}>
						Copy link
					</button>
				)}
				{s.version < latest && (
					<button
						type="button"
						className="link"
						disabled={busy}
						onClick={() => void change({ version: "latest" }, `This link now shows v${latest}`)}
					>
						Move to v{latest}
					</button>
				)}
				{s.state !== "expired" && (
					<button
						type="button"
						className="link"
						disabled={busy}
						onClick={() => void change({ on: !live }, live ? "Link turned off" : "Link turned on")}
					>
						{live ? "Turn off" : "Turn on"}
					</button>
				)}
			</div>
			<details className="group" open={s.state === "expired"}>
				<summary className="tap-target gap-1 text-body-sm text-text-secondary hover:text-text-primary">
					Link options
					<span className="transition-transform group-open:rotate-180">
						<Icon name="down" size={14} />
					</span>
				</summary>
				<div className="space-y-3 pb-2">
					<NameField share={s} onSave={(name) => change({ name }, "Name saved")} />
					<ExpiryField share={s} disabled={busy} onSave={(expiresAt) => change({ expiresAt }, "Expiry saved")} />
					<PasswordField
						share={s}
						disabled={busy}
						onSave={(password) => change({ password }, password ? "Password set" : "Password removed")}
					/>
					<SwitchRow
						label="Show on Google"
						hint={s.hasPassword ? "Links with a password stay off Google." : undefined}
						checked={s.google}
						disabled={busy || s.hasPassword}
						onChange={(on) => void setGoogle(on)}
					/>
				</div>
			</details>
		</li>
	);
}

type Save<T> = (value: T) => Promise<boolean>;

function NameField({ share, onSave }: { share: ShareInfo; onSave: Save<string> }) {
	const id = useId();
	const [text, setText] = useState(share.name);
	const [busy, setBusy] = useState(false);
	const submit = async (e: SubmitEvent) => {
		e.preventDefault();
		setBusy(true);
		await onSave(text.trim());
		setBusy(false);
	};
	return (
		<form onSubmit={submit}>
			<label htmlFor={id} className="mb-1 block text-body-sm font-medium">
				Name, only you see it
			</label>
			<div className="flex gap-3">
				<input
					id={id}
					className="field"
					maxLength={100}
					placeholder="Who is this link for?"
					value={text}
					onChange={(e) => setText(e.target.value)}
				/>
				{text.trim() !== share.name && (
					<button type="submit" className="btn btn-primary flex-none" disabled={busy}>
						Save
					</button>
				)}
			</div>
		</form>
	);
}

function ExpiryField({
	share,
	disabled,
	onSave,
}: {
	share: ShareInfo;
	disabled: boolean;
	onSave: Save<number | null>;
}) {
	const id = useId();
	const [picking, setPicking] = useState(false);
	const picker = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (picking) picker.current?.focus();
	}, [picking]);
	const now = share.expiresAt === null ? "never" : "current";
	const expired = share.state === "expired";
	const pick = async (e: SubmitEvent) => {
		e.preventDefault();
		const at = endOfDay(picker.current?.value ?? "");
		if (at && (await onSave(at))) setPicking(false);
	};
	return (
		<div>
			<label htmlFor={id} className="mb-1 block text-body-sm font-medium">
				{expired ? "Choose a new expiry to bring this link back" : "Expires"}
			</label>
			<select
				id={id}
				className="field"
				disabled={disabled}
				value={picking ? "pick" : now}
				onChange={(e) => {
					const v = e.target.value;
					setPicking(v === "pick");
					if (v === "never") void onSave(null);
					else if (/^\d+$/.test(v)) void onSave(daysFromNow(Number(v)));
				}}
			>
				{share.expiresAt !== null && <option value="current">{expiryText(share.expiresAt)}</option>}
				<option value="never">Never</option>
				<option value="1">1 day from now</option>
				<option value="7">7 days from now</option>
				<option value="30">30 days from now</option>
				<option value="pick">Pick a date</option>
			</select>
			{picking && (
				<form className="mt-2 flex gap-3" onSubmit={pick}>
					<input
						ref={picker}
						type="date"
						aria-label="Last day this link works"
						className="field"
						required
						min={dateInputValue(Date.now())}
						defaultValue={dateInputValue(daysFromNow(14))}
					/>
					<button type="submit" className="btn btn-primary flex-none" disabled={disabled}>
						Save
					</button>
				</form>
			)}
		</div>
	);
}

function PasswordField({
	share,
	disabled,
	onSave,
}: {
	share: ShareInfo;
	disabled: boolean;
	onSave: Save<string | null>;
}) {
	const id = useId();
	const [text, setText] = useState("");
	const submit = async (e: SubmitEvent) => {
		e.preventDefault();
		if (text && (await onSave(text))) setText("");
	};
	return (
		<form onSubmit={submit}>
			<label htmlFor={id} className="mb-1 block text-body-sm font-medium">
				{share.hasPassword ? "Change the password" : "Password"}
			</label>
			<div className="flex gap-3">
				<input
					id={id}
					// Shown as typed, because the owner is choosing it to pass on to someone.
					type="text"
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					className="field"
					placeholder={share.hasPassword ? "New password" : "None"}
					value={text}
					onChange={(e) => setText(e.target.value)}
				/>
				{text && (
					<button type="submit" className="btn btn-primary flex-none" disabled={disabled}>
						Set
					</button>
				)}
			</div>
			{share.hasPassword && (
				<button type="button" className="link" disabled={disabled} onClick={() => void onSave(null)}>
					Remove password
				</button>
			)}
		</form>
	);
}
