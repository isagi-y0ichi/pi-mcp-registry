// A section of a server's page: its title with a count, folding, and its items a page at a time. The page's buttons stand
// beside the title, and the section keeps the height of its tallest page, so turning one moves nothing.
import { IconButton } from "@earendil-works/elanor-react";
import { ChevronLeftIcon, ChevronRightIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./registry.module.css";

export function Paged<T>({
	name,
	title,
	items,
	size,
	more,
	children,
}: {
	/** What tests and probes find it by. */
	readonly name: string;
	readonly title: string;
	readonly items: readonly T[];
	/** How many items a page shows. */
	readonly size: number;
	/** Whether there are more items than these. */
	readonly more?: boolean;
	readonly children: (page: readonly T[]) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(true);
	const [asked, setPage] = useState(0);
	const pages = Math.max(1, Math.ceil(items.length / size));
	const page = Math.min(asked, pages - 1);
	const shown = useMemo(() => items.slice(page * size, (page + 1) * size), [items, page, size]);
	const body = useRef<HTMLDivElement>(null);
	const turn = (to: number) => {
		// Held from the page left, but for what was opened in it: the next is never shorter than a page of closed rows.
		const now = body.current;
		if (now !== null) {
			let opened = 0;
			for (const one of now.querySelectorAll<HTMLElement>("[data-mcp-opened]")) opened += one.offsetHeight;
			now.style.minBlockSize = `${now.offsetHeight - opened}px`;
		}
		setPage(to);
	};
	// Another width lays the items out anew: the height kept is no longer theirs.
	useLayoutEffect(() => {
		const now = body.current;
		if (now === null) return;
		let width = now.offsetWidth;
		const observer = new ResizeObserver(() => {
			if (now.offsetWidth === width) return;
			width = now.offsetWidth;
			now.style.minBlockSize = "";
		});
		observer.observe(now);
		return () => observer.disconnect();
	}, []);
	return (
		<section className={styles.paged} data-mcp-paged={name} data-mcp-total={items.length}>
			<div className={styles.pagedHead}>
				<button aria-expanded={open} className={styles.pagedTitle} onClick={() => setOpen(!open)} type="button">
					<ChevronRightIcon />
					{title}
					<span className={styles.secondary}>
						{items.length}
						{more === true ? "+" : ""}
					</span>
				</button>
				{pages === 1 || !open ? null : (
					<nav aria-label={title} className={styles.pager}>
						<IconButton
							aria-label={t("previous")}
							data-mcp-previous=""
							disabled={page === 0}
							onClick={() => turn(page - 1)}
						>
							<ChevronLeftIcon />
						</IconButton>
						<span data-mcp-page-at="">
							{page + 1} / {pages}
						</span>
						<IconButton
							aria-label={t("next")}
							data-mcp-next=""
							disabled={page === pages - 1}
							onClick={() => turn(page + 1)}
						>
							<ChevronRightIcon />
						</IconButton>
					</nav>
				)}
			</div>
			<div hidden={!open} ref={body}>
				{children(shown)}
			</div>
		</section>
	);
}
