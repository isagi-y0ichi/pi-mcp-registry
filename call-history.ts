// Calls of MCP servers as a transcript kept them, and how a call's input and answer are kept. Pure, on the worker.
import { checkValue, type EpochMs } from "@earendil-works/pi-roam/v1";
import { CODEMODE_TOOL_NAME, type Message } from "@earendil-works/pi-roam/v1/worker";
import { CallImage, type CallWrite, IMAGES_OF_CALL, KEPT_CHARS } from "./calls-contract.ts";
import { calledTool, isObject, maskedValue } from "./config.ts";

const kept = (text: string): string => (text.length > KEPT_CHARS ? `${text.slice(0, KEPT_CHARS)}…` : text);
export const inputOf = (value: unknown): string => kept(JSON.stringify(maskedValue(value), null, 2) ?? "");

/** The text of a result's parts. */
export function outputOf(parts: unknown): string {
	if (!Array.isArray(parts)) return typeof parts === "string" ? kept(parts) : "";
	return kept(
		parts.flatMap((part) => (isObject(part) && typeof part.text === "string" ? [part.text] : [])).join("\n"),
	);
}

/** The images of a result's parts that are kept (`CallImage`). */
export function imagesOf(parts: unknown): CallImage[] {
	if (!Array.isArray(parts)) return [];
	const images = parts.flatMap((part) => {
		if (!isObject(part) || part.type !== "image") return [];
		const image = { type: part.mimeType, data: part.data };
		return checkValue(CallImage, image) === undefined ? [image as CallImage] : [];
	});
	return images.slice(0, IMAGES_OF_CALL);
}

/** The calls of `messages` answered before `until`: the model's own, and those its scripts made. */
export function callsIn(messages: readonly Message[], until: number): CallWrite[] {
	const found: CallWrite[] = [];
	const inputs = new Map<string, unknown>();
	for (const message of messages)
		if (message.role === "assistant")
			for (const part of message.content) if (part.type === "toolCall") inputs.set(part.id, part.arguments);
	for (const message of messages) {
		if (message.role !== "toolResult" || message.timestamp >= until) continue;
		const ms = Math.round(message.durationMs ?? 0);
		const from = message.timestamp - ms;
		const called = calledTool(message.toolName);
		if (called !== undefined)
			found.push({
				call: message.toolCallId,
				...called,
				at: from as EpochMs,
				ms,
				status: message.isError ? "error" : "ok",
				input: inputOf(inputs.get(message.toolCallId) ?? {}),
				output: outputOf(message.content),
				images: imagesOf(message.content),
			});
		// A script's calls keep their duration only: laid one after another from its start.
		let at = from;
		nestedOf(message).forEach((nested, index) => {
			const took = Math.round(nested.ms);
			const inner = calledTool(nested.name);
			if (inner !== undefined)
				found.push({
					call: `${message.toolCallId}:${index}`,
					...inner,
					at: at as EpochMs,
					ms: took,
					status: nested.status,
					input: nested.input,
					output: nested.error,
					images: [],
				});
			at += took;
		});
	}
	return found;
}

type Nested = { name: string; ms: number; status: CallWrite["status"]; input: string; error: string };

/** The calls a result says its tool made: as recorded, else as code mode's details list them (stored data, by shape). */
function nestedOf(message: Extract<Message, { role: "toolResult" }>): Nested[] {
	const details: unknown = message.details;
	const listed: unknown =
		message.nestedCalls?.calls ??
		(message.toolName === CODEMODE_TOOL_NAME && isObject(details) ? details.calls : undefined);
	if (!Array.isArray(listed)) return [];
	return listed.filter(isObject).map((call) => ({
		name: String(call.name ?? ""),
		ms: typeof call.durationMs === "number" ? call.durationMs : 0,
		status: call.status === "ok" ? "ok" : call.status === "error" ? "error" : "cut",
		input: typeof call.args === "string" ? kept(call.args) : inputOf(call.arguments ?? {}),
		error: typeof call.error === "string" ? kept(call.error) : "",
	}));
}
