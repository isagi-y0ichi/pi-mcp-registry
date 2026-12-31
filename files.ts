// The two mcp.json files, read and written: every write reads the file again first, changes one entry of what it holds
// and replaces the file whole (a temporary file renamed over it), one write at a time. A file that doesn't parse is
// never written. Server only.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { invalid } from "@earendil-works/pi-roam/v1";
import { type Entry, isObject } from "./config.ts";
import { messages } from "./messages.ts";

/** A file as read: its whole value (`undefined`: no file), and why it can't be used (`""`: it can). */
export type ReadFile = {
	readonly value: Entry | undefined;
	readonly problem: "" | "json" | "shape" | "unreadable";
	readonly indent: string;
};

export async function readConfig(path: string): Promise<ReadFile> {
	let source: string;
	try {
		source = await readFile(path, "utf8");
	} catch (error) {
		const missing = isObject(error) && error.code === "ENOENT";
		return { value: undefined, problem: missing ? "" : "unreadable", indent: "\t" };
	}
	const indent = /^([ \t]+)\S/m.exec(source)?.[1] ?? "\t";
	const json = source.replace(/^\uFEFF/, "");
	if (json.trim() === "") return { value: {}, problem: "", indent };
	try {
		const value: unknown = JSON.parse(json);
		if (!isObject(value)) return { value: undefined, problem: "shape", indent };
		return { value, problem: "", indent };
	} catch {
		return { value: undefined, problem: "json", indent };
	}
}

/** The `mcpServers` of a file as read. */
export function entriesIn(file: ReadFile): Entry {
	return isObject(file.value?.mcpServers) ? file.value.mcpServers : {};
}

/** A change's own refusal, in words for the person. */
export function refused(message: ReturnType<typeof messages.message>): Error {
	return invalid("args", "mcp registry: refused", { message });
}

let turn: Promise<unknown> = Promise.resolve();

/** Runs `work` once every write before it ended. */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
	const mine = turn.then(work, work);
	turn = mine.catch(() => undefined);
	return mine;
}

/** Changes the entries of the file at `path` (call it `inTurn`): `change` gets a copy in the file's order. */
export async function changeEntries(path: string, change: (entries: Map<string, unknown>) => void): Promise<void> {
	const file = await readConfig(path);
	if (file.problem !== "" || (file.value?.mcpServers !== undefined && !isObject(file.value.mcpServers)))
		throw refused(messages.message("fileBroken", path));
	const entries = new Map(Object.entries(entriesIn(file)));
	change(entries);
	const value = { ...file.value, mcpServers: Object.fromEntries(entries) };
	// A linked dotfile stays a link: its target is replaced.
	const target = await realpath(path).catch(() => path);
	await mkdir(dirname(target), { recursive: true, mode: 0o700 });
	const mode = await stat(target).then(
		(found) => found.mode & 0o777,
		() => 0o600,
	);
	const draft = join(dirname(target), `.mcp-${randomUUID()}.tmp`);
	try {
		await writeFile(draft, `${JSON.stringify(value, null, file.indent)}\n`, { mode });
		await rename(draft, target);
	} catch (error) {
		await rm(draft, { force: true });
		throw error;
	}
}
