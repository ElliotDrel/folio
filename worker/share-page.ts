import { escapeHTML as esc } from "./lib/util.ts";

// HTML of public share pages. Pure functions with inline CSS and no React.

export interface SharePageData {
	kind: "page";
	shareId: string;
	title: string;
	description: string;
	/** Absolute URL of this share page. */
	url: string;
	/** Absolute preview image URL. null for password links. */
	previewUrl: string | null;
	google: boolean;
	/** Content-host URL for the iframe. */
	contentUrl: string;
	/** Text of the page for search engines and readers without scripts. Plain text. */
	text: string;
	updatedAt: number;
	expiresAt: number | null;
	/** Nonce for the inline script and style. */
	nonce: string;
}
export interface UnlockPageData {
	kind: "unlock";
	shareId: string;
	error: string | null;
	nonce: string;
}
export interface GonePageData {
	kind: "gone";
	reason: "not-found" | "off" | "expired";
	nonce: string;
}

const SITE = "https://elliotdrel.com";

// Links and labels come from elliotdrel.com (Navigation.tsx). The colors match src/styles.css, which explains them.
const NAV = [
	["/about", "About"],
	["/tools/e-stack", "estack"],
	["/tools", "Tools"],
	["/projects", "Projects"],
	["/experience", "Experience"],
]
	.map(([path, label]) => `<a href="${SITE}${path}">${label}</a>`)
	.join("");

const CSS = `
@font-face{font-family:Bricolage;src:url(/_folio/fonts/bricolage-grotesque.woff2) format("woff2");font-weight:200 800;font-display:swap}
@font-face{font-family:Albert;src:url(/_folio/fonts/albert-sans.woff2) format("woff2");font-weight:100 900;font-display:swap}
:root{color-scheme:dark;--bg:oklch(.17 .008 70);--text:oklch(.95 .01 80);--text-2:oklch(.74 .012 80);--text-3:oklch(.65 .01 80);--accent:oklch(.67 .2 27);--error:oklch(.74 .16 27);--border:oklch(.95 .01 80/.1);--border-strong:oklch(.95 .01 80/.2);--selected:oklch(.42 .12 27);--page:var(--bg);
--bar:calc(56px + env(safe-area-inset-top));--left:max(24px,env(safe-area-inset-left));--right:max(24px,env(safe-area-inset-right))}
@media(prefers-color-scheme:light){:root{color-scheme:light;--bg:oklch(.985 .005 80);--text:oklch(.15 .01 80);--text-2:oklch(.45 .01 80);--text-3:oklch(.54 .008 80);--accent:oklch(.57 .22 25);--error:oklch(.5 .22 25);--border:oklch(.15 .01 80/.08);--border-strong:oklch(.15 .01 80/.15);--selected:oklch(.89 .05 25);--page:#fff}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:400 1rem/1.6 Albert,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
button,input{font:inherit;color:inherit;border-radius:0}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
::selection{background:var(--selected);color:var(--text)}
.skip{position:absolute;left:var(--left);top:-99px;z-index:2;background:var(--bg);padding:10px 16px}
.skip:focus{top:calc(6px + env(safe-area-inset-top))}
header{height:var(--bar);padding:env(safe-area-inset-top) var(--right) 0 var(--left);border-bottom:1px solid var(--border)}
.row{max-width:1152px;height:100%;margin:auto;display:flex;align-items:center;gap:24px}
.row a{display:inline-flex;align-items:center;min-height:44px;text-decoration:none}
.name{margin-right:auto;font:700 1.125rem/1.5 Bricolage,system-ui,sans-serif;letter-spacing:-.025em;white-space:nowrap}
nav{display:flex;gap:24px;font-size:.875rem;color:var(--text-2)}
nav a{min-width:44px;justify-content:center}
nav a:hover,.name:hover{color:var(--text)}
nav .in{color:var(--text-3)}
nav[popover]{position:static;margin:0;padding:0;border:0;background:none;overflow:visible;width:auto;height:auto}
.menu{display:none;width:44px;height:44px;margin-right:-12px;padding:0;border:0;background:none;place-items:center}
.menu svg{display:block}
.btn{min-height:36px;padding:0 14px;border:1px solid var(--text);background:none;font-size:.875rem;font-weight:500;white-space:nowrap;position:relative}
.btn::after{content:"";position:absolute;inset:-5px 0}
.btn:hover,.btn.done{background:var(--text);color:var(--bg)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(max-width:767px){
.row{gap:12px}
.menu{display:grid}
nav[popover]{display:none}
nav[popover]:popover-open{display:flex;flex-direction:column;gap:4px;position:fixed;inset:var(--bar) 0 auto;width:100%;max-width:none;padding:16px var(--right) 24px var(--left);background:var(--bg);border-bottom:1px solid var(--border-strong);font-size:1rem}
nav[popover] a{justify-content:start}
}
@media(prefers-reduced-motion:no-preference){.btn,nav a{transition:color .2s,background-color .2s}}
`;

