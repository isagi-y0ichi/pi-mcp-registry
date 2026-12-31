// The pane's piece of the address: the list, or a server opened from it, by name.
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

export type Spot = { readonly server?: string };

export const paneRoute: RouteShape<Spot> = {
	parse: ([server, ...rest]) =>
		rest.length > 0 ? undefined : { value: server === undefined ? {} : { server }, inner: [] },
	format: ({ server }) => (server === undefined ? [] : [server]),
};
