import { useEffect } from "react";
import { Navigate } from "react-router";
import { fullLoad } from "../lib/format.ts";

/** Goes where the visitor was headed. `to` comes from safeNext. */
export function Next({ to }: { to: string }) {
	const full = fullLoad(to, location.origin);
	useEffect(() => {
		if (full) location.replace(full);
	}, [full]);
	return full ? null : <Navigate replace to={to} />;
}
