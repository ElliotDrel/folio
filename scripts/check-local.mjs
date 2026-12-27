// Connects to a local Folio the way an agent does and runs the main path. Start `npm run dev` first.
// Usage: PORT=5173 node scripts/check-local.mjs [page.html]
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const site = `http://localhost:${process.env.PORT ?? 5173}`;
const token = /^SETUP_TOKEN=(.+)$/m.exec(readFileSync(".dev.vars", "utf8"))[1].trim();
const jar = new Map();
let bearer = "";
async function call(path, { method = "GET", body, form, headers = {} } = {}) {
	const res = await fetch(new URL(path, site), {
		method,
		redirect: "manual",
		headers: {
			Origin: site,
			Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
			...(body ? { "Content-Type": "application/json" } : {}),
			...headers,
		},
		body: form ? new URLSearchParams(form) : body && JSON.stringify(body),
	});
	for (const c of res.headers.getSetCookie()) {
		const [k, ...v] = c.split(";")[0].split("=");
		jar.set(k, v.join("="));
	}
	const text = await res.text();
	if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
	return text;
}
const json = async (...a) => JSON.parse(await call(...a));
async function tool(name, args = {}) {
	const raw = await call("/mcp", {
		method: "POST",
		headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json, text/event-stream" },
		body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
	});
	const { result, error } = JSON.parse(/^data: (.*)$/m.exec(raw)?.[1] ?? raw);
	if (error) throw new Error(`${name}: ${error.message}`);
	const text = result.content[0].text;
	const at = text.indexOf("\n\n{");
	const image = result.content.find((x) => x.type === "image")?.data;
	return { text, image, isError: result.isError, data: at < 0 ? null : JSON.parse(text.slice(at + 2)) };
}
const check = (ok, label) => {
	console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
	if (!ok) process.exitCode = 1;
};

await call("/api/auth/setup", { method: "POST", body: { token } });
const redirect_uri = "http://localhost:9/callback";
const client = await json("/register", {
	method: "POST",
	body: { client_name: "Local check", redirect_uris: [redirect_uri], token_endpoint_auth_method: "none" },
});
const verifier = randomBytes(32).toString("base64url");
const query = new URLSearchParams({
	client_id: client.client_id,
	redirect_uri,
	response_type: "code",
	code_challenge_method: "S256",
	code_challenge: createHash("sha256").update(verifier).digest("base64url"),
	resource: `${site}/mcp`,
	state: "s",
});
const { handle, clientName } = await json(`/api/oauth/request?${query}`);
check(clientName === "Local check", "consent names the client");
const { redirect } = await json("/api/oauth/decision", {
	method: "POST",
	body: { handle, approve: true, canPublish: true, canShare: true, canDelete: true },
});
bearer = (
	await json("/token", {
		method: "POST",
		form: {
			grant_type: "authorization_code",
			code: new URL(redirect).searchParams.get("code"),
			redirect_uri,
			client_id: client.client_id,
			code_verifier: verifier,
		},
	})
).access_token;

const dir = mkdtempSync(join(tmpdir(), "folio-"));
const send = (command) => {
	const [, url] = /'(http[^']+)'$/.exec(command);
	return JSON.parse(execFileSync("curl", ["-sS", "--fail-with-body", "-T", "page.html", url], { cwd: dir }));
};
const page = process.argv[2]
	? readFileSync(process.argv[2], "utf8")
	: '<!doctype html><meta name="viewport" content="width=device-width"><title>Local check</title><h1>Local check</h1><p style="font-size:9px">tiny</p><div style="width:700px;background:#ddd">wide quokka</div>';
writeFileSync(join(dir, "page.html"), page);
const link = await tool("create_upload_link", {
	title: "Local check",
	chat_title: "Check",
	chat_url: "https://example.com/c",
});
const made = send(link.data.curl);
check(made.version === 1, `published ${made.url}`);
check(
	(await tool("search_pages", { query: "local che" })).data.pages.some((p) => p.id === made.id),
	"search finds it",
);

const got = (await tool("get_page", { page_id: made.url })).data;
const source = await (await fetch(got.files[0].download_url)).text();
check(source === page, "download returns the exact file");
writeFileSync(join(dir, "page.html"), source.replace("</h1>", " two</h1>"));
const next = await tool("create_upload_link", { page_id: made.id, base_version: got.base_version });
check(send(next.data.curl).version === 2, "second version from the same URL");
check((await tool("create_upload_link", { page_id: made.id, base_version: 1 })).isError, "a stale version is refused");

const look = await tool("see_page", { page_id: made.id });
check(!!look.image, look.image ? `picture for the agent: ${join(dir, "look.jpg")}` : look.text);
if (look.image) writeFileSync(join(dir, "look.jpg"), Buffer.from(look.image, "base64"));

await call(`/api/pages/${made.id}/comments`, { method: "POST", body: { body: "Make it blue", version: 2 } });
const status = await tool("get_page", { page_id: made.id });
check(
	status.text.includes("1 comment, 1 unresolved") && status.data.comments.open[0].text === "Make it blue",
	"the agent reads the owner's comment",
);
const done = await tool("resolve_comment", {
	comment_id: status.data.comments.open[0].comment_id,
	reply: "It is blue.",
});
check(done.text.includes("0 unresolved"), "the agent replies and resolves it");

const share = (await tool("share_page", { page_id: made.id })).data;
check(share.url.startsWith(`${site}/s/`), `shared ${share.url}`);
const html = await call(new URL(share.url).pathname);
check(html.includes("og:image"), "share page has a preview tag");
await new Promise((r) => setTimeout(r, 11000));
const image = await fetch(/property="og:image" content="([^"]+)"/.exec(html)[1].replaceAll("&amp;", "&"));
const png = Buffer.from(await image.arrayBuffer());
writeFileSync(join(dir, "preview.png"), png);
check(
	png.readUInt32BE(16) === 1200,
	`preview image ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}: ${join(dir, "preview.png")}`,
);
console.log("     warnings:", JSON.stringify((await tool("get_page", { page_id: made.id })).data.warnings));
console.log(`     owner: ${made.url}`);
