import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router";
import type { Me } from "../shared/types.ts";
import { api, setSignedOutHandler } from "./lib/api.ts";
import { startLive, stopLive } from "./lib/live.ts";
import { SessionContext, useSession } from "./lib/session.ts";
import { Failed, OfflineNotice } from "./ui/bits.tsx";
import { NotFound } from "./ui/NotFound.tsx";
import { Toasts } from "./ui/Toasts.tsx";

const Login = lazy(() => import("./screens/Login.tsx"));
const Setup = lazy(() => import("./screens/Setup.tsx"));
const Consent = lazy(() => import("./screens/Consent.tsx"));
const Dashboard = lazy(() => import("./screens/Dashboard.tsx"));
const Settings = lazy(() => import("./screens/Settings.tsx"));
const Viewer = lazy(() => import("./screens/Viewer.tsx"));
const Compare = lazy(() => import("./screens/Compare.tsx"));

export function App() {
	const [me, setMe] = useState<Me | null>(null);
	const [error, setError] = useState<unknown>(null);

	const load = useCallback(() => {
		setError(null);
		api.me().then(setMe, setError);
	}, []);
	useEffect(load, [load]);
	useEffect(() => setSignedOutHandler(() => setMe((m) => m && { ...m, signedIn: false })), []);

	if (error)
		return (
			<main className="gutter py-6">
				<Failed error={error} onRetry={load} />
			</main>
		);
	if (!me) return null;

	return (
		<SessionContext value={{ me, setMe }}>
			<BrowserRouter>
				<Boundary>
					<Suspense fallback={null}>
						<Routes>
							<Route path="/login" element={<Login />} />
							<Route path="/setup" element={<Setup />} />
							<Route element={<SignedIn />}>
								<Route path="/" element={<Dashboard />} />
								<Route path="/settings" element={<Settings />} />
								<Route path="/authorize" element={<Consent />} />
								<Route path="/:id/compare" element={<PageRoute screen={Compare} />} />
								<Route path="/:id/:version?" element={<PageRoute screen={Viewer} />} />
							</Route>
							<Route path="*" element={<NotFound />} />
						</Routes>
					</Suspense>
				</Boundary>
			</BrowserRouter>
			<Toasts />
		</SessionContext>
	);
}

function SignedIn() {
	const { me } = useSession();
	const { pathname, search, hash } = useLocation();
	const postponed = sessionStorage.getItem("folio:passkey-later") === "1";

	useEffect(() => {
		if (!me.signedIn) return;
		startLive();
		return stopLive;
	}, [me.signedIn]);

	const next = `next=${encodeURIComponent(pathname + search + hash)}`;
	if (me.needsSetup && !(me.signedIn && postponed)) return <Navigate replace to={`/setup?${next}`} />;
	if (!me.signedIn) return <Navigate replace to={`/login?${next}`} />;
	return (
		<>
			<OfflineNotice />
			<Outlet />
		</>
	);
}

/** Each page gets a fresh screen, so nothing leaks from one page to the next. */
function PageRoute({ screen: Screen }: { screen: React.ComponentType<{ id: string; version: number | null }> }) {
	const { id = "", version } = useParams();
	const n = version === undefined ? null : Number(/^v([1-9]\d{0,8})$/.exec(version)?.[1]);
	if (!/^[a-z0-9]{10}$/i.test(id) || Number.isNaN(n)) return <NotFound />;
	return <Screen key={id} id={id} version={n} />;
}

class Boundary extends Component<{ children: ReactNode }, { error: unknown }> {
	state = { error: null as unknown };
	static getDerivedStateFromError(error: unknown) {
		return { error };
	}
	render() {
		if (!this.state.error) return this.props.children;
		return (
			<main className="gutter py-12">
				<h1 className="text-heading-1">This screen stopped working</h1>
				<p className="mt-3 text-body text-text-secondary">Reload to start it again. Unsent comments are saved.</p>
				<button type="button" className="btn btn-primary mt-6" onClick={() => location.reload()}>
					Reload
				</button>
			</main>
		);
	}
}
