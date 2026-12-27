import { type KeyboardEvent, type ReactNode, type SubmitEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { CommentInfo } from "../../shared/types.ts";
import { api, messageOf } from "../lib/api.ts";
import type { Draft } from "../lib/drafts.ts";
import { plural } from "../lib/format.ts";
import { toast } from "../lib/toast.ts";
import { usePressGuard } from "../lib/usePressGuard.ts";
import { Ago, FieldError } from "./bits.tsx";
import { Confirm } from "./Confirm.tsx";
import { Icon } from "./icons.tsx";

interface Props {
	pageId: string;
	comments: CommentInfo[];
	/** The version on screen. */
	shown: number;
	draft: Draft;
	onDraft: (change: (d: Draft) => Draft) => void;
	onComments: (comments: CommentInfo[]) => void;
	onClose: () => void;
	/** The draft is open next to the selected text, so it is not shown here too. */
	draftElsewhere: boolean;
	/** Goes up each time the comment box should take focus. */
	focusSignal: number;
}

export function Comments(props: Props) {
	const { comments, onClose } = props;
	const threads = comments.filter((c) => !c.parentId).sort((a, b) => a.createdAt - b.createdAt);
	const open = threads.filter((c) => c.resolvedAt === null);
	const resolved = threads
		.filter((c) => c.resolvedAt !== null)
		.sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));

	return (
		<aside
			aria-label="Comments"
			className="flex h-[58%] min-h-0 flex-none flex-col border-t-2 border-text-primary bg-bg md:h-auto md:w-[360px] md:border-t-0 md:border-l md:border-border-strong"
		>
			<div className="flex flex-none items-center justify-between pr-1 pl-4">
				<h2 className="font-display text-lg font-semibold">Comments</h2>
				<button
					type="button"
					aria-label="Close comments"
					className="tap-target min-w-[44px] justify-center text-text-secondary hover:text-text-primary"
					onClick={onClose}
				>
					<Icon name="close" />
				</button>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
				{open.length === 0 && (
					<p className="py-2 text-body-sm text-text-secondary">
						{resolved.length > 0
							? "Everything is resolved."
							: "Say what to change. Select text in the page to quote it. Your agents can read these and fix them."}
					</p>
				)}
				<ul className="divide-y divide-border">
					{open.map((c) => (
						<Thread key={c.id} comment={c} {...props} />
					))}
				</ul>
				{resolved.length > 0 && (
					<details className="group border-t border-border">
						<summary className="flex min-h-[44px] items-center justify-between text-body-sm font-medium">
							{plural(resolved.length, "resolved comment", "resolved comments")}
							<span className="transition-transform group-open:rotate-180">
								<Icon name="down" size={16} />
							</span>
						</summary>
						<ul className="divide-y divide-border">
							{resolved.map((c) => (
								<Thread key={c.id} comment={c} {...props} />
							))}
						</ul>
					</details>
				)}
			</div>
			{!props.draftElsewhere && <Composer {...props} />}
		</aside>
	);
}

function Thread({ comment: c, ...props }: Props & { comment: CommentInfo }) {
	const { pageId, comments, shown, draft, onDraft, onComments } = props;
	const replies = comments.filter((r) => r.parentId === c.id).sort((a, b) => a.createdAt - b.createdAt);
	const reply = draft.replies[c.id];
	const [busy, setBusy] = useState(false);
	const isResolved = c.resolvedAt !== null;
	const setReply = (value: string | undefined) =>
		onDraft((d) => {
			const next = { ...d.replies };
			if (value === undefined) delete next[c.id];
			else next[c.id] = { body: value, version: value.trim() ? (next[c.id]?.version ?? shown) : null };
			return { ...d, replies: next };
		});

	const change = async (work: () => Promise<CommentInfo[]>, done: string) => {
		setBusy(true);
		try {
			onComments(await work());
			toast(done);
		} catch (e) {
			toast(messageOf(e));
		}
		setBusy(false);
	};

	return (
		<li className="py-4">
			{c.quote && <Quote>{c.quote}</Quote>}
			<Said comment={c}>
				{c.version !== shown && (
					<Link to={`/${pageId}/v${c.version}`} className="tap-target -my-3 underline underline-offset-4">
						on v{c.version}
					</Link>
				)}
			</Said>
			{replies.length > 0 && (
				<ul className="mt-3 space-y-3 border-l border-border-strong pl-3">
					{replies.map((r) => (
						<li key={r.id}>
							<Said comment={r} />
						</li>
					))}
				</ul>
			)}
			{isResolved && (
				<p className="mt-2 text-body-sm font-medium">
					{c.resolvedVersion ? (
						<>
							{c.resolvedBy === "You" ? "Resolved" : "Fixed"} in{" "}
							<Link to={`/${pageId}/v${c.resolvedVersion}`} className="tap-target -my-3 underline underline-offset-4">
								v{c.resolvedVersion}
							</Link>
						</>
					) : (
						"Resolved"
					)}
					{c.resolvedBy && ` by ${c.resolvedBy === "You" ? "you" : c.resolvedBy}`}
				</p>
			)}
			{reply === undefined ? (
				<div className="-mb-3 flex flex-wrap gap-x-4">
					<button type="button" className="link" onClick={() => setReply("")}>
						Reply
					</button>
					<button
						type="button"
						className="link"
						disabled={busy}
						onClick={() =>
							void change(
								() => api.resolveComment(c.id, !isResolved),
								isResolved ? "Comment reopened" : "Comment resolved",
							)
						}
					>
						{isResolved ? "Reopen" : "Resolve"}
					</button>
					<Confirm
						label="Delete"
						question={replies.length > 0 ? "Delete this and its replies?" : "Delete for good?"}
						yes="Delete"
						onYes={() => void change(() => api.deleteComment(c.id), "Comment deleted")}
					/>
				</div>
			) : (
				<Write
					label="Reply"
					placeholder="Write a reply"
					value={reply.body}
					version={reply.version}
					shown={shown}
					onValue={setReply}
					autoFocus={reply.body === ""}
					send={async (body) => {
						onComments(await api.addComment(pageId, { body, version: reply.version ?? shown, parentId: c.id }));
						setReply(undefined);
					}}
					cancel="Cancel"
					onCancel={() => setReply(undefined)}
				/>
			)}
		</li>
	);
}

