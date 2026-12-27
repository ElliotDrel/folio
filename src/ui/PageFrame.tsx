import { useEffect, useEffectEvent, useRef, useState } from "react";
import { readBridge, sendToPage } from "../lib/bridge.ts";
import { copyText } from "../lib/clipboard.ts";

export const SANDBOX =
	"allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads";

/** Swap by now even if the new version never says it is ready. */
const SWAP_AFTER_MS = 3000;

interface Frame {
	n: number;
	src: string;
}
interface Known {
	el: HTMLIFrameElement;
	y: number;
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
}: {
	title: string;
	n: number;
	src: string;
	/** Empty text means nothing is selected. */
	onSelection: (text: string, n: number) => void;
}) {
	// First is on screen, second is loading underneath. The address is fixed when a frame is made:
	// each refetch signs a new one, and changing it would reload the page.
	const [frames, setFrames] = useState<Frame[]>([{ n, src }]);
	const [painted, setPainted] = useState(false);
	const known = useRef(new Map<number, Known>());
	const current = frames[0]!;
	const pending = frames[1];

	const target = useEffectEvent(() => {
		setFrames(([shown]) => (shown!.n === n ? [shown!] : [shown!, { n, src }]));
		onSelection("", n);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new version number is the only reason to load a frame.
	useEffect(() => target(), [n]);

	const swap = useEffectEvent((to: number) => {
		setFrames((prev) => (prev[1]?.n === to ? [prev[1]] : prev));
		setPainted(true);
	});
	const matchScroll = (to: number) => {
		const y = known.current.get(current.n)?.y ?? 0;
		if (y > 0) sendToPage(known.current.get(to)?.el, { folio: "restore-scroll", y });
	};

	const pendingN = pending?.n;
	useEffect(() => {
		if (pendingN === undefined) return;
		const t = setTimeout(() => swap(pendingN), SWAP_AFTER_MS);
		return () => clearTimeout(t);
	}, [pendingN]);

	const onMessage = useEffectEvent((e: MessageEvent) => {
		const from = [...known.current].find(([, k]) => k.el.contentWindow === e.source);
		const m = from && readBridge(e.data);
		if (!from || !m) return;
		const [fromN, frame] = from;
		if (m.folio === "scroll") frame.y = m.y;
		if (fromN === pendingN) {
			// Give the page a moment to draw at its new scroll position before showing it.
			if (m.folio === "ready") {
				matchScroll(fromN);
				setTimeout(() => swap(fromN), 120);
			}
			return;
		}
		if (m.folio === "ready") setPainted(true);
		if (m.folio === "selection") onSelection(m.text, fromN);
		if (m.folio === "copy" && document.hasFocus()) void copyText(m.text);
	});
	useEffect(() => {
		const listener = (e: MessageEvent) => onMessage(e);
		window.addEventListener("message", listener);
		return () => window.removeEventListener("message", listener);
	}, []);

	return (
		<div className="relative h-full min-h-0 bg-white">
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
							known.current.set(f.n, { el, y: 0 });
							return () => {
								known.current.delete(f.n);
							};
						}}
						title={title}
						src={f.src}
						sandbox={SANDBOX}
						referrerPolicy="no-referrer"
						aria-hidden={!shown}
						tabIndex={shown ? undefined : -1}
						className={`absolute inset-0 h-full w-full border-0 ${shown ? "z-[1]" : "z-0"} ${painted ? "bg-white" : ""}`}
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
