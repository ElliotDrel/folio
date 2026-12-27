import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

// PORT lets several checkouts run at once.
const port = process.env.PORT ?? "5173";

export default defineConfig(({ mode }) => {
	const production = mode === "production";
	return {
		worker: {
			name: "folio",
			compatibilityDate: "2026-12-01",
			// global_fetch_strictly_public: required for safe client metadata (CIMD) lookups.
			compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
			entrypoint,
			// The second host only serves sandboxed page files. worker/index.ts keeps them apart.
			domains: ["folio.elliotdrel.com", "folio-content.elliotdrel.com"],
			workersDev: false,
			assets: {
				htmlHandling: "none",
				notFoundHandling: "none",
				// The Worker sees every request except hashed build files and the page bridge.
				// Vite serves its own files in development.
				runWorkerFirst: [
					"/*",
					"!/assets/*",
					"!/_folio/*",
					...(production ? [] : ["!/@*", "!/src/*", "!/node_modules/*", "!/shared/*"]),
				],
			},
			// Workers Logs would record share and view tokens in full request URLs.
			observability: { enabled: false },
			triggers: [triggers.scheduled({ schedule: "17 * * * *" })],
			env: {
				DB: bindings.d1({ name: "folio", id: "fff735f5-a6f1-46d4-af74-05d370d606ed" }),
				FILES: bindings.r2({ name: "folio-files" }),
				OAUTH_KV: bindings.kv(),
				ASSETS: bindings.assets(),
				BROWSER: bindings.browser(),
				LIVE: bindings.durableObject({ worker: "folio", exportName: "LiveRoom" }),
				PUBLIC_URL: bindings.text(production ? "https://folio.elliotdrel.com" : `http://localhost:${port}`),
				CONTENT_URL: bindings.text(
					production ? "https://folio-content.elliotdrel.com" : `http://content.localhost:${port}`,
				),
				// Opens the first session and recovers access when every passkey is lost.
				SETUP_TOKEN: bindings.secret(),
			},
			exports: { LiveRoom: exports.durableObject({ storage: "sqlite" }) },
		},
	};
});
