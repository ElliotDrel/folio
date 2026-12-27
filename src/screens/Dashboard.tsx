import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { PageList, PageSummary } from "../../shared/types.ts";
import { api, isAbort, type ListQuery, messageOf } from "../lib/api.ts";
import { plural, snippetParts } from "../lib/format.ts";
import { emit, useLive } from "../lib/live.ts";
import { useTitle } from "../lib/session.ts";
import { toast } from "../lib/toast.ts";
import { Ago, Failed, Loading } from "../ui/bits.tsx";
import { ConnectSteps } from "../ui/ConnectSteps.tsx";
import { Icon } from "../ui/icons.tsx";
import { Preview } from "../ui/Preview.tsx";
import { PutBackDialog } from "../ui/PutBackDialog.tsx";
import { TopBar } from "../ui/TopBar.tsx";

const FILTERS = [
	{ id: "all", label: "All" },
	{ id: "shared", label: "Shared" },
	{ id: "trash", label: "Trash" },
] as const;

function readQuery(p: URLSearchParams): ListQuery {
	const filter = FILTERS.find((f) => f.id === p.get("filter"))?.id ?? "all";
	return { q: p.get("q")?.trim() ?? "", tag: p.get("tag") ?? "", filter };
}

export default function Dashboard() {
	useTitle("Folio");
	const [params, setParams] = useSearchParams();
	const query = readQuery(params);
	const list = usePages(query);

	const update = (patch: Partial<ListQuery>) => {
		setParams(
			(prev) => {
				const next = { ...readQuery(prev), ...patch };
				const p = new URLSearchParams();
				if (next.q) p.set("q", next.q);
				if (next.filter !== "all") p.set("filter", next.filter);
				if (next.tag) p.set("tag", next.tag);
				return p;
			},
			{ replace: patch.q !== undefined, preventScrollReset: true },
		);
	};

	const { data, error, busy } = list;
	// Judge an empty list by the query it answers. The address may already be one step ahead.
	const answered = list.query;
	const firstRun =
		data && answered && data.pages.length === 0 && !answered.q && !answered.tag && answered.filter === "all";

	return (
		<>
			<TopBar>
				<Link
					to="/settings"
					className="tap-target min-w-[44px] justify-center text-body-sm text-text-secondary hover:text-text-primary"
				>
					Settings
				</Link>
			</TopBar>
			<main className="gutter mx-auto max-w-[1248px] pb-24">
				<h1 className="sr-only">Pages</h1>
				{firstRun ? (
					<FirstRun />
				) : (
					<>
						<Search value={query.q} onChange={(q) => update({ q })} />
						<Filters query={query} tags={data?.tags ?? {}} onChange={update} />
						<p role="status" className="sr-only">
							{data && !busy && query.q ? plural(data.pages.length, "page found", "pages found") : ""}
						</p>
						{data ? (
							<div aria-busy={busy} className={busy ? "opacity-60 transition-opacity delay-200" : ""}>
								{error !== null && <Failed error={error} onRetry={list.reload} />}
								{query.filter === "trash" && data.pages.length > 0 && (
									<p className="pb-3 text-body-sm text-text-secondary">
										Pages are deleted for good after 30 days in the trash.
									</p>
								)}
								{data.pages.length === 0 ? (
									<NoPages query={answered ?? query} onClear={() => update({ q: "", tag: "" })} />
								) : (
									<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-6 pt-2">
										{/* The key has all that decides the order. So a page that moves is made again, and React never
										    has to move the others, which would load their previews again. */}
										{data.pages.map((p) => (
											<Card
												key={`${p.id} ${p.version} ${p.pinned} ${p.updatedAt}`}
												page={p}
												isNew={list.arrived.has(p.id)}
												onTag={(tag) => update({ tag })}
											/>
										))}
									</ul>
								)}
								{data.nextCursor && <More key={data.nextCursor} load={list.more} />}
							</div>
						) : error ? (
							<Failed error={error} onRetry={list.reload} />
						) : (
							<Loading label="Loading your pages" />
						)}
					</>
				)}
			</main>
		</>
	);
}

