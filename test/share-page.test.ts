import { expect, it } from "vitest";
import { renderSharePage, type SharePageData } from "../worker/share-page.ts";

const page: SharePageData = {
	kind: "page",
	shareId: "abcdefghijkl",
	title: "Reports page",
	description: "A sidebar is faster.",
	url: "https://folio.example/s/abcdefghijkl",
	previewUrl: "https://folio.example/s/abcdefghijkl/preview.png?v=3",
	google: true,
	contentUrl: "https://content.example/s/abcdefghijkl/3/index.html",
	text: "First paragraph.",
	updatedAt: Date.UTC(2026, 11, 27),
	expiresAt: null,
	nonce: "n0nce",
};
const NOINDEX = '<meta name="robots" content="noindex">';
const count = (html: string, part: string) => html.split(part).length - 1;

it("escapes every untrusted value on the share page", () => {
	const hostile = `</title></script><script>alert(1)</script>"'><img src=x onerror=alert(1)>&`;
	const html = renderSharePage({
		...page,
		title: hostile,
		description: hostile,
		text: `</details>${hostile}`,
		url: `https://folio.example/${hostile}`,
		previewUrl: `https://folio.example/${hostile}`,
		contentUrl: `https://content.example/${hostile}`,
	});
	// Escaping must leave exactly the elements a harmless page has.
	const plain = renderSharePage(page);
	for (const tag of ["<script", "</script", "</title", "</details", "<img", "<iframe", "<meta"])
		expect(count(html, tag), tag).toBe(count(plain, tag));
	expect(html).not.toContain(`"'>`);
	expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;&amp;");
});

it("escapes the unlock error", () => {
	const html = renderSharePage({ kind: "unlock", shareId: `"><b>`, error: "<img src=x>", nonce: "n0nce" });
	expect(html).toContain("&lt;img src=x&gt;");
	expect(html).not.toContain("<img");
	expect(html).not.toContain("<b>");
});

it("asks search engines to stay away unless the link is on Google", () => {
	expect(renderSharePage(page)).not.toContain(NOINDEX);
	expect(renderSharePage({ ...page, google: false })).toContain(NOINDEX);
	expect(renderSharePage({ kind: "unlock", shareId: "a", error: null, nonce: "n" })).toContain(NOINDEX);
	for (const reason of ["not-found", "off", "expired"] as const)
		expect(renderSharePage({ kind: "gone", reason, nonce: "n" })).toContain(NOINDEX);
});

it("describes the preview image only when there is one", () => {
	const html = renderSharePage(page);
	expect(html).toContain(`<meta property="og:image" content="${page.previewUrl}">`);
	expect(html).toContain('<meta property="og:image:width" content="1200">');
	expect(html).toContain('<meta property="og:image:height" content="630">');
	expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
	const locked = renderSharePage({ ...page, previewUrl: null });
	expect(locked).not.toContain("og:image");
	expect(locked).not.toContain("summary_large_image");
});

it("gives nothing away about the page before it is unlocked", () => {
	// Extra fields stand in for a caller that passes the whole share row.
	const html = renderSharePage({ ...page, kind: "unlock", error: null });
	expect(html).toContain("<title>Password needed</title>");
	for (const secret of [page.title, page.description, page.text, page.contentUrl, "og:"])
		expect(html).not.toContain(secret);
});

it("sandboxes the page without same-origin access", () => {
	const html = renderSharePage(page);
	const sandbox = html.match(/<iframe[^>]* sandbox="([^"]*)"/)?.[1];
	expect(sandbox).toBe(
		"allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads",
	);
});

it("follows the device's color scheme and lets the page inside follow it too", () => {
	const html = renderSharePage(page);
	expect(html).toContain(":root{color-scheme:dark;");
	expect(html).toContain("@media(prefers-color-scheme:light){:root{color-scheme:light;");
	// A frame with its own color-scheme would decide what prefers-color-scheme says inside it.
	expect(html).not.toMatch(/iframe\{[^}]*color-scheme/);
});

it("stays small", () => {
	expect(new TextEncoder().encode(renderSharePage(page)).length).toBeLessThan(12_000);
});
