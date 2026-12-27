import { useSyncExternalStore } from "react";

export interface Toast {
	id: number;
	text: string;
	action?: { label: string; run: () => void };
}

let current: Toast | null = null;
let openDialogs = 0;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const changed = () => {
	for (const fn of listeners) fn();
};
const subscribe = (fn: () => void) => {
	listeners.add(fn);
	return () => listeners.delete(fn);
};

export function toast(text: string, action?: Toast["action"]) {
	clearTimeout(timer);
	current = { id: ++seq, text, action };
	timer = setTimeout(dismissToast, action ? 10_000 : 4000);
	changed();
}

export function dismissToast() {
	clearTimeout(timer);
	current = null;
	changed();
}

/** Keeps a toast up while someone is reading or reaching for it. */
export function holdToast(hold: boolean) {
	clearTimeout(timer);
	if (!hold && current) timer = setTimeout(dismissToast, 4000);
}

/** A modal dialog makes the rest of the page inert, so toasts move into it while it is open. */
export function dialogOpened(): () => void {
	openDialogs++;
	changed();
	return () => {
		openDialogs--;
		changed();
	};
}

export const useToast = () => useSyncExternalStore(subscribe, () => current);
export const useDialogCount = () => useSyncExternalStore(subscribe, () => openDialogs);
