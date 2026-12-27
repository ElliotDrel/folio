import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";

it("answers and has the schema", async () => {
	const res = await exports.default.fetch("http://localhost:5173/api/me");
	expect(res.status).toBe(200);
	const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM page_search").first<{ n: number }>();
	expect(row?.n).toBe(0);
});
