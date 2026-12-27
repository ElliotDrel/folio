import { type ReactNode, useEffect, useId, useRef } from "react";
import { dialogOpened } from "../lib/toast.ts";
import { Icon } from "./icons.tsx";
import { Toasts } from "./Toasts.tsx";

/** A modal: a sheet from the bottom on phones, a panel on larger screens. Render it to open it. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
	const ref = useRef<HTMLDialogElement>(null);
	const pressedBackdrop = useRef(false);
	const titleId = useId();

	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		el.showModal();
		const done = dialogOpened();
		return () => {
			// Closing before it leaves the page hands focus back to what opened it.
			el.close();
			done();
		};
	}, []);

	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes a dialog. The click is for the backdrop.
		<dialog
			ref={ref}
			className="sheet"
			aria-labelledby={titleId}
			onClose={(e) => {
				if (e.target === e.currentTarget && !e.currentTarget.open) onClose();
			}}
			onPointerDown={(e) => {
				pressedBackdrop.current = isBackdrop(e);
			}}
			onClick={(e) => {
				if (pressedBackdrop.current && isBackdrop(e)) e.currentTarget.close();
			}}
		>
			<div className="sticky top-0 z-10 flex items-center justify-between bg-bg pt-2 pr-2 pl-6">
				<h2 id={titleId} className="text-heading-2">
					{title}
				</h2>
				<button
					type="button"
					className="tap-target min-w-[44px] justify-center text-text-secondary hover:text-text-primary"
					aria-label="Close"
					onClick={() => ref.current?.close()}
				>
					<Icon name="close" />
				</button>
			</div>
			<div className="px-6 pt-2 pb-[max(24px,env(safe-area-inset-bottom))]">{children}</div>
			<Toasts inDialog />
		</dialog>
	);
}

function isBackdrop(e: { target: EventTarget; currentTarget: HTMLElement; clientX: number; clientY: number }) {
	if (e.target !== e.currentTarget) return false;
	const r = e.currentTarget.getBoundingClientRect();
	return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}
