// The MCP pane of a session: its servers in one list with their switches, and a server's own page from it.
import { Search } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import {
	AddIcon,
	ErrorLine,
	NotAvailable,
	SheetFrame,
	useHeld,
	useManagedThings,
	useMessages,
	useSheet,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useState } from "react";
import { AddForm } from "./add-form.tsx";
import { type Listing, McpRegistry, type ServerRow } from "./contract.ts";
import { type HereRow, hereRows } from "./here-rows.ts";
import { messages } from "./messages.ts";
import styles from "./registry.module.css";
import type { Spot } from "./route.ts";
import { ServerPage } from "./server-page.tsx";
import { isOn, type Registry, SwitchControl, useSessionSwitch } from "./session-switch.tsx";
import { LiveStatus } from "./status.tsx";

const LISTING = ["listing"] as const;
type Props = SidePartProps<Spot>;

export function Pane({ session, route }: Props) {
	const { t } = useMessages(messages);
	const hold = useHeld(McpRegistry, {}, LISTING);
	const owner = hold.kind === "ready" ? hold.held : undefined;
	return (
		<div className={styles.pane} data-mcp-pane="">
			{hold.kind === "loading" ? (
				<p className={styles.muted}>{t("loading")}</p>
			) : (
				<Servers
					listing={owner?.data.listing}
					onOpen={(server) => route.go(server === undefined ? {} : { server })}
					open={route.value.server}
					registry={owner?.plain}
					workspace={session as unknown as WorkspaceId}
				/>
			)}
		</div>
	);
}

/** Whether every word of `query` is somewhere in a server's name, command, address or description. */
function matches(row: HereRow, query: string): boolean {
	const entry = row.entry;
	const more = entry === undefined ? [] : [entry.command, ...entry.args, entry.url, entry.note];
	const hay = [row.name, ...more].join(" ").toLowerCase();
	return query
		.toLowerCase()
		.split(/\s+/)
		.every((word) => hay.includes(word));
}

/** An entry in one line: its command, or its address without the scheme. */
const summaryOf = (row: ServerRow): string =>
	row.kind === "address"
		? row.url.replace(/^https?:\/\//, "")
		: [row.command.split(/[\\/]/).at(-1) ?? "", ...row.args].join(" ");

function Servers({
	workspace,
	listing,
	registry,
	open,
	onOpen,
}: {
	readonly workspace: WorkspaceId;
	/** The files' servers and the registry, for an owner. */
	readonly listing: Listing | undefined;
	readonly registry: Registry | undefined;
	readonly open: string | undefined;
	readonly onOpen: (server: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const things = useManagedThings(workspace, { kind: McpServerKind });
	const sheet = useSheet();
	const [query, setQuery] = useState("");
	const rows = useMemo(
		() => (things.kind === "ready" ? hereRows(things.rows, listing?.servers ?? []) : undefined),
		[things, listing],
	);
	if (things.kind === "unavailable") return <NotAvailable />;
	if (things.kind === "failed") return <ErrorLine text={things.error} />;
	if (rows === undefined) return <p className={styles.muted}>{t("loading")}</p>;
	if (open !== undefined) {
		const row = rows.find((one) => one.name === open);
		return (
			<ServerPage
				key={open}
				name={open}
				onOpen={onOpen}
				paths={listing?.files ?? []}
				registry={registry}
				row={row}
				workspace={workspace}
			/>
		);
	}
	const shown = rows.filter((row) => matches(row, query.trim()));
	return (
		<>
			<div className={styles.bar}>
				<Search
					aria-label={t("filter")}
					data-mcp-search=""
					onValueChange={setQuery}
					placeholder={t("filter")}
					value={query}
				/>
				{registry === undefined ? null : (
					<button
						aria-label={t("add")}
						className={styles.add}
						data-mcp-add=""
						onClick={() => sheet.open("add")}
						title={t("add")}
						type="button"
					>
						<AddIcon />
					</button>
				)}
			</div>
			{shown.length === 0 ? (
				<p className={styles.muted}>{t(rows.length === 0 ? "empty" : "noMatch")}</p>
			) : (
				<ul className={styles.list}>
					{shown.map((row) => (
						<ServerItem
							key={row.name}
							onOpen={() => onOpen(row.name)}
							registry={registry}
							row={row}
							workspace={workspace}
						/>
					))}
				</ul>
			)}
			{listing !== undefined && registry !== undefined && sheet.isOpen("add") ? (
				<SheetFrame onClose={() => sheet.close()} title={t("addTitle")}>
					<AddForm listing={listing} onAdded={() => sheet.close()} registry={registry} />
				</SheetFrame>
			) : null}
		</>
	);
}

function ServerItem({
	row,
	workspace,
	registry,
	onOpen,
}: {
	readonly row: HereRow;
	readonly workspace: WorkspaceId;
	readonly registry: Registry | undefined;
	readonly onOpen: () => void;
}) {
	const { t } = useMessages(messages);
	const control = useSessionSwitch(row, workspace, registry);
	const { entry } = row;
	const thing = isOn(row) ? (row.own ?? row.above?.thing) : undefined;
	const perSession = thing === undefined && entry?.scope === "session" && entry.issue === "";
	return (
		<li className={styles.item} data-mcp-here={row.name} data-mcp-on={control.on}>
			<button className={styles.itemMain} onClick={onOpen} type="button">
				<span className={styles.itemName}>{row.name}</span>
				{entry === undefined ? null : <span className={styles.itemLine}>{summaryOf(entry)}</span>}
				{entry !== undefined && entry.issue !== "" ? (
					<span className={styles.warn}>
						<WarningIcon /> {t("notLoaded")}
					</span>
				) : thing === undefined ? null : (
					<span className={styles.itemState}>
						<LiveStatus thing={thing} workspace={workspace} />
					</span>
				)}
				<ErrorLine text={control.action.error} />
			</button>
			{perSession ? (
				<span className={styles.secondary}>{t(entry.enabled ? "on" : "off")}</span>
			) : (
				<SwitchControl control={control} name={row.name} />
			)}
		</li>
	);
}
