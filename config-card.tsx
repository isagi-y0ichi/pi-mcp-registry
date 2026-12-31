// An entry read as configuration, field by field under its own names in mcp.json: never the JSON around them.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { MASK } from "./config.ts";
import type { ServerRow } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./registry.module.css";

/** `row`'s fields; `children`, more of them after (`ConfigField`). */
export function ConfigCard({ row, children }: { readonly row: ServerRow; readonly children?: ReactNode }) {
	const { t } = useMessages(messages);
	return (
		<dl className={styles.config} data-mcp-config={row.name}>
			<ConfigField label="name">{row.name}</ConfigField>
			{row.url === "" ? null : <ConfigField label="url">{row.url}</ConfigField>}
			{row.command === "" ? null : <ConfigField label="command">{row.command}</ConfigField>}
			{row.args.length === 0 ? null : (
				<ConfigField label="args">
					<span className={styles.chips}>
						{row.args.map((arg, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: arguments repeat, and are their place.
							<code className={styles.chip} key={at}>
								{arg === "" ? '""' : arg}
							</code>
						))}
					</span>
				</ConfigField>
			)}
			{row.path === "" ? null : <ConfigField label="path">{row.path}</ConfigField>}
			{row.folder === "" ? null : <ConfigField label="cwd">{row.folder}</ConfigField>}
			{row.env.length === 0 ? null : (
				<ConfigField label="env">
					<Pairs rows={row.env.map((one) => [one.name, one.from === "machine" ? t("machineValue") : MASK])} />
				</ConfigField>
			)}
			{row.headers.length === 0 ? null : (
				<ConfigField label="headers">
					<Pairs rows={row.headers.map((name) => [name, MASK])} />
				</ConfigField>
			)}
			{row.note === "" ? null : <ConfigField label="description">{row.note}</ConfigField>}
			{children}
		</dl>
	);
}

export function ConfigField({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<div data-mcp-field={label}>
			<dt>{label}</dt>
			<dd>{children}</dd>
		</div>
	);
}

function Pairs({ rows }: { readonly rows: readonly (readonly [string, string])[] }) {
	return (
		<span className={styles.pairs}>
			{rows.map(([name, value]) => (
				<span key={name}>
					{name} <span className={styles.secondary}>{value}</span>
				</span>
			))}
		</span>
	);
}
