/**
 * The menu bar inside a document's window: clicking the logo shows the same menus as the Mac's menu
 * bar (OmniDraw, File, Edit, View, Arrange, Extras, Shapes, Agent, Map, Window, Help), drawn by the
 * page (ui/appmenu.js). The page gets a snapshot of the application menu as it is now, and a pick
 * runs that very menu item, so the two never differ: what is disabled or ticked in one is in the other.
 *
 * Plain functions over Electron's Menu and MenuItem (the tests pass stand-ins).
 */

export interface AppMenuNode {
	/** Where the item is in the menu: an index at each level. */
	path: number[];
	label: string;
	type: "normal" | "separator" | "submenu" | "checkbox" | "radio";
	enabled: boolean;
	checked?: boolean;
	/** The shortcut as the Mac shows it (⌘⇧N), when it has one. */
	keys?: string;
	submenu?: AppMenuNode[];
}

/** What a menu item has that the snapshot reads (Electron's MenuItem has all of it). */
export interface MenuItemLike {
	label: string;
	type: string;
	enabled: boolean;
	visible: boolean;
	checked: boolean;
	/** A system item (quit, minimize, copy…): the Mac's menu bar runs these natively, not through click. */
	role?: string | null;
	accelerator?: string | null;
	submenu?: { items: MenuItemLike[] } | null;
	click?: (event: unknown, focusedWindow?: unknown, focusedWebContents?: unknown) => void;
}

const MAC_KEYS: Record<string, string> = {
	cmdorctrl: "⌘", commandorcontrol: "⌘", cmd: "⌘", command: "⌘", ctrl: "⌃", control: "⌃", alt: "⌥", option: "⌥", shift: "⇧", super: "⌘", meta: "⌘",
	plus: "+", space: "Space", tab: "⇥", backspace: "⌫", delete: "⌦", return: "↩", enter: "↩", escape: "⎋", esc: "⎋",
	up: "↑", down: "↓", left: "←", right: "→", pageup: "⇞", pagedown: "⇟", home: "↖", end: "↘",
};
const OTHER_KEYS: Record<string, string> = { cmdorctrl: "Ctrl", commandorcontrol: "Ctrl", cmd: "Ctrl", command: "Ctrl", control: "Ctrl", option: "Alt", super: "Win", meta: "Win" };

/** "CmdOrCtrl+Shift+N" as the menu bar shows it: ⌘⇧N on a Mac, Ctrl+Shift+N elsewhere. */
export function displayKeys(accelerator: string, mac = process.platform === "darwin"): string {
	const parts = accelerator.split("+").filter(Boolean);
	// ("CmdOrCtrl+Plus" and "CmdOrCtrl++" both mean the plus key)
	if (accelerator.endsWith("++")) parts.push("+");
	const name = (p: string) => {
		const k = p.toLowerCase();
		if (mac) return MAC_KEYS[k] ?? (p.length === 1 ? p.toUpperCase() : p);
		return OTHER_KEYS[k] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1));
	};
	return mac ? parts.map(name).join("") : parts.map(name).join("+");
}

/** The menu as the page draws it (hidden items left out; each keeps its place in the real menu). */
export function snapshotMenu(items: MenuItemLike[], mac = process.platform === "darwin", at: number[] = []): AppMenuNode[] {
	const out: AppMenuNode[] = [];
	items.forEach((item, i) => {
		if (item.visible === false) return;
		const path = [...at, i];
		if (item.type === "separator") {
			// (no separator first, last or twice in a row)
			if (out.length && out[out.length - 1].type !== "separator") out.push({ path, label: "", type: "separator", enabled: false });
			return;
		}
		const sub = item.submenu?.items;
		const node: AppMenuNode = {
			path,
			// (an & in a label marks its access key on Windows: it is not shown)
			label: String(item.label ?? "").replace(/&(.)/g, "$1"),
			type: sub ? "submenu" : item.type === "checkbox" || item.type === "radio" ? item.type : "normal",
			enabled: item.enabled !== false,
		};
		if (node.type === "checkbox" || node.type === "radio") node.checked = !!item.checked;
		if (item.accelerator) node.keys = displayKeys(String(item.accelerator), mac);
		if (sub) {
			node.submenu = snapshotMenu(sub, mac, path);
			if (!node.submenu.length) return;
		}
		out.push(node);
	});
	while (out.length && out[out.length - 1].type === "separator") out.pop();
	return out;
}

/**
 * Runs the item at `path` in the menu as it is now, if it is still the one the page showed (same
 * label, still enabled): the menu bar is made again as the document changes, and a click from a
 * snapshot taken a moment ago must not run something else. True when it ran.
 */
export function invokeMenuItem(items: MenuItemLike[], path: unknown, label: unknown, focusedWindow?: unknown, focusedWebContents?: unknown, role?: (role: string) => boolean): boolean {
	if (!Array.isArray(path) || !path.length || path.length > 8 || !path.every((n) => Number.isInteger(n) && n >= 0)) return false;
	let list: MenuItemLike[] | undefined = items;
	let item: MenuItemLike | undefined;
	for (const [depth, i] of (path as number[]).entries()) {
		item = list?.[i];
		if (!item || item.visible === false || item.enabled === false) return false;
		list = depth < path.length - 1 ? item.submenu?.items : undefined;
	}
	if (!item || item.type === "separator" || item.submenu || typeof item.click !== "function") return false;
	if (String(item.label ?? "").replace(/&(.)/g, "$1") !== label) return false;
	// a system item: run what it stands for (on a Mac, Electron leaves these to the native menu bar, and a
	// click from here would do nothing); anything else, its own click
	if (item.role && role?.(String(item.role))) return true;
	item.click(undefined, focusedWindow, focusedWebContents);
	return true;
}

/** Runs a system item's action from `actions` (Electron's role names; lower-case alike). False when it has none here. */
export function runMenuRole(role: string, actions: Record<string, () => unknown>): boolean {
	const key = Object.keys(actions).find((k) => k.toLowerCase() === role.toLowerCase());
	if (!key) return false;
	actions[key]();
	return true;
}
