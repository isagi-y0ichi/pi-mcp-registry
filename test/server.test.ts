// The registry on a real server: files written and followed, a real handshake, and Pi's own servers following along.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { owner, person, refused, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type Listing, McpRegistry } from "../contract.ts";

import { installed } from "./installed.ts";

const FIXTURE = fileURLToPath(new URL("./fixture-server.mjs", import.meta.url));
let t: TestServer;
before(async () => {
	t = await testServer({ plugins: [await installed()] }, context);
});
after(() => t?.close(context));

async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(await owner(t, context), context)).root(fn, context);
}
const pathOf = (listing: Listing, scope: string) => listing.files.find((file) => file.scope === scope)?.path ?? "";

it("adds, checks, switches, moves and removes servers, keeping what else a file holds", async () => {
	await asOwner(async (ctx) => {
		const registry = await ctx.get(McpRegistry, {});
		const listing = await until(registry.listing, () => true, within("the listing", ctx));
		const shared = pathOf(listing, "shared");
		const session = pathOf(listing, "session");
		assert.notEqual(shared, session);
		const entry = { command: process.execPath, args: [FIXTURE] };
		const added = await registry.add(
			{ json: JSON.stringify({ one: entry, two: { ...entry, env: { EXTRA_TOOL: "sub" } } }), enabled: true },
			ctx,
		);
		assert.deepEqual(added, { added: ["one", "two"], taken: [] });
		assert.deepEqual(JSON.parse(await readFile(shared, "utf8")), { mcpServers: { one: entry } });
		const shown = await until(registry.listing, (now) => now.servers.length === 2, within("both", ctx));
		assert.equal(shown.servers.find((row) => row.name === "two")?.scope, "session");

		const check = await registry.check({ scope: "session", name: "two" }, ctx);
		assert.equal(check.outcome, "ok", JSON.stringify(check));
		assert.deepEqual(
			check.tools.slice(0, 2).map((tool) => tool.name),
			["echo", "sub"],
		);

		await registry.setEnabled({ scope: "shared", name: "one", enabled: false }, ctx);
		assert.equal(JSON.parse(await readFile(shared, "utf8")).mcpServers.one.enabled, false);
		await registry.setEnabled({ scope: "shared", name: "one", enabled: true }, ctx);
		assert.deepEqual(JSON.parse(await readFile(shared, "utf8")).mcpServers.one, entry);

		const moved = await registry.save(
			{ scope: "shared", name: "one", to: "uno", json: JSON.stringify({ ...entry, env: { A: "1" } }) },
			ctx,
		);
		assert.deepEqual(moved, { scope: "session", name: "uno" });
		await refused(
			registry.save({ scope: "session", name: "uno", to: "two", json: JSON.stringify(entry) }, ctx),
			"invalid",
			"nameTaken",
		);
		await registry.remove({ scope: "session", name: "uno" }, ctx);
		assert.deepEqual(Object.keys(JSON.parse(await readFile(session, "utf8")).mcpServers), ["two"]);

		// An edit by hand shows, and a broken file is never written over.
		await mkdir(dirname(shared), { recursive: true });
		await writeFile(shared, "{ broken");
		await until(registry.listing, (now) => now.files[0]?.problem === "json", within("the problem", ctx));
		await refused(registry.add({ json: JSON.stringify({ x: entry }), enabled: true }, ctx), "invalid", "fileBroken");
		assert.equal(await readFile(shared, "utf8"), "{ broken");
	});
});

it("says which step failed", async () => {
	await asOwner(async (ctx) => {
		const registry = await ctx.get(McpRegistry, {});
		const json = JSON.stringify({ gone: { command: "no-such-program", env: { A: "1" } } });
		await registry.add({ json, enabled: false }, ctx);
		const check = await registry.check({ scope: "session", name: "gone" }, ctx);
		assert.deepEqual(
			check.steps.map((step) => step.state),
			["failed", "skipped", "skipped"],
		);
	});
});

it("lets nobody but an owner in", async () => {
	const ann = await person(t, { name: "Ann" }, context);
	const client = await t.client(ann, context);
	await assert.rejects(
		client.root(
			async (ctx) => (await ctx.get(McpRegistry, {})).check({ scope: "shared", name: "one" }, ctx),
			context,
		),
	);
});
