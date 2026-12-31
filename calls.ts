// The calls' store on the server: a row per call, kept 30 days, written by the sessions' workers and read by the owners.
import {
	allow,
	and,
	arr,
	bool,
	constant,
	deny,
	EpochMs,
	epochNow,
	epochPlus,
	eq,
	type FacetHost,
	int,
	lt,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import {
	CallImage,
	CallLine,
	type CallRow,
	CallWrite,
	IMAGES_OF_CALL,
	McpCalls,
	McpCallWriter,
	SHOWN,
} from "./calls-contract.ts";
import { mcpRegistryPlugin } from "./plugin.ts";

const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

const Calls = mcpRegistryPlugin.table("calls", {
	version: 1,
	columns: {
		session: SessionId,
		call: str(),
		server: str(),
		tool: str(),
		at: EpochMs,
		ms: int(),
		status: str<CallRow["status"]>(),
		input: str(),
		output: str(),
	},
	key: ["session", "call"],
	indexes: { by_server: ["server", "at"], by_time: ["at"], by_status: ["session", "status"] },
});

/** The images calls answered with, apart from the calls: the newest `KEPT_IMAGES` of all sessions'. */
const Images = mcpRegistryPlugin.table("images", {
	version: 1,
	columns: {
		session: SessionId,
		call: str(),
		number: int(),
		at: EpochMs,
		type: str<CallImage["type"]>(),
		data: str(),
	},
	key: ["session", "call", "number"],
	indexes: { by_time: ["at"] },
});
const KEPT_IMAGES = 200;

/** The sessions whose history from before this plugin was read. */
const Known = mcpRegistryPlugin.table("known", {
	version: 1,
	columns: { session: SessionId, at: EpochMs },
	key: ["session"],
	indexes: { by_time: ["at"] },
});

/** Every call, and the sessions read: the one owner of both tables. It checks no caller. */
const CallStore = mcpRegistryPlugin.local("call-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(CallLine, { ofServer: obj({ server: str() }) }),
		begin: method(obj({ session: SessionId }), bool()),
		body: method(
			obj({ session: SessionId, call: str() }),
			obj({ input: str(), output: str(), images: arr(CallImage) }),
		),
		write: method(obj({ session: SessionId, calls: arr(CallWrite) }), nul()),
	},
});

export function serveCalls(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CallStore, (_params, self) => {
		const calls = self.table(Calls);
		const known = self.table(Known);
		const images = self.table(Images);
		return {
			rows: self.queries(
				calls,
				{
					map: ({ input: _input, output: _output, ...line }) => line,
					reads: ["session", "call", "server", "tool", "at", "ms", "status"],
				},
				{
					ofServer: ({ server }: { server: string }) =>
						query(Calls)
							.where((row) => eq(row.server, server))
							.orderBy((row) => row.at, "desc"),
				},
			),
			begin: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const old = epochPlus(epochNow(), -KEPT_MS);
					tx.deleteWhere(calls, (row) => lt(row.at, old));
					tx.deleteWhere(images, (row) => lt(row.at, old));
					const running = query(Calls).where((row) => and(eq(row.session, session), eq(row.status, "running")));
					for (const { call } of (await tx.page(calls, running, 500)).items)
						tx.update(calls, { session, call }, { status: "cut" });
					const before = await tx.get(known, { session });
					if (before === undefined) tx.put(known, { session, at: epochNow() });
					return before !== undefined;
				}, ctx),
			body: ({ session, call }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(calls, { session, call });
					const held = query(Images)
						.where((image) => and(eq(image.session, session), eq(image.call, call)))
						.orderBy((image) => image.number, "asc");
					return {
						input: row?.input ?? "",
						output: row?.output ?? "",
						images: (await tx.page(images, held, IMAGES_OF_CALL)).items.map(({ type, data }) => ({ type, data })),
					};
				}, ctx),
			write: ({ session, calls: written }, ctx) =>
				self.tx(async (tx) => {
					let pictured = false;
					for (const { images: shown, ...row } of written) {
						const had = await tx.get(calls, { session, call: row.call });
						// An answer keeps the start its call was written with.
						const at = had?.at ?? row.at;
						tx.put(calls, { session, ...row, at });
						shown.forEach((image, number) => {
							tx.put(images, { session, call: row.call, number, at, ...image });
							pictured = true;
						});
					}
					if (pictured) {
						const newest = query(Images).orderBy((image) => image.at, "desc");
						const { items } = await tx.page(images, newest, KEPT_IMAGES + 50);
						for (const { session: of, call, number } of items.slice(KEPT_IMAGES))
							tx.delete(images, { session: of, call, number });
					}
					return null;
				}, ctx),
		};
	});
	host.serve(
		McpCalls,
		({ server }, _principal, _admitted, self) => {
			const store = self.get(CallStore, {});
			const rows = self.liveQuery(store.rows.ofServer, { server }, { first: SHOWN });
			return {
				calls: self.derive([rows], ([{ rows: shown }]) => [...shown]),
				body: (call, ctx) => store.body(call, ctx),
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		McpCallWriter,
		(_params, _principal, { session }, self) => {
			const store = self.get(CallStore, {});
			return {
				begin: async (ctx) => ({ known: (await store.begin({ session }, ctx)) ? "yes" : "no" }),
				write: ({ calls }, ctx) => store.write({ session, calls }, ctx),
			};
		},
		{
			// Its session is the worker's own, from its link: it writes no other's calls.
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("mcp registry: only a session's worker writes its calls"),
				),
		},
	);
}
