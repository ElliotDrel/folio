import type { ScanFinding } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";
import { HttpError } from "../lib/util.ts";
import type { StoredFile } from "./pages.ts";

const rules: [ScanFinding["kind"], RegExp][] = [
	[
		"secret",
		/(?:-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:sk-(?:proj-|ant-)?|[sr]k_(?:test|live)_|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AIza|SG\.|npm_|ya29\.)[\w.-]{16,}|\beyJ[\w-]{5,}\.[\w-]{4,}\.[\w-]{8,})/g,
	],
	[
		"secret",
		/(?:passw(?:or)?d|secret|token|api[_-]?key|access[_-]?key)["']?\s{0,16}[:=]\s{0,16}["']?([\w+/=.!@$%&*-]{16,256})/gi,
	],
	["email", /\b[\w.+-]{1,64}@[\w.-]{1,190}\.[a-z]{2,24}\b/gi],
	[
		"phone",
		/(?<![\w.])(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}(?![\w.])|(?<!\w)\+\d(?:[ -]?\d){9,14}\b/g,
	],
	["local-path", /(?:[a-z]:[\\/]{1,2}Users[\\/]{1,2}|\/(?:home|Users)\/)[\w.-]+/gi],
	[
		"private-address",
		/\b(?:(?:10|127)\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))(?:\.\d{1,3}){2}\b|\.ts\.net\b|\bfd7a:115c:a1e0:[a-f0-9:]+/gi,
	],
];

export function scanText(file: string, source: string): ScanFinding[] {
	const found: ScanFinding[] = [];
	// Bundled code is full of numbers and addresses, so only known key formats count there.
	const minified = /\.min\.(?:js|css)$/i.test(file);
	// Skip ordinary prose before allocating per-line matches.
	const candidate =
		/@|\d{3}|\+\d|\.ts\.net|fd7a:|10\.|[\\/](?:home|users)[\\/]|BEGIN |AKIA|ASIA|sk-|[sr]k_|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AIza|SG\.|npm_|ya29\.|eyJ|passw|secret|token|key/i;
	if (!candidate.test(source)) return found;
	let line = 0;
	for (const raw of source.split("\n")) {
		line++;
		if (!candidate.test(raw)) continue;
		const keysOnly =
			minified || (raw.length > 1500 && (/\.(?:m?js|css)$/i.test(file) || /<(?:script|style)\b/i.test(raw)));
		const text = raw.replace(/data:[\w.+/-]*[;,][^\s"')<>]*|\bintegrity\s*=\s*(?:"[^"]*"|'[^']*')/gi, " ");
		const secrets: [number, number][] = [];
		for (const [kind, re] of keysOnly ? rules.slice(0, 1) : rules) {
			if (kind === "email" && !text.includes("@")) continue;
			for (const hit of text.matchAll(re)) {
				const value = hit[0];
				if (kind === "email" && /@(?:[\w-]+\.)?example\.com$/i.test(value)) continue;
				if (kind === "secret" && hit[1] && new Set(hit[1]).size < 8) continue;
				if (kind === "private-address" && value.split(".").some((part) => Number(part) > 255)) continue;
				const start = hit.index,
					end = start + value.length;
				if (secrets.some(([a, b]) => a < end && b > start)) continue;
				if (kind === "secret") secrets.push([start, end]);
				found.push({ kind, file, line, preview: kind === "secret" ? "[redacted]" : value });
				if (found.length === 50) return found;
			}
		}
	}
	return found;
}

export async function scanFiles(c: Ctx, files: StoredFile[]) {
	const found: ScanFinding[] = [];
	for (const file of files) {
		if (
			!file.type.startsWith("text/") &&
			!/\.(?:html?|md|txt|m?js|css|json|svg|xml|csv|ya?ml|map|env|pem|ts|log|sql|py|go|sh)$/i.test(file.name)
		)
			continue;
		const obj = await c.files.get(file.key);
		if (!obj) throw new HttpError(409, "A file is missing. Publish the version again before sharing.");
		found.push(...scanText(file.name, await obj.text()));
		if (found.length >= 50) break;
	}
	return found.slice(0, 50);
}
