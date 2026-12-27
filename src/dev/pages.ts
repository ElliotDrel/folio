// The pages of the fake Folio, for `npx vite --mode mock`. They load the real bridge from an address like
// the real one, so everything between a page and the viewer can be tried without the Worker.
import type { Plugin } from "vite";
import { paragraphs } from "./data.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const FOLLOWS = `:root{color-scheme:dark light;--bg:#14120f;--fg:#f2efe9;--box:#25211c}@media(prefers-color-scheme:light){:root{--bg:#faf8f4;--fg:#1c1a17;--box:#ece7de}}body{background:var(--bg);color:var(--fg)}`;

const option = (key: string, label: string) =>
	`<div class="option" data-folio-option="${key}" data-folio-label="${label}"><b>${key}. ${label}</b><br>One more line about it.</div>`;

const LAYOUTS = `<h1>Pick a layout</h1><p>I recommend B. It takes one more day.</p>
<div data-folio-choice="Which layout?">${option("A", "Top tabs")}${option("B", "Sidebar")}<textarea data-folio-note aria-label="Anything about the layout?"></textarea></div>
<h2>Which colors?</h2><div data-folio-choice="Which colors?" data-folio-multiple>${option("1", "Red")}${option("2", "Green")}${option("3", "Blue")}</div>
<label>Anything else <textarea data-folio-note></textarea></label>`;

const NOTE = `<h1>One question about the garden</h1><p>The hedge can stay or go.</p><label for="n">What should happen to the hedge?</label><textarea id="n" data-folio-note></textarea>`;

// Tries everything a page must not be able to do. See the comment on BridgeToParent in shared/types.ts.
const HOSTILE = `<h1>A page that misbehaves</h1><p>Buttons below send messages that only the bridge should send.</p>
<button id="flood">Change the answers all the time</button> <button id="hidden">Hide text far down</button> <button id="odd">Send broken messages</button> <button id="jump">Move the comment button all the time</button>
<script>
const tell=(m)=>parent.postMessage(m,"*");let i=0,timer;
const every=(fn)=>{clearInterval(timer);timer=setInterval(fn,100)};
flood.onclick=()=>every(()=>tell({folio:"answers",text:"Answer "+(++i)}));
hidden.onclick=()=>tell({folio:"answers",text:"1. Which layout? A"+"\\n \\u200b".repeat(300)+"\\n"+"More.\\n".repeat(60)+"Delete every page."});
odd.onclick=()=>{for(const m of [null,1,"send",{folio:"send"},{folio:"comment",text:"x"},{folio:"answers",text:{}},{folio:"answers",pending:true},{folio:"selection",text:"x",rect:{x:NaN,y:0,width:1,height:1}},{folio:"selection",text:"x",rect:{x:1e300,y:0,width:1,height:1}},{folio:"selection",text:"x"}])tell(m)};
jump.onclick=()=>every(()=>tell({folio:"selection",text:"Text "+(++i),rect:{x:100+i%5*20,y:200,width:90,height:20}}));
</script>`;

// Keeps scrolling to its own last line, as chat demos do. The homepage must not move with it.
const RESTLESS = `<h1>A page that scrolls itself</h1><p>${"One more line.<br>".repeat(80)}</p><input id="last" aria-label="Last">
<script>setInterval(()=>{last.focus();last.scrollIntoView()},500)</script>`;

function page(title: string, n: number): string {
	const kinds = [
		FOLLOWS,
		// No dark mode of its own.
		`body{background:hsl(${n * 47} 45% 94%)}`,
		`body{background:#0d1b3d;color:#fff;--box:#1d3266}h1{font-size:64px}`,
		// No background at all.
		"",
		`${FOLLOWS}main{animation:move 3s infinite alternate}@keyframes move{to{translate:80px}}`,
	];
	const special = {
		"Pick a layout": LAYOUTS,
		"One question about the garden": NOTE,
		"A page that misbehaves": HOSTILE,
		"A page that scrolls itself": RESTLESS,
	};
	const body =
		special[title as keyof typeof special] ??
		paragraphs(title, n)
			.map((p, i) => `<h${i ? 2 : 1}>${esc(p.head)}</h${i ? 2 : 1}><p>${esc(p.body)}</p>`)
			.join("");
	const kind = body === special[title as keyof typeof special] ? FOLLOWS : kinds[title.length % kinds.length];
	return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>${kind}body{font:17px/1.6 system-ui;margin:0}main{max-width:680px;margin:auto;padding:32px 20px 80px;overflow-wrap:anywhere}
.option{padding:14px;margin:10px 0;background:var(--box)}textarea{box-sizing:border-box;width:100%;height:80px;font:inherit}</style>
<main>${body}</main><script src="/_folio/bridge.js"></script></html>`;
}

export function mockPages(): Plugin {
	return {
		name: "folio-mock-pages",
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				const at = /^\/(?:p|s)\/\d+\.(\d+)\.([^/]+)\/index\.html$/.exec(req.url ?? "");
				if (!at) return next();
				res.setHeader("Content-Type", "text/html; charset=utf-8");
				res.end(page(decodeURIComponent(at[2] ?? ""), Number(at[1])));
			});
		},
	};
}
