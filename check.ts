// The connection check: reaches a server once, the way Pi does (the program with its arguments, folder and variables, or
// Streamable HTTP at its address), shakes hands, lists its tools, and closes it. Server only.
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import {
	McpAuthRequiredError,
	McpClient,
	type McpTransport,
	StdioTransport,
	StreamableHttpTransport,
} from "@earendil-works/pi-roam/v1/server";
import { type Entry, isObject, programOf } from "./config.ts";
import type { CheckResult } from "./contract.ts";

/** A first `npx` or `uvx` downloads its package: the handshake gets a minute. */
const HANDSHAKE_MS = 60_000;
const TOOLS_MS = 20_000;
const OUTPUT_MAX = 4_000;

/** Checks `entry`; relative folders are resolved against `home`. Never rejects: what went wrong is the answer. */
export async function checkEntry(entry: Entry, home: string, signal?: AbortSignal): Promise<CheckResult> {
	const steps: CheckResult["steps"] = [];
	let output = "";
	let started = performance.now();
	const done = (step: "find" | "handshake" | "tools", detail: string) => {
		steps.push({ step, state: "ok", ms: Math.round(performance.now() - started), detail });
		started = performance.now();
	};
	const answer = (outcome: CheckResult["outcome"], rest: Partial<CheckResult> = {}): CheckResult => {
		for (const step of ["find", "handshake", "tools"] as const)
			if (!steps.some((one) => one.step === step)) steps.push({ step, state: "skipped", ms: 0, detail: "" });
		return {
			outcome,
			steps,
			server: "",
			protocol: "",
			tools: [],
			output: output.slice(-OUTPUT_MAX),
			elsewhere: "",
			at: Date.now(),
			...rest,
		};
	};
	const failed = (step: "find" | "handshake" | "tools", detail: string) => {
		steps.push({ step, state: "failed", ms: Math.round(performance.now() - started), detail });
		return answer("failed");
	};

	let transport: McpTransport;
	if (typeof entry.command === "string") {
		const cwd = typeof entry.cwd === "string" ? resolve(home, entry.cwd) : home;
		const folder = await stat(cwd).catch(() => undefined);
		if (folder?.isDirectory() !== true) return failed("find", `No folder at ${cwd}`);
		const env = variablesOf(entry);
		const program = programOf(entry);
		const found = await findProgram(program.command, cwd, program.whole || env.PATH || process.env.PATH || "");
		if (found === undefined) {
			const elsewhere = await folderOf(program.command, home);
			if (elsewhere === undefined) return failed("find", missingWords(program.command));
			return {
				...failed("find", `${program.command} is in ${elsewhere}, which isn't on the PATH Pi runs with.`),
				elsewhere,
			};
		}
		done("find", found);
		transport = new StdioTransport({
			command: entry.command,
			args: Array.isArray(entry.args) ? entry.args.map(String) : [],
			cwd,
			env,
			maxStderrBytes: 64 * 1024,
			onStderr: (chunk) => {
				output = (output + chunk).slice(-OUTPUT_MAX * 2);
			},
		});
	} else if (typeof entry.url === "string" && URL.canParse(entry.url)) {
		const headers = isObject(entry.headers)
			? Object.fromEntries(Object.entries(entry.headers).map(([name, value]) => [name, String(value)]))
			: {};
		done("find", new URL(entry.url).host);
		transport = new StreamableHttpTransport({ url: entry.url, headers, openGetStream: false });
	} else return failed("find", "Neither a command nor an address");

	const client = new McpClient({
		name: "pi-mcp-registry",
		version: "0.1.0",
		connectTimeoutMs: HANDSHAKE_MS,
		requestTimeoutMs: TOOLS_MS,
	});
	const stop = () => void client.close().catch(() => undefined);
	signal?.addEventListener("abort", stop, { once: true });
	let step: "handshake" | "tools" = "handshake";
	try {
		await client.connect(transport);
		const server = [client.serverInfo?.name, client.serverInfo?.version].filter(Boolean).join(" ");
		const protocol = client.protocolVersion ?? "";
		done("handshake", [server, protocol].filter(Boolean).join(" · "));
		step = "tools";
		const listed = client.serverCapabilities?.tools === undefined ? [] : await client.listTools();
		done("tools", "");
		const tools = listed.map((tool) => ({ name: tool.name, description: firstLine(tool.description ?? "") }));
		return answer("ok", { server, protocol, tools });
	} catch (error) {
		if (error instanceof McpAuthRequiredError) {
			done(step, "");
			return answer("signIn");
		}
		return failed(step, wordsOf(error));
	} finally {
		signal?.removeEventListener("abort", stop);
		await client.close().catch(() => undefined);
	}
}

