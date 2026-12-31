// What a person pastes, how it is masked, why Pi refuses it, and what the MCP registry's answers become.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { callsIn } from "../call-history.ts";
import {
	calledTool,
	issueOf,
	MASK,
	maskedArgs,
	maskedUrl,
	maskedValue,
	partOf,
	pasted,
	programOf,
	rowOf,
	scopeOf,
	withPath,
} from "../config.ts";
import { hereRows } from "../here-rows.ts";
import { laidOut } from "../pretty.ts";
import { runsOf } from "../runs.ts";
import { fieldsOf } from "../tool-spec.ts";
import { toolUses } from "../tool-use.ts";

const one = (source: string) => {
	const read = pasted(source);
	assert.equal(read.kind, "entries");
	return read.kind === "entries" ? read.entries : [];
};

describe("a paste", () => {
	it("takes an address, a command line and its variables", () => {
		assert.deepEqual(one("https://mcp.linear.app/mcp"), [["linear", { url: "https://mcp.linear.app/mcp" }]]);
		assert.deepEqual(one("KEY=a npx -y @modelcontextprotocol/server-github 'a b'"), [
			["github", { command: "npx", args: ["-y", "@modelcontextprotocol/server-github", "a b"], env: { KEY: "a" } }],
		]);
	});
	it("takes a file, its entries, a fragment and VS Code's shape", () => {
		const entry = { command: "x" };
		for (const source of [
			JSON.stringify({ mcpServers: { a: entry } }),
			JSON.stringify({ a: entry }),
			`"a": ${JSON.stringify(entry)},`,
			JSON.stringify({ servers: { a: entry } }),
		])
			assert.deepEqual(one(source), [["a", entry]], source);
	});
	it("says what is wrong", () => {
		assert.deepEqual(pasted("{ nope"), { kind: "invalid", why: "json" });
		assert.deepEqual(pasted("npx 'open"), { kind: "invalid", why: "quote" });
		assert.deepEqual(pasted("{}"), { kind: "invalid", why: "none" });
	});
});

describe("secrets", () => {
	it("are masked in arguments, addresses, variables and headers", () => {
		assert.deepEqual(maskedArgs(["--api-key", "abc", "--token=abc", "ghp_abc", "dir"]), [
			"--api-key",
			MASK,
			`--token=${MASK}`,
			MASK,
			"dir",
		]);
		assert.equal(maskedUrl("https://a.b/mcp?api_key=abc&x=1"), `https://a.b/mcp?api_key=${MASK}&x=1`);
		const row = rowOf(
			"a",
			{ command: "x", args: ["-k", "ghp_abc"], env: { A: "hidden" }, headers: { B: "hidden" } },
			"session",
		);
		assert.ok(!JSON.stringify(row).includes("hidden") && !JSON.stringify(row).includes("ghp_abc"));
	});
});

describe("an entry", () => {
	it("says why Pi doesn't load it", () => {
		assert.equal(issueOf("a", { command: "x", env: { A: "1" } }, "shared"), "env");
		assert.equal(issueOf("a", { command: "x", env: { A: "1", B: "${B}" } }, "session"), "");
		assert.equal(issueOf("a", { command: "x", env: { A: "${B}" } }, "session"), "variable");
		assert.equal(issueOf("a", { url: "https://a.b", headers: {} }, "shared"), "headers");
		assert.equal(issueOf("a", { type: "sse", url: "https://a.b" }, "shared"), "sse");
		assert.equal(issueOf("a b", { command: "x" }, "shared"), "name");
		assert.equal(scopeOf({ command: "x", env: { A: "1" } }), "session");
	});
	it("finds its program in a folder outside Pi's PATH, and shows the program itself", () => {
		const entry = withPath({ command: "npx", args: ["-y", "x"], enabled: false }, "/opt/homebrew/bin");
		assert.equal(entry.command, "/usr/bin/env");
		assert.equal(entry.enabled, false);
		const { path, command, args } = programOf(entry);
		assert.deepEqual({ path, command, args }, { path: "/opt/homebrew/bin", command: "npx", args: ["-y", "x"] });
		assert.equal(withPath(entry, "/other"), entry, "once");
		assert.equal(rowOf("a", entry, "shared").command, "npx");
	});
});

it("finds a call's server and tool by the tool's name, and masks what it was given", () => {
	assert.equal(partOf("My server.v2"), "My_server_v2");
	assert.deepEqual(calledTool("mcp__bleed__node_create"), { server: "bleed", tool: "node_create" });
	assert.deepEqual(calledTool("mcp__bleed_3fa9c1__node_get"), { server: "bleed", tool: "node_get" });
	assert.equal(calledTool("bash"), undefined);
	assert.deepEqual(maskedValue({ a: [{ api_key: "x", b: 1 }] }), { a: [{ api_key: MASK, b: 1 }] });
});

