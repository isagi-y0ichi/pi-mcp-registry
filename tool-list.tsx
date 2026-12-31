// A server's tools, the most called first, a few at a time: each its name, what it is for in a line and how often it was
// called; opened, all it says, what it takes and gives, and how its calls went.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { McpServerId, McpTool } from "@earendil-works/pi-roam/v1/mcp";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import type { CallLine } from "./calls-contract.ts";
import { ConfigField } from "./config-card.tsx";
import type { ToolField, ToolSpec } from "./contract.ts";
import { messages } from "./messages.ts";
import { Paged } from "./paged.tsx";
import styles from "./registry.module.css";
import type { Registry } from "./session-switch.tsx";
import { type ToolUse, toolUses } from "./tool-use.ts";

type Of = { readonly workspace: WorkspaceId; readonly thing: McpServerId; readonly registry: Registry | undefined };

export function ToolList({
	tools,
	calls,
	of,
}: {
	readonly tools: readonly McpTool[];
	readonly calls: readonly CallLine[];
	readonly of: Of;
}) {
	const { t } = useMessages(messages);
	const uses = useMemo(() => toolUses(calls), [calls]);
	// Ordered by the calls there were when the page opened: a tool called meanwhile doesn't move under the person.
	const [first] = useState(uses);
	const ordered = useMemo(
		() => [...tools].sort((a, b) => (first.get(b.name)?.calls ?? 0) - (first.get(a.name)?.calls ?? 0)),
		[tools, first],
	);
	return (
		<Paged items={ordered} name="tools" size={5} title={t("tools")}>
			{(page) => (
				<ul className={styles.toolList}>
					{page.map((tool) => (
						<ToolItem key={tool.name} of={of} tool={tool} use={uses.get(tool.name)} />
					))}
				</ul>
			)}
		</Paged>
	);
}

function ToolItem({ tool, use, of }: { readonly tool: McpTool; readonly use: ToolUse | undefined; readonly of: Of }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const description = tool.description.trim();
	return (
		<li data-mcp-tool={tool.name}>
			<button aria-expanded={open} className={styles.tool} onClick={() => setOpen(!open)} type="button">
				<span className={styles.toolName}>
					<code>{tool.name}</code>
					{use === undefined ? null : (
						<span className={styles.secondary}>
							{t("count", use.calls)}
							{use.failed === 0 ? null : <span className={styles.bad}> · {use.failed} ⚠</span>}
						</span>
					)}
				</span>
				{open || description === "" ? null : <span className={styles.toolLine}>{description.split("\n")[0]}</span>}
			</button>
			{open ? <ToolDetail description={description} of={of} tool={tool.name} use={use} /> : null}
		</li>
	);
}

function ToolDetail({
	tool,
	description,
	use,
	of: { workspace, thing, registry },
}: {
	readonly tool: string;
	readonly description: string;
	readonly use: ToolUse | undefined;
	readonly of: Of;
}) {
	const { t } = useMessages(messages);
	const { overlap, error } = useAction(registry);
	const [spec, setSpec] = useState<ToolSpec>();
	useEffect(() => {
		if (registry === undefined) return;
		let current = true;
		void overlap((ctx) => registry.tool({ workspace, thing, tool }, ctx)).then((read) => {
			if (current && read.kind === "done") setSpec(read.value);
		});
		return () => {
			current = false;
		};
	}, [registry, overlap, workspace, thing, tool]);
	// Whole at once: nothing under it moves twice.
	if (registry !== undefined && spec === undefined && error === undefined) return null;
	const takes = spec?.takes ?? [];
	const gives = spec?.gives ?? [];
	return (
		<div className={styles.toolBody} data-mcp-opened="" data-mcp-tool-body={tool}>
			{description === "" ? null : <p>{description}</p>}
			<ErrorLine text={error} />
			{takes.length === 0 && gives.length === 0 && use === undefined ? null : (
				<dl className={styles.config}>
					{takes.length === 0 ? null : (
						<ConfigField label={t("takes")}>
							<Fields fields={takes} />
						</ConfigField>
					)}
					{gives.length === 0 ? null : (
						<ConfigField label={t("gives")}>
							<Fields fields={gives} />
						</ConfigField>
					)}
					{use === undefined ? null : (
						<>
							<ConfigField label={t("lastUsed")}>
								{new Date(use.last).toLocaleString(undefined, {
									day: "numeric",
									month: "short",
									hour: "2-digit",
									minute: "2-digit",
								})}
							</ConfigField>
							{use.typical === undefined ? null : (
								<ConfigField label={t("typical")}>{t("ms", use.typical)}</ConfigField>
							)}
							{use.slowest === undefined || use.slowest === use.typical ? null : (
								<ConfigField label={t("slowest")}>{t("ms", use.slowest)}</ConfigField>
							)}
						</>
					)}
				</dl>
			)}
		</div>
	);
}

/** Fields as chips, each its name and type; a required one starred. What a field is for shows on hover. */
function Fields({ fields }: { readonly fields: readonly ToolField[] }) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.chips}>
			{fields.map((field) => (
				<code
					className={styles.chip}
					data-required={field.required ? "" : undefined}
					key={field.name}
					title={field.description === "" ? undefined : field.description}
				>
					{field.name}
					{field.required ? (
						<abbr className={styles.required} title={t("required")}>
							*
						</abbr>
					) : null}{" "}
					<span className={styles.secondary}>{field.type}</span>
				</code>
			))}
		</span>
	);
}
