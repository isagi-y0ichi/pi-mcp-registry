// The mcp.json format as this plugin reads it: an entry taken apart into a row, why Pi wouldn't load it, which file it
// belongs in, and what a person pastes turned into entries. Pure: the server and the page both use it.
import type { Issue, Scope, ServerRow } from "./contract.ts";

export type Entry = { readonly [field: string]: unknown };

export function isObject(value: unknown): value is Entry {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The names pi-mcp takes: tool names are made of them. */
export const SERVER_NAME = /^[A-Za-z0-9_-]+$/;
const VARIABLE = /\$\{[^}]*\}/;
const SECRET_NAME = /(token|secret|passw|api[-_]?key|apikey|auth|credential|bearer|private[-_]?key|access[-_]?key)/i;
const SECRET_VALUE = /^(sk-|sk_|pk_|ghp_|gho_|github_pat_|glpat-|xox[abpr]-|AKIA|eyJ[A-Za-z0-9_-]{10})/;
/** What stands for a value not shown. */
export const MASK = "••••••";

const FIELDS = new Set(["type", "command", "args", "env", "cwd", "url", "headers", "enabled", "description"]);

const strings = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** Arguments with what looks like a secret masked: `--api-key x`, `--token=x`, `KEY=x`, a known token's shape. */
export function maskedArgs(args: readonly string[]): string[] {
	return args.map((arg, at) => {
		const before = args[at - 1];
		if (before?.startsWith("-") && !before.includes("=") && SECRET_NAME.test(before) && !arg.startsWith("-"))
			return MASK;
		const equals = arg.indexOf("=");
		if (equals > 0 && SECRET_NAME.test(arg.slice(0, equals))) return `${arg.slice(0, equals)}=${MASK}`;
		if (SECRET_VALUE.test(arg)) return MASK;
		return URL.canParse(arg) && /^https?:/.test(arg) ? maskedUrl(arg) : arg;
	});
}

