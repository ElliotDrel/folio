import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { CommentInfo, PageDetail, SelectionRect, ShareInfo, VersionInfo } from "../../shared/types.ts";
import { ApiError, api, messageOf } from "../lib/api.ts";
import { copyText } from "../lib/clipboard.ts";
import { type Draft, readDraft, saveDraft } from "../lib/drafts.ts";
import { plural, webUrl } from "../lib/format.ts";
import { emit, useLive } from "../lib/live.ts";
import { useTitle } from "../lib/session.ts";
import { dismissToast, toast } from "../lib/toast.ts";
import { useLoad } from "../lib/useLoad.ts";
import { AnswerBar } from "../ui/AnswerBar.tsx";
import { Ago, Failed } from "../ui/bits.tsx";
import { Comments } from "../ui/Comments.tsx";
import { Icon } from "../ui/icons.tsx";
import { NotFound } from "../ui/NotFound.tsx";
import { PageFrame } from "../ui/PageFrame.tsx";
import { Popover } from "../ui/Popover.tsx";
import { PutBackDialog } from "../ui/PutBackDialog.tsx";
import { CommentBox, CommentButton, type Selected } from "../ui/SelectionComment.tsx";
import { TagsDialog } from "../ui/TagsDialog.tsx";

const ShareDialog = lazy(() => import("../ui/ShareDialog.tsx"));

const headerButton =
	"tap-target min-w-[44px] flex-none justify-center gap-2 px-1.5 text-body-sm text-text-secondary hover:text-text-primary aria-expanded:text-text-primary md:px-3";

