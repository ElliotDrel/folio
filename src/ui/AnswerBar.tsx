import { type UIEvent, useLayoutEffect, useRef, useState } from "react";
import { messageOf } from "../lib/api.ts";
import { MAX_ANSWERS } from "../lib/bridge.ts";
import { usePressGuard } from "../lib/usePressGuard.ts";
import { FieldError } from "./bits.tsx";

/**
 * Picks and notes from the page, ready to file as a comment. The page writes this text, so all of it must
 * have been on screen before the button works, and what is sent is exactly what is shown.
 */
export function AnswerBar({
	text,
	sent,
	copied,
	className,
	onSend,
	onCopied,
	onOpenComments,
}: {
	text: string;
	/** This exact text is already a comment. */
	sent: boolean;
	copied: boolean;
	className: string;
	onSend: (text: string) => Promise<void>;
	onCopied: (text: string) => void;
	onOpenComments: () => void;
}) {
	const box = useRef<HTMLElement>(null);
	const [open, setOpen] = useState(false);
	const [overflows, setOverflows] = useState(false);
	/** The text whose end was on screen. */
	const [seen, setSeen] = useState("");
	const [busy, setBusy] = useState(false);
	const [early, setEarly] = useState(false);
	const [error, setError] = useState("");
	const complete = !overflows || (open && seen === text);
	const step = complete ? "send" : open ? "scroll" : "open";
	const allows = usePressGuard(JSON.stringify([text, step, open, className]));

	const measure = (el: HTMLElement) => {
		setOverflows(el.scrollHeight > el.clientHeight + 1);
		if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) setSeen(text);
	};
	const latest = useRef(measure);
	// biome-ignore lint/correctness/useExhaustiveDependencies: measure again when the text or its box changes.
	useLayoutEffect(() => {
		latest.current = measure;
		if (box.current) {
			// The page may have changed a part that was scrolled past, so start reading from the top.
			box.current.scrollTop = 0;
			measure(box.current);
		}
		setEarly(false);
		setError("");
	}, [text, open, sent]);
	useLayoutEffect(() => {
		const el = box.current;
		if (sent || !el) return;
		const size = new ResizeObserver(() => latest.current(el));
		size.observe(el);
		return () => size.disconnect();
	}, [sent]);

	if (sent)
		return (
			<section
				aria-label="Your answers"
				className={`flex flex-none flex-wrap items-center gap-x-4 border-t border-border-strong px-4 md:px-5 ${className}`}
			>
				<p role="status" className="text-body-sm">
					Sent. An agent can read it now.
				</p>
				<button type="button" className="link" onClick={onOpenComments}>
					Open comments
				</button>
			</section>
		);

	const press = async (at: { timeStamp: number }) => {
		if (busy) return;
		if (!allows(at)) return setEarly(true);
		setEarly(false);
		if (step === "open") return setOpen(true);
		if (step === "scroll") return box.current?.scrollBy({ top: box.current.clientHeight * 0.9, behavior: "smooth" });
		setBusy(true);
		setError("");
		try {
			await onSend(text);
			setOpen(false);
		} catch (e) {
			setError(messageOf(e));
		}
		setBusy(false);
	};
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			onCopied(text);
		} catch {
			setError("Your browser blocked the copy. Select the text to copy it.");
		}
	};

	return (
		<section
			aria-label="Your answers"
			className={`flex-none border-t border-text-primary bg-bg px-4 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] md:px-5 ${className}`}
		>
			<section
				ref={box}
				aria-label="Text of your comment"
				// A box that scrolls must be reachable by keyboard.
				tabIndex={overflows ? 0 : undefined}
				onScroll={(e: UIEvent<HTMLElement>) => measure(e.currentTarget)}
				className={`max-w-[80ch] overflow-y-auto overscroll-contain text-body-sm whitespace-pre-wrap [overflow-wrap:anywhere] ${
					open ? "max-h-[calc(var(--viewport,100dvh)*0.5)]" : "max-h-[min(168px,calc(var(--viewport,100dvh)*0.2))]"
				}`}
			>
				{text}
			</section>
			{text.length >= MAX_ANSWERS && (
				<p className="mt-1 text-body-sm text-accent-hover">This is too long. The rest will not be sent.</p>
			)}
			{error && (
				<div className="mt-1">
					<FieldError>{error}</FieldError>
				</div>
			)}
			<p role="status" className="text-body-sm text-text-secondary">
				{early ? "The text just changed. Check it, then press again." : ""}
			</p>
			<div className="mt-2 flex items-center gap-4">
				<button type="button" className="btn btn-primary" disabled={busy} onClick={(e) => void press(e)}>
					{busy ? "Sending" : { send: "Send as comment", scroll: "Scroll to the end", open: "Show all" }[step]}
				</button>
				<button type="button" className="link" onClick={() => void copy()}>
					{copied ? "Copied" : "Copy"}
				</button>
				{open && (
					<button type="button" className="link" onClick={() => setOpen(false)}>
						Show less
					</button>
				)}
			</div>
		</section>
	);
}
