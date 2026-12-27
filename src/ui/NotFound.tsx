import { Link } from "react-router";
import { useTitle } from "../lib/session.ts";

export function NotFound({ children }: { children?: string }) {
	useTitle("Not found");
	return (
		<main className="gutter mx-auto max-w-[1200px] py-16">
			<h1 className="text-heading-1">Nothing here</h1>
			<p className="mt-3 max-w-[50ch] text-body text-text-secondary">
				{children ?? "This address does not match a page. Check the link, or find the page from the list."}
			</p>
			<Link to="/" className="btn mt-6">
				All pages
			</Link>
		</main>
	);
}
