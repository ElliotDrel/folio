import { toast } from "./toast.ts";

async function write(text: string | Promise<string>): Promise<void> {
	if (typeof text === "string") return navigator.clipboard.writeText(text);
	// Safari only allows a copy that starts inside the tap, so hand it the promise.
	if (typeof ClipboardItem !== "undefined") {
		const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
		return navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
	}
	return navigator.clipboard.writeText(await text);
}

/** Copies and says so. If the browser refuses, offers a button, because a fresh tap is allowed to copy. */
export async function copyText(text: string | Promise<string>, done = "Copied"): Promise<boolean> {
	try {
		await write(text);
		toast(done);
		return true;
	} catch {
		// A failed fetch rejects here, and the caller explains it.
		const value = await text;
		toast("Your browser held back the copy.", { label: "Copy", run: () => void retry(value, done) });
		return false;
	}
}

async function retry(value: string, done: string) {
	try {
		await navigator.clipboard.writeText(value);
		toast(done);
	} catch {
		toast("Copying is blocked in this browser. Check its clipboard permission for Folio.");
	}
}

/**
 * A page asked to copy. The page also tries on its own and shows the text if that fails, so stay
 * quiet when this browser refuses here.
 */
export async function copyForPage(text: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast("Copied");
	} catch {
		// The page tells the reader.
	}
}
