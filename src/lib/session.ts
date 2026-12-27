import { createContext, use, useEffect } from "react";
import type { Me } from "../../shared/types.ts";

export const SessionContext = createContext<{ me: Me; setMe: (me: Me) => void } | null>(null);

export function useSession() {
	const s = use(SessionContext);
	if (!s) throw new Error("useSession outside the app");
	return s;
}

export function useTitle(title: string) {
	useEffect(() => {
		document.title = title === "Folio" ? title : `${title} | Folio`;
	}, [title]);
}
