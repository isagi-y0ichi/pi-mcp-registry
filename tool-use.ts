// How each tool's calls went, from the calls listed. Pure.
import type { CallLine } from "./calls-contract.ts";

export type ToolUse = {
	readonly calls: number;
	readonly failed: number;
	/** When it was last called. */
	readonly last: number;
	/** The middle and the longest time of its answered calls; none while none was answered. */
	readonly typical: number | undefined;
	readonly slowest: number | undefined;
};

/** The use of each tool called in `calls`, by its name. */
export function toolUses(calls: readonly CallLine[]): ReadonlyMap<string, ToolUse> {
	const byTool = new Map<string, CallLine[]>();
	for (const call of calls) {
		const same = byTool.get(call.tool);
		if (same === undefined) byTool.set(call.tool, [call]);
		else same.push(call);
	}
	return new Map(
		[...byTool].map(([tool, own]) => {
			const took = own
				.filter((call) => call.status === "ok" || call.status === "error")
				.map((call) => call.ms)
				.sort((a, b) => a - b);
			const use: ToolUse = {
				calls: own.length,
				failed: own.filter((call) => call.status === "error").length,
				last: Math.max(...own.map((call) => call.at)),
				typical: took[Math.floor((took.length - 1) / 2)],
				slowest: took.at(-1),
			};
			return [tool, use];
		}),
	);
}
