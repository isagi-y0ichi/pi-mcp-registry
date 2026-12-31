// The registry on the server: the two mcp.json files as one live listing, and every change an owner makes to them. The
// mcp plugin follows the files by itself: an entry written here is a server of Pi's a moment later.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Context, defineFacet, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { admitOwner, ServerRuntime, validateMcpServerConfig } from "@earendil-works/pi-roam/v1/server";
import { serveCalls } from "./calls.ts";
import { checkEntry, missingPath } from "./check.ts";
import { type Entry, isObject, rowOf, SERVER_NAME, scopeOf, withPath } from "./config.ts";
import { type Listing, McpRegistry, type Scope } from "./contract.ts";
import { changeEntries, entriesIn, inTurn, readConfig, refused } from "./files.ts";
import { messages } from "./messages.ts";
import { fieldsOf } from "./tool-spec.ts";

/** How often the files are looked at while a page shows them: edits by hand show within it. */
const LOOK_MS = 2_000;
const SCOPES = ["shared", "session"] as const;

type Paths = Readonly<Record<Scope, string>>;

/** The two files' paths: this Pi's where its config reader looks, the sessions' where their workers do. */
async function pathsOf(runtime: ServerRuntime, context: Context): Promise<Paths> {
	const reports = await runtime.config.reports(context);
	const layer = reports.find((file) => file.name === "mcp.json")?.layers.find((one) => one.layer === "pi");
	const shared = layer?.looked[0];
	if (shared === undefined) throw refused(messages.message("noFile"));
	return { shared, session: join(runtime.home, ".config", "pi", "mcp.json") };
}

/** Both files as the page shows them. */
async function listingOf(paths: Paths): Promise<Listing> {
	const files: Listing["files"] = [];
	const servers: Listing["servers"] = [];
	for (const scope of SCOPES) {
		const file = await readConfig(paths[scope]);
		files.push({
			scope,
			path: paths[scope],
			exists: file.value !== undefined || file.problem !== "",
			problem: file.problem,
		});
		for (const [name, entry] of Object.entries(entriesIn(file))) servers.push(rowOf(name, entry, scope));
	}
	return { files, servers };
}

/** Entry `name` of `scope`'s file, as written. */
async function entryAt(paths: Paths, scope: Scope, name: string): Promise<Entry> {
	const entries = entriesIn(await readConfig(paths[scope]));
	const entry = Object.hasOwn(entries, name) ? entries[name] : undefined;
	if (!isObject(entry)) throw refused(messages.message("goneEntry", name));
	return entry;
}

/** Refuses an entry no MCP client could read (what only Pi doesn't take yet is kept, and shown with why). */
function checkShape(name: string, entry: unknown): asserts entry is Entry {
	if (!SERVER_NAME.test(name)) throw refused(messages.message("badName", name));
	if (!isObject(entry)) throw refused(messages.message("notObject"));
	if (entry.type === "sse") return;
	const result = validateMcpServerConfig(name, entry);
	if (result.kind === "invalid") throw refused(messages.message("badEntry", result.error));
}

/** Writes `entries` into the files they belong in, leaving out names in use in either. */
function addEntries(paths: Paths, entries: readonly (readonly [string, unknown])[], enabled: boolean, home: string) {
	return inTurn(async () => {
		const taken = new Set<string>();
		for (const scope of SCOPES)
			for (const name of Object.keys(entriesIn(await readConfig(paths[scope])))) taken.add(name);
		const fresh = new Map<string, Entry>();
		const skipped: string[] = [];
		for (const [name, entry] of entries) {
			checkShape(name, entry);
			if (taken.has(name)) skipped.push(name);
			else {
				const folder = await missingPath(entry, home);
				// One turned off where it comes from stays off.
				const on = enabled && entry.enabled !== false;
				fresh.set(name, withEnabled(folder === undefined ? entry : withPath(entry, folder), on));
			}
		}
		for (const scope of SCOPES) {
			const mine = [...fresh].filter(([, entry]) => scopeOf(entry) === scope);
			if (mine.length > 0)
				await changeEntries(paths[scope], (file) => {
					for (const [name, entry] of mine) file.set(name, entry);
				});
		}
		return { added: [...fresh.keys()], taken: skipped };
	});
}

/** `entry` on or off by default: on is what an entry without `enabled` is, so it isn't written. */
function withEnabled(entry: Entry, enabled: boolean): Entry {
	const { enabled: _was, ...rest } = entry;
	return enabled ? rest : { ...rest, enabled: false };
}

