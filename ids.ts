// The pane's name on the page: its token, whose value is where in it the person is.
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { Spot } from "./route.ts";

export const McpPane = plugin("isagi.mcp-registry").sidePart<Spot>("pane");
