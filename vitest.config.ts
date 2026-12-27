import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [
		cloudflareTest(async () => ({
			config: true,
			miniflare: {
				// Tests must not start a real browser. Checks give up quietly without one.
				serviceBindings: { BROWSER: () => new Response(null, { status: 503 }) },
				bindings: {
					TEST_MIGRATIONS: await readD1Migrations("./migrations"),
					SETUP_TOKEN: "test-setup-token-0123456789",
				},
			},
		})),
	],
	test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/setup.ts"] },
});