export default function Viewer({ id, version }: { id: string; version: number | null }) {
	const res = useLoad((signal) => api.page(id, signal));
	const { data: page, error, set } = res;
	const navigate = useNavigate();
	const [commentsOpen, setCommentsOpen] = useState(false);
	const [focusSignal, setFocusSignal] = useState(0);
	const [selected, setSelected] = useState<Selected | null>(null);
	/** Where the comment box is open. Its text is the draft. */
	const [box, setBox] = useState<SelectionRect | null>(null);
	const [refocus, setRefocus] = useState(false);
	const [dialog, setDialog] = useState<"share" | "tags" | "put-back" | null>(null);
	const [draft, setDraft] = useState<Draft>(() => readDraft(id));
	useTitle(page?.title || "Page");
	useViewportHeight();

	useEffect(() => saveDraft(id, draft), [id, draft]);

	useLive((e) => {
		if (e.type === "resync" || ("pageId" in e && e.pageId === id)) res.reload();
	});

	// Which version "the latest" shows right now. It follows page.version, except that a new version
	// waits while the reader has answers in the page that were neither sent nor copied.
	const [following, setFollowing] = useState<number | null>(null);
	const [answers, setAnswers] = useState({ n: 0, text: "", sent: "", copied: "" });
	const unsent = answers.text !== "" && answers.text !== answers.sent && answers.text !== answers.copied;
	const waiting = unsent && answers.n === following;
	if (page && following !== page.version && !waiting) setFollowing(page.version);

	const announced = useRef<number>(undefined);
	useEffect(() => {
		if (following === null) return;
		if (announced.current !== undefined && following > announced.current && version === null) {
			toast(`Updated to v${following}`);
		}
		announced.current = following;
	}, [following, version]);

	const onAnswers = useCallback(
		(text: string, n: number) => {
			setAnswers((a) => (a.n === n ? { ...a, text } : { n, text, sent: "", copied: "" }));
			// Answers started while a newer version was still loading underneath: go back to this one.
			if (text && version === null) setFollowing((shown) => (shown !== null && n < shown ? n : shown));
		},
		[version],
	);

	const onSelection = useCallback((text: string, rect: SelectionRect | null, n: number) => {
		setSelected(rect && { text, rect, n });
		setRefocus(false);
	}, []);
	/** Counts presses in the page. */
	const [presses, setPresses] = useState(0);
	const onPress = useCallback(() => setPresses((n) => n + 1), []);
	const setComments = (comments: CommentInfo[]) =>
		set((p) => ({
			...p,
			comments,
			openComments: comments.filter((c) => !c.parentId && c.resolvedAt === null).length,
		}));
	const setShare = (share: ShareInfo) =>
		set((p) => ({
			...p,
			shares: p.shares.some((s) => s.id === share.id)
				? p.shares.map((s) => (s.id === share.id ? share : s))
				: [share, ...p.shares],
		}));

	if (error instanceof ApiError && error.status === 404) return <NotFound />;
	const shown = page?.versions.find((v) => v.n === (version ?? following));
	if (page && following !== null && !shown) return <NotFound>{`This page has no v${version}.`}</NotFound>;

	const change = async (work: () => Promise<PageDetail>, done?: string) => {
		try {
			set(await work());
			if (done) toast(done);
			return true;
		} catch (e) {
			toast(messageOf(e));
			return false;
		}
	};
	const restore = async (n: number) => {
		try {
			const next = await api.restoreVersion(id, n);
			announced.current = next.version;
			set(next);
			void navigate(`/${id}`);
			toast(`Restored v${n} as v${next.version}`);
		} catch (e) {
			toast(messageOf(e));
		}
	};
	const remove = async () => {
		try {
			await api.deletePage(id);
		} catch (e) {
			return toast(messageOf(e));
		}
		void navigate("/");
		toast("Page moved to the trash", {
			label: "Undo",
			run: () => {
				api.recoverPage(id).then(
					(p) => {
						emit({ type: "page", pageId: id, version: p.version });
						toast("Page put back");
					},
					(e) => toast(messageOf(e)),
				);
			},
		});
	};
	const copyForAi = (n: number) => {
		let cut = false;
		const text = api.markdown(id, n).then((r) => {
			cut = r.truncated;
			return r.markdown;
		});
		copyText(text, "Copied as Markdown").then(
			(ok) => ok && cut && toast("Copied, but this page is too long to copy in full."),
			(e) => toast(messageOf(e)),
		);
	};
	const openBox = ({ text, rect, n }: Selected) => {
		// The comment moves to the version the quote is from, or the quote might not be in it.
		setDraft((d) => ({ ...d, quote: text, version: n }));
		setBox(rect);
		// On a phone there is no room for both.
		if (window.innerWidth < 768) setCommentsOpen(false);
	};
	const closeBox = (byKey: boolean) => {
		setBox(null);
		setRefocus(byKey);
		if (draft.body.trim()) toast("Draft kept in Comments", { label: "Open", run: showDraft });
		else setDraft((d) => ({ ...d, body: "", quote: "", version: null }));
	};
	const showDraft = () => {
		setCommentsOpen(true);
		setFocusSignal((n) => n + 1);
	};
	const sendAnswers = async (text: string, n: number) => {
		setComments(await api.addComment(id, { body: text, version: n }));
		setAnswers((a) => (a.n === n ? { ...a, sent: text } : a));
		// A waiting version takes this one's place now, and the bar with it.
		if (page && version === null && n < page.version) toast("Comment sent. An agent can read it now.");
	};

	const putBack = () => change(() => api.recoverPage(id), "Page put back");

	const trashed = page?.deletedAt != null;
	return (
		<div className="fixed inset-x-0 top-0 flex h-[var(--viewport,100dvh)] flex-col bg-bg pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
			<header className="flex h-[52px] flex-none items-center border-b border-border-strong px-1 md:px-3">
				<Link to="/" aria-label="All pages" className={headerButton}>
					<Icon name="back" />
				</Link>
				<div className="min-w-0 flex-1">
					{page && (
						<Title
							title={page.title}
							onSave={(title) => {
								const before = page.title;
								set((p) => ({ ...p, title }));
								void change(() => api.updatePage(id, { title })).then(
									(ok) => ok || set((p) => ({ ...p, title: before })),
								);
							}}
						/>
					)}
				</div>
				{page && shown && (
					<>
						<Popover
							kind="panel"
							width={380}
							label={`Version ${shown.n}${shown.warnings.length > 0 ? ", has warnings" : ""}. All versions`}
							buttonClass={`${headerButton} tabular-nums`}
							button={
								<>
									v{shown.n}
									{shown.warnings.length > 0 && <span aria-hidden="true" className="size-1.5 bg-accent" />}
								</>
							}
						>
							{(close) => <Versions page={page} shown={shown.n} onPick={close} />}
						</Popover>
						<button
							type="button"
							className={headerButton}
							aria-expanded={commentsOpen}
							aria-label={`Comments, ${page.openComments} open`}
							onClick={() => {
								// "Draft kept in Comments" would cover the draft.
								dismissToast();
								setCommentsOpen(!commentsOpen);
							}}
						>
							<Icon name="comment" />
							<span className="hidden md:inline">Comments</span>
							{page.openComments > 0 && (
								<span className="font-semibold text-accent-hover tabular-nums">{page.openComments}</span>
							)}
						</button>
						{!trashed && (
							<button
								type="button"
								className={headerButton}
								aria-label={page.liveShares > 0 ? "Share, this page is public" : "Share"}
								onClick={() => setDialog("share")}
							>
								<Icon name="share" />
								<span className="hidden md:inline">Share</span>
							</button>
						)}
						<Popover kind="menu" width={240} label="More" buttonClass={headerButton} button={<Icon name="more" />}>
							{(close) => {
								const item = (label: string, run: () => void) => (
									<button
										type="button"
										role="menuitem"
										tabIndex={-1}
										className="menu-item"
										onClick={() => {
											close();
											run();
										}}
									>
										{label}
									</button>
								);
								const old = shown.n < page.version;
								const from = old ? shown.n : page.version - 1;
								return (
									<div className="divide-y divide-border">
										<div>
											{item("Copy for my AI", () => copyForAi(shown.n))}
											<a
												role="menuitem"
												tabIndex={-1}
												className="menu-item"
												href={`/${id}/v${shown.n}/raw`}
												target="_blank"
												rel="noreferrer"
												onClick={close}
											>
												Open raw page
											</a>
										</div>
										{page.versions.length > 1 && (
											<div>
												{item(
													"Compare versions",
													() => void navigate(`/${id}/compare?from=${from}&to=${page.version}`),
												)}
												{old && !trashed && item(`Restore v${shown.n}`, () => void restore(shown.n))}
											</div>
										)}
										<div>
											{item(
												page.pinned ? "Unpin" : "Pin to top",
												() =>
													void change(
														() => api.updatePage(id, { pinned: !page.pinned }),
														page.pinned ? "Page unpinned" : "Page pinned",
													),
											)}
											{item("Edit tags", () => setDialog("tags"))}
										</div>
										{!trashed && <div>{item("Move to trash", () => void remove())}</div>}
									</div>
								);
							}}
						</Popover>
					</>
				)}
			</header>

			{trashed && (
				<Strip
					text="This page is in the trash."
					action="Put back"
					onAction={() => (page.liveShares > 0 ? setDialog("put-back") : void putBack())}
				/>
			)}
			{!trashed && page && version === null && following !== null && following < page.version && (
				<Strip
					text={`v${page.version} is ready. Send or copy your answers first, or they are lost.`}
					action={`Show v${page.version}`}
					onAction={() => setAnswers({ n: following, text: "", sent: "", copied: "" })}
				/>
			)}
			{!trashed && page && shown && version !== null && shown.n < page.version && (
				<Strip
					text={`You are looking at v${shown.n}. v${page.version} is available.`}
					action={`Go to v${page.version}`}
					onAction={() => void navigate(`/${id}`)}
				/>
			)}

			<div className="flex min-h-0 flex-1 flex-col md:flex-row">
				<main className="flex min-h-0 min-w-0 flex-1 flex-col">
					{page && shown ? (
						<>
							<h1 className="sr-only">{page.title}</h1>
							<div className="relative min-h-0 flex-1 overflow-hidden">
								<PageFrame
									title={page.title || "Page"}
									n={shown.n}
									src={shown.viewUrl}
									onSelection={onSelection}
									onPress={onPress}
									onAnswers={onAnswers}
								/>
								{box ? (
									<CommentBox
										rect={box}
										presses={presses}
										draft={draft}
										shown={shown.n}
										onBody={(body) => setDraft((d) => ({ ...d, body }))}
										send={async (body) => {
											setComments(
												await api.addComment(id, { body, version: draft.version ?? shown.n, quote: draft.quote }),
											);
											setDraft((d) => ({ ...d, body: "", quote: "", version: null }));
											setBox(null);
											setSelected(null);
											toast("Comment sent. An agent can read it now.");
										}}
										onClose={closeBox}
									/>
								) : (
									selected &&
									!trashed && <CommentButton selected={selected} focus={refocus} onOpen={() => openBox(selected)} />
								)}
							</div>
							{answers.text && answers.n === shown.n && !trashed && (
								<AnswerBar
									text={answers.text}
									sent={answers.text === answers.sent}
									copied={answers.text === answers.copied}
									className={box ? "max-md:hidden" : ""}
									onSend={(text) => sendAnswers(text, answers.n)}
									onCopied={(text) => setAnswers((a) => ({ ...a, copied: text }))}
									onOpenComments={() => setCommentsOpen(true)}
								/>
							)}
						</>
					) : error ? (
						<div className="gutter">
							<Failed error={error} onRetry={res.reload} />
						</div>
					) : (
						<p role="status" className="p-6 text-body-sm text-text-secondary">
							Loading page
						</p>
					)}
				</main>
				{page && shown && commentsOpen && (
					<Comments
						pageId={id}
						comments={page.comments}
						shown={shown.n}
						draft={draft}
						onDraft={setDraft}
						onComments={setComments}
						onClose={() => setCommentsOpen(false)}
						draftElsewhere={box !== null}
						focusSignal={focusSignal}
					/>
				)}
			</div>

			{page && shown && dialog === "share" && (
				<Suspense fallback={null}>
					<ShareDialog page={page} shown={shown.n} onShare={setShare} onClose={() => setDialog(null)} />
				</Suspense>
			)}
			{page && dialog === "put-back" && (
				<PutBackDialog links={page.liveShares} onYes={putBack} onClose={() => setDialog(null)} />
			)}
			{page && dialog === "tags" && <TagsDialog page={page} onPage={set} onClose={() => setDialog(null)} />}
		</div>
	);
}

