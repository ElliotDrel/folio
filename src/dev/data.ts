import type { CommentInfo, ShareInfo, VersionInfo } from "../../shared/types.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const AGENTS = ["Claude Code", "Codex", "claude.ai", "ChatGPT"];

interface Seed {
	id: string;
	title: string;
	age: number;
	versions: number;
	tags: string[];
	pinned?: boolean;
	trashed?: boolean;
	comments?: boolean;
	shares?: Partial<ShareInfo>[];
}

const named: Seed[] = [
	{
		id: "q3budget26",
		title: "Trip budget for March",
		age: 12 * MIN,
		versions: 7,
		tags: ["travel", "money"],
		pinned: true,
		comments: true,
		shares: [
			{ name: "Group chat", version: 7, views: 41, visitors: 12, lastViewedAt: Date.now() - 3 * HOUR },
			{
				name: "Dad",
				version: 4,
				views: 6,
				visitors: 2,
				hasPassword: true,
				google: false,
				lastViewedAt: Date.now() - 9 * DAY,
			},
			{ version: 3, views: 18, visitors: 9, state: "expired", expiresAt: Date.now() - 2 * DAY },
			{ name: "First draft", version: 1, views: 1, visitors: 1, state: "off" },
		],
	},
	{
		id: "reading001",
		title: "What to read next",
		age: 30 * HOUR,
		versions: 2,
		tags: ["books"],
		pinned: true,
	},
	{
		id: "pricing001",
		title:
			"Pricing comparison of every home battery sold in Ontario, with rebates, install quotes and what each one costs over ten years",
		age: 3 * HOUR,
		versions: 24,
		tags: ["house", "money", "research"],
		shares: [{ name: "Neighbour", version: 20, views: 4, visitors: 3 }],
	},
	{ id: "singleton1", title: "How the furnace works", age: 5 * HOUR, versions: 1, tags: ["house"] },
	{
		id: "oldshare01",
		title: "Talk outline: small tools",
		age: 6 * DAY,
		versions: 3,
		tags: ["talks"],
		shares: [
			{ version: 3, views: 1, visitors: 1, lastViewedAt: Date.now() - 5 * DAY, expiresAt: Date.now() + 5 * DAY },
		],
	},
	{ id: "trashed001", title: "Old packing list", age: 50 * DAY, versions: 1, tags: ["travel"], trashed: true },
	{
		id: "trashed002",
		title: "Party invitation",
		age: 20 * DAY,
		versions: 2,
		tags: [],
		trashed: true,
		shares: [
			{ version: 2, views: 30, visitors: 11 },
			{ version: 1, views: 2, visitors: 1, state: "off" },
		],
	},
	{
		id: "unbroken01",
		title: `https://example.com/${"averylongaddress".repeat(8)}`,
		age: 8 * DAY,
		versions: 1,
		tags: [],
	},
];

const topics = ["Weekly review", "Meeting notes", "Database options", "Recipe ideas", "Garden plan", "Interview prep"];
const filler: Seed[] = Array.from({ length: 45 }, (_, i) => ({
	id: `filler${String(i).padStart(4, "0")}`,
	title: `${topics[i % topics.length]} ${i + 1}`,
	age: (i + 2) * 1.7 * DAY,
	versions: 1 + (i % 4),
	tags: i % 3 === 0 ? ["notes"] : i % 5 === 0 ? ["research"] : [],
}));

export const SEEDS = [...named, ...filler];

const messages = [
	"Corrected the total and moved the table up",
	"",
	"Made the chart readable on a phone",
	"Added the section on costs you asked for, removed the duplicate introduction and linked every source",
];

export function makeVersions(title: string, count: number, latestAt: number, salt = 0): VersionInfo[] {
	return Array.from({ length: count }, (_, i) => {
		const n = count - i;
		return {
			n,
			entry: "index.html",
			files: [{ name: "index.html", size: 18_000 + n * 300, type: "text/html" }],
			message: n === 1 ? "" : messages[n % messages.length]!,
			agent: AGENTS[(n + salt) % AGENTS.length]!,
			// Agents often know the name of their chat but not its address.
			chatTitle: n % 3 ? `Work on ${title}` : "",
			chatUrl: n % 2 ? "https://claude.ai/chat/example" : "",
			restoredFrom: null,
			warnings:
				n % 7 === 0
					? [
							{ kind: "phone-overflow" as const, message: "The page is 120 px too wide on a phone." },
							{ kind: "small-text" as const, message: "Some text is smaller than 12 px." },
						]
					: [],
			createdAt: latestAt - i * 7 * HOUR,
			viewUrl: viewUrlOf(title, n),
		};
	});
}

