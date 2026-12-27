import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { SelectionRect } from "../../shared/types.ts";
import type { Draft } from "../lib/drafts.ts";
import { isInView, placeAt, type Size } from "../lib/place.ts";
import { usePressGuard } from "../lib/usePressGuard.ts";
import { Quote, Write } from "./Comments.tsx";
import { Icon } from "./icons.tsx";

export interface Selected {
	text: string;
	rect: SelectionRect;
	/** The version the text is in. */
	n: number;
}

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

/** Keeps `el` next to `rect`, inside its parent, whatever changes size. Returns whether the text is in view. */
function usePlaced(el: RefObject<HTMLElement | null>, rect: SelectionRect): boolean {
	const [area, setArea] = useState<Size | null>(null);
	const place = useEffectEvent(() => {
		const box = el.current;
		const parent = box?.offsetParent;
		if (!box || !parent) return;
		const space = { width: parent.clientWidth, height: parent.clientHeight };
		const at = placeAt(rect, { width: box.offsetWidth, height: box.offsetHeight }, space, isTouch());
		box.style.left = `${at.left}px`;
		box.style.top = `${at.top}px`;
		setArea((a) => (a?.width === space.width && a.height === space.height ? a : space));
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new rect needs a new place.
	useLayoutEffect(() => place(), [rect]);
	useEffect(() => {
		const box = el.current;
		if (!box?.offsetParent) return;
		const sizes = new ResizeObserver(() => place());
		sizes.observe(box);
		sizes.observe(box.offsetParent);
		return () => sizes.disconnect();
	}, [el]);
	return !area || isInView(rect, area);
}

/** Sits at the selected text. Drawn by Folio over the page, never inside it. */
export function CommentButton({
	selected,
	focus,
	onOpen,
}: {
	selected: Selected;
	/** Take the focus, after Escape closed the box that this button opened. */
	focus: boolean;
	onOpen: () => void;
}) {
	const ref = useRef<HTMLButtonElement>(null);
	const inView = usePlaced(ref, selected.rect);
	const allows = usePressGuard(JSON.stringify(selected), 300);
	const start = useEffectEvent(() => focus && ref.current?.focus({ preventScroll: true }));
	useEffect(() => void start(), []);
	return (
		<button
			ref={ref}
			type="button"
			className={`btn absolute z-10 bg-bg px-4 ${inView ? "" : "invisible"}`}
			onClick={(e) => allows(e) && onOpen()}
		>
			<Icon name="comment" size={16} />
			Comment
		</button>
	);
}

/** The comment box at the selected text. It stays where it opened, so the page cannot move it. */
export function CommentBox({
	rect,
	presses,
	draft,
	shown,
	onBody,
	send,
	onClose,
}: {
	rect: SelectionRect;
	/** Goes up when something in the page is pressed. */
	presses: number;
	draft: Draft;
	shown: number;
	onBody: (body: string) => void;
	send: (body: string) => Promise<void>;
	/** `byKey` when Escape closed it, so the focus has to go somewhere. */
	onClose: (byKey: boolean) => void;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const sending = useRef(false);
	usePlaced(ref, rect);

	const close = useEffectEvent((byKey: boolean) => {
		// Closing now would leave the text looking unsent.
		if (!sending.current) onClose(byKey);
	});
	useEffect(() => {
		const onPointerDown = (e: PointerEvent) => {
			if (!ref.current?.contains(e.target as Node)) close(false);
		};
		// A click in the page never reaches this document, but it does move the focus there.
		const onBlur = () => {
			if (document.activeElement?.tagName === "IFRAME") close(false);
		};
		window.addEventListener("pointerdown", onPointerDown);
		window.addEventListener("blur", onBlur);
		return () => {
			window.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("blur", onBlur);
		};
	}, []);

	const [openedAt] = useState(presses);
	useEffect(() => {
		if (presses !== openedAt) close(false);
	}, [presses, openedAt]);

	return (
		<div
			ref={ref}
			role="dialog"
			aria-label="Comment on the selected text"
			className="absolute z-20 max-h-[calc(100%-16px)] w-[360px] max-w-[calc(100%-16px)] overflow-y-auto overscroll-contain border border-text-primary bg-bg p-3"
			onKeyDown={(e) => {
				if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
				e.stopPropagation();
				close(true);
			}}
		>
			<Quote full>{draft.quote}</Quote>
			<Write
				label="Comment"
				action="Send"
				placeholder="Say what to change"
				autoFocus
				value={draft.body}
				version={draft.version}
				shown={shown}
				guard={draft.quote}
				onValue={onBody}
				send={async (body) => {
					sending.current = true;
					try {
						await send(body);
					} finally {
						sending.current = false;
					}
				}}
				cancel="Close"
				onCancel={() => close(false)}
			/>
		</div>
	);
}
