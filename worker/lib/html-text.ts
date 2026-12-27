import { enc, extOf } from "./util.ts";

const voidTags = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const limit = 900000;
function clip(value: string) {
	if (value.length < limit / 3) return { text: value, truncated: false };
	const bytes = enc.encode(value.slice(0, limit + 1));
	return bytes.length <= limit
		? { text: value, truncated: false }
		: { text: new TextDecoder().decode(bytes.subarray(0, limit), { stream: true }), truncated: true };
}
const entities: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	ndash: "–",
	mdash: "—",
	hellip: "…",
};
function decode(s: string) {
	return s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, key: string) => {
		if (!key.startsWith("#")) return Object.hasOwn(entities, key) ? entities[key] : m;
		const n = Number(key.slice(1).replace(/^x/i, "0x"));
		return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "�";
	});
}

export async function extractText(name: string, source: string) {
	if (!/\.html?$/i.test(name)) {
		const { text, truncated } = clip(source);
		return {
			markdown: text,
			body: text,
			title: extOf(name) === ".md" ? /^#{1,6}\s+(.+)$/m.exec(text)?.[1] : "",
			truncated,
		};
	}
	let title = "",
		heading = "",
		markdown = "",
		plain = "",
		skip = 0,
		inTitle = false,
		inHeading = false,
		pre = false,
		firstRow = false,
		cells = 0;
	const lists: number[] = [];
	function append(md: string, text = " ") {
		if (markdown.length <= limit) markdown += md;
		if (plain.length <= limit) plain += text;
	}
	const rewriter = new HTMLRewriter()
		.on("*", {
			element(el) {
				const tag = el.tagName;
				const end = (fn: () => void) => {
					if (!voidTags.has(tag)) el.onEndTag(fn);
				};
				if (skip) return;
				if (["script", "style", "template", "noscript"].includes(tag) || el.hasAttribute("hidden")) {
					if (!voidTags.has(tag)) {
						skip++;
						end(() => {
							skip--;
						});
					}
					return;
				}
				if (tag === "title") {
					inTitle = true;
					end(() => {
						inTitle = false;
					});
					return;
				}
				if (/^h[1-6]$/.test(tag)) {
					inHeading = !heading.trim();
					append(`\n\n${"#".repeat(Number(tag[1]))} `);
					end(() => {
						inHeading = false;
						append("\n\n");
					});
					return;
				}
				if (["p", "section", "article", "div", "blockquote"].includes(tag)) {
					append("\n");
					end(() => append("\n"));
					return;
				}
				switch (tag) {
					case "br":
						append("\n");
						break;
					case "a": {
						const href = el.getAttribute("href");
						if (href) {
							append("[", "");
							end(() => append(`](${decode(href)})`, ""));
						}
						break;
					}
					case "img": {
						const alt = decode(el.getAttribute("alt") ?? "");
						append(alt ? `![${alt}](${decode(el.getAttribute("src") ?? "")})` : "", alt);
						break;
					}
					case "ol":
					case "ul":
						lists.push(tag === "ol" ? 1 : 0);
						end(() => {
							lists.pop();
							append("\n");
						});
						break;
					case "li":
						append(
							"\n" +
								"  ".repeat(Math.min(16, Math.max(0, lists.length - 1))) +
								(lists.at(-1) ? `${lists[lists.length - 1]++}. ` : "- "),
						);
						break;
					case "table":
						firstRow = true;
						append("\n");
						end(() => append("\n"));
						break;
					case "tr":
						cells = 0;
						append("\n|");
						end(() => {
							if (firstRow) append(`\n|${" --- |".repeat(cells)}`);
							firstRow = false;
						});
						break;
					case "th":
					case "td":
						cells++;
						append(" ");
						end(() => append(" |"));
						break;
					case "pre":
						pre = true;
						append("\n\n```\n");
						end(() => {
							pre = false;
							append("\n```\n\n");
						});
						break;
					case "code":
						if (!pre) {
							append("`", "");
							end(() => append("`", ""));
						}
						break;
				}
			},
		})
		.onDocument({
			text(t) {
				if (skip || !t.text) return;
				const s = pre ? t.text : t.text.replace(/\s+/g, " ");
				if (inTitle) {
					if (title.length < 512) title += s;
					return;
				}
				if (inHeading && heading.length < 512) heading += s;
				append(s, s);
			},
		});
	await rewriter.transform(new Response(source)).body?.pipeTo(new WritableStream({ write() {} }));
	const md = clip(decode(markdown).trim());
	return {
		title: decode(title.trim() || heading.trim()),
		markdown: md.text,
		truncated: md.truncated,
		body: clip(decode(plain).replace(/\s+/g, " ").trim()).text,
	};
}
