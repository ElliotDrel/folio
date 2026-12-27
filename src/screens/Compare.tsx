import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { PageDetail, VersionInfo } from "../../shared/types.ts";
import { ApiError, api } from "../lib/api.ts";
import { ago, plural } from "../lib/format.ts";
import { useLive } from "../lib/live.ts";
import { useTitle } from "../lib/session.ts";
import { type Block, diffText } from "../lib/textdiff.ts";
import { useLoad } from "../lib/useLoad.ts";
import { Failed, Loading } from "../ui/bits.tsx";
import { Icon } from "../ui/icons.tsx";
import { NotFound } from "../ui/NotFound.tsx";
import { SANDBOX } from "../ui/PageFrame.tsx";

export default function Compare({ id }: { id: string; version: number | null }) {
	const res = useLoad((signal) => api.page(id, signal));
	const { data: page, error } = res;
	const [params, setParams] = useSearchParams();
	useTitle(page ? `Compare ${page.title}` : "Compare");
	useLive((e) => {
		if (e.type === "resync" || (e.type === "page" && e.pageId === id)) res.reload();
	});

	if (error instanceof ApiError && error.status === 404) return <NotFound />;
	if (!page) {
		return <main className="gutter py-6">{error ? <Failed error={error} onRetry={res.reload} /> : <Loading />}</main>;
	}

	const pick = (name: string, fallback: number) =>
		page.versions.find((v) => v.n === Number(params.get(name))) ?? page.versions.find((v) => v.n === fallback);
	const from = pick("from", Math.max(1, page.version - 1));
	const to = pick("to", page.version);
	if (!from || !to) return <NotFound>These versions do not exist.</NotFound>;

	const side = params.get("view") === "side";
	const set = (patch: Record<string, string>) =>
		setParams(
			{ from: String(from.n), to: String(to.n), ...(side ? { view: "side" } : {}), ...patch },
			{ replace: true },
		);

	return (
		<div className={side ? "flex h-dvh flex-col" : ""}>
			<header className="sticky top-0 z-10 flex-none border-b border-border-strong bg-bg pt-[env(safe-area-inset-top)]">
				<div className="flex h-[52px] items-center px-1 md:px-3">
					<Link
						to={`/${id}`}
						aria-label="Back to the page"
						className="tap-target min-w-[44px] justify-center text-text-secondary hover:text-text-primary"
					>
						<Icon name="back" />
					</Link>
					<h1 className="min-w-0 flex-1 truncate px-1.5 font-display text-[0.9375rem] font-semibold tracking-tight">
						<span className="sr-only">Compare versions of </span>
						{page.title}
					</h1>
				</div>
				<div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 pb-3 md:px-5">
					<div className="flex min-w-0 basis-full items-center gap-3 sm:basis-auto">
						<Pick label="Older version" page={page} value={from.n} onPick={(n) => set({ from: String(n) })} />
						<span className="text-body-sm text-text-secondary">to</span>
						<Pick label="Newer version" page={page} value={to.n} onPick={(n) => set({ to: String(n) })} />
					</div>
					<fieldset className="flex gap-5">
						<legend className="sr-only">How to compare</legend>
						<Mode on={!side} label="Text" onPick={() => set({ view: "text" })} />
						<Mode on={side} label="Side by side" onPick={() => set({ view: "side" })} />
					</fieldset>
				</div>
			</header>
			{side ? <SideBySide title={page.title} from={from} to={to} /> : <TextDiff id={id} from={from.n} to={to.n} />}
		</div>
	);
}

function Pick({
	label,
	page,
	value,
	onPick,
}: {
	label: string;
	page: PageDetail;
	value: number;
	onPick: (n: number) => void;
}) {
	return (
		<select
			aria-label={label}
			className="field min-w-0 flex-1 text-ellipsis sm:w-[200px] sm:flex-none"
			value={value}
			onChange={(e) => onPick(Number(e.target.value))}
		>
			{page.versions.map((v) => (
				<option key={v.n} value={v.n}>
					v{v.n}, {ago(v.createdAt)}
				</option>
			))}
		</select>
	);
}

function Mode({ on, label, onPick }: { on: boolean; label: string; onPick: () => void }) {
	return (
		<button
			type="button"
			aria-pressed={on}
			className={`tap-target text-body-sm ${
				on
					? "font-semibold underline decoration-accent decoration-2 underline-offset-8"
					: "text-text-secondary hover:text-text-primary"
			}`}
			onClick={onPick}
		>
			{label}
		</button>
	);
}

function TextDiff({ id, from, to }: { id: string; from: number; to: number }) {
	return <TextDiffOf key={`${from}:${to}`} id={id} from={from} to={to} />;
}

