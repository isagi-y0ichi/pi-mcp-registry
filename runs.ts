// A server's calls as runs: the calls a session made close to one another, placed on their own stretch of time. Pure.
import type { CallLine } from "./calls-contract.ts";

/** A call this long after the one before it starts another run. */
const GAP_MS = 2 * 60_000;

export type Run = {
	readonly key: string;
	readonly start: number;
	readonly end: number;
	readonly failed: number;
	/** Newest first, as the runs are. */
	readonly calls: readonly CallLine[];
};

/** `calls` (newest first) as runs, the newest first. */
export function runsOf(calls: readonly CallLine[]): Run[] {
	const runs: { key: string; start: number; end: number; failed: number; calls: CallLine[] }[] = [];
	const open = new Map<string, (typeof runs)[number]>();
	for (let at = calls.length - 1; at >= 0; at--) {
		const call = calls[at];
		if (call === undefined) continue;
		const failed = call.status === "error" ? 1 : 0;
		const run = open.get(call.session);
		if (run !== undefined && call.at - run.end <= GAP_MS) {
			run.calls.unshift(call);
			run.end = Math.max(run.end, call.at + call.ms);
			run.failed += failed;
			continue;
		}
		const key = `${call.session}/${call.call}`;
		const started = { key, start: call.at, end: call.at + call.ms, failed, calls: [call] };
		open.set(call.session, started);
		runs.push(started);
	}
	return runs.reverse();
}
