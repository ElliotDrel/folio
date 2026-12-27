import { diffLines, diffWordsWithSpace } from "diff";

export interface Piece {
	kind: "same" | "added" | "removed";
	text: string;
}
export type Block =
	/** Lines both versions share. `hidden` is the middle part, folded away. */
	| { type: "same"; before: string; hidden: string; hiddenLines: number; after: string }
	| { type: "change"; pieces: Piece[] };

/** Unchanged lines kept in view around each change. */
const CONTEXT = 2;
/** Hiding fewer lines than this saves nothing. */
const MIN_HIDDEN = 4;
const LIMIT_MS = 1500;

export function diffText(a: string, b: string): Block[] {
	const lines = diffLines(nl(a), nl(b), { timeout: LIMIT_MS }) ?? [
		{ value: nl(a), removed: true, added: false },
		{ value: nl(b), removed: false, added: true },
	];
	const blocks: Block[] = [];
	for (let i = 0; i < lines.length; i++) {
		const part = lines[i]!;
		if (!part.added && !part.removed) {
			blocks.push(fold(part.value, i === 0, i === lines.length - 1));
			continue;
		}
		const next = lines[i + 1];
		if (next && (next.added || next.removed) && next.added !== part.added) {
			i++;
			blocks.push({
				type: "change",
				pieces: words(part.removed ? part.value : next.value, part.removed ? next.value : part.value),
			});
		} else {
			blocks.push({ type: "change", pieces: [{ kind: part.added ? "added" : "removed", text: part.value }] });
		}
	}
	return blocks;
}

const nl = (s: string) => {
	const t = s.replaceAll("\r\n", "\n");
	return t === "" || t.endsWith("\n") ? t : `${t}\n`;
};

function fold(text: string, isFirst: boolean, isLast: boolean): Block {
	const lines = text.split("\n");
	if (lines.at(-1) === "") lines.pop();
	const head = isFirst ? 0 : CONTEXT;
	const tail = isLast ? 0 : CONTEXT;
	const count = lines.length - head - tail;
	if (count < MIN_HIDDEN) return { type: "same", before: text, hidden: "", hiddenLines: 0, after: "" };
	const join = (l: string[]) => l.map((x) => `${x}\n`).join("");
	return {
		type: "same",
		before: join(lines.slice(0, head)),
		hidden: join(lines.slice(head, head + count)),
		hiddenLines: count,
		after: join(lines.slice(head + count)),
	};
}

function words(a: string, b: string): Piece[] {
	const parts = diffWordsWithSpace(a, b, { timeout: LIMIT_MS });
	const kept = parts?.reduce((n, p) => (p.added || p.removed ? n : n + p.value.trim().length), 0) ?? 0;
	// Two passages with little in common read better whole than as scattered words.
	if (!parts || kept < 0.35 * Math.min(a.trim().length, b.trim().length)) {
		return [
			{ kind: "removed", text: a },
			{ kind: "added", text: b },
		];
	}
	return parts.map((p) => ({ kind: p.added ? "added" : p.removed ? "removed" : "same", text: p.value }));
}
