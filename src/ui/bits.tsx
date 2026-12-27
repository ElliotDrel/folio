import { type ReactNode, useId, useSyncExternalStore } from "react";
import { messageOf } from "../lib/api.ts";
import { copyText } from "../lib/clipboard.ts";
import { ago, dateTime } from "../lib/format.ts";

export function Loading({ label = "Loading" }: { label?: string }) {
	return (
		<p role="status" className="py-12 text-body-sm text-text-secondary">
			{label}
		</p>
	);
}

export function Failed({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
	return (
		<div role="alert" className="max-w-[60ch] py-6">
			<p className="text-body">{messageOf(error)}</p>
			{onRetry && (
				<button type="button" className="btn mt-4" onClick={onRetry}>
					Try again
				</button>
			)}
		</div>
	);
}

export function FieldError({ children }: { children: ReactNode }) {
	return (
		<p role="alert" className="text-body-sm text-accent-hover">
			{children}
		</p>
	);
}

/** A label, an optional explanation and a switch, all of it tappable. */
export function SwitchRow({
	label,
	hint,
	checked,
	disabled,
	onChange,
}: {
	label: string;
	hint?: ReactNode;
	checked: boolean;
	disabled?: boolean;
	onChange: (on: boolean) => void;
}) {
	const id = useId();
	return (
		<div className="flex min-h-[44px] items-center justify-between gap-4 py-1">
			<label htmlFor={id} className="flex-1 cursor-pointer py-1.5">
				<span className="block text-body-sm font-medium">{label}</span>
				{hint && (
					<span id={`${id}-hint`} className="block text-body-sm text-text-secondary">
						{hint}
					</span>
				)}
			</label>
			<input
				id={id}
				type="checkbox"
				role="switch"
				aria-checked={checked}
				className="switch"
				aria-describedby={hint ? `${id}-hint` : undefined}
				checked={checked}
				disabled={disabled}
				onChange={(e) => onChange(e.target.checked)}
			/>
		</div>
	);
}

export function CopyField({ value, label }: { value: string; label: string }) {
	return (
		<div className="flex border border-control">
			<code className="min-w-0 flex-1 self-center px-3 py-2 font-mono text-[0.8125rem] leading-snug [overflow-wrap:anywhere]">
				{value}
			</code>
			<button
				type="button"
				className="tap-target flex-none bg-text-primary px-4 text-body-sm font-medium text-bg hover:bg-accent"
				aria-label={`Copy ${label}`}
				onClick={() => void copyText(value)}
			>
				Copy
			</button>
		</div>
	);
}

export function Ago({ at, className }: { at: number; className?: string }) {
	return (
		<time dateTime={new Date(at).toISOString()} title={dateTime(at)} className={className}>
			{ago(at)}
		</time>
	);
}

export function useOnline() {
	return useSyncExternalStore(
		(fn) => {
			window.addEventListener("online", fn);
			window.addEventListener("offline", fn);
			return () => {
				window.removeEventListener("online", fn);
				window.removeEventListener("offline", fn);
			};
		},
		() => navigator.onLine,
	);
}

export function OfflineNotice() {
	const online = useOnline();
	return (
		<div role="status">
			{!online && (
				<p className="gutter bg-text-primary py-2 text-body-sm text-bg">
					You are offline. Folio will catch up when you are back.
				</p>
			)}
		</div>
	);
}
