import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
	// `npx vite --mode mock` runs only the interface, for use with ?mock (see src/dev/mock.ts).
	plugins: [react(), tailwindcss(), mode === "mock" ? null : cloudflare()],
	server: { port: Number(process.env.PORT ?? 5173), strictPort: true, allowedHosts: [".localhost"] },
}));