const PAGE_CSS = `
.view{padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left)}
iframe{display:block;width:100%;border:0;background:var(--page);height:calc(100vh - var(--bar));height:calc(100dvh - var(--bar) - env(safe-area-inset-bottom))}
/* Safari shows an empty frame in white, so in dark mode it waits for the page, for 3 seconds at most. */
@media(prefers-color-scheme:dark){iframe{animation:wait 0s 3s backwards}}
@keyframes wait{from{opacity:0}}
footer{border-top:1px solid var(--border-strong);padding:8px var(--right) calc(8px + env(safe-area-inset-bottom)) var(--left)}
details,.meta{max-width:1152px;margin:auto}
summary{padding:10px 0;font-size:.875rem;color:var(--text-2);cursor:pointer}
summary:hover{color:var(--text)}
article{max-width:68ch;padding:24px 0 48px;overflow-wrap:anywhere}
article h1{margin:0;font:700 clamp(1.75rem,3vw,2.5rem)/1.1 Bricolage,system-ui,sans-serif;letter-spacing:-.02em;text-wrap:balance}
article p{margin:12px 0 24px;font-size:.875rem;color:var(--text-2)}
article div{white-space:pre-wrap}
`;

const NOTICE_CSS = `
main{max-width:1200px;margin:auto;padding:clamp(64px,16vh,144px) var(--right) 64px var(--left)}
h1{max-width:14ch;margin:0;font:800 clamp(2.5rem,8vw,5.5rem)/.95 Bricolage,system-ui,sans-serif;letter-spacing:-.03em;text-transform:uppercase;text-wrap:balance}
main p{max-width:46ch;margin:24px 0 16px;color:var(--text-2);font-size:1.125rem}
form{max-width:400px;margin-top:40px}
label{display:block;margin-bottom:8px;font-weight:500}
input{width:100%;height:48px;padding:0 14px;border:1px solid var(--text);background:var(--page);font-size:1rem}
form .err{margin:8px 0 0;color:var(--error);font-size:1rem}
.go{display:inline-flex;align-items:center;min-height:48px;margin-top:16px;padding:0 24px;border:1px solid var(--text);background:none;font-weight:500;text-decoration:none}
.go:hover{background:var(--text);color:var(--bg)}
`;

// Kept in one string so the page stays a single request. Runs in the reader's browser.
const PAGE_JS = `(()=>{
const $=s=>document.querySelector(s),base=location.pathname.replace(/\\/+$/,""),frame=$("iframe"),button=$(".btn"),status=$(".sr");
let seen;
const watch=()=>{clearTimeout(seen);if(document.visibilityState==="visible")seen=setTimeout(()=>{document.removeEventListener("visibilitychange",watch);fetch(base+"/view",{method:"POST",keepalive:true}).catch(()=>{})},2000)};
document.addEventListener("visibilitychange",watch);watch();
const show=()=>{frame.style.animation="none"};
frame.addEventListener("load",show);
addEventListener("message",e=>{
const d=e.data;
if(e.source!==frame.contentWindow||!d)return;
if(d.folio==="ready")show();
if(d.folio!=="copy"||typeof d.text!=="string"||d.text.length>1e5)return;
if(!navigator.userActivation?.isActive)return;
navigator.clipboard?.writeText(d.text).catch(()=>{});
});
let text,timer;
const load=async()=>{if(text===undefined){const r=await fetch(base+"/md");if(!r.ok)throw 0;text=await r.text()}return text};
const say=(label,message)=>{
button.textContent=label;button.classList.toggle("done",label==="Copied");status.textContent=message;
clearTimeout(timer);timer=setTimeout(()=>{button.textContent="Copy for my AI";button.classList.remove("done");status.textContent=""},3000)};
button.addEventListener("click",async()=>{
button.style.minWidth=button.offsetWidth+"px";
try{
const t=load();t.catch(()=>{});
try{await navigator.clipboard.write([new ClipboardItem({"text/plain":t.then(s=>new Blob([s],{type:"text/plain"}))})])}
catch{await navigator.clipboard.writeText(await t)}
say("Copied","Copied. Paste it into your AI.")
}catch{say("Try again","The page could not be copied. Try again.")}
});
})()`;

// A tap inside the page frame never reaches this document, so the open menu needs a hand to close.
const MENU_JS = `addEventListener("blur",()=>document.getElementById("nav").hidePopover?.())`;

