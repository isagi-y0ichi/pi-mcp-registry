// How a server stands for a session, as a dot and a word: Pi's own connection to it, from its MCP server thing.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type McpServerId, McpServerKind, type McpTool } from "@earendil-works/pi-roam/v1/mcp";
import { useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import styles from "./registry.module.css";

const READ = ["status", "tools", "alias"] as const;

export type Tone = "off" | "wait" | "good" | "warn" | "bad";
export type Live = {
	readonly tone: Tone;
	readonly text: string;
	readonly tools: readonly McpTool[];
	readonly alias: string;
};

const NO_TOOLS: readonly McpTool[] = [];

/** Server `thing` as seen from `workspace`; `undefined` while there is none (it is off) or it can't be read. */
export function useLive(workspace: WorkspaceId, thing: McpServerId | undefined): Live | undefined {
	const { t } = useMessages(messages);
	const hold = useThing(McpServerKind, workspace, thing, READ);
	if (thing === undefined || hold.kind === "unavailable" || hold.kind === "failed") return undefined;
	if (hold.kind === "loading") return { tone: "wait", text: t("connecting"), tools: NO_TOOLS, alias: "" };
	const { status, tools, alias } = hold.held.data;
	switch (status.kind) {
		case "connected":
			return { tone: "good", text: t("running"), tools, alias };
		case "connecting":
			return { tone: "wait", text: t("connecting"), tools, alias };
		case "signIn":
			return { tone: "warn", text: t("signIn"), tools, alias };
		case "failed":
			return { tone: "bad", text: t("failing"), tools, alias };
	}
}

export function Status({ tone, text }: { readonly tone: Tone; readonly text: string }) {
	return (
		<span className={styles.status} data-mcp-tone={tone}>
			<span aria-hidden="true" className={styles.dot} data-tone={tone} />
			{text}
		</span>
	);
}

export function LiveStatus({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: McpServerId }) {
	const live = useLive(workspace, thing);
	return live === undefined ? null : <Status text={live.text} tone={live.tone} />;
}
