// One server: how it stands in this session, its configuration, the calls made to it and its tools.
import { Button, ButtonLink, Notice } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, ErrorLine, useHeld, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CallList } from "./call-list.tsx";
import { type CallLine, McpCalls } from "./calls-contract.ts";
import { partOf } from "./config.ts";
import { ConfigTab } from "./config-tab.tsx";
import type { Listing } from "./contract.ts";
import type { HereRow } from "./here-rows.ts";
import { messages } from "./messages.ts";
import styles from "./registry.module.css";
import { type Registry, SwitchControl, useSessionSwitch } from "./session-switch.tsx";
import { Status, useLive } from "./status.tsx";
import { ToolList } from "./tool-list.tsx";

const CALLS = ["calls"] as const;
const NO_CALLS: readonly CallLine[] = [];

export function ServerPage({
	name,
	row,
	workspace,
	registry,
	paths,
	onOpen,
}: {
	readonly name: string;
	readonly row: HereRow | undefined;
	readonly workspace: WorkspaceId;
	readonly registry: Registry | undefined;
	readonly paths: Listing["files"];
	readonly onOpen: (server: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<article className={styles.page} data-mcp-page={name}>
			<Button
				className={styles.back}
				data-mcp-back=""
				density="compact"
				hierarchy="tertiary"
				iconStart={<ArrowBackIcon />}
				onClick={() => onOpen(undefined)}
			>
				{t("back")}
			</Button>
			{row === undefined ? (
				<p className={styles.muted}>{t("goneEntry", name)}</p>
			) : (
				<Shown onOpen={onOpen} paths={paths} registry={registry} row={row} workspace={workspace} />
			)}
		</article>
	);
}

function Shown({
	row,
	workspace,
	registry,
	paths,
	onOpen,
}: {
	readonly row: HereRow;
	readonly paths: Listing["files"];
	readonly workspace: WorkspaceId;
	readonly registry: Registry | undefined;
	readonly onOpen: (server: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const control = useSessionSwitch(row, workspace, registry);
	const thing = control.on ? (row.own ?? row.above?.thing) : undefined;
	const live = useLive(workspace, thing);
	const server = partOf(live === undefined || live.alias === "" ? row.name : live.alias);
	const held = useHeld(McpCalls, registry === undefined ? undefined : { server }, CALLS);
	const calls = held.kind === "ready" ? held.held.data.calls : NO_CALLS;
	const { entry } = row;
	const perSession = entry?.scope === "session" && thing === undefined;
	return (
		<>
			<header className={styles.pageHead}>
				<h2>{row.name}</h2>
				{/* On or off is the switch's to say: beside it, only what it can't. */}
				<div className={styles.pageState}>
					{live !== undefined ? (
						<Status text={live.text} tone={live.tone} />
					) : perSession ? (
						<span>{t(entry.enabled ? "on" : "off")}</span>
					) : null}
					{perSession ? null : <SwitchControl control={control} name={row.name} />}
				</div>
			</header>
			<ErrorLine text={control.action.error} />
			{entry === undefined || entry.issue === "" ? null : (
				<Notice.Root live={false} semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t(`issue_${entry.issue}`)}</Notice.Title>
				</Notice.Root>
			)}
			{live?.tone === "warn" && thing !== undefined ? (
				<ButtonLink
					className={styles.back}
					hierarchy="primary"
					href={links.href({ kind: "thing", workspace, thing }, { kind: "settings" })}
				>
					{t("signInAct")}
				</ButtonLink>
			) : null}
			<ConfigTab onOpen={onOpen} paths={paths} registry={registry} row={row} thing={thing} workspace={workspace} />
			{held.kind === "failed" ? <ErrorLine text={held.error} /> : null}
			{/* Together, once the calls are known: the tools never show first and then move down. */}
			{registry !== undefined && held.kind === "loading" ? null : (
				<>
					{held.kind === "ready" && calls.length > 0 ? <CallList calls={calls} of={held.held.plain} /> : null}
					{live === undefined || thing === undefined || live.tools.length === 0 ? null : (
						<ToolList calls={calls} of={{ workspace, thing, registry }} tools={live.tools} />
					)}
				</>
			)}
		</>
	);
}