/** The list for one query, kept fresh by live events. */
function usePages(query: ListQuery) {
	const [loaded, setLoaded] = useState<{ list: PageList; query: ListQuery } | null>(null);
	const data = loaded?.list ?? null;
	const [error, setError] = useState<unknown>(null);
	const [busy, setBusy] = useState(true);
	const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
	const [tick, setTick] = useState(0);
	const loadedParts = useRef(1);
	const shown = useRef({ key: "", ids: new Set<string>() });
	const running = useRef<AbortController | null>(null);
	const key = JSON.stringify(query);

	const refresh = useEffectEvent(async () => {
		running.current?.abort();
		const ctl = new AbortController();
		running.current = ctl;
		const same = shown.current.key === key;
		if (!same) {
			loadedParts.current = 1;
			setBusy(true);
		}
		try {
			// Keep as many pages as were on screen, so a refresh never cuts the list short.
			let list = await api.pages(query, ctl.signal);
			for (let i = 1; i < loadedParts.current && list.nextCursor; i++) list = await append(list, ctl.signal);
			if (running.current !== ctl) return;
			const ids = new Set(list.pages.map((p) => p.id));
			setArrived(same ? new Set([...ids].filter((id) => !shown.current.ids.has(id))) : new Set());
			shown.current = { key, ids };
			setLoaded({ list, query });
			setError(null);
		} catch (e) {
			if (running.current !== ctl || isAbort(e)) return;
			setError(e);
		}
		running.current = null;
		setBusy(false);
	});

	const append = async (list: PageList, signal: AbortSignal): Promise<PageList> => {
		const next = await api.pages({ ...query, cursor: list.nextCursor }, signal);
		const have = new Set(list.pages.map((p) => p.id));
		return { ...next, pages: [...list.pages, ...next.pages.filter((p) => !have.has(p.id))] };
	};

	const more = async () => {
		if (!data?.nextCursor || running.current) return;
		const ctl = new AbortController();
		running.current = ctl;
		try {
			const list = await append(data, ctl.signal);
			if (running.current !== ctl) return;
			loadedParts.current++;
			for (const p of list.pages) shown.current.ids.add(p.id);
			setLoaded({ list, query });
		} finally {
			if (running.current === ctl) running.current = null;
		}
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: key and tick say when to fetch.
	useEffect(() => {
		void refresh();
	}, [key, tick]);
	useEffect(() => () => running.current?.abort(), []);

	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	useLive(() => {
		// An agent can publish several pages in a second. One refetch covers them.
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setTick((t) => t + 1), 250);
	});

	return { data, query: loaded?.query, error, busy, arrived, more, reload: () => setTick((t) => t + 1) };
}

function Search({ value, onChange }: { value: string; onChange: (q: string) => void }) {
	const ref = useRef<HTMLInputElement>(null);
	const [text, setText] = useState(value);
	const sent = useRef(value);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

	// The address changed by some other way, such as the back button.
	useEffect(() => {
		if (value === sent.current) return;
		sent.current = value;
		setText(value);
	}, [value]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const el = e.target as HTMLElement;
			if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
			if (el.closest("input, textarea, select, [contenteditable], dialog")) return;
			e.preventDefault();
			ref.current?.focus();
			ref.current?.select();
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			clearTimeout(timer.current);
		};
	}, []);

	const send = (q: string) => {
		clearTimeout(timer.current);
		sent.current = q.trim();
		onChange(q.trim());
	};

	return (
		<search>
			<form
				className="relative mt-6 mb-4 md:mt-12"
				onSubmit={(e) => {
					e.preventDefault();
					send(text);
					ref.current?.blur();
				}}
			>
				<input
					ref={ref}
					type="text"
					inputMode="search"
					enterKeyHint="search"
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					aria-label="Search titles and content"
					aria-keyshortcuts="/"
					placeholder="Find a page"
					className="text-search w-full bg-transparent pr-12 caret-accent outline-none placeholder:text-text-tertiary"
					value={text}
					onChange={(e) => {
						const q = e.target.value;
						setText(q);
						clearTimeout(timer.current);
						timer.current = setTimeout(() => send(q), 180);
					}}
					onKeyDown={(e) => {
						if (e.key !== "Escape") return;
						if (!text) return e.currentTarget.blur();
						e.preventDefault();
						setText("");
						send("");
					}}
				/>
				{text && (
					<button
						type="button"
						aria-label="Clear search"
						className="tap-target absolute top-1/2 right-0 min-w-[44px] -translate-y-1/2 justify-center text-text-secondary hover:text-text-primary"
						onClick={() => {
							setText("");
							send("");
							ref.current?.focus();
						}}
					>
						<Icon name="close" size={22} />
					</button>
				)}
			</form>
		</search>
	);
}