function layout(o: { head: string; css: string; nonce: string; action?: string; body: string; script?: string }) {
	const nonce = esc(o.nonce);
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="icon" href="/_folio/favicon.svg">
<meta name="theme-color" content="#120f0c" media="(prefers-color-scheme:dark)"><meta name="theme-color" content="#fcfaf6" media="(prefers-color-scheme:light)">
${o.head}
<link rel="preload" href="/_folio/fonts/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/_folio/fonts/albert-sans.woff2" as="font" type="font/woff2" crossorigin>
<style nonce="${nonce}">${CSS}${o.css}</style>
<noscript><style nonce="${nonce}">.btn{display:none}iframe{animation:none}</style></noscript>
</head>
<body>
<header><div class="row">
<a class="name" href="${SITE}/">Elliot Drel</a>
<nav id="nav" popover aria-label="Main">${NAV}<a class="in" href="/login">Sign in</a></nav>
${o.action ?? ""}<button class="menu" type="button" popovertarget="nav" aria-label="Menu"><svg width="20" height="15" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M0 1h20M0 7.5h20M0 14h20"/></svg></button>
</div></header>
${o.body}
<script nonce="${nonce}">${MENU_JS};${o.script ?? ""}</script>
</body>
</html>`;
}

function meta(attr: "name" | "property", key: string, value: string): string {
	return `<meta ${attr}="${key}" content="${esc(value)}">`;
}

function date(ms: number): string {
	const d = new Date(ms);
	const label = d.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
	return `<time datetime="${d.toISOString()}">${label}</time>`;
}

function renderPage(d: SharePageData): string {
	const title = d.title.trim() || "Untitled page";
	const description = d.description.trim();
	const head = [
		`<title>${esc(title)}</title>`,
		d.google ? "" : meta("name", "robots", "noindex"),
		`<link rel="canonical" href="${esc(d.url)}">`,
		description && meta("name", "description", description),
		meta("property", "og:type", "article"),
		meta("property", "og:site_name", "Elliot Drel"),
		meta("property", "og:url", d.url),
		meta("property", "og:title", title),
		description && meta("property", "og:description", description),
		d.previewUrl && meta("property", "og:image", d.previewUrl),
		d.previewUrl && meta("property", "og:image:width", "1200"),
		d.previewUrl && meta("property", "og:image:height", "630"),
		meta("name", "twitter:card", d.previewUrl ? "summary_large_image" : "summary"),
	];
	const expires = d.expiresAt === null ? "" : ` This link works until ${date(d.expiresAt)}.`;
	return layout({
		nonce: d.nonce,
		head: head.filter(Boolean).join("\n"),
		css: PAGE_CSS,
		action: `<button class="btn" type="button">Copy for my AI</button><span class="sr" role="status"></span>`,
		body: `<a class="skip" href="#text">Skip to text version</a>
<main class="view"><iframe src="${esc(d.contentUrl)}" title="${esc(title)}" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads" allow="clipboard-write"></iframe></main>
<footer><details><summary id="text">Text version</summary>
<article><h1>${esc(title)}</h1>
<p>Updated ${date(d.updatedAt)}.${expires}</p>
<div>${esc(d.text)}</div></article></details></footer>`,
		script: PAGE_JS,
	});
}

function renderUnlock(d: UnlockPageData): string {
	const invalid = d.error ? ` aria-invalid="true" aria-describedby="error"` : "";
	const error = d.error ? `<p class="err" id="error" role="alert">${esc(d.error)}</p>` : "";
	return layout({
		nonce: d.nonce,
		head: `<title>Password needed</title>\n${meta("name", "robots", "noindex")}`,
		css: NOTICE_CSS,
		body: `<main><h1>This page has a password</h1>
<form method="post" action="/s/${esc(encodeURIComponent(d.shareId))}">
<label for="password">Password</label>
<input id="password" name="password" type="password" required autofocus autocomplete="current-password"${invalid}>
${error}<button class="go" type="submit">Open page</button>
</form></main>`,
	});
}

const GONE: Record<GonePageData["reason"], [heading: string, detail: string]> = {
	"not-found": [
		"No page at this link",
		"Check that you have the whole address. If you do, ask the person who sent it for a new link.",
	],
	off: ["This link is turned off", "The page is no longer shared. If you still need it, ask the person who sent it."],
	expired: [
		"This link has expired",
		"It was shared for a limited time. If you still need it, ask the person who sent it for a new link.",
	],
};

function renderGone(d: GonePageData): string {
	const [heading, detail] = GONE[d.reason];
	return layout({
		nonce: d.nonce,
		head: `<title>${heading}</title>\n${meta("name", "robots", "noindex")}`,
		css: NOTICE_CSS,
		body: `<main><h1>${heading}</h1><p>${detail}</p><a class="go" href="${SITE}/">Go to elliotdrel.com</a></main>`,
	});
}

/** Every value is untrusted text and must be escaped. */
export function renderSharePage(data: SharePageData | UnlockPageData | GonePageData): string {
	switch (data.kind) {
		case "page":
			return renderPage(data);
		case "unlock":
			return renderUnlock(data);
		case "gone":
			return renderGone(data);
	}
}
