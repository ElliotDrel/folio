import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { mockPages } from "./src/dev/pages.ts";

export default defineConfig(({ mode }) => ({
	// `npx vite --mode mock` runs only the interface, for use with ?mock (see src/dev/mock.ts).
	// Fast refresh needs an inline script, which Folio's security policy blocks, so only the mock has it.
	plugins: [mode === "mock" ? [react(), mockPages()] : cloudflare(), tailwindcss()],
	oxc: { jsx: { runtime: "automatic" } },
	server: { port: Number(process.env.PORT ?? 5173), strictPort: true, allowedHosts: [".localhost"] },
}));