function Said({ comment: c, children }: { comment: CommentInfo; children?: ReactNode }) {
	return (
		<>
			<p className="flex flex-wrap items-baseline gap-x-2 text-[0.8125rem] text-text-secondary">
				<strong className="font-semibold text-text-primary">{c.author}</strong>
				<Ago at={c.createdAt} />
				{children}
			</p>
			<p className="mt-0.5 text-[0.9375rem] leading-normal whitespace-pre-wrap [overflow-wrap:anywhere]">{c.body}</p>
		</>
	);
}

/** `full` lets all of a quote be read, for one that is not sent yet. */
export function Quote({ children, full }: { children: string; full?: boolean }) {
	return (
		<blockquote
			// A box that scrolls must be reachable by keyboard.
			tabIndex={full && children.length > 100 ? 0 : undefined}
			className={`mb-2 border-l-2 border-accent pl-3 text-body-sm text-text-secondary [overflow-wrap:anywhere] ${
				full ? "max-h-[84px] overflow-y-auto whitespace-pre-wrap" : "line-clamp-3"
			}`}
		>
			{children}
		</blockquote>
	);
}

function Composer({ pageId, shown, draft, onDraft, onComments, focusSignal }: Props) {
	return (
		<div className="flex-none border-t border-border-strong px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
			{draft.quote && (
				<div className="flex items-start gap-1">
					<div className="min-w-0 flex-1">
						<Quote full>{draft.quote}</Quote>
					</div>
					<button
						type="button"
						aria-label="Remove quote"
						className="tap-target -mt-3 min-w-[44px] justify-center text-text-secondary hover:text-text-primary"
						onClick={() => onDraft((d) => ({ ...d, quote: "", version: d.body.trim() ? d.version : null }))}
					>
						<Icon name="close" size={14} />
					</button>
				</div>
			)}
			<Write
				label="Comment"
				placeholder="Add a comment"
				guard={draft.quote}
				value={draft.body}
				focusSignal={focusSignal}
				version={draft.version}
				shown={shown}
				onValue={(body) =>
					onDraft((d) => ({ ...d, body, version: body.trim() || d.quote ? (d.version ?? shown) : null }))
				}
				send={async (body) => {
					onComments(
						await api.addComment(pageId, {
							body,
							version: draft.version ?? shown,
							...(draft.quote ? { quote: draft.quote } : {}),
						}),
					);
					onDraft((d) => ({ ...d, body: "", quote: "", version: null }));
				}}
			/>
		</div>
	);
}

/** The text stays in the box until the server has it. */
export function Write({
	label,
	action = label,
	placeholder,
	value,
	version,
	shown,
	guard = "",
	onValue,
	send,
	cancel,
	onCancel,
	autoFocus,
	focusSignal,
}: {
	label: string;
	/** Text of the button. */
	action?: string;
	placeholder: string;
	value: string;
	/** Where this will be filed. Fixed once writing starts. */
	version: number | null;
	shown: number;
	/** Anything else that is sent along and that a page can change. */
	guard?: string;
	onValue: (v: string) => void;
	send: (body: string) => Promise<void>;
	cancel?: string;
	onCancel?: () => void;
	autoFocus?: boolean;
	focusSignal?: number;
}) {
	const ref = useRef<HTMLTextAreaElement>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const allows = usePressGuard(`${version} ${guard}`);

	useEffect(() => {
		if (focusSignal) ref.current?.focus();
	}, [focusSignal]);

	const submit = async (e: SubmitEvent | KeyboardEvent) => {
		e.preventDefault();
		const body = value.trim();
		if (!body || busy || !allows(e)) return;
		setBusy(true);
		setError("");
		try {
			await send(body);
		} catch (e) {
			setError(messageOf(e));
		}
		setBusy(false);
	};

	return (
		<form onSubmit={(e) => void submit(e)} className={onCancel ? "mt-3" : ""}>
			<textarea
				ref={ref}
				rows={2}
				aria-label={label}
				placeholder={placeholder}
				className="field block max-h-[30dvh] [field-sizing:content] min-h-[68px] resize-none"
				// biome-ignore lint/a11y/noAutofocus: they just asked to write.
				autoFocus={autoFocus}
				readOnly={busy}
				value={value}
				onChange={(e) => onValue(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
						void submit(e);
					}
				}}
			/>
			{error && (
				<div className="mt-1">
					<FieldError>{error}</FieldError>
				</div>
			)}
			{version !== null && version !== shown && (
				<p className="mt-1 text-body-sm text-text-secondary">
					About v{version}, not v{shown} on your screen.
				</p>
			)}
			{(value.trim() || onCancel) && (
				<div className="mt-2 flex items-center gap-4">
					<button type="submit" className="btn btn-primary" disabled={busy || !value.trim()}>
						{busy ? "Sending" : action}
					</button>
					{onCancel && (
						<button type="button" className="link" onClick={onCancel}>
							{cancel}
						</button>
					)}
				</div>
			)}
		</form>
	);
}
