// A server's calls as a trace, the newest first throughout: runs of calls, each a waterfall on its own stretch of time, a page at a time. A
// run and a call each open and close; an opened call reads what went in and what came out.
import {
	ChevronRightIcon,
	CodeText,
	ErrorLine,
	type PlainAccess,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { type CallImage, type CallLine, type McpCalls, SHOWN } from "./calls-contract.ts";
import { messages } from "./messages.ts";
import { Paged } from "./paged.tsx";
import { laidOut } from "./pretty.ts";
import styles from "./registry.module.css";
import { type Run, runsOf } from "./runs.ts";

type Calls = PlainAccess<typeof McpCalls>;

export function CallList({ calls, of }: { readonly calls: readonly CallLine[]; readonly of: Calls }) {
	const { t } = useMessages(messages);
	return (
		<Paged items={calls} more={calls.length === SHOWN} name="calls" size={20} title={t("calls")}>
			{(page) => <Runs calls={page} of={of} />}
		</Paged>
	);
}

function Runs({ calls, of }: { readonly calls: readonly CallLine[]; readonly of: Calls }) {
	const runs = useMemo(() => runsOf(calls), [calls]);
	return (
		<div className={styles.trace}>
			{runs.map((run) => (
				<RunView key={run.key} of={of} run={run} />
			))}
		</div>
	);
}

function RunView({ run, of }: { readonly run: Run; readonly of: Calls }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(true);
	const live = run.calls.some((call) => call.status === "running");
	const now = useNow(live);
	const end = live ? Math.max(run.end, now) : run.end;
	const day = new Date(run.start).toLocaleDateString(undefined, { day: "numeric", month: "short" });
	const time = new Date(run.start).toLocaleTimeString(undefined, {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
	return (
		<details
			className={styles.run}
			data-mcp-run=""
			onToggle={(event) => setOpen(event.currentTarget.open)}
			open={open}
		>
			<summary>
				<ChevronRightIcon />
				<span className={styles.runTime}>
					{day}, {time}
				</span>
				<span className={styles.secondary}>
					{t("count", run.calls.length)} · {t("ms", end - run.start)}
					{run.failed === 0 ? null : <span className={styles.bad}> · {run.failed} ⚠</span>}
				</span>
			</summary>
			{open ? (
				<div className={styles.spans}>
					{run.calls.map((call) => (
						<CallView call={call} end={end} key={call.call} of={of} start={run.start} />
					))}
				</div>
			) : null}
		</details>
	);
}

/** A call on its run's stretch of time (`start` to `end`); one still running reaches its end. */
function CallView({
	call,
	of,
	start,
	end,
}: {
	readonly call: CallLine;
	readonly of: Calls;
	readonly start: number;
	readonly end: number;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const width = Math.max(1, end - start);
	const took = call.status === "running" ? end - call.at : call.ms;
	return (
		<>
			<button
				aria-expanded={open}
				className={styles.span}
				data-mcp-call={call.tool}
				data-status={call.status}
				onClick={() => setOpen(!open)}
				type="button"
			>
				<span aria-hidden="true" className={styles.spanDot} />
				<span className={styles.spanName}>{call.tool}</span>
				<span aria-hidden="true" className={styles.track}>
					<span
						style={{
							insetInlineStart: `${((call.at - start) / width) * 100}%`,
							inlineSize: `${(took / width) * 100}%`,
						}}
					/>
				</span>
				<span className={styles.spanTook}>{call.status === "cut" ? "–" : t("ms", took)}</span>
			</button>
			{open ? <CallBody call={call} of={of} /> : null}
		</>
	);
}

function CallBody({ call, of }: { readonly call: CallLine; readonly of: Calls }) {
	const { t } = useMessages(messages);
	const { overlap, error } = useAction(of);
	const [body, setBody] = useState<{
		readonly input: string;
		readonly output: string;
		readonly images: readonly CallImage[];
	}>();
	const { session, call: id, status } = call;
	useEffect(() => {
		// Read again once a running call ends: `status` moves.
		void status;
		let current = true;
		void overlap((ctx) => of.body({ session, call: id }, ctx)).then((read) => {
			if (current && read.kind === "done") setBody(read.value);
		});
		return () => {
			current = false;
		};
	}, [of, overlap, session, id, status]);
	if (body === undefined) return <ErrorLine text={error} />;
	return (
		<div className={styles.callBody} data-mcp-body={call.tool} data-mcp-opened="">
			<h4>{t("input")}</h4>
			<pre className={styles.code}>
				<CodeText {...laidOut(body.input === "" ? "{}" : body.input)} />
			</pre>
			{body.output === "" && body.images.length === 0 ? null : (
				<>
					<h4>{t(status === "error" ? "error" : "answer")}</h4>
					{body.images.map((image, at) => (
						<img
							alt={t("imageOf", call.tool)}
							className={styles.image}
							// biome-ignore lint/suspicious/noArrayIndexKey: an answer's images are their place in it.
							key={at}
							src={`data:${image.type};base64,${image.data}`}
						/>
					))}
					{body.output === "" ? null : (
						<pre className={styles.code}>
							<CodeText {...laidOut(body.output)} />
						</pre>
					)}
				</>
			)}
		</div>
	);
}

/** The time now, four times a second while `live`. */
function useNow(live: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!live) return;
		const timer = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(timer);
	}, [live]);
	return now;
}