function Strip({ text, action, onAction }: { text: string; action: string; onAction: () => void }) {
	return (
		<div
			role="status"
			className="flex flex-none items-center justify-between gap-4 border-b border-border-strong bg-bg-surface px-4 text-body-sm md:justify-start md:px-5"
		>
			<span>{text}</span>
			<button type="button" className="link flex-none font-medium text-text-primary" onClick={onAction}>
				{action}
			</button>
		</div>
	);
}

function Title({ title, onSave }: { title: string; onSave: (title: string) => void }) {
	const [text, setText] = useState<string | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const done = (save: boolean) => {
		if (text === null) return;
		const next = text.trim();
		setText(null);
		if (save && next && next !== title) onSave(next);
		requestAnimationFrame(() => {
			if (document.activeElement === document.body) button.current?.focus({ preventScroll: true });
		});
	};
	if (text === null) {
		return (
			<button
				ref={button}
				type="button"
				title="Rename"
				className="tap-target w-full px-1.5 text-left font-display text-[0.9375rem] font-semibold tracking-tight md:w-auto md:max-w-full"
				onClick={() => setText(title)}
			>
				<span className="truncate">{title || "Untitled"}</span>
				<span className="sr-only">, rename</span>
			</button>
		);
	}
	return (
		<input
			aria-label="Page title"
			className="field h-[44px] font-display font-semibold"
			// biome-ignore lint/a11y/noAutofocus: they just asked to rename.
			autoFocus
			maxLength={300}
			value={text}
			onFocus={(e) => e.target.select()}
			onChange={(e) => setText(e.target.value)}
			onBlur={() => done(true)}
			onKeyDown={(e) => {
				if (e.key === "Enter") done(true);
				if (e.key === "Escape") done(false);
			}}
		/>
	);
}

