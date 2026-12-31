// A server's switch in a session, over its default. Off hides the server from above at the session (Disable here), or
// takes away the session's own; on, for one off by default, makes the session a server of its own. Every write is the
// person's own, on the session.
import { Switch } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { mayMake } from "@earendil-works/pi-roam/v1";
import { McpServerKind, type McpTransportInput } from "@earendil-works/pi-roam/v1/mcp";
import type { PlainAccess } from "@earendil-works/pi-roam/v1/web";
import {
	type Action,
	type Owned,
	useAction,
	useMakeIn,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { McpRegistry } from "./contract.ts";
import type { HereRow } from "./here-rows.ts";
import { messages } from "./messages.ts";

export type Registry = PlainAccess<typeof McpRegistry>;
const MAKES = ["makes"] as const;

export type SessionSwitch = {
	readonly on: boolean;
	/** Turns it over; `undefined`: this person can't here. */
	readonly flip: (() => void) | undefined;
	readonly action: Action;
};

export const isOn = (row: HereRow): boolean => row.own !== undefined || (row.above !== undefined && !row.above.hidden);

export function useSessionSwitch(row: HereRow, workspace: WorkspaceId, registry: Registry | undefined): SessionSwitch {
	const makeIn = useMakeIn();
	const place = useWorkspace(workspace, MAKES);
	const held = place.kind === "ready" ? place.held : undefined;
	const action = useAction(held as Owned | undefined);
	const { above, own, entry } = row;
	const on = isOn(row);
	const { hide, move } = held?.can ?? {};
	const makes = held !== undefined && mayMake(held.data.makes, McpServerKind);
	const flip =
		on && own !== undefined
			? // The session's own goes only while the file still has it to bring back.
				entry !== undefined && move !== undefined
				? () => action.run((ctx) => move.removeThing({ thing: own }, ctx))
				: undefined
			: above !== undefined
				? hide !== undefined
					? () => action.run((ctx) => hide.hideThing({ thing: above.thing, shown: !on }, ctx))
					: undefined
				: entry?.scope === "shared" && entry.issue === "" && registry !== undefined && makes
					? () =>
							action.run(async (ctx) => {
								const written = await registry.reveal({ scope: "shared", name: row.name }, ctx);
								await makeIn(
									workspace,
									McpServerKind,
									{ name: row.name, input: { transport: transportOf(written) } },
									ctx,
								);
							})
					: undefined;
	return { on, flip: flip === undefined ? undefined : () => void flip(), action };
}

/** An entry, as written, as a server is made with it (Pi's file holds no more than this: `issueOf`). */
function transportOf(json: string): McpTransportInput {
	const written = JSON.parse(json) as {
		readonly url?: string;
		readonly command?: string;
		readonly args?: readonly string[];
		readonly cwd?: string;
	};
	if (written.url !== undefined) return { kind: "http", url: written.url };
	return {
		kind: "stdio",
		command: written.command ?? "",
		args: [...(written.args ?? [])],
		...(written.cwd === undefined ? {} : { folder: written.cwd }),
	};
}

export function SwitchControl({ name, control }: { readonly name: string; readonly control: SessionSwitch }) {
	const { t } = useMessages(messages);
	return (
		<Switch.Root
			aria-label={t("sessionLabel", name)}
			checked={control.on}
			disabled={control.flip === undefined || control.action.pending}
			onCheckedChange={() => control.flip?.()}
		>
			<Switch.Thumb />
		</Switch.Root>
	);
}
