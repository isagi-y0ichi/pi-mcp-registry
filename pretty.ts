// JSON laid out over lines without parsing it, so an answer cut in the middle, or one with words after its JSON, reads
// as well as a whole one. Pure.

const STEP = "  ";

/** `text` with its leading JSON laid out; whatever follows it, and a text that isn't JSON, is left as it is. */
export function laidOut(text: string): { readonly code: string; readonly language: "json" | undefined } {
	const source = text.trimStart();
	if (!/^(\{\s*("|\}|$)|\[)/.test(source)) return { code: text, language: undefined };
	let out = "";
	let depth = 0;
	const line = () => `\n${STEP.repeat(depth)}`;
	for (let at = 0; at < source.length; at++) {
		const char = source[at] ?? "";
		if (char === '"') {
			let end = at + 1;
			while (end < source.length && source[end] !== '"') end += source[end] === "\\" ? 2 : 1;
			out += source.slice(at, end + 1);
			at = end;
		} else if (char === "{" || char === "[") {
			const close = char === "{" ? "}" : "]";
			const next = /\S/.exec(source.slice(at + 1));
			if (next?.[0] === close) {
				out += char + close;
				at += 1 + next.index;
			} else {
				depth++;
				out += char + line();
			}
		} else if (char === "}" || char === "]") {
			depth = Math.max(0, depth - 1);
			out += line() + char;
		} else if (char === ",") out += char + line();
		else if (char === ":") out += ": ";
		else if (!/\s/.test(char)) out += char;
		if (depth === 0 && (char === "}" || char === "]" || out.endsWith("{}") || out.endsWith("[]")))
			return { code: out + source.slice(at + 1).trimEnd(), language: "json" };
	}
	return { code: out, language: "json" };
}
