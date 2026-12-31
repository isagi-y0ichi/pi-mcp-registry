// Records the agents' calls of MCP servers, on each session's worker: a hook on every tool call (a script's too) queues
// how one starts and ends, and a routine writes the queue to the server, so recording never holds a call up. A session
// from before the plugin gives its main conversation's past calls once, from its transcript.
import { type Context, contribute, defineFacet, type EpochMs } from "@earendil-works/pi-roam/v1";
import { defineExtension, hook, type Message, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { callsIn, imagesOf, inputOf, outputOf } from "./call-history.ts";
import { type CallWrite, McpCallWriter } from "./calls-contract.ts";
import { calledTool } from "./config.ts";
import { mcpRegistryPlugin } from "./plugin.ts";

const PAGE = 200;
/** Few calls a write: their images may be large. */
const BATCH = 8;
/** How far back a session's history is read: pages of its newest entries. */
const PAGES = 25;
/** What waits to be written at most, while the server can't be reached: the oldest go first. */
const QUEUE = 1_000;

export default defineFacet((host) => {
	const started = Date.now();
	/** When each call under way started, by its id. */
	const running = new Map<string, number>();
	/** The last start given: no two calls share one, so their order is kept. */
	let last = 0;
	const queue: CallWrite[] = [];
	let wake: () => void = () => {};
	const record = (call: CallWrite): void => {
		queue.push(call);
		if (queue.length > QUEUE) queue.shift();
		wake();
	};
	contribute(host, mcpRegistryPlugin.id("recorder"), (self) => {
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: mcpRegistryPlugin.id("recorder"),
				hooks: [
					hook(ToolTask, {
						beforeTool: (call) => {
							const called = calledTool(call.name);
							if (called === undefined) return undefined;
							const at = Math.max(Date.now(), last + 1);
							last = at;
							running.set(call.id, at);
							const input = inputOf(call.arguments);
							record({
								call: call.id,
								...called,
								at: at as EpochMs,
								ms: 0,
								status: "running",
								input,
								output: "",
								images: [],
							});
							return undefined;
						},
						afterTool: (call, result) => {
							const called = calledTool(call.name);
							if (called === undefined) return undefined;
							const now = Date.now();
							const at = running.get(call.id) ?? now;
							running.delete(call.id);
							record({
								call: call.id,
								...called,
								at: at as EpochMs,
								ms: Math.max(0, now - at),
								status: result.isError === true ? "error" : "ok",
								input: inputOf(call.arguments),
								output: outputOf(result.output),
								images: imagesOf(result.output),
							});
							return undefined;
						},
					}),
				],
			}),
		]);
	});
	contribute(host, mcpRegistryPlugin.id("writer"), (self) => {
		const harness = self.registry(SessionHarness);
		const asked = self.writable(0);
		wake = () => asked.set(asked.value + 1);
		let begun = false;
		self.on(harness, () => wake());
		self.on(asked, async (_asked, ctx) => {
			const open = harness.value;
			if (open === undefined) return;
			const writer = await ctx.get(McpCallWriter, {});
			if (!begun) {
				const { known } = await writer.begin(ctx);
				begun = true;
				if (known === "no") {
					const past = await pastCalls(open, started, ctx);
					for (let at = 0; at < past.length; at += PAGE)
						await writer.write({ calls: past.slice(at, at + PAGE) }, ctx);
				}
			}
			while (queue.length > 0) {
				const calls = queue.slice(0, BATCH);
				await writer.write({ calls }, ctx);
				queue.splice(0, calls.length);
			}
		});
	});
});

/** The main conversation's calls of MCP servers answered before `until`: the model's own, and those its scripts made. */
async function pastCalls(open: OpenHarness, until: number, context: Context): Promise<CallWrite[]> {
	const conversation = await open.durable.root(context);
	const messages: Message[] = [];
	let before: number | undefined;
	for (let page = 0; page < PAGES; page++) {
		const { items } = await conversation.entries(
			// Cast: an entry id is Durable's branded number.
			{ ...(before === undefined ? {} : { maxEntryId: before as never }), order: "descending" },
			PAGE,
			undefined,
			context,
		);
		const last = items.at(-1);
		if (last === undefined) break;
		for (const entry of items) messages.push(...(entry.model ?? []));
		before = Number(last.id) - 1;
		if (before < 1) break;
	}
	return callsIn(messages, until);
}
