// A tiny MCP server over stdio for the tests: two tools, and no dependency.
import { createInterface } from "node:readline";

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params } = JSON.parse(line);
	if (method === "initialize")
		send({
			id,
			result: {
				protocolVersion: params.protocolVersion,
				capabilities: { tools: {} },
				serverInfo: { name: "fixture", version: "1.0.0" },
			},
		});
	else if (method === "tools/list")
		send({
			id,
			result: {
				tools: ["echo", process.env.EXTRA_TOOL ?? "add", "three", "four", "five", "six", "seven"].map((name) => ({
					name,
					description: `The ${name} tool`,
					inputSchema: {
						type: "object",
						properties: {
							words: { type: "string", description: "What to say" },
							image: {},
							fail: { type: "boolean" },
						},
						required: name === "add" ? ["fail"] : [],
					},
				})),
			},
		});
	else if (method === "tools/call")
		send({
			id,
			result: params.arguments.fail
				? { isError: true, content: [{ type: "text", text: "It can't add that" }] }
				: params.arguments.image
					? {
							content: [
								{ type: "text", text: '{"width":1,"of":["a","b"]}' },
								{ type: "image", mimeType: "image/png", data: params.arguments.image },
							],
						}
					: { content: [{ type: "text", text: params.arguments.words ?? "" }] },
		});
	else if (id !== undefined) send({ id, result: {} });
});