/** The variables an entry adds; one naming itself (`"${NAME}"`) is inherited, as Pi does. */
function variablesOf(entry: Entry): Record<string, string> {
	const env: Record<string, string> = {};
	if (isObject(entry.env))
		for (const [name, value] of Object.entries(entry.env))
			if (typeof value === "string" && value !== `\${${name}}`) env[name] = value;
	return env;
}

/** Where `command` is: itself for a path, else the first match on `path`; `undefined`: nowhere. */
export async function findProgram(command: string, cwd: string, path: string): Promise<string | undefined> {
	const windows = process.platform === "win32";
	const names = windows ? [command, `${command}.cmd`, `${command}.exe`, `${command}.bat`] : [command];
	const folders = /[\\/]/.test(command) ? [""] : path.split(delimiter).filter((folder) => folder !== "");
	for (const folder of folders)
		for (const name of names) {
			const at = isAbsolute(name) ? name : folder === "" ? resolve(cwd, name) : join(folder, name);
			const file = await stat(at).catch(() => undefined);
			if (file?.isFile() !== true) continue;
			if (
				await access(at, constants.X_OK).then(
					() => true,
					() => false,
				)
			)
				return at;
		}
	return undefined;
}

/** Where package managers put programs, which a server started by the system doesn't look in. */
const usualFolders = (home: string): string[] => [
	"/opt/homebrew/bin",
	"/usr/local/bin",
	join(home, ".local", "bin"),
	join(home, ".bun", "bin"),
	join(home, ".deno", "bin"),
	join(home, ".cargo", "bin"),
	join(home, ".volta", "bin"),
	"/home/linuxbrew/.linuxbrew/bin",
];

/** The usual folder `command` is in (not for a path, nor on Windows, where there is no `env` to use it with). */
export async function folderOf(command: string, home: string): Promise<string | undefined> {
	if (process.platform === "win32" || /[\\/]/.test(command)) return undefined;
	for (const folder of usualFolders(home)) if ((await findProgram(command, home, folder)) !== undefined) return folder;
	return undefined;
}

/** The folder an entry needs to be told: its program's, when Pi's PATH doesn't have it but a usual folder does. */
export async function missingPath(entry: Entry, home: string): Promise<string | undefined> {
	const { command, path } = programOf(entry);
	if (command === "" || path !== "" || (isObject(entry.env) && entry.env.PATH !== undefined)) return undefined;
	if ((await findProgram(command, home, process.env.PATH ?? "")) !== undefined) return undefined;
	return folderOf(command, home);
}

const COMES_WITH: Readonly<Record<string, string>> = {
	npx: "It comes with Node.js: install Node.js, then restart Pi.",
	node: "Install Node.js, then restart Pi.",
	uvx: "It comes with uv: install uv, then restart Pi.",
	uv: "Install uv, then restart Pi.",
	docker: "Install Docker, then restart Pi.",
	bunx: "It comes with Bun: install Bun, then restart Pi.",
};

function missingWords(command: string): string {
	const hint = COMES_WITH[command] ?? "Install it, or write its full path.";
	return `${command} isn't on this machine, or not on the PATH Pi runs with. ${hint}`;
}

const firstLine = (words: string): string => (words.trim().split("\n")[0] ?? "").slice(0, 300);

function wordsOf(error: unknown): string {
	if (!(error instanceof Error)) return String(error);
	const cause = error.cause instanceof Error ? ` (${error.cause.message})` : "";
	return `${error.message}${cause}`.slice(0, 1_000);
}
