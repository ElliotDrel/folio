import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ParentToBridge, SelectionRect } from "../../shared/types.ts";
import { readBridge } from "../lib/bridge.ts";
import { copyForPage } from "../lib/clipboard.ts";

export const SANDBOX =
	"allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads";

/** Show a version by now even if it never says it is ready. */
const SWAP_AFTER_MS = 3000;

function sendToPage(frame: HTMLIFrameElement | undefined, m: ParentToBridge) {
	// A sandboxed page has no origin of its own to name, and a scroll position is not secret.
	frame?.contentWindow?.postMessage(m, "*");
}

interface Frame {
	n: number;
	src: string;
}

/**
 * Shows one version. When `n` changes, the new version loads underneath the old one, scrolls to the
 * same place and only then replaces it, so an update never flashes or jumps.
 */
export function PageFrame({
	title,
	n,
	src,
	onSelection,
	onPress,
	onAnswers,
}: {
	title: string;
	n: number;
	src: string;
	/** No rect means there is nothing to comment on right now. */
	onSelection: (text: string, rect: SelectionRect | null, n: number) => void;
	/** Something in the page was pressed. */
	onPress: () => void;
	/** The reader's answers in version `n`, as text. Empty when there are none. */
	onAnswers: (text: string, n: number) => void;
}) {
	// First is on screen, second is loading underneath. The address is fixed when a frame is made:
	// each refetch signs a new one, and changing it would reload the page.
	const [frames, setFrames] = useState<Frame[]>([{ n, src }]);
	// In dark mode a frame stays hidden until its page is there, because Safari shows an empty frame in white.
	const [painted, setPainted] = useState(false);
	useEffect(() => {
		const t = setTimeout(() => setPainted(true), SWAP_AFTER_MS);
		return () => clearTimeout(t);
	}, []);
	const elements = useRef(new Map<number, HTMLIFrameElement>());
	/** Where each version is scrolled to, as its page last reported. */
	const scrolls = useRef(new Map<number, number>());
	const current = frames[0]!;
	const pending = frames[1];

	const target = useEffectEvent(() => {
		if (n !== current.n) scrolls.current.delete(n);
		setFrames(([shown]) => (shown!.n === n ? [shown!] : [shown!, { n, src }]));
		onSelection("", null, n);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new version number is the only reason to load a frame.
	useEffect(() => target(), [n]);

	const swap = useEffectEvent((to: number) => {
		if (frames[1]?.n !== to) return;
		setFrames([frames[1]]);
		onAnswers("", to);
		setPainted(true);
	});
	const matchScroll = (to: number) => {
		const y = scrolls.current.get(current.n) ?? 0;
		if (y > 0) sendToPage(elements.current.get(to), { folio: "restore-scroll", y });
	};

	const pendingN = pending?.n;
	useEffect(() => {
		if (pendingN === undefined) return;
		const t = setTimeout(() => swap(pendingN), SWAP_AFTER_MS);
		return () => clearTimeout(t);
	}, [pendingN]);

	const onMessage = useEffectEvent((e: MessageEvent) => {
		const from = [...elements.current].find(([, el]) => el.contentWindow === e.source);
		const m = from && readBridge(e.data);
		if (!from || !m) return;
		const [fromN] = from;
		if (m.folio === "scroll") scrolls.current.set(fromN, m.y);
		if (fromN === pendingN) {
			// Give the page a moment to draw at its new scroll position before showing it.
			if (m.folio === "ready") {
				matchScroll(fromN);
				setTimeout(() => swap(fromN), 220);
			}
			return;
		}
		if (m.folio === "ready") {
			// A page that reloaded itself has lost its answers.
			onAnswers("", fromN);
			onSelection("", null, fromN);
			setPainted(true);
		}
		if (m.folio === "selection") onSelection(m.text, m.rect, fromN);
		if (m.folio === "press") onPress();
		if (m.folio === "answers") onAnswers(m.text, fromN);
		if (m.folio === "copy") void copyForPage(m.text);
	});
	useEffect(() => {
		const listener = (e: MessageEvent) => onMessage(e);
		window.addEventListener("message", listener);
		return () => window.removeEventListener("message", listener);
	}, []);

	return (
		<div className="relative h-full min-h-0 bg-page">
			{!painted && (
				<p role="status" className="absolute top-6 left-6 text-body-sm text-text-secondary">
					Loading page
				</p>
			)}
			{frames.map((f) => {
				const shown = f === current;
				return (
					<iframe
						key={f.n}
						ref={(el) => {
							if (!el) return;
							elements.current.set(f.n, el);
							return () => {
								elements.current.delete(f.n);
							};
						}}
						title={title}
						src={f.src}
						sandbox={SANDBOX}
						allow="clipboard-write"
						referrerPolicy="no-referrer"
						aria-hidden={!shown}
						tabIndex={shown ? undefined : -1}
						className={`absolute inset-0 h-full w-full border-0 ${shown ? "z-[1]" : "z-0"} ${painted ? "bg-page" : "dark:opacity-0"}`}
						onLoad={() => {
							if (shown) return setPainted(true);
							matchScroll(f.n);
							setTimeout(() => swap(f.n), 250);
						}}
					/>
				);
			})}
		</div>
	);
}