function Versions({ page, shown, onPick }: { page: PageDetail; shown: number; onPick: () => void }) {
	return (
		<ol className="divide-y divide-border">
			{page.versions.map((v) => (
				<li key={v.n} className={v.n === shown ? "bg-bg-surface" : ""}>
					<Link
						to={v.n === page.version ? `/${page.id}` : `/${page.id}/v${v.n}`}
						aria-current={v.n === shown ? "true" : undefined}
						className="block px-4 pt-3 pb-3 hover:bg-bg-surface focus-visible:-outline-offset-2"
						onClick={onPick}
					>
						<span className="flex items-baseline justify-between gap-3 text-body-sm">
							<span className="font-semibold">
								v{v.n}
								{v.n === page.version && <span className="ml-2 font-normal text-text-secondary">Latest</span>}
							</span>
							<Ago at={v.createdAt} className="text-text-secondary" />
						</span>
						{(v.message || v.restoredFrom) && (
							<span className="mt-0.5 block text-body-sm [overflow-wrap:anywhere]">
								{v.message || `Restored from v${v.restoredFrom}`}
							</span>
						)}
						<span className="block text-body-sm text-text-secondary [overflow-wrap:anywhere]">
							{v.agent}
							{v.chatTitle && !webUrl(v.chatUrl) && `, in the chat “${v.chatTitle}”`}
						</span>
					</Link>
					<VersionExtras version={v} />
				</li>
			))}
		</ol>
	);
}

function VersionExtras({ version: v }: { version: VersionInfo }) {
	const chat = webUrl(v.chatUrl);
	if (!chat && v.warnings.length === 0) return null;
	return (
		<div className="-mt-3 px-4 pb-1">
			{chat && (
				<a className="link max-w-full" href={chat} target="_blank" rel="noreferrer">
					<span className="truncate">Open chat{v.chatTitle && `: ${v.chatTitle}`}</span>
				</a>
			)}
			{v.warnings.length > 0 && (
				<details>
					<summary className="link text-accent-hover">{plural(v.warnings.length, "warning", "warnings")}</summary>
					<ul className="list-disc space-y-1 pb-3 pl-5 text-body-sm">
						{v.warnings.map((w) => (
							<li key={w.kind + w.message} className="[overflow-wrap:anywhere]">
								{w.message}
							</li>
						))}
					</ul>
				</details>
			)}
		</div>
	);
}

/** iPhones do not shrink the page for the keyboard, so follow the part that is really visible. */
function useViewportHeight() {
	useEffect(() => {
		const vv = window.visualViewport;
		if (!vv) return;
		const root = document.documentElement;
		const follow = () => {
			// Pinch zoom also changes the height, and must not reflow anything.
			if (vv.scale > 1.01) return;
			root.style.setProperty("--viewport", `${vv.height}px`);
			window.scrollTo(0, 0);
		};
		follow();
		vv.addEventListener("resize", follow);
		return () => {
			vv.removeEventListener("resize", follow);
			root.style.removeProperty("--viewport");
		};
	}, []);
}
