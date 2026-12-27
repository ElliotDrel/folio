import type { ReactNode } from "react";
import { CopyField } from "./bits.tsx";
import { Icon } from "./icons.tsx";

export const mcpUrl = () => `${location.origin}/mcp`;

export function ConnectSteps() {
	const url = mcpUrl();
	return (
		<div>
			<CopyField value={url} label="MCP address" />
			<div className="mt-6 divide-y divide-border border-y border-border">
				<Client name="Claude Code">
					<p>Run these in a terminal. The second one opens Folio in your browser to approve it.</p>
					<CopyField
						value={`claude mcp add --transport http --scope user folio ${url}`}
						label="first Claude Code command"
					/>
					<CopyField value="claude mcp login folio" label="second Claude Code command" />
				</Client>
				<Client name="Codex">
					<p>Run these in a terminal. The second one opens Folio in your browser to approve it.</p>
					<CopyField value={`codex mcp add folio --url ${url}`} label="first Codex command" />
					<CopyField value="codex mcp login folio" label="second Codex command" />
				</Client>
				<Client name="claude.ai">
					<ol className="list-decimal space-y-2 pl-5">
						<li>
							Open{" "}
							<a
								className="underline underline-offset-4"
								href="https://claude.ai/customize/connectors"
								target="_blank"
								rel="noreferrer"
							>
								Connectors
							</a>
							, select Add, then Add custom connector.
						</li>
						<li>Paste the MCP address, then approve it when Folio opens.</li>
						<li>
							In Settings, under Capabilities, turn on internet use while making files and add{" "}
							<strong className="font-semibold">{location.host}</strong> to the allowed websites. Claude needs this to
							send its files.
						</li>
					</ol>
				</Client>
				<Client name="ChatGPT">
					<ol className="list-decimal space-y-2 pl-5">
						<li>On the ChatGPT website, open Plugins, select the plus button, then Add custom MCP server.</li>
						<li>Paste the MCP address, choose OAuth, and approve it when Folio opens.</li>
					</ol>
					<p>Some ChatGPT plans can only read from a custom server, or cannot add one.</p>
				</Client>
			</div>
		</div>
	);
}

function Client({ name, children }: { name: string; children: ReactNode }) {
	return (
		<details name="connect-client" className="group">
			<summary className="flex min-h-[52px] items-center justify-between text-body font-medium">
				{name}
				<span className="text-text-secondary transition-transform group-open:rotate-180">
					<Icon name="down" />
				</span>
			</summary>
			<div className="space-y-3 pb-6 text-body-sm text-text-secondary">{children}</div>
		</details>
	);
}