function Filters({
	query,
	tags,
	onChange,
}: {
	query: ListQuery;
	tags: Record<string, number>;
	onChange: (patch: Partial<ListQuery>) => void;
}) {
	const sorted = Object.entries(tags).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	if (query.tag && !(query.tag in tags)) sorted.unshift([query.tag, 0]);
	const item = (on: boolean) =>
		`tap-target flex-none text-body-sm whitespace-nowrap ${
			on
				? "font-semibold text-text-primary underline decoration-accent decoration-2 underline-offset-8"
				: "text-text-secondary hover:text-text-primary"
		}`;
	return (
		<nav
			aria-label="Filter pages"
			className="-mx-6 flex gap-6 overflow-x-auto px-6 pb-3 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
		>
			{FILTERS.map((f) => (
				<button
					key={f.id}
					type="button"
					aria-pressed={query.filter === f.id}
					className={item(query.filter === f.id)}
					onClick={() => onChange({ filter: f.id })}
				>
					{f.label}
				</button>
			))}
			{sorted.length > 0 && <span aria-hidden="true" className="my-3 w-px flex-none bg-border-strong" />}
			{sorted.map(([tag, count]) => (
				<button
					key={tag}
					type="button"
					aria-pressed={query.tag === tag}
					aria-label={`Tag ${tag}, ${plural(count, "page", "pages")}`}
					className={item(query.tag === tag)}
					onClick={() => onChange({ tag: query.tag === tag ? "" : tag })}
				>
					#{tag}
				</button>
			))}
		</nav>
	);
}

function Card({ page: p, isNew, onTag }: { page: PageSummary; isNew: boolean; onTag: (tag: string) => void }) {
	const [busy, setBusy] = useState(false);
	const [asking, setAsking] = useState(false);
	const trashed = p.deletedAt !== null;
	const putBack = async () => {
		setBusy(true);
		try {
			const page = await api.recoverPage(p.id);
			emit({ type: "page", pageId: p.id, version: page.version });
			toast("Page put back");
		} catch (e) {
			toast(messageOf(e));
			setBusy(false);
		}
	};
	return (
		<li
			className={`relative flex flex-col border border-border-strong has-[.card-link:hover]:border-text-primary has-[.card-link:hover]:bg-bg-surface ${
				isNew ? "card-new" : ""
			}`}
		>
			<div className="border-b border-border-strong">
				<Preview src={p.viewUrl} version={p.version} />
			</div>
			<div className="flex flex-1 flex-col px-4 pt-3 pb-4">
				<div className="flex items-start gap-2">
					<h2 className="line-clamp-3 min-w-0 flex-1 font-display text-lg leading-snug font-semibold tracking-tight [overflow-wrap:anywhere]">
						{/* The link covers the card. Buttons in the card sit above it. */}
						<Link
							to={`/${p.id}`}
							className="card-link after:absolute after:inset-0 hover:text-accent-hover focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent"
							onPointerEnter={() => void import("./Viewer.tsx")}
						>
							{p.title || "Untitled"}
						</Link>
					</h2>
					{p.pinned && (
						<span className="mt-1 text-text-tertiary">
							<Icon name="pin" size={16} />
							<span className="sr-only">Pinned</span>
						</span>
					)}
				</div>
				{p.snippet && <Snippet text={p.snippet} />}
				{p.tags.length > 0 && (
					<div className="relative -my-1.5 flex w-fit flex-wrap gap-x-4">
						{p.tags.map((t) => (
							<button
								key={t}
								type="button"
								aria-label={`Show pages tagged ${t}`}
								className="tap-target text-body-sm text-text-secondary hover:text-text-primary"
								onClick={() => onTag(t)}
							>
								#{t}
							</button>
						))}
					</div>
				)}
				<dl className="mt-1 text-body-sm text-text-secondary">
					<div className="flex flex-wrap gap-x-4">
						<dt className="sr-only">Changed</dt>
						<dd>
							<Ago at={trashed ? (p.deletedAt ?? p.updatedAt) : p.updatedAt} />
						</dd>
						<dt className="sr-only">By</dt>
						<dd className="[overflow-wrap:anywhere]">{p.agent}</dd>
						{p.openComments > 0 && (
							<>
								<dt className="sr-only">Comments</dt>
								<dd className="font-semibold text-accent-hover">
									{plural(p.openComments, "open comment", "open comments")}
								</dd>
							</>
						)}
					</div>
					{(p.liveShares > 0 || p.views > 0) && (
						<div>
							<dt className="sr-only">Sharing</dt>
							<dd>
								{trashed
									? p.liveShares > 0
										? `${plural(p.liveShares, "link", "links")} paused`
										: "Not shared"
									: p.liveShares > 0
										? "Shared"
										: "No longer shared"}
								, {plural(p.views, "view", "views")}
								{p.views > 0 && ` from ${plural(p.visitors, "person", "people")}`}
							</dd>
						</div>
					)}
				</dl>
				{trashed && (
					<div className="-mb-2">
						<button
							type="button"
							className="link relative"
							disabled={busy}
							onClick={() => (p.liveShares > 0 ? setAsking(true) : void putBack())}
						>
							Put back
						</button>
						{asking && <PutBackDialog links={p.liveShares} onYes={putBack} onClose={() => setAsking(false)} />}
					</div>
				)}
			</div>
		</li>
	);
}

