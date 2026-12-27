import { useState } from "react";
import { plural } from "../lib/format.ts";
import { Dialog } from "./Dialog.tsx";

/** Asks before a page from the trash makes links public again. */
export function PutBackDialog({
	links,
	onYes,
	onClose,
}: {
	links: number;
	onYes: () => Promise<unknown>;
	onClose: () => void;
}) {
	const [busy, setBusy] = useState(false);
	return (
		<Dialog title="Put this page back?" onClose={onClose}>
			<p className="text-body-sm">
				{plural(links, "link", "links")} to it will work again at once, for anyone who has {links === 1 ? "it" : "them"}
				. To avoid that, leave the page in the trash.
			</p>
			<div className="mt-6 flex flex-col gap-3 sm:flex-row">
				<button type="button" className="btn btn-primary" onClick={onClose}>
					Leave in the trash
				</button>
				<button
					type="button"
					className="btn btn-danger"
					disabled={busy}
					onClick={async () => {
						setBusy(true);
						await onYes();
						onClose();
					}}
				>
					Put back and turn on {plural(links, "link", "links")}
				</button>
			</div>
		</Dialog>
	);
}