/** An address with its password and any key in its query masked. */
export function maskedUrl(url: string): string {
	if (!URL.canParse(url)) return url;
	const parsed = new URL(url);
	let shown = url;
	if (parsed.password !== "") shown = shown.replace(`:${parsed.password}@`, `:${MASK}@`);
	return shown.replace(/([?&])([^=&#]+)=([^&#]*)/g, (whole, mark: string, name: string, value: string) =>
		SECRET_NAME.test(name) || /^key$/i.test(name) || SECRET_VALUE.test(value) ? `${mark}${name}=${MASK}` : whole,
	);
}

/** `entry` with every value that may be secret masked. */
export function maskedEntry(entry: unknown): unknown {
	if (!isObject(entry)) return entry;
	const masked: Record<string, unknown> = {};
	for (const [field, value] of Object.entries(entry)) {
		if ((field === "env" || field === "headers") && isObject(value))
			masked[field] = Object.fromEntries(
				Object.entries(value).map(([name, one]) => [name, one === `\${${name}}` ? one : MASK]),
			);
		else if (field === "args") masked[field] = Array.isArray(value) ? maskedArgs(value.map(String)) : value;
		else if (field === "url") masked[field] = typeof value === "string" ? maskedUrl(value) : value;
		else if (field === "oauth" || SECRET_NAME.test(field)) masked[field] = MASK;
		else masked[field] = value;
	}
	return masked;
}

const ENV = "/usr/bin/env";
const SYSTEM_PATH = "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

/**
 * `entry` with its program looked up in `folder` first. Pi runs with a short PATH and its shared file takes no `env`, so
 * the entry starts through `/usr/bin/env PATH=…`: plain mcp.json any client runs. The program's own children (npx
 * starts `node`) find each other there too, which a full path alone wouldn't give.
 */
export function withPath(entry: Entry, folder: string): Entry {
	const { path: had, command, args } = programOf(entry);
	if (command === "" || had !== "") return entry;
	return { ...entry, command: ENV, args: [`PATH=${folder}:${SYSTEM_PATH}`, command, ...args] };
}

/** An entry's program and arguments, with the folder `withPath` gave it (`""`: none) and its whole PATH apart. */
export function programOf(entry: Entry): { path: string; whole: string; command: string; args: string[] } {
	const command = text(entry.command);
	const args = strings(entry.args);
	const [first = "", inner, ...rest] = args;
	if (command !== ENV || !first.startsWith("PATH=") || inner === undefined)
		return { path: "", whole: "", command, args };
	const whole = first.slice("PATH=".length);
	return { path: whole.split(":")[0] ?? "", whole, command: inner, args: rest };
}

/** Why Pi doesn't load `entry` from `scope`'s file, as its own readers decide (`""`: it does). */
export function issueOf(name: string, entry: unknown, scope: Scope): Issue {
	if (!isObject(entry)) return "shape";
	if (!SERVER_NAME.test(name)) return "name";
	if (entry.type === "sse") return "sse";
	const program = typeof entry.command === "string";
	const address = typeof entry.url === "string";
	if (program === address) return "target";
	if (entry.headers !== undefined) return "headers";
	if (entry.oauth !== undefined || entry.auth !== undefined) return "oauth";
	if (entry.runOn !== undefined || entry.shared !== undefined) return "placement";
	if (entry.enabled !== undefined && typeof entry.enabled !== "boolean") return "shape";
	if (address) {
		const url = text(entry.url);
		if (VARIABLE.test(url)) return "variable";
		if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) return "target";
		const { username, password } = new URL(url);
		return username === "" && password === "" ? "" : "credentials";
	}
	if (entry.args !== undefined && (!Array.isArray(entry.args) || entry.args.some((arg) => typeof arg !== "string")))
		return "shape";
	if (text(entry.command) === "") return "target";
	if ([entry.command, ...strings(entry.args), entry.cwd].some((word) => VARIABLE.test(text(word)))) return "variable";
	if (entry.env !== undefined) {
		if (!isObject(entry.env) || Object.values(entry.env).some((value) => typeof value !== "string")) return "shape";
		if (scope === "shared") return "env";
		for (const [variable, value] of Object.entries(entry.env))
			if (value !== `\${${variable}}` && VARIABLE.test(text(value))) return "variable";
	}
	if (scope === "shared" && entry.cwd !== undefined && !/^(\/|[A-Za-z]:[\\/])/.test(text(entry.cwd))) return "folder";
	return "";
}

/** The file a new entry goes in: this Pi's own, but for one with variables, which only the sessions' file takes. */
export function scopeOf(entry: unknown): Scope {
	return isObject(entry) && isObject(entry.env) && Object.keys(entry.env).length > 0 ? "session" : "shared";
}

/** An entry as a row (see `ServerRow`). */
export function rowOf(name: string, entry: unknown, scope: Scope): ServerRow {
	const from = isObject(entry) ? entry : {};
	const env = isObject(from.env) ? from.env : {};
	const program = programOf(from);
	return {
		scope,
		name,
		enabled: from.enabled !== false,
		kind: typeof from.url === "string" ? "address" : typeof from.command === "string" ? "program" : "unknown",
		command: program.command,
		args: maskedArgs(program.args),
		folder: text(from.cwd),
		path: program.path,
		url: maskedUrl(text(from.url)),
		env: Object.entries(env).map(([variable, value]) => ({
			name: variable,
			from: value === `\${${variable}}` ? "machine" : "file",
		})),
		headers: isObject(from.headers) ? Object.keys(from.headers) : [],
		note: text(from.description),
		more: Object.keys(from).filter((field) => !FIELDS.has(field)),
		issue: issueOf(name, entry, scope),
		json: JSON.stringify(maskedEntry(entry), null, 2) ?? "",
	};
}

/** The servers of an mcp.json-like value: under `mcpServers`, or VS Code's `servers`. */
export function serversOf(value: unknown): Entry | undefined {
	if (!isObject(value)) return undefined;
	if (isObject(value.mcpServers)) return value.mcpServers;
	const nested = isObject(value.mcp) ? value.mcp.servers : undefined;
	return isObject(value.servers) ? value.servers : isObject(nested) ? nested : undefined;
}

/** What a paste holds: entries by name, or why not. */
export type Pasted =
	| { readonly kind: "empty" }
	| { readonly kind: "entries"; readonly entries: readonly (readonly [string, unknown])[] }
	| { readonly kind: "invalid"; readonly why: "json" | "none" | "quote" };

/**
 * What a person pasted: a whole mcp.json, its `mcpServers`, one entry (with or without its name), an address, or a
 * command line (`npx -y some-server`, `KEY=value` before it as its environment).
 */
export function pasted(source: string): Pasted {
	const trimmed = source.replace(/^\uFEFF/, "").trim();
	if (trimmed === "") return { kind: "empty" };
	if (/^https?:\/\/\S+$/.test(trimmed)) {
		const entry = { url: trimmed };
		return { kind: "entries", entries: [[suggestedName(entry), entry]] };
	}
	if (/^[{"]/.test(trimmed)) return pastedJson(trimmed);
	const words = commandWords(trimmed);
	if (words === undefined) return { kind: "invalid", why: "quote" };
	const env: Record<string, string> = {};
	while (words.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0] ?? "")) {
		const word = words.shift() ?? "";
		env[word.slice(0, word.indexOf("="))] = word.slice(word.indexOf("=") + 1);
	}
	const [command, ...args] = words;
	if (command === undefined) return { kind: "invalid", why: "none" };
	const entry = { command, ...(args.length === 0 ? {} : { args }), ...(Object.keys(env).length === 0 ? {} : { env }) };
	return { kind: "entries", entries: [[suggestedName(entry), entry]] };
}

function pastedJson(source: string): Pasted {
	let value: unknown;
	try {
		value = JSON.parse(source);
	} catch {
		// A fragment out of a file: `"github": { … }`, often with the comma that followed it.
		try {
			value = JSON.parse(`{${source.replace(/,\s*$/, "")}}`);
		} catch {
			return { kind: "invalid", why: "json" };
		}
	}
	if (!isObject(value)) return { kind: "invalid", why: "none" };
	if (typeof value.command === "string" || typeof value.url === "string")
		return { kind: "entries", entries: [[suggestedName(value), value]] };
	const servers = Object.entries(serversOf(value) ?? value).filter(([, entry]) => isObject(entry));
	return servers.length === 0 ? { kind: "invalid", why: "none" } : { kind: "entries", entries: servers };
}

/** A command line's words as a shell splits them (quotes, backslashes); `undefined`: a quote left open. */
export function commandWords(line: string): string[] | undefined {
	const words: string[] = [];
	let word: string | undefined;
	let quote = "";
	for (let at = 0; at < line.length; at++) {
		const char = line[at] ?? "";
		if (quote !== "") {
			if (char === quote) quote = "";
			else if (char === "\\" && quote === '"' && /["\\$`]/.test(line[at + 1] ?? "")) word += line[++at] ?? "";
			else word += char;
		} else if (char === "'" || char === '"') {
			quote = char;
			word ??= "";
		} else if (char === "\\" && line[at + 1] === "\n") at++;
		else if (char === "\\" && at + 1 < line.length) word = (word ?? "") + (line[++at] ?? "");
		else if (/\s/.test(char)) {
			if (word !== undefined) words.push(word);
			word = undefined;
		} else word = (word ?? "") + char;
	}
	if (quote !== "") return undefined;
	if (word !== undefined) words.push(word);
	return words;
}

const RUNNERS = new Set(["npx", "uvx", "bunx", "pnpx", "node", "python", "python3", "docker", "env", "deno", "uv"]);

/** A name for an entry that came without one: its host's, or its package's. */
export function suggestedName(entry: Entry): string {
	if (typeof entry.url === "string" && URL.canParse(entry.url)) {
		const { hostname } = new URL(entry.url);
		if (/^[\d.]+$|^localhost$|:/.test(hostname)) return "local";
		const parts = hostname.split(".").filter((part) => !["mcp", "www", "api"].includes(part));
		return cleanName(parts.length > 1 ? (parts.at(-2) ?? "server") : (parts[0] ?? "server"));
	}
	const words = [text(entry.command), ...strings(entry.args)];
	const named = words.find((word, at) => {
		const base = word.split("/").at(-1) ?? "";
		return !word.startsWith("-") && !(at === 0 && RUNNERS.has(base)) && word !== "run" && /[A-Za-z]/.test(word);
	});
	return nameOfPackage(named ?? words[0] ?? "server");
}

/** `@modelcontextprotocol/server-github@1.2` → `github`. */
function nameOfPackage(id: string): string {
	const base = (id.split("/").at(-1) ?? id).replace(/[@:=].*$/, "").replace(/\.(m?js|ts|py|sh)$/, "");
	const short = base
		.split(/[-_.]/)
		.filter((part) => !["mcp", "server", "servers", ""].includes(part.toLowerCase()))
		.join("-");
	return cleanName(short === "" ? base : short);
}

const cleanName = (name: string): string =>
	name
		.replace(/[^A-Za-z0-9_-]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60) || "server";

/** `name`, with a number behind it while it is in `taken`. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
	if (!taken.has(name)) return name;
	let count = 2;
	while (taken.has(`${name}-${count}`)) count++;
	return `${name}-${count}`;
}

/** The longest server part of a tool's name. */
const PART_MAX = 30;

/** The part of its tools' names (`mcp__<part>__<tool>`) a server called `name` has, as the mcp plugin makes it. */
export function partOf(name: string): string {
	const part = name
		.replace(/[^A-Za-z0-9]+/g, "_")
		.replace(/^_|_$/g, "")
		.slice(0, PART_MAX)
		.replace(/_$/, "");
	return part === "" ? "server" : part;
}

/**
 * The server part and tool of an MCP tool's name; `undefined`: another tool. Of two servers of one name, the farther
 * one's part ends in a short hash: left out, so its calls are found by its name too.
 */
export function calledTool(name: string): { readonly server: string; readonly tool: string } | undefined {
	const found = /^mcp__(.+?)__(.+)$/.exec(name);
	if (found === null) return undefined;
	const [, part = "", tool = ""] = found;
	return { server: part.replace(/_(?=[0-9a-f]*\d)[0-9a-f]{6,10}$/, ""), tool };
}

/** `value` with what secret-named fields hold masked, at any depth. */
export function maskedValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(maskedValue);
	if (!isObject(value)) return typeof value === "string" && SECRET_VALUE.test(value) ? MASK : value;
	return Object.fromEntries(
		Object.entries(value).map(([name, one]) => [
			name,
			SECRET_NAME.test(name) && typeof one === "string" ? MASK : maskedValue(one),
		]),
	);
}
