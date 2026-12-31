// What a tool takes and gives, read from its JSON Schemas into fields to show. The schemas are the server's words, so
// every part is checked as it is read. Pure.
import { isObject } from "./config.ts";
import type { ToolField } from "./contract.ts";

/** A schema's type in a word or two: `string`, `string[]`, its choices, `any` when it says nothing. */
function typeOf(schema: unknown, depth = 0): string {
	if (!isObject(schema) || depth > 3) return "any";
	if (Array.isArray(schema.enum)) return schema.enum.map((one) => JSON.stringify(one)).join(" | ");
	if (schema.const !== undefined) return JSON.stringify(schema.const);
	const either = [schema.anyOf, schema.oneOf].find(Array.isArray);
	if (Array.isArray(either)) return [...new Set(either.map((one) => typeOf(one, depth + 1)))].join(" | ");
	if (Array.isArray(schema.type)) return schema.type.map(String).join(" | ");
	if (schema.type === "array") {
		const items = typeOf(schema.items, depth + 1);
		return items.includes(" ") ? `(${items})[]` : `${items}[]`;
	}
	return typeof schema.type === "string" ? schema.type : "any";
}

/** The fields of an object schema, the required ones first; none for another schema. */
export function fieldsOf(schema: unknown): ToolField[] {
	if (!isObject(schema) || !isObject(schema.properties)) return [];
	const required = new Set(Array.isArray(schema.required) ? schema.required : []);
	const fields = Object.entries(schema.properties).map(([name, one]) => ({
		name,
		type: typeOf(one).slice(0, 300),
		required: required.has(name),
		description: isObject(one) && typeof one.description === "string" ? one.description.slice(0, 1_000) : "",
	}));
	return fields.sort((a, b) => Number(b.required) - Number(a.required));
}
