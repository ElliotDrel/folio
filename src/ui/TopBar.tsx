import type { ReactNode } from "react";
import { Link } from "react-router";

export function TopBar({ children }: { children?: ReactNode }) {
	return (
		<header className="gutter mx-auto flex h-16 max-w-[1248px] items-center justify-between">
			<Link to="/" className="tap-target font-display text-lg font-bold tracking-tight">
				Folio
			</Link>
			{children}
		</header>
	);
}
