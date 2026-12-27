import { useState } from "react";

/** A text action that asks once more, in place, before doing something that cannot be undone. */
export function Confirm({
	label,
	ariaLabel,
	question,
	yes,
	onYes,
}: {
	label: string;
	ariaLabel?: string;
	question: string;
	yes: string;
	onYes: () => void;
}) {
	const [asking, setAsking] = useState(false);
	if (!asking) {
		return (
			<button type="button" className="link" aria-label={ariaLabel} onClick={() => setAsking(true)}>
				{label}
			</button>
		);
	}
	return (
		<fieldset className="flex flex-wrap items-center gap-x-4">
			<legend className="float-left text-body-sm">{question}</legend>
			<button
				type="button"
				className="link text-accent-hover"
				// biome-ignore lint/a11y/noAutofocus: focus follows the button this one replaces.
				autoFocus
				onClick={() => {
					setAsking(false);
					onYes();
				}}
			>
				{yes}
			</button>
			<button type="button" className="link" onClick={() => setAsking(false)}>
				Cancel
			</button>
		</fieldset>
	);
}