function TextDiffOf({ id, from, to }: { id: string; from: number; to: number }) {
	const { data, error, reload } = useLoad((signal) =>
		Promise.all([api.markdown(id, from, signal), api.markdown(id, to, signal)]),
	);
	const blocks = useMemo(() => data && diffText(data[0].markdown, data[1].markdown), [data]);
	const same = blocks?.every((b) => b.type === "same");
	return (
		<main className="gutter mx-auto max-w-[820px] pt-6 pb-24">
			{error !== null && !data && <Failed error={error} onRetry={reload} />}
			{!data && !error && <Loading label="Comparing" />}
			{data?.some((d) => d.truncated) && (
				<p className="mb-4 text-body-sm text-text-secondary">
					This page is very long, so only its first part is compared.
				</p>
			)}
			{from === to ? (
				<p className="text-body">Both sides are v{from}. Pick two different versions.</p>
			) : same ? (
				<p className="text-body">The text is the same. Look side by side to see changes in the design.</p>
			) : (
				blocks?.map((b, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: the blocks of one comparison never move.
					<DiffBlock key={i} block={b} />
				))
			)}
		</main>
	);
}

const prose = "whitespace-pre-wrap [overflow-wrap:anywhere] text-[0.9375rem] leading-[1.7]";

/** Shows Markdown headings as headings. Everything else stays exactly as written. */
function Prose({ text }: { text: string }) {
	return text.split(/^(#{1,6} .*)$/m).map((part, i) =>
		i % 2 ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed text never move.
			<strong key={i} className="font-display text-[1.0625rem] font-semibold">
				{part.replace(/^#+ /, "")}
			</strong>
		) : (
			part
		),
	);
}

function DiffBlock({ block }: { block: Block }) {
	const [open, setOpen] = useState(false);
	if (block.type === "change") {
		return (
			<div className={`my-1 border-l-2 border-accent pl-4 ${prose}`}>
				{block.pieces.map((p, i) => {
					// biome-ignore-start lint/suspicious/noArrayIndexKey: the pieces of one change never move.
					if (p.kind === "added") {
						return (
							<ins key={i} className="mx-px bg-added-light text-added no-underline">
								<span className="sr-only">added: </span>
								<Prose text={p.text} />
							</ins>
						);
					}
					if (p.kind === "removed") {
						return (
							<del key={i} className="mx-px bg-accent-light text-accent-hover">
								<span className="sr-only">removed: </span>
								<Prose text={p.text} />
							</del>
						);
					}
					return <Prose key={i} text={p.text} />;
					// biome-ignore-end lint/suspicious/noArrayIndexKey: the pieces of one change never move.
				})}
			</div>
		);
	}
	return (
		<div className={`border-l-2 border-transparent pl-4 text-text-secondary ${prose}`}>
			<Prose text={block.before} />
			{block.hiddenLines > 0 &&
				(open ? (
					<Prose text={block.hidden} />
				) : (
					<button
						type="button"
						className="my-2 flex min-h-[44px] w-full items-center border-y border-border text-left text-body-sm text-text-secondary hover:text-text-primary"
						onClick={() => setOpen(true)}
					>
						Show {plural(block.hiddenLines, "unchanged line", "unchanged lines")}
					</button>
				))}
			<Prose text={block.after} />
		</div>
	);
}

function SideBySide({ title, from, to }: { title: string; from: VersionInfo; to: VersionInfo }) {
	const [phoneShows, setPhoneShows] = useState<"from" | "to">("to");
	const sides = [
		{ key: "from" as const, v: from },
		{ key: "to" as const, v: to },
	];
	return (
		<main className="flex min-h-0 flex-1 flex-col">
			<fieldset className="flex flex-none border-b border-border-strong md:hidden">
				<legend className="sr-only">Version on screen</legend>
				{sides.map(({ key, v }) => (
					<button
						key={key}
						type="button"
						aria-pressed={phoneShows === key}
						className={`tap-target flex-1 justify-center text-body-sm ${
							phoneShows === key ? "bg-text-primary font-semibold text-bg" : "text-text-secondary"
						}`}
						onClick={() => setPhoneShows(key)}
					>
						v{v.n}
					</button>
				))}
			</fieldset>
			<div className="grid min-h-0 flex-1 md:grid-cols-2 md:divide-x md:divide-text-primary">
				{sides.map(({ key, v }) => (
					<section
						key={key}
						aria-label={`Version ${v.n}`}
						className={`min-h-0 flex-col md:flex ${phoneShows === key ? "flex" : "hidden"}`}
					>
						<p className="hidden flex-none px-5 py-2 text-body-sm md:block">
							<strong className="font-semibold">v{v.n}</strong>{" "}
							<span className="text-text-secondary">
								{v.agent}, {ago(v.createdAt)}
							</span>
						</p>
						<Pinned key={v.n} title={`${title}, version ${v.n}`} src={v.viewUrl} />
					</section>
				))}
			</div>
		</main>
	);
}

/** Keeps its first address, because a refetch signs a new one and that must not reload the page. */
function Pinned({ title, src }: { title: string; src: string }) {
	const [url] = useState(src);
	const [loaded, setLoaded] = useState(false);
	useEffect(() => {
		const t = setTimeout(() => setLoaded(true), 4000);
		return () => clearTimeout(t);
	}, []);
	return (
		<iframe
			title={title}
			src={url}
			sandbox={SANDBOX}
			allow="clipboard-write"
			referrerPolicy="no-referrer"
			className={`min-h-0 w-full flex-1 border-0 ${loaded ? "bg-page" : "bg-bg-surface dark:opacity-0"}`}
			onLoad={() => setLoaded(true)}
		/>
	);
}
