import type { BaseWindow, WebContents } from "electron";

/**
 * Tells the pages of `win` whether it is the window in front (focused), as each one loads and
 * whenever that changes: behind other windows their dot animations stand still (preload/front.ts).
 */
export function tellFront(win: BaseWindow, pages: WebContents[]): void {
	const tell = (wc: WebContents) => {
		if (!win.isDestroyed() && !wc.isDestroyed()) wc.send("window:front", win.isFocused());
	};
	const all = () => pages.forEach(tell);
	win.on("focus", all);
	win.on("blur", all);
	for (const wc of pages) wc.on("did-finish-load", () => tell(wc));
}