export function makeComments(latest: number, at: number): CommentInfo[] {
	const base = {
		parentId: null,
		quote: "",
		author: "You",
		fromAgent: false,
		resolvedAt: null,
		resolvedBy: "",
		resolvedVersion: null,
	};
	return [
		{
			...base,
			id: "cm1",
			version: latest,
			quote: "Flights are the largest cost by a wide margin",
			body: "Is this with bags or without? Show both.",
			createdAt: at + 2 * MIN,
		},
		{
			...base,
			id: "cm2",
			parentId: "cm1",
			version: latest,
			body: "Without. I can add a second row with one checked bag each.",
			author: "Claude Code",
			fromAgent: true,
			createdAt: at + 4 * MIN,
		},
		{ ...base, id: "cm3", version: latest - 2, body: "Use Canadian dollars everywhere.", createdAt: at - 9 * HOUR },
		{
			...base,
			id: "cm4",
			version: latest - 3,
			quote: "Total",
			body: "The total does not match the rows.",
			createdAt: at - 30 * HOUR,
			resolvedAt: at - 20 * HOUR,
			resolvedBy: "Codex",
			resolvedVersion: latest - 2,
		},
		{
			...base,
			id: "cm5",
			version: 1,
			body: "Drop the hero image.",
			createdAt: at - 60 * HOUR,
			resolvedAt: at - 58 * HOUR,
			resolvedBy: "You",
		},
	];
}

function paragraphs(title: string, n: number): { head: string; body: string }[] {
	const parts = [
		{
			head: "The short answer",
			body: `Set aside $${(3200 + n * 110).toLocaleString("en-US")} for this. ${n > 3 ? "That includes one checked bag each." : "Bags are extra."}`,
		},
		{
			head: "Where the money goes",
			body: "Flights are the largest cost by a wide margin. Everything else is small enough to decide later.",
		},
		...Array.from({ length: 9 }, (_, i) => ({
			head: `Detail ${i + 1}`,
			body: `This part explains choice ${i + 1}. It stays the same between versions, so a comparison can fold it away.`,
		})),
	];
	if (n > 4)
		parts.splice(2, 0, {
			head: "What changed",
			body: "Added after the comment about bags. Prices were checked again.",
		});
	return [{ head: title, body: `Version ${n} of this page.` }, ...parts];
}

export const markdownOf = (title: string, n: number) =>
	paragraphs(title, n)
		.map((p, i) => `${i ? "##" : "#"} ${p.head}\n\n${p.body}\n`)
		.join("\n");

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const urls = new Map<string, string>();

/** A small page with its own copy of the bridge, because the real one is served by the Worker. */
export function viewUrlOf(title: string, n: number): string {
	const key = `${title}:${n}`;
	let url = urls.get(key);
	if (url) return url;
	const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{font:17px/1.6 system-ui;max-width:680px;margin:0 auto;padding:32px 20px 120px;background:hsl(${n * 47} 40% 96%)}</style>
${paragraphs(title, n)
	.map((p, i) => `<h${i ? 2 : 1}>${esc(p.head)}</h${i ? 2 : 1}><p>${esc(p.body)}</p>`)
	.join("")}
<button onclick="tell({folio:'copy',text:'Reply from version ${n}'})">Copy reply</button>
<button onclick="tell({folio:'answers',pending:true})">Pick</button>
<button onclick="tell({folio:'answers',pending:false})">Clear</button>
<script>
const tell=(m)=>parent.postMessage(m,"*");
addEventListener("message",(e)=>{if(e.data&&e.data.folio==="restore-scroll")scrollTo(0,e.data.y)});
addEventListener("scroll",()=>tell({folio:"scroll",y:scrollY}));
document.addEventListener("selectionchange",()=>tell({folio:"selection",text:String(getSelection())}));
tell({folio:"ready"});
</script>`;
	url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
	urls.set(key, url);
	return url;
}
