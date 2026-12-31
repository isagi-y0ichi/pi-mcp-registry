// Add servers from whatever a person has at hand: a whole mcp.json, one entry, an address or a command line, read as
// they type and shown as configuration before anything is written.
import { Button, Chip, Input, Switch, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { freeName, pasted, rowOf, scopeOf } from "./config.ts";
import { ConfigCard } from "./config-card.tsx";
import type { Listing } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./registry.module.css";
import type { Registry } from "./session-switch.tsx";

const WHY = { json: "pasteJson", none: "pasteNone", quote: "pasteQuote" } as const;

export function AddForm({
	listing,
	registry,
	onAdded,
}: {
	readonly listing: Listing;
	readonly registry: Registry;
	readonly onAdded: (names: readonly string[]) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(registry);
	const [source, setSource] = useState("");
	const [enabled, setEnabled] = useState(true);
	const [names, setNames] = useState<Readonly<Record<number, string>>>({});
	const taken = useMemo(() => new Set(listing.servers.map((row) => row.name)), [listing]);
	const read = useMemo(() => pasted(source), [source]);
	const entries =
		read.kind === "entries"
			? read.entries.map(([name, entry], at) => {
					// One server alone gets a free name by itself; those of a file keep theirs, a taken one said.
					const first = read.entries.length === 1 ? freeName(name, taken) : name;
					return { name: names[at] ?? first, entry };
				})
			: [];
	const fresh = entries.filter((one) => !taken.has(one.name));
	const twice = new Set(entries.map((one) => one.name)).size !== entries.length;
	const add = async () => {
		const json = JSON.stringify(Object.fromEntries(fresh.map((one) => [one.name, one.entry])));
		const added = await action.run((ctx) => registry.add({ json, enabled }, ctx));
		if (added.kind === "done") onAdded(added.value.added);
	};
	return (
		<div className={styles.form}>
			<label className={styles.field}>
				<span>{t("addLabel")}</span>
				<TextArea
					autoFocus
					data-mcp-paste=""
					monospace
					onValueChange={(next) => {
						setSource(next);
						setNames({});
					}}
					placeholder={t("addPlaceholder")}
					rows={6}
					spellCheck={false}
					value={source}
				/>
			</label>
			{read.kind === "invalid" ? <p className={styles.secondary}>{t(WHY[read.why])}</p> : null}
			{entries.length === 0 ? null : (
				<ul className={styles.previews}>
					{entries.map(({ name, entry }, at) => {
						const row = rowOf(name, entry, scopeOf(entry));
						return (
							// biome-ignore lint/suspicious/noArrayIndexKey: a server is its place in the paste; its name is edited.
							<li className={styles.preview} key={at}>
								<div className={styles.previewHead}>
									<Input
										aria-label={t("name")}
										data-mcp-new-name=""
										onValueChange={(next) => setNames((now) => ({ ...now, [at]: next }))}
										value={name}
									/>
									{row.scope === "shared" ? null : (
										<Chip.Root density="compact" variant="soft">
											<Chip.Label>{t("scopeSession")}</Chip.Label>
										</Chip.Root>
									)}
									{taken.has(name) ? (
										<Chip.Root density="compact" semantic="warning" variant="soft">
											<Chip.Label>{t("inUse")}</Chip.Label>
										</Chip.Root>
									) : null}
								</div>
								<ConfigCard row={row} />
								{row.issue === "" ? null : <p className={styles.warn}>{t(`issue_${row.issue}`)}</p>}
								{row.env.some((one) => one.from === "file") ? (
									<p className={styles.secondary}>{t("plainText")}</p>
								) : null}
							</li>
						);
					})}
				</ul>
			)}
			<DefaultChoice enabled={enabled} onChange={setEnabled} />
			<ErrorLine text={action.error} />
			<div className={styles.formEnd}>
				<Button
					data-mcp-add-now=""
					disabled={fresh.length === 0 || twice}
					hierarchy="primary"
					onClick={() => void add()}
					pending={action.pending}
				>
					{t("addAct", Math.max(1, fresh.length))}
				</Button>
			</div>
		</div>
	);
}

function DefaultChoice({
	enabled,
	onChange,
}: {
	readonly enabled: boolean;
	readonly onChange: (enabled: boolean) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<label className={styles.default}>
			<span className={styles.defaultName}>{t("defaultOn")}</span>
			<Switch.Root checked={enabled} onCheckedChange={onChange}>
				<Switch.Thumb />
			</Switch.Root>
		</label>
	);
}
