import { useEffect } from "react";
import { Navigate } from "react-router";

/** Goes where the visitor was headed. Raw files and consent need the server's exact address, so they load in full. */
export function Next({ to }: { to: string }) {
	const full = /^\/(authorize$|authorize\?)|^\/[^?]*\/(raw|md)$/.test(to);
	useEffect(() => {
		if (full) location.replace(to);
	}, [full, to]);
	return full ? null : <Navigate replace to={to} />;
}
