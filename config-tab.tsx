// A server's configuration: its mcp.json entry read as fields, its default, the file it is in (opened in the machine's
// text editor), and a check of the connection. One the session has of its own, in no file, can be moved into Pi's file.
import { Button } from "@earendil-works/elanor-react";
import { type Context, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { type McpServerId, McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import {
	ConfirmPopover,
	DeleteIcon,
	ErrorLine,
	MoveUpIcon,
	PlugConnectIcon,
	SettingsIcon,
	useAction,
	useHost,
	useLinks,
	useMessages,
	useThing,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { rowOf, SERVER_NAME } from "./config.ts";
import { ConfigCard, ConfigField } from "./config-card.tsx";
import type { CheckResult, Listing, ServerRow } from "./contract.ts";
import type { HereRow } from "./here-rows.ts";
import { messages } from "./messages.ts";
import styles from "./registry.module.css";
import type { Registry } from "./session-switch.tsx";
import { Status } from "./status.tsx";

type Common = {
	readonly registry: Registry;
	readonly onOpen: (server: string | undefined) => void;
};

export function ConfigTab({
	row,
	workspace,
	thing,
	registry,
	paths,
	onOpen,
}: {
	readonly row: HereRow;
	/** The files' paths, for an owner. */
	readonly paths: Listing["files"];
	readonly workspace: WorkspaceId;
	readonly thing: McpServerId | undefined;
	readonly registry: Registry | undefined;
	readonly onOpen: Common["onOpen"];
}) {
	return row.entry !== undefined && registry !== undefined ? (
		<FileEntry
			onOpen={onOpen}
			path={paths.find((file) => file.scope === row.entry?.scope)?.path ?? ""}
			registry={registry}
			row={row.entry}
		/>
	) : (
		<OwnEntry name={row.name} onOpen={onOpen} own={row.own} registry={registry} thing={thing} workspace={workspace} />
	);
}

function FileEntry({ row, path, registry, onOpen }: Common & { readonly row: ServerRow; readonly path: string }) {
	const { t } = useMessages(messages);
	const action = useAction(registry);
	const key = { scope: row.scope, name: row.name };
	const checking = useAction(registry);
	const [result, setResult] = useState<CheckResult>();
	const check = async () => {
		const done = await checking.run((ctx) => registry.check(key, ctx));
		if (done.kind === "done") setResult(done.value);
	};
	const move = () =>
		action.run(async (ctx) => {
			const json = await registry.reveal(key, ctx);
			await registry.save({ ...key, to: row.name, json }, ctx);
		});
	return (
		<div className={styles.stack}>
			<div className={styles.card}>
				<ConfigCard row={row}>
					<ConfigField label={t("defaultOn")}>{String(row.enabled)}</ConfigField>
					<ConfigField label={t("file")}>
						<button
							className={styles.path}
							data-mcp-open-file=""
							onClick={() => void action.run((ctx) => registry.openFile({ scope: row.scope }, ctx))}
							type="button"
						>
							{path.replace(/^\/(Users|home)\/[^/]+(?=\/)/, "~")}
						</button>
					</ConfigField>
				</ConfigCard>
				<div className={styles.cardActions}>
					<button
						data-mcp-check=""
						data-primary=""
						disabled={row.kind === "unknown" || checking.pending}
						onClick={() => void check()}
						type="button"
					>
						<PlugConnectIcon />
						{t(checking.pending ? "checking" : "check")}
					</button>
					{row.issue === "env" ? (
						<button disabled={action.pending} onClick={() => void move()} type="button">
							<MoveUpIcon />
							{t("moveToSession")}
						</button>
					) : null}
					<ConfirmPopover
						act={t("remove")}
						onConfirm={async (ctx) => {
							await registry.remove(key, ctx);
							onOpen(undefined);
						}}
						text={t("removeText")}
						title={t("removeTitle", row.name)}
						trigger={
							<button data-danger="" data-mcp-remove="" type="button">
								<DeleteIcon />
								{t("remove")}
							</button>
						}
					/>
				</div>
			</div>
			<ErrorLine text={action.error} />
			<ErrorLine text={checking.error} />
			{result === undefined || checking.pending ? null : (
				<Report
					onUsePath={() =>
						void action
							.run((ctx) => registry.usePath(key, ctx))
							.then((done) => (done.kind === "done" ? check() : undefined))
					}
					result={result}
					row={row}
				/>
			)}
		</div>
	);
}

/** A server added in a place, not in a file: read from the thing itself. */
function OwnEntry({
	name,
	own,
	thing,
	workspace,
	registry,
	onOpen,
}: {
	readonly name: string;
	readonly own: McpServerId | undefined;
	readonly thing: McpServerId | undefined;
	readonly workspace: WorkspaceId;
	readonly registry: Registry | undefined;
	readonly onOpen: Common["onOpen"];
}) {
	const { t } = useMessages(messages);
	const host = useHost();
	const links = useLinks();
	const hold = useThing(McpServerKind, workspace, thing, []);
	const transport = useWatch(hold.kind === "ready" ? hold.held.can.configure?.transport : undefined);
	if (thing === undefined) return null;
	const entry =
		transport === undefined || transport === null
			? undefined
			: transport.kind === "http"
				? { url: transport.url }
				: {
						command: transport.command,
						...(transport.args.length === 0 ? {} : { args: transport.args }),
						...(transport.folder === undefined ? {} : { cwd: transport.folder }),
					};
	// Written to the file before it is taken from the session: a failure in between leaves two, never none.
	const share = async (context: Context) => {
		if (entry === undefined || registry === undefined || own === undefined) return;
		const clean = SERVER_NAME.test(name) ? name : name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
		await registry.add({ json: JSON.stringify({ [clean]: entry }), enabled: true }, context);
		await host.root(async (ctx) => {
			await withTicks(await ctx.get(Workspace, { workspace }), "move")?.removeThing({ thing: own }, ctx);
		}, context);
		onOpen(clean);
	};
	return (
		<div className={styles.stack}>
			<div className={styles.card}>
				{entry === undefined ? null : <ConfigCard row={rowOf(name, entry, "shared")} />}
				<div className={styles.cardActions}>
					{entry === undefined || registry === undefined || own === undefined ? null : (
						<ConfirmPopover
							act={t("moveToAll")}
							onConfirm={share}
							text={t("moveText")}
							title={t("moveTitle", name)}
							trigger={
								<button data-mcp-move="" type="button">
									<MoveUpIcon />
									{t("moveToAll")}
								</button>
							}
						/>
					)}
					<a href={links.href({ kind: "thing", workspace, thing }, { kind: "settings" })}>
						<SettingsIcon />
						{t("openSettings")}
					</a>
				</div>
			</div>
		</div>
	);
}

/** What a check found, step by step. */
function Report({
	row,
	result,
	onUsePath,
}: {
	readonly row: ServerRow;
	readonly result: CheckResult;
	readonly onUsePath: () => void;
}) {
	const { t } = useMessages(messages);
	const names = {
		find: t(row.kind === "program" ? "stepFindProgram" : "stepFindAddress"),
		handshake: t("stepHandshake"),
		tools: t("stepTools"),
	};
	return (
		<div className={styles.report} data-mcp-outcome={result.outcome}>
			{result.outcome === "signIn" ? <Status text={t("signIn")} tone="warn" /> : null}
			<ol className={styles.steps}>
				{result.steps.map((step) => (
					<li data-state={step.state} key={step.step}>
						<span aria-hidden="true" className={styles.stepMark} />
						<span className={styles.stepName}>{names[step.step]}</span>
						<span className={styles.secondary}>
							{step.state === "skipped" ? t("stepSkipped") : t("ms", step.ms)}
						</span>
						{step.detail === "" ? null : <span className={styles.stepDetail}>{step.detail}</span>}
					</li>
				))}
			</ol>
			{result.outcome === "failed" && result.output.trim() !== "" ? (
				<details className={styles.fold}>
					<summary>{t("output")}</summary>
					<pre className={styles.code}>{result.output.trim()}</pre>
				</details>
			) : null}
			{result.elsewhere === "" || row.path !== "" ? null : (
				<Button className={styles.back} hierarchy="primary" onClick={onUsePath}>
					{t("usePath", result.elsewhere)}
				</Button>
			)}
		</div>
	);
}
