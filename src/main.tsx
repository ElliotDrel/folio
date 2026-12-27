import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles.css";

// After a deploy, an open tab can ask for a file that no longer exists. Load the new app once.
window.addEventListener("vite:preloadError", (e) => {
	const last = Number(sessionStorage.getItem("folio:reloaded") ?? 0);
	if (Date.now() - last < 30_000) return;
	sessionStorage.setItem("folio:reloaded", String(Date.now()));
	e.preventDefault();
	location.reload();
});

if (import.meta.env.DEV) {
	const wanted = new URLSearchParams(location.search).get("mock");
	if (wanted !== null) sessionStorage.setItem("folio:mock", wanted || "on");
	const mock = sessionStorage.getItem("folio:mock");
	if (mock && mock !== "off") (await import("./dev/mock.ts")).installMock(mock);
}

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