function serveRegistry(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		McpRegistry,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const asked = self.writable(0);
			const at = (context: Context) => pathsOf(runtime.value, context);
			const listing = self.follow(asked, async (_asked, observer, context) => {
				const paths = await at(context);
				let last = await listingOf(paths);
				let known = JSON.stringify(last);
				let looking = false;
				let ended = false;
				const timer = setInterval(async () => {
					if (looking) return;
					looking = true;
					try {
						const next = await listingOf(paths);
						const json = JSON.stringify(next);
						if (ended || json === known) return;
						known = json;
						last = next;
						observer.advance({ kind: "value", value: last, ops: [["r", last]], retired: false }, context);
					} finally {
						looking = false;
					}
				}, LOOK_MS);
				return {
					value: last,
					detach: () => {
						ended = true;
						clearInterval(timer);
					},
				};
			});
			/** Shows a change at once, and has Pi read its file again: its watcher may miss a file just made. */
			const changed = async <T>(answer: T, context: Context): Promise<T> => {
				asked.set(asked.value + 1);
				await runtime.value.config.reconcile(context).catch(() => undefined);
				return answer;
			};
			return {
				listing,
				setEnabled: async ({ scope, name, enabled }, ctx) => {
					const paths = await at(ctx);
					await inTurn(() =>
						changeEntries(paths[scope], (entries) => {
							const entry = entries.get(name);
							if (!isObject(entry)) throw refused(messages.message("goneEntry", name));
							entries.set(name, withEnabled(entry, enabled));
						}),
					);
					return changed(null, ctx);
				},
				reveal: async ({ scope, name }, ctx) => JSON.stringify(await entryAt(await at(ctx), scope, name), null, 2),
				save: async ({ scope, name, to, json }, ctx) => {
					const entry = parsed(json);
					checkShape(to, entry);
					const paths = await at(ctx);
					// Only the sessions' file takes variables: an entry given some moves there, no other moves by itself.
					const target = scopeOf(entry) === "session" ? "session" : scope;
					await inTurn(async () => {
						const before = await entryAt(paths, scope, name);
						if (to !== name || target !== scope)
							for (const each of SCOPES) {
								const held = entriesIn(await readConfig(paths[each]));
								if (Object.hasOwn(held, to) && !(each === scope && to === name))
									throw refused(messages.message("nameTaken", to));
							}
						if (target !== scope) {
							// Written where it goes before it is taken from where it was: a failure in between loses nothing.
							await changeEntries(paths[target], (entries) => entries.set(to, entry));
							await changeEntries(paths[scope], (entries) => entries.delete(name));
							return;
						}
						await changeEntries(paths[scope], (entries) => {
							if (JSON.stringify(entries.get(name)) !== JSON.stringify(before))
								throw refused(messages.message("changedMeanwhile", name));
							// Renamed in its place: the file keeps its order.
							const rows = [...entries];
							entries.clear();
							for (const [key, value] of rows)
								entries.set(key === name ? to : key, key === name ? entry : value);
						});
					});
					return changed({ scope: target, name: to }, ctx);
				},
				remove: async ({ scope, name }, ctx) => {
					const paths = await at(ctx);
					await inTurn(() => changeEntries(paths[scope], (entries) => entries.delete(name)));
					return changed(null, ctx);
				},
				usePath: async ({ scope, name }, ctx) => {
					const paths = await at(ctx);
					const folder = await missingPath(await entryAt(paths, scope, name), runtime.value.home);
					if (folder !== undefined)
						await inTurn(() =>
							changeEntries(paths[scope], (entries) => {
								const entry = entries.get(name);
								if (isObject(entry)) entries.set(name, withPath(entry, folder));
							}),
						);
					return changed(null, ctx);
				},
				add: async ({ json, enabled }, ctx) => {
					const value = parsed(json);
					if (!isObject(value)) throw refused(messages.message("notObject"));
					return changed(await addEntries(await at(ctx), Object.entries(value), enabled, runtime.value.home), ctx);
				},
				check: async ({ scope, name }, ctx) =>
					checkEntry(await entryAt(await at(ctx), scope, name), runtime.value.home || homedir(), ctx.abortSignal),
				tool: async ({ workspace, thing, tool }, ctx) => {
					// Refused here unless the person may see this server; then read as the server, which is given the schemas.
					await ctx.get(McpServerKind.contract, { workspace, thing });
					return runtime.value.host.root(async (root) => {
						const server = await root.get(McpServerKind.contract, { workspace, thing });
						const takes = server.inputSchemas?.value ?? {};
						const gives = server.outputSchemas?.value ?? {};
						return {
							takes: fieldsOf(Object.hasOwn(takes, tool) ? takes[tool] : undefined),
							gives: fieldsOf(Object.hasOwn(gives, tool) ? gives[tool] : undefined),
						};
					}, ctx);
				},
				openFile: async ({ scope }, ctx) => {
					await openInEditor((await at(ctx))[scope]);
					return null;
				},
			};
		},
		{ admit: admitOwner },
	);
}

/** Opens `path` in the text editor this machine uses for text files. */
async function openInEditor(path: string): Promise<void> {
	const [command, args] =
		process.platform === "darwin"
			? (["/usr/bin/open", ["-t", path]] as const)
			: process.platform === "win32"
				? (["notepad.exe", [path]] as const)
				: (["xdg-open", [path]] as const);
	await new Promise<void>((resolve, reject) => {
		const child = spawn(command, args, { stdio: "ignore", detached: true });
		child.once("error", () => reject(refused(messages.message("cantOpen", path))));
		child.once("spawn", () => {
			child.unref();
			resolve();
		});
	});
}

function parsed(json: string): unknown {
	try {
		return JSON.parse(json);
	} catch (error) {
		throw refused(messages.message("badJson", error instanceof Error ? error.message : ""));
	}
}

export default defineFacet((host) => {
	serveCalls(host);
	serveRegistry(host);
});
