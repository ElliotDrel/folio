import { type SubmitEvent, useState } from "react";
import type { PageDetail } from "../../shared/types.ts";
import { api, messageOf } from "../lib/api.ts";
import { FieldError } from "./bits.tsx";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./icons.tsx";

export function TagsDialog({
	page,
	onPage,
	onClose,
}: {
	page: PageDetail;
	onPage: (p: PageDetail) => void;
	onClose: () => void;
}) {
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	const save = async (tags: string[]) => {
		setBusy(true);
		setError("");
		try {
			onPage(await api.updatePage(page.id, { tags }));
			setText("");
		} catch (e) {
			setError(messageOf(e));
		}
		setBusy(false);
	};
	const add = (e: SubmitEvent) => {
		e.preventDefault();
		const added = text
			.split(",")
			.map((t) => t.trim().replace(/^#+/, ""))
			.filter(Boolean);
		if (added.length > 0) void save([...new Set([...page.tags, ...added])]);
	};

	return (
		<Dialog title="Tags" onClose={onClose}>
			{page.tags.length > 0 ? (
				<ul className="flex flex-wrap gap-x-5">
					{page.tags.map((t) => (
						<li key={t} className="flex items-center text-body-sm">
							#{t}
							<button
								type="button"
								aria-label={`Remove tag ${t}`}
								className="tap-target min-w-[44px] justify-center text-text-secondary hover:text-text-primary"
								disabled={busy}
								onClick={() => void save(page.tags.filter((x) => x !== t))}
							>
								<Icon name="close" size={14} />
							</button>
						</li>
					))}
				</ul>
			) : (
				<p className="text-body-sm text-text-secondary">Tags group pages in your list.</p>
			)}
			<form className="mt-3 flex gap-3" onSubmit={add}>
				<input
					aria-label="New tag"
					placeholder="Add a tag"
					className="field"
					autoCapitalize="none"
					value={text}
					onChange={(e) => setText(e.target.value)}
				/>
				<button type="submit" className="btn btn-primary flex-none" disabled={busy || !text.trim()}>
					Add
				</button>
			</form>
			{error && <FieldError>{error}</FieldError>}
		</Dialog>
	);
}
