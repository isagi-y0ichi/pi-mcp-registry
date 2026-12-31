// The registry on the page: the MCP pane of a session, which holds all of it. No app and no tile.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PlugConnectIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { McpPane } from "./ids.ts";
import { messages } from "./messages.ts";
import { Pane } from "./pane.tsx";
import { paneRoute } from "./route.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: McpPane,
			title: messages.message("pane"),
			icon: PlugConnectIcon,
			component: Pane,
			route: paneRoute,
			// An open call and a filter stay while another view shows.
			keepMounted: true,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
