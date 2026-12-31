// The plugin as an install has it: without its dev dependencies, whose own Pi Roam a real server would not take.

import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = fileURLToPath(new URL("../", import.meta.url));

/** A copy of the plugin to load on a test server. */
export async function installed(): Promise<string> {
	const root = join(await mkdtemp(join(tmpdir(), "mcp-registry-plugin-")), "pi-mcp-registry");
	await cp(SOURCE, root, { recursive: true, filter: (from) => !/node_modules|\/\.git$|\/test$/.test(from) });
	return root;
}
