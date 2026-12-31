// The registry's contract: the mcp.json files' servers as rows, and what an owner may do with them. Values that may be
// secret (environment values, headers, tokens in arguments or addresses) never travel in a row: only `reveal` answers
// an entry as written.
import {
	arr,
	bool,
	int,
	lit,
	method,
	nul,
	obj,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { McpServerId } from "@earendil-works/pi-roam/v1/mcp";
import { mcpRegistryPlugin } from "./plugin.ts";

/**
 * Which file an entry is in. `shared`: this Pi's own mcp.json (one connection the whole Pi uses, a session may turn it
 * off). `session`: ~/.config/pi/mcp.json (a program of its own per session; the one that takes `env`).
 */
export const Scope = union([lit("shared"), lit("session")]);
export type Scope = Static<typeof Scope>;

/** Why Pi doesn't load an entry as written (`""`: it does). The page has the words. */
export const Issue = union([
	lit(""),
	lit("shape"),
	lit("name"),
	lit("target"),
	lit("sse"),
	lit("headers"),
	lit("oauth"),
	lit("env"),
	lit("credentials"),
	lit("variable"),
	lit("folder"),
	lit("placement"),
	lit("invalid"),
]);
export type Issue = Static<typeof Issue>;

/** An environment variable: its value written in the file, or taken over from the machine (`"NAME": "${NAME}"`). */
export const EnvRow = obj({ name: str(), from: union([lit("file"), lit("machine")]) });

/** One entry of a file, taken apart to be shown. `json` is the entry with every value that may be secret masked. */
export const ServerRow = obj({
	scope: Scope,
	name: str(),
	enabled: bool(),
	kind: union([lit("program"), lit("address"), lit("unknown")]),
	command: str(),
	args: arr(str()),
	folder: str(),
	/** The folder the program is found in, where the entry names one (`withPath`); `""`: Pi's own PATH. */
	path: str(),
	url: str(),
	env: arr(EnvRow),
	headers: arr(str()),
	note: str(),
	more: arr(str()),
	issue: Issue,
	json: str(),
});
export type ServerRow = Static<typeof ServerRow>;

/** One of the two files. `problem`: why it can't be read (nothing is written to it then). */
export const FileRow = obj({ scope: Scope, path: str(), exists: bool(), problem: str() });
export type FileRow = Static<typeof FileRow>;

export const Listing = obj({ files: arr(FileRow), servers: arr(ServerRow) });
export type Listing = Static<typeof Listing>;

/** One step of a check, in order: find the program (or reach the address), shake hands, list the tools. */
export const CheckStep = obj({
	step: union([lit("find"), lit("handshake"), lit("tools")]),
	state: union([lit("ok"), lit("failed"), lit("skipped")]),
	ms: int({ min: 0 }),
	detail: str(),
});

/** What a check found. `signIn`: the server answers, and wants a person to sign in first. */
export const CheckResult = obj({
	outcome: union([lit("ok"), lit("signIn"), lit("failed")]),
	steps: arr(CheckStep),
	server: str(),
	protocol: str(),
	tools: arr(obj({ name: str(), description: str() })),
	output: str(),
	/** Where the program is, when it isn't on Pi's PATH: `usePath` makes the entry find it there. */
	elsewhere: str(),
	at: int({ min: 0 }),
});
export type CheckResult = Static<typeof CheckResult>;

/** One input or output of a tool, as its schema says. */
export const ToolField = obj({ name: str(), type: str(), required: bool(), description: str() });
export type ToolField = Static<typeof ToolField>;

/** What a tool takes and gives (`gives` empty: its server doesn't say). */
export const ToolSpec = obj({ takes: arr(ToolField), gives: arr(ToolField) });
export type ToolSpec = Static<typeof ToolSpec>;

const Key = obj({ scope: Scope, name: str({ min: 1, max: 200 }) });
const Text = str({ max: 500_000 });

/** What an add did: the names written, and those left out because the name is taken. */
export const Added = obj({ added: arr(str()), taken: arr(str()) });

/** The registry, for the Pi's owners: the files hold programs that run on this machine, and secrets. */
export const McpRegistry = mcpRegistryPlugin.remote("registry", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { listing: Listing },
	methods: {
		/** Sets an entry's default: `"enabled"` in its file. */
		setEnabled: method(obj({ scope: Scope, name: str({ min: 1, max: 200 }), enabled: bool() }), nul()),
		/** The entry as written, secrets included. */
		reveal: method(Key, str()),
		/** Replaces entry `name` by `json`, renamed to `to`; answers where it is now (an `env` moves it to `session`). */
		save: method(
			obj({ scope: Scope, name: str({ min: 1, max: 200 }), to: str({ min: 1, max: 200 }), json: Text }),
			Key,
		),
		remove: method(Key, nul()),
		/** Makes an entry find its program in the folder it is in, outside Pi's PATH. */
		usePath: method(Key, nul()),
		/** Adds the servers of `json` (an `mcpServers` object's entries by name); a name in use is left as it is. */
		add: method(obj({ json: Text, enabled: bool() }), Added),
		/** Connects to an entry once, as Pi would, and closes it again. */
		check: method(Key, CheckResult),
		/** What tool `tool` of server `thing` takes and gives: Pi hands its schemas to agents only, so the server reads them. */
		tool: method(obj({ workspace: WorkspaceId, thing: McpServerId, tool: str({ max: 1_024 }) }), ToolSpec),
		/** Opens `scope`'s file in this machine's text editor. */
		openFile: method(obj({ scope: Scope }), nul()),
	},
});
