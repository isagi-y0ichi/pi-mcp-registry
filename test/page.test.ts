// The pane as an owner uses it, in a whole page with a real session: servers pasted in and switched, one opened, its
// configuration read, its connection checked, and an agent's calls showing as they happen. `SHOTS`: a folder for shots.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";

import { installed } from "./installed.ts";

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const FIXTURE = fileURLToPath(new URL("./fixture-server.mjs", import.meta.url));

it("lists, switches, opens and traces a session's servers", { timeout: 110_000 }, async (test) => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "mcp-page-")));
	const page = await openPage(
		{
			plugins: [await installed(), TEST_MODEL_PROVIDER],
			as: owner,
			viewport: DESKTOP,
			ownServer: "its config files",
		},
		context,
	);
	test.after(async () => {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	});
	const { browser } = page;
	const shot = async (name: string) => {
		if (process.env.SHOTS) await browser.screenshot(join(process.env.SHOTS, `${name}.png`));
	};
	const has = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
	const says = (selector: string, words: string) =>
		`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(words)}) === true`;

	const by = await owner(page.server, context);
	const maker = { kind: "person" as const, person: by.person };
	const code =
		"await tools.mcp__fixture__echo({ words: 'hello', token: 'hush' }); " +
		"try { await tools.mcp__fixture__add({ fail: true }); } catch {} " +
		"for (let at = 0; at < 30; at++) await tools.mcp__fixture__echo(at === 29 ? { image: '" +
		PIXEL +
		"' } : { words: String(at) }); return 'ok';";
	const session = await page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const script = [callAnswer("codemode", { code }), "ANSWERED"];
		const provider = await testModelProvider(page.server, { workspace: pi, by, script }, context);
		const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as unknown as MachineId;
		const input = {
			model: { provider, model: "faux-1" as never, thinking: "off" as const },
			location: { kind: "folder" as const, location: { machine, folder: folder as never } },
		};
		return (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Work", input, by: maker }, ctx))
			.workspace;
	}, context);
	await page.open(`/at/w/${session}`);
	await browser.wait(has("[data-message]"));
	const here = String(await browser.evaluate("location.pathname + location.search"));
	await page.open(here.replace(/(\?|$)/, "/-/~side/isagi.mcp-registry.pane$1"));

	await browser.wait(has("[data-mcp-add]"));
	assert.equal(await browser.evaluate(`document.querySelectorAll("[data-mcp-pane] [role=tab]").length`), 0, "no tabs");
	await browser.click("[data-mcp-add]");
	await browser.wait(has("[data-mcp-paste]"));
	const servers = {
		fixture: { command: process.execPath, args: [FIXTURE] },
		sleeper: { command: process.execPath, args: [FIXTURE, "--token", "hush"], enabled: false },
		keyed: { command: process.execPath, args: [FIXTURE], env: { API_KEY: "hush", HOME: "${HOME}" } },
		webby: { url: "http://127.0.0.1:9/mcp", headers: { Authorization: "hush" } },
	};
	await browser.type("[data-mcp-paste]", JSON.stringify({ mcpServers: servers }));
	await browser.wait(has("[data-mcp-config=webby]"));
	await shot("1-paste");
	await browser.click("[data-mcp-add-now]");
	await browser.wait(says("[data-mcp-here=fixture]", "Running"));

	// Off for one on by default, on for one off by default, and back.
	const on = (name: string, is: boolean) => has(`[data-mcp-here=${name}][data-mcp-on="${is}"]`);
	await browser.click("[data-mcp-here=fixture] [role=switch]");
	await browser.wait(on("fixture", false));
	await browser.click("[data-mcp-here=fixture] [role=switch]");
	await browser.wait(on("fixture", true));

	const open = async (name: string) => {
		if (await browser.evaluate(has("[data-mcp-back]"))) await browser.click("[data-mcp-back]");
		await browser.wait(has("[data-mcp-search]"));
		await browser.click(`[data-mcp-here=${name}] button`);
		await browser.wait(has(`[data-mcp-page=${name}] [data-mcp-config=${name}]`));
	};
	await browser.wait(says("[data-mcp-here=fixture]", "Running"));
	await shot("2-list");
	await open("fixture");
	await browser.wait(says("[data-mcp-field=args]", FIXTURE));
	assert.match(
		String(await browser.evaluate(`document.querySelector("[data-mcp-open-file]").textContent`)),
		/mcp\.json$/,
	);
	await browser.click("[data-mcp-check]");
	await browser.wait(has("[data-mcp-outcome=ok]"));

	// An agent's script calls two tools: the failed one shows as failed, no secret in what they were given.
	await browser.type("[data-message]", "Call it");
	await browser.enter();
	await browser.wait(has("[data-mcp-paged=calls][data-mcp-total='32']"));
	await browser.wait(says("[data-mcp-paged=calls] [data-mcp-page-at]", "1 / 2"));
	await shot("3a-trace");
	const layout = () =>
		browser.evaluate(`JSON.stringify(["calls", "tools"].map((one) => {
			const at = document.querySelector("[data-mcp-paged=" + one + "]").getBoundingClientRect();
			const page = document.querySelector("[data-mcp-page]").getBoundingClientRect();
			return [Math.round(at.top - page.top), Math.round(at.height)];
		}))`);
	const listed =
		'[...document.querySelectorAll("[data-mcp-paged=tools] li code")].map((one) => one.textContent).join()';
	assert.equal(await browser.evaluate(listed), "echo,add,three,four,five");
	await browser.click("[data-mcp-paged=tools] [data-mcp-next]");
	await browser.wait(`${listed} === "six,seven"`);
	await browser.click("[data-mcp-paged=tools] [data-mcp-previous]");
	await browser.wait(says("[data-mcp-tool=echo]", "31 calls"));
	await browser.wait(says("[data-mcp-tool=add]", "1 call · 1 ⚠"));
	await browser.click("[data-mcp-tool=add] button");
	await browser.wait(says("[data-mcp-tool-body=add]", "fail* boolean"));
	await browser.wait(says("[data-mcp-tool-body=add]", "last used"));
	await browser.evaluate(`document.querySelector("[data-mcp-paged=tools]").scrollIntoView()`);
	await shot("3c-tools");
	await browser.click("[data-mcp-tool=add] button");
	await browser.wait(`!${has("[data-mcp-tool-body]")}`);
	const before = await layout();
	assert.equal(await browser.evaluate(`document.querySelectorAll("[data-mcp-call]").length`), 20);
	// The newest call is the first of the first page.
	await browser.click("[data-mcp-call]");
	await browser.wait(`document.querySelector("[data-mcp-body] img")?.naturalWidth === 1`);
	await browser.wait(says("[data-mcp-body] pre:last-of-type", '"width": 1'));
	await shot("3b-image");
	await browser.click("[data-mcp-call]");
	await browser.wait(`!${has("[data-mcp-body]")}`);
	await browser.click("[data-mcp-paged=calls] [data-mcp-next]");
	await browser.wait(has("[data-mcp-call=add][data-status=error]"));
	assert.equal(await browser.evaluate(`document.querySelectorAll("[data-mcp-call]").length`), 12);
	assert.equal(await layout(), before, "turning a page moves nothing");
	await browser.click("[data-mcp-call=add]");
	await browser.wait(says("[data-mcp-body=add]", "It can't add that"));
	await browser.evaluate(`[...document.querySelectorAll("[data-mcp-call]")].at(-1).click()`);
	await browser.wait(says("[data-mcp-body=echo]", "hello"));
	assert.equal(await browser.evaluate(says("[data-mcp-pane]", "hush")), false, "no secret shows");
	await shot("3-page");
	await browser.evaluate(`document.querySelector("[data-mcp-paged=calls]").scrollIntoView()`);
	await shot("4-calls");
	await open("sleeper");
	await browser.wait(`!${says("[data-mcp-page=sleeper]", "unning")}`);
	await browser.wait(says("[data-mcp-field='default enabled']", "false"));
	await shot("5-off");
	await open("keyed");
	await shot("6-env");
	await open("webby");
	await shot("7-issue");

	// A server added in the session alone, in no file, moved into Pi's file.
	await page.server.host.root(async (ctx) => {
		const input = { transport: { kind: "stdio" as const, command: process.execPath, args: [FIXTURE] } };
		await makeThing(
			await ctx.get(Things, {}),
			McpServerKind,
			{ workspace: session, name: "bleed", input, by: maker },
			ctx,
		);
	}, context);
	await browser.click("[data-mcp-back]");
	await browser.wait(says("[data-mcp-here=bleed]", "Running"));
	await open("bleed");
	await browser.click("[data-mcp-move]");
	const act = `[...document.querySelectorAll("button")].filter((one) => one.textContent === "Move to all sessions")`;
	await browser.wait(`${act}.length === 2`);
	await browser.evaluate(`${act}.at(-1).click()`);
	await browser.wait(has("[data-mcp-page=bleed] [data-mcp-open-file]"));
	await browser.wait(says("[data-mcp-page=bleed]", "Running"));
	await browser.size(PHONE);
	await shot("8-phone");
});
