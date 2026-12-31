// The calls agents made to MCP servers, as the workers write them and the Pi's owners read them.
import {
	arr,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { mcpRegistryPlugin } from "./plugin.ts";

/** The most of a call's input or answer that is kept. */
export const KEPT_CHARS = 20_000;

/** The largest image kept, as base64 (3 MB of image), and how many of one answer's. */
export const IMAGE_CHARS = 4_000_000;
export const IMAGES_OF_CALL = 4;

/** An image an answer held: only the kinds a page draws as an image, never one that could run (SVG). */
export const CallImage = obj({
	type: oneOf("image/png", "image/jpeg", "image/webp", "image/gif"),
	data: str({ max: IMAGE_CHARS, pattern: "^[A-Za-z0-9+/=]*$" }),
});
export type CallImage = Static<typeof CallImage>;

const FIELDS = {
	/** The call's own id, unique in its session. */
	call: str({ min: 1, max: 300 }),
	/** The server's part of the tool's name (`partOf`). */
	server: str({ max: 100 }),
	tool: str({ max: 200 }),
	at: EpochMs,
	ms: int({ min: 0 }),
	/** `cut`: its session's worker ended before it answered. */
	status: oneOf("running", "ok", "error", "cut"),
	input: str({ max: KEPT_CHARS + 10 }),
	output: str({ max: KEPT_CHARS + 10 }),
};

export const CallRow = obj({ session: SessionId, ...FIELDS });
export type CallRow = Static<typeof CallRow>;
export const CallWrite = obj({ ...FIELDS, images: arr(CallImage, { max: IMAGES_OF_CALL }) });

export type CallWrite = Static<typeof CallWrite>;

const { input: INPUT, output: OUTPUT, ...SHORT } = FIELDS;
/** A call as the list carries it: what went in and came out is asked for when it is opened (`body`). */
export const CallLine = obj({ session: SessionId, ...SHORT });
export type CallLine = Static<typeof CallLine>;

/** How many of a server's newest calls the page lists. */
export const SHOWN = 1_000;

/** Server `server`'s newest calls, in every session, for the Pi's owners. */
export const McpCalls = mcpRegistryPlugin.remote("calls", {
	version: 3,
	params: { server: str({ min: 1, max: 100 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { calls: arr(CallLine) },
	methods: {
		body: method(
			obj({ session: SessionId, call: str({ max: 300 }) }),
			obj({ input: INPUT, output: OUTPUT, images: arr(CallImage) }),
		),
	},
});

/** Where a session's worker writes its calls: its own session's only. */
export const McpCallWriter = mcpRegistryPlugin.remote("call-writer", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		/** The worker started: what still ran is cut off. Answers whether the session's history was read before. */
		begin: method(undefined, obj({ known: oneOf("yes", "no") })),
		write: method(obj({ calls: arr(CallWrite, { max: 200 }) }), nul()),
	},
});
