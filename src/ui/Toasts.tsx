import { dismissToast, holdToast, useDialogCount, useToast } from "../lib/toast.ts";

export function Toasts({ inDialog = false }: { inDialog?: boolean }) {
	const t = useToast();
	const dialogs = useDialogCount();
	const mine = inDialog ? dialogs > 0 : dialogs === 0;
	return (
		<div
			role="status"
			className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[max(16px,env(safe-area-inset-bottom))]"
		>
			{mine && t && (
				// biome-ignore lint/a11y/noStaticElementInteractions: hovering only keeps the message up for longer.
				<div
					key={t.id}
					className="pointer-events-auto flex min-h-[44px] max-w-[480px] items-center bg-text-primary pl-4 text-body-sm text-bg"
					onPointerEnter={() => holdToast(true)}
					onPointerLeave={() => holdToast(false)}
					onFocus={() => holdToast(true)}
					onBlur={() => holdToast(false)}
				>
					<span className="py-2.5 pr-4 [overflow-wrap:anywhere]">{t.text}</span>
					{t.action && (
						<button
							type="button"
							className="tap-target flex-none border-l border-bg/20 px-4 font-semibold hover:bg-bg/10 focus-visible:outline-bg focus-visible:-outline-offset-4"
							onClick={() => {
								dismissToast();
								t.action?.run();
							}}
						>
							{t.action.label}
						</button>
					)}
				</div>
			)}
		</div>
	);
}