it("reads a session's past calls: the model's own and its scripts', none answered since", () => {
	const messages = [
		{
			role: "assistant",
			content: [{ type: "toolCall", id: "1", name: "mcp__bleed__node_get", arguments: { id: 3 } }],
		},
		{
			role: "toolResult",
			toolCallId: "1",
			toolName: "mcp__bleed__node_get",
			content: [{ type: "text", text: "a node" }],
			isError: false,
			timestamp: 1_000,
			durationMs: 200,
		},
		{
			role: "toolResult",
			toolCallId: "2",
			toolName: "codemode",
			content: [],
			details: {
				calls: [
					{ name: "bash", args: "{}", status: "ok", durationMs: 100 },
					{ name: "mcp__bleed__lint_check", args: '{"a":1}', status: "error", durationMs: 50, error: "no" },
				],
			},
			isError: false,
			timestamp: 2_000,
			durationMs: 500,
		},
		{
			role: "toolResult",
			toolCallId: "3",
			toolName: "mcp__bleed__late",
			content: [],
			isError: false,
			timestamp: 9_000,
		},
	];
	assert.deepEqual(
		callsIn(messages as never, 5_000).map(({ tool, at, ms, status, output }) => [
			tool,
			Number(at),
			ms,
			status,
			output,
		]),
		[
			["node_get", 800, 200, "ok", "a node"],
			["lint_check", 1_600, 50, "error", "no"],
		],
	);
});

it("puts calls close to one another in a run, a session's apart from another's", () => {
	const call = (session: string, at: number, status = "ok") =>
		({ session, call: String(at), server: "s", tool: "t", at, ms: 1_000, status }) as never;
	const runs = runsOf([call("a", 400_000), call("b", 3_000), call("a", 2_000, "error"), call("a", 0)]);
	assert.deepEqual(
		runs.map((run) => [run.calls.map((one) => Number(one.at)), run.start, run.end, run.failed]),
		[
			[[400_000], 400_000, 401_000, 0],
			[[3_000], 3_000, 4_000, 0],
			[[2_000, 0], 0, 3_000, 1],
		],
	);
});

it("lays JSON out also when it is cut or followed by words, and leaves words alone", () => {
	const value = { a: [1, { b: 'x, {y}: \\"' }], c: {}, d: [], e: null };
	assert.equal(laidOut(JSON.stringify(value)).code, JSON.stringify(value, null, 2));
	assert.equal(laidOut('{"a":1}\n[image/png]').code, '{\n  "a": 1\n}\n[image/png]');
	assert.equal(laidOut('{"a":{"b":"cu…').code, '{\n  "a": {\n    "b": "cu…');
	assert.deepEqual(laidOut("No project open."), { code: "No project open.", language: undefined });
});

it("reads a tool's fields from its schema, required ones first", () => {
	const schema = {
		type: "object",
		properties: {
			any: {},
			list: { type: "array", items: { type: "string" } },
			mode: { enum: ["a", "b"], description: "How" },
			id: { anyOf: [{ type: "string" }, { type: "null" }] },
		},
		required: ["mode"],
	};
	assert.deepEqual(
		fieldsOf(schema).map((field) => [field.name, field.type, field.required]),
		[
			["mode", '"a" | "b"', true],
			["any", "any", false],
			["list", "string[]", false],
			["id", "string | null", false],
		],
	);
	assert.deepEqual(fieldsOf("no schema"), []);
});

it("sums up a tool's calls", () => {
	const call = (ms: number, status: string, at: number) => ({ tool: "t", ms, status, at }) as never;
	const use = toolUses([call(9, "ok", 3), call(1, "ok", 2), call(5, "error", 1), call(0, "running", 4)]).get("t");
	assert.deepEqual(use, { calls: 4, failed: 1, last: 4, typical: 5, slowest: 9 });
});

it("tells a session's servers apart: from above, hidden here, its own, off by default", () => {
	const entry = (name: string, enabled: boolean) => rowOf(name, { command: "x", enabled }, "shared");
	const rows = hereRows(
		[
			{ name: "a", thing: "1", from: "p" as never, hidden: true },
			{ name: "b", thing: "2", from: null, hidden: false },
		],
		[entry("a", true), entry("b", false), entry("c", false)],
	);
	assert.deepEqual(
		rows.map((row) => [row.name, row.above?.hidden, row.own, row.entry?.enabled]),
		[
			["a", true, undefined, true],
			["b", undefined, "2", false],
			["c", undefined, undefined, false],
		],
	);
});
