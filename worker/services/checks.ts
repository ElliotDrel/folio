import type { PageWarning } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";
import { CDN_HOSTS, viewUrl } from "./content.ts";

function add(warnings: PageWarning[], kind: PageWarning["kind"], message: string) {
	if (!warnings.some((w) => w.kind === kind)) warnings.push({ kind, message });
}
export async function staticWarnings(html: string): Promise<PageWarning[]> {
	const warnings: PageWarning[] = [];
	try {
		let viewport = false;
		const blocked = (src: string, media = false) => {
			if (!/^(?:[a-z]+:|\/\/)/i.test(src)) return;
			if (media && /^(https:|data:|blob:|\/\/)/i.test(src)) return;
			try {
				const url = new URL(src, "https://localhost");
				if (!media && url.protocol === "https:" && CDN_HOSTS.includes(url.host)) return;
				add(
					warnings,
					"blocked-content",
					`Folio blocks a resource from ${url.host || url.protocol}. Use a local file or an allowed CDN.`,
				);
			} catch {
				/* Browsers skip malformed URLs. */
			}
		};
		const css = (text: string) => {
			for (const hit of text.matchAll(/(?:^|[;{\s])((?:min-)?width|font-size)\s*:\s*([\d.]+)px\b/gi)) {
				const px = Number(hit[2]);
				if (hit[1].toLowerCase() === "font-size") {
					if (px > 0 && px < 12) add(warnings, "small-text", "Use at least 12px for readable text.");
				} else if (px > 430) add(warnings, "phone-overflow", "A fixed width exceeds 430px. Check the phone layout.");
			}
			for (const hit of text.matchAll(/@import\s+(?:url\()?["']?([^"')\s;]+)/gi)) blocked(hit[1]);
		};
		let style = "";
		const parser = new HTMLRewriter()
			.on("meta[name]", {
				element(e) {
					if (e.getAttribute("name")?.toLowerCase() === "viewport") viewport = true;
				},
			})
			.on("[style]", {
				element(e) {
					css(e.getAttribute("style") ?? "");
				},
			})
			.on("style", {
				text(chunk) {
					style += chunk.text;
					if (chunk.lastInTextNode) {
						css(style);
						style = "";
					}
				},
			})
			.on("script[src],link[href],img[src],video[src],audio[src],iframe[src]", {
				element(e) {
					if (e.tagName === "link" && !/stylesheet|modulepreload|preload/i.test(e.getAttribute("rel") ?? "")) return;
					if (e.tagName === "iframe") add(warnings, "blocked-content", "Folio blocks embedded frames.");
					else
						blocked(
							(e.getAttribute("src") ?? e.getAttribute("href") ?? "").trim(),
							["img", "video", "audio"].includes(e.tagName),
						);
				},
			});
		await parser.transform(new Response(html)).arrayBuffer();
		if (!viewport) add(warnings, "missing-viewport", "Add a viewport meta tag with width=device-width.");
	} catch {
		/* Checks must never block publication. */
	}
	return warnings;
}

// Mark the rendered document for the content response without making a second browser call.
const measure = `(()=>{
 const root=document.documentElement;
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 let small=false,node;
 while((node=walker.nextNode())){
 const el=node.parentElement;
 if(node.textContent.trim()&&el.getClientRects().length&&parseFloat(getComputedStyle(el).fontSize)<12){small=true;break;}
 }
 root.setAttribute("data-folio-check",Number(root.scrollWidth>390)+":"+Number(small));
})()`;

/** Change the suffix when the format changes, so stored previews are made again. Purging a page clears its folder. */
export const previewKey = (pageId: string, n: number) => `previews/${pageId}/${n}-wide.png`;

export async function inspectVersion(c: Ctx, pageId: string, n: number): Promise<void> {
	try {
		const row = await c.db
			.prepare(`SELECT entry,warnings,EXISTS(SELECT 1 FROM shares WHERE page_id=?1 AND version=?2
 AND off_at IS NULL AND password_hash='' AND (expires_at IS NULL OR expires_at>?3)) AS shared
 FROM versions JOIN pages ON pages.id=page_id WHERE page_id=?1 AND n=?2 AND deleted_at IS NULL`)
			.bind(pageId, n, Date.now())
			.first<{ entry: string; warnings: string; shared: number }>();
		if (!row) return;
		const key = previewKey(pageId, n);
		if (row.shared && (await c.files.head(key))) return;
		const url = await viewUrl(c, pageId, n, row.entry);
		if (row.shared) {
			// Wide enough to show the page's main picture, not only its headline. 1000 x 525 at 1.2x is 1200 x 630.
			const response = await c.env.BROWSER.quickAction("screenshot", {
				url,
				viewport: { width: 1000, height: 525, deviceScaleFactor: 1.2 },
				gotoOptions: { waitUntil: "load", timeout: 6000 },
				bestAttempt: true,
				// Let opening animations finish.
				waitForTimeout: 1500,
				screenshotOptions: { type: "png" },
			});
			if (!response.ok) return;
			const bytes = await response.bytes();
			if (bytes.length < 24) return;
			const image = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
			if (image.getUint32(0) === 0x89504e47 && image.getUint32(16) === 1200 && image.getUint32(20) === 630)
				await c.files.put(key, bytes, { httpMetadata: { contentType: "image/png" } });
			return;
		}
		// The phone check runs once, when a version is published. That is before it can be shared.
		const response = await c.env.BROWSER.quickAction("content", {
			url,
			viewport: { width: 390, height: 844 },
			gotoOptions: { waitUntil: "domcontentloaded", timeout: 3500 },
			addScriptTag: [{ content: measure }],
		});
		if (!response.ok) return;
		const html = await response.text();
		const flags = /data-folio-check="([01]):([01])"/.exec(html);
		if (!flags) return;
		const warnings: PageWarning[] = JSON.parse(row.warnings);
		if (flags[1] === "1") add(warnings, "phone-overflow", "The page scrolls horizontally at 390px.");
		if (flags[2] === "1") add(warnings, "small-text", "Some rendered text is smaller than 12px.");
		if (JSON.stringify(warnings) !== row.warnings)
			await c.db
				.prepare("UPDATE versions SET warnings=? WHERE page_id=? AND n=? AND warnings=?")
				.bind(JSON.stringify(warnings), pageId, n, row.warnings)
				.run();
	} catch {
		/* Browser checks are best effort, including when the daily quota is exhausted. */
	}
}
