import { type SubmitEvent, useId, useState } from "react";
import type { PageDetail, ScanFinding, Settings, ShareInfo, ShareInput } from "../../shared/types.ts";
import { api, blockedFindings, messageOf } from "../lib/api.ts";
import { copyText } from "../lib/clipboard.ts";
import { ago, dateInputValue, daysFromNow, expiryText, plural } from "../lib/format.ts";
import { describeHeldBack, describeLink, type ExpiryChoice, expiryOf, type HeldBack } from "../lib/share.ts";
import { toast } from "../lib/toast.ts";
import { useLoad } from "../lib/useLoad.ts";
import { Failed, FieldError, Loading, SwitchRow } from "./bits.tsx";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./icons.tsx";

interface Blocked {
	findings: ScanFinding[];
	held: HeldBack;
	go: () => Promise<void>;
}
/** Runs a share change. If the scan holds it back, the dialog shows why and can run it again. */
interface NewLink {
	name: string;
	password: string;
	google: boolean;
	expiry: ExpiryChoice;
}
type Attempt = (
	held: HeldBack,
	work: (accept: ShareInput) => Promise<ShareInfo>,
	done?: (s: ShareInfo) => void,
) => Promise<boolean>;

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
	const defaults = useLoad<Settings>(api.settings);
	/** null until the owner changes something, so the button follows the saved defaults. */
	const [edited, setEdited] = useState<NewLink | null>(null);
	const link = edited ?? (defaults.data && fromDefaults(defaults.data));
	const expiresAt = link && expiryOf(link.expiry);

	const attempt: Attempt = async (held, work, done) => {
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
			if (findings) setBlocked({ findings, held, go: () => run({ acceptFindings: true }) });
			else toast(messageOf(e));
			return false;
		}
	};

	const create = async (e: SubmitEvent) => {
		e.preventDefault();
		if (!link || expiresAt === undefined) return;
		setBusy(true);
		// Everything goes in one request, so a link meant to be private is never public first.
		const input: ShareInput = {
			version: shown,
			name: link.name.trim(),
			google: link.google && !link.password,
			expiresAt,
			...(link.password ? { password: link.password } : {}),
		};
		await attempt(
			{ version: shown },
			(accept) => api.createShare(page.id, { ...input, ...accept }),
			(s) => {
				setEdited(null);
				void copyText(s.url, "Link created and copied");
			},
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
			{link ? (
				<form className="mt-4" onSubmit={create}>
					<button
						type="submit"
						className={`btn w-full sm:w-auto ${first ? "btn-primary" : ""}`}
						disabled={busy || expiresAt === undefined}
					>
						{busy ? "Checking the page" : `${first ? "Create link" : "Create another link"} to v${shown}`}
					</button>
					<p aria-live="polite" className="mt-2 text-body-sm font-medium">
						{describeLink({ ...link, password: link.password !== "" })}
					</p>
					<details className="group">
						<OptionsSummary>Change this first</OptionsSummary>
						<NewLinkFields link={link} onChange={setEdited} />
					</details>
				</form>
			) : defaults.error ? (
				<Failed error={defaults.error} onRetry={defaults.reload} />
			) : (
				<Loading />
			)}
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

function fromDefaults(s: Settings): NewLink {
	return {
		name: "",
		password: "",
		google: s.shareGoogle,
		expiry: {
			choice: s.shareExpiresDays === null ? "never" : String(s.shareExpiresDays),
			date: dateInputValue(daysFromNow(14)),
		},
	};
}

function OptionsSummary({ children }: { children: string }) {
	return (
		<summary className="tap-target gap-1 text-body-sm text-text-secondary hover:text-text-primary">
			{children}
			<span className="transition-transform group-open:rotate-180">
				<Icon name="down" size={14} />
			</span>
		</summary>
	);
}

function NewLinkFields({ link, onChange }: { link: NewLink; onChange: (l: NewLink) => void }) {
	const id = useId();
	return (
		<div className="space-y-3">
			<div>
				<label htmlFor={`${id}-password`} className="mb-1 block text-body-sm font-medium">
					Password
				</label>
				<input
					id={`${id}-password`}
					{...passwordInput}
					placeholder="None"
					value={link.password}
					onChange={(e) => onChange({ ...link, password: e.target.value })}
				/>
			</div>
			<SwitchRow
				label="Show on Google"
				hint={link.password ? "Links with a password stay off Google." : undefined}
				checked={link.google && !link.password}
				disabled={link.password !== ""}
				onChange={(google) => onChange({ ...link, google })}
			/>
			<ExpiryFields label="Expires" value={link.expiry} onChange={(expiry) => onChange({ ...link, expiry })} />
			<div>
				<label htmlFor={`${id}-name`} className="mb-1 block text-body-sm font-medium">
					Name, only you see it
				</label>
				<input
					id={`${id}-name`}
					className="field"
					maxLength={100}
					placeholder="Who is this link for?"
					value={link.name}
					onChange={(e) => onChange({ ...link, name: e.target.value })}
				/>
			</div>
		</div>
	);
}

/** Shown as typed, because the owner is choosing it to pass on to someone. */
const passwordInput = {
	type: "text",
	autoComplete: "off",
	autoCapitalize: "none",
	spellCheck: false,
	maxLength: 512,
	className: "field",
} as const;

/** Picks an expiry and saves nothing. `current` is the option for what a link has now. */
function ExpiryFields({
	label,
	value,
	onChange,
	current,
	disabled,
}: {
	label: string;
	value: ExpiryChoice;
	onChange: (v: ExpiryChoice) => void;
	current?: string;
	disabled?: boolean;
}) {
	const id = useId();
	const days = ["1", "7", "30"];
	// A default saved some other way, such as 45 days.
	if (/^\d+$/.test(value.choice) && !days.includes(value.choice)) days.push(value.choice);
	return (
		<div>
			<label htmlFor={id} className="mb-1 block text-body-sm font-medium">
				{label}
			</label>
			<select
				id={id}
				className="field"
				disabled={disabled}
				value={value.choice}
				onChange={(e) => onChange({ ...value, choice: e.target.value })}
			>
				{current && <option value="current">{current}</option>}
				<option value="never">Never</option>
				{days.map((d) => (
					<option key={d} value={d}>
						{plural(Number(d), "day", "days")} from now
					</option>
				))}
				<option value="pick">Pick a date</option>
			</select>
			{value.choice === "pick" && (
				<input
					type="date"
					aria-label="Last day this link works"
					className="field mt-2"
					min={dateInputValue(Date.now())}
					value={value.date}
					disabled={disabled}
					onChange={(e) => onChange({ ...value, date: e.target.value })}
				/>
			)}
		</div>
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
	const say = describeHeldBack(blocked.held, findings.length);
	return (
		<>
			<p className="text-body-sm">{say.text}</p>
			<ul className="mt-4 divide-y divide-border border-y border-border-strong">
				{findings.map((f, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list, where one line can repeat the same finding.
					<li key={i} className="py-3 text-body-sm">
						<span className="flex flex-wrap items-baseline justify-between gap-x-4">
							<strong className={`font-semibold ${f.kind === "secret" ? "text-accent-hover" : ""}`}>
								{KIND[f.kind] ?? "Private detail"}
							</strong>
							<span className="text-text-secondary [overflow-wrap:anywhere]">
								{f.file === "title" ? "In the title" : `${f.file}, line ${f.line}`}
							</span>
						</span>
						<code className="mt-0.5 block font-mono text-[0.8125rem] [overflow-wrap:anywhere]">{f.preview}</code>
					</li>
				))}
			</ul>
			{error && <FieldError>{error}</FieldError>}
			<div className="mt-6 flex flex-col gap-3 sm:flex-row">
				<button type="button" className="btn btn-primary" onClick={onDone}>
					{say.keep}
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
					{say.go}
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
	// A link that is off can also be past its expiry. Both need a new one to work again.
	const ended = s.state === "expired" || (!live && s.expiresAt !== null && s.expiresAt <= Date.now());
	const change = async (patch: ShareInput, said?: string | ((now: ShareInfo) => string)) => {
		setBusy(true);
		const ok = await attempt(
			{ version: typeof patch.version === "number" ? patch.version : s.version, link: s },
			(accept) => api.updateShare(s.id, { ...patch, ...accept }),
			(now) => said && toast(typeof said === "string" ? said : said(now)),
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
						onClick={() => void change({ version: latest }, (now) => `This link now shows v${now.version}`)}
					>
						Move to v{latest}
					</button>
				)}
				{!ended && (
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
			<details className="group" open={ended}>
				<OptionsSummary>Link options</OptionsSummary>
				<div className="space-y-3 pb-2">
					<NameField share={s} onSave={(name) => change({ name }, "Name saved")} />
					<ExpiryField
						key={s.expiresAt}
						share={s}
						ended={ended}
						disabled={busy}
						onSave={(expiresAt) =>
							ended ? change({ expiresAt, on: true }, "Link turned back on") : change({ expiresAt }, "Expiry saved")
						}
					/>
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
	ended,
	disabled,
	onSave,
}: {
	share: ShareInfo;
	ended: boolean;
	disabled: boolean;
	onSave: Save<number | null>;
}) {
	const saved = share.expiresAt === null ? "never" : ended ? "7" : "current";
	const [value, setValue] = useState<ExpiryChoice>({ choice: saved, date: dateInputValue(daysFromNow(14)) });
	const changed = ended || value.choice !== saved;
	const at = expiryOf(value);
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				if (at !== undefined) void onSave(at);
			}}
		>
			<ExpiryFields
				label={ended ? "New expiry" : "Expires"}
				value={value}
				onChange={setValue}
				current={share.expiresAt !== null && !ended ? expiryText(share.expiresAt) : undefined}
				disabled={disabled}
			/>
			{changed && (
				<button type="submit" className="btn btn-primary mt-2" disabled={disabled || at === undefined}>
					{ended ? "Turn back on" : "Save expiry"}
				</button>
			)}
		</form>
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
					{...passwordInput}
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
