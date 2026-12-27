import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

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
				runWorkerFirst: ["/*", "!/assets/*", "!/_folio/*"],
			},
			// Workers Logs would record share and view tokens in full request URLs.
			observability: { enabled: false },
			triggers: [triggers.scheduled({ schedule: "17 * * * *" })],
			env: {
				DB: bindings.d1({ name: "folio" }),
				FILES: bindings.r2({ name: "folio-files" }),
				OAUTH_KV: bindings.kv(),
				ASSETS: bindings.assets(),
				BROWSER: bindings.browser(),
				LIVE: bindings.durableObject({ worker: "folio", exportName: "LiveRoom" }),
				PUBLIC_URL: bindings.text(production ? "https://folio.elliotdrel.com" : "http://localhost:5173"),
				CONTENT_URL: bindings.text(
					production ? "https://folio-content.elliotdrel.com" : "http://content.localhost:5173",
				),
				// Opens the first session and recovers access when every passkey is lost.
				SETUP_TOKEN: bindings.secret(),
			},
			exports: { LiveRoom: exports.durableObject({ storage: "sqlite" }) },
		},
	};
});
