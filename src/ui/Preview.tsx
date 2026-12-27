import { useEffect, useRef, useState } from "react";

// The size a page is drawn at before it is scaled down to its card.
const WIDTH = 1280;
const HEIGHT = 800;
const LOAD_WITHIN = "300px";
const DROP_BEYOND = "900px";
/** Scrolling past quickly loads nothing. */
const REST_MS = 150;
const SHOW_AFTER_MS = 4000;

/**
 * A small live picture of a page. It loads when it comes near the screen and goes away again when it is
 * far off, so a long list never runs all of its pages.
 */
export function Preview({ src, version }: { src: string | null; version: number }) {
	const box = useRef<HTMLDivElement>(null);
	const [near, setNear] = useState(false);
	const [scale, setScale] = useState(0);
	// Browsers do not show a PDF in a sandbox.
	const live = src !== null && !/\.pdf$/i.test(src);

	useEffect(() => {
		const el = box.current;
		if (!el) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const load = new IntersectionObserver(
			([e]) => {
				clearTimeout(timer);
				if (e?.isIntersecting) timer = setTimeout(() => setNear(true), REST_MS);
			},
			{ rootMargin: LOAD_WITHIN },
		);
		const drop = new IntersectionObserver(([e]) => e && !e.isIntersecting && setNear(false), {
			rootMargin: DROP_BEYOND,
		});
		const size = new ResizeObserver(([e]) => e && setScale(e.contentRect.width / WIDTH));
		for (const o of [load, drop, size]) o.observe(el);
		return () => {
			clearTimeout(timer);
			for (const o of [load, drop, size]) o.disconnect();
		};
	}, []);

	return (
		// inert also keeps a page from taking the focus away from the search box.
		<div ref={box} inert aria-hidden="true" className="relative aspect-[16/10] overflow-clip bg-bg-surface">
			{near && live && <Frame key={version} src={src} scale={scale} />}
		</div>
	);
}

function Frame({ src, scale }: { src: string; scale: number }) {
	// Each refetch signs a new address for the same version. Using it would load the page again.
	const [address] = useState(src);
	// Until the page is there, the placeholder shows. Safari draws an empty frame in white.
	const [ready, setReady] = useState(false);
	useEffect(() => {
		const t = setTimeout(() => setReady(true), SHOW_AFTER_MS);
		return () => clearTimeout(t);
	}, []);
	return (
		// No color-scheme here: the frame takes it from Folio, and so follows the device. See --page.
		<iframe
			title="Preview"
			// The bridge looks for this name.
			name="folio-preview"
			src={address}
			sandbox="allow-scripts"
			referrerPolicy="no-referrer"
			tabIndex={-1}
			scrolling="no"
			width={WIDTH}
			height={HEIGHT}
			style={{ transform: `scale(${scale})` }}
			className={`pointer-events-none absolute top-0 left-0 max-w-none origin-top-left border-0 bg-page transition-opacity duration-300 ${ready ? "" : "opacity-0"}`}
			onLoad={() => setReady(true)}
		/>
	);
}