function Snippet({ text }: { text: string }) {
	return (
		<p className="mt-1 line-clamp-4 text-body-sm text-text-secondary [overflow-wrap:anywhere]">
			{snippetParts(text).map((part, i) =>
				i % 2 ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string never move.
					<mark key={i} className="bg-accent-light font-semibold text-text-primary">
						{part}
					</mark>
				) : (
					part
				),
			)}
		</p>
	);
}

/** Loads the next part when its spot comes near the screen. The button is there for keyboards and failures. */
function More({ load }: { load: () => Promise<void> }) {
	const ref = useRef<HTMLButtonElement>(null);
	const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
	const run = async () => {
		setState("loading");
		try {
			await load();
			setState("idle");
		} catch (e) {
			if (!isAbort(e)) setState("failed");
		}
	};
	const near = useEffectEvent(() => void run());
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const seen = new IntersectionObserver(([e]) => e?.isIntersecting && near(), { rootMargin: "600px" });
		seen.observe(el);
		return () => seen.disconnect();
	}, []);
	return (
		<div className="py-6">
			{state === "failed" && <p className="mb-3 text-body-sm">The next pages did not load.</p>}
			<button ref={ref} type="button" className="btn" disabled={state === "loading"} onClick={() => void run()}>
				{state === "failed" ? "Try again" : state === "loading" ? "Loading more" : "Show more"}
			</button>
		</div>
	);
}

function NoPages({ query, onClear }: { query: ListQuery; onClear: () => void }) {
	const narrowed = query.q || query.tag;
	const text = narrowed
		? `No ${query.filter === "all" ? "" : query.filter === "trash" ? "trashed " : "shared "}pages match${
				query.q ? ` “${query.q}”` : ""
			}${query.tag ? ` with the tag #${query.tag}` : ""}.`
		: query.filter === "trash"
			? "The trash is empty."
			: "No page has a live link. Open a page and select Share to make one.";
	return (
		<div className="border-t-2 border-text-primary py-10">
			<p className="text-body [overflow-wrap:anywhere]">{text}</p>
			{narrowed && (
				<button type="button" className="btn mt-4" onClick={onClear}>
					Clear search
				</button>
			)}
		</div>
	);
}

function FirstRun() {
	return (
		<div className="max-w-[720px] pt-8 md:pt-16">
			<p className="text-search">No pages yet</p>
			<p className="mt-6 mb-8 max-w-[52ch] text-body text-text-secondary">
				Pages come from your AI agents. Connect one with this address, then ask it to publish something to Folio. It
				will show up here on its own.
			</p>
			<ConnectSteps />
		</div>
	);
}
