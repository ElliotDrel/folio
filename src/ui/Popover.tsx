import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";

interface Props {
	/** Accessible name of the button. */
	label: string;
	button: ReactNode;
	buttonClass: string;
	/** A list of actions with arrow-key movement, or any other content. */
	kind: "menu" | "panel";
	width: number;
	children: (close: () => void) => ReactNode;
}

const GAP = 8;

export function Popover({ label, button, buttonClass, kind, width, children }: Props) {
	const id = useId();
	const trigger = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const close = () => panel.current?.hidePopover();

	useEffect(() => {
		if (!open) return;
		const hide = () => panel.current?.hidePopover();
		window.addEventListener("resize", hide);
		// A tap inside the page's iframe never reaches this document, but it does move focus there.
		window.addEventListener("blur", hide);
		return () => {
			window.removeEventListener("resize", hide);
			window.removeEventListener("blur", hide);
		};
	}, [open]);

	const place = () => {
		const el = panel.current;
		const at = trigger.current?.getBoundingClientRect();
		if (!el || !at) return;
		const w = Math.min(width, window.innerWidth - GAP * 2);
		const left = at.left + w + GAP > window.innerWidth ? at.right - w : at.left;
		el.style.width = `${w}px`;
		el.style.left = `${Math.min(Math.max(GAP, left), window.innerWidth - w - GAP)}px`;
		el.style.top = `${at.bottom + 4}px`;
		el.style.maxHeight = `${window.innerHeight - at.bottom - GAP * 2}px`;
	};

	const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
		if (kind !== "menu") return;
		const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]")];
		const at = items.indexOf(document.activeElement as HTMLElement);
		const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
		if (e.key === "Tab") return close();
		if (to === undefined) return;
		e.preventDefault();
		items[(to + items.length) % items.length]?.focus();
	};

	return (
		<>
			<button
				ref={trigger}
				type="button"
				className={buttonClass}
				popoverTarget={id}
				aria-label={label}
				aria-haspopup={kind === "menu" ? "menu" : "dialog"}
				aria-expanded={open}
			>
				{button}
			</button>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: it always has a role, menu or dialog. */}
			{/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: both of those roles take a label. */}
			<div
				ref={panel}
				id={id}
				popover="auto"
				role={kind === "menu" ? "menu" : "dialog"}
				aria-label={label}
				tabIndex={-1}
				className="fixed inset-auto overflow-y-auto overscroll-contain border border-text-primary bg-bg"
				onBeforeToggle={(e) => {
					if (e.newState === "open") {
						place();
						setOpen(true);
					}
				}}
				onToggle={(e) => {
					if (e.newState === "closed") return setOpen(false);
					const first = e.currentTarget.querySelector<HTMLElement>("[role^=menuitem], a[href], button");
					(first ?? e.currentTarget).focus();
				}}
				onKeyDown={onKeyDown}
			>
				{open && children(close)}
			</div>
		</>
	);
}
