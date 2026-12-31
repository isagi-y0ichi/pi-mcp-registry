// A session's servers, put together from the things that reach it and this Pi's file. Pure.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { McpServerId } from "@earendil-works/pi-roam/v1/mcp";
import type { ServerRow } from "./contract.ts";

/** One server as this session sees it. */
export type HereRow = {
	readonly name: string;
	/** Its entry in an mcp.json, for an owner. */
	readonly entry: ServerRow | undefined;
	/** The server from above (Pi's, a project's), and whether it is hidden here. */
	readonly above: { readonly thing: McpServerId; readonly hidden: boolean } | undefined;
	/** The session's own server. */
	readonly own: McpServerId | undefined;
};

type ThingRow = {
	readonly name: string;
	readonly thing: string;
	readonly from: WorkspaceId | null;
	readonly hidden: boolean;
};

/** The session's servers by name: what reaches it, what it has of its own, and the files' entries. */
export function hereRows(things: readonly ThingRow[], entries: readonly ServerRow[]): HereRow[] {
	const rows = new Map<string, HereRow>();
	const at = (name: string) => rows.get(name) ?? { name, entry: undefined, above: undefined, own: undefined };
	for (const row of things) {
		const thing = row.thing as unknown as McpServerId;
		rows.set(
			row.name,
			row.from === null
				? { ...at(row.name), own: thing }
				: { ...at(row.name), above: { thing, hidden: row.hidden } },
		);
	}
	for (const entry of entries) rows.set(entry.name, { ...at(entry.name), entry });
	return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}
