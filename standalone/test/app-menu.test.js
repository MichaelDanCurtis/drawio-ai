// The menu bar inside a document's window (the logo's menu): a snapshot of the application menu,
// and a pick that runs the same item, only while it is still the one the page showed.
// Run from standalone/: node --test test/app-menu.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/ts");
const { displayKeys, snapshotMenu, invokeMenuItem } = require("../src/main/appMenu");

const item = (label, extra = {}) => ({ label, type: "normal", enabled: true, visible: true, checked: false, ...extra });
const sub = (label, items) => item(label, { type: "submenu", submenu: { items } });
const sep = () => item("", { type: "separator" });

test("shortcuts as the menu bar shows them", () => {
	assert.equal(displayKeys("CmdOrCtrl+Shift+N", true), "⌘⇧N");
	assert.equal(displayKeys("CmdOrCtrl+Alt+]", true), "⌘⌥]");
	assert.equal(displayKeys("CmdOrCtrl++", true), "⌘+");
	assert.equal(displayKeys("CmdOrCtrl+,", true), "⌘,");
	assert.equal(displayKeys("CmdOrCtrl+Shift+N", false), "Ctrl+Shift+N");
	assert.equal(displayKeys("Alt+F4", false), "Alt+F4");
});

test("the snapshot: labels, states, shortcuts and submenus, each at its place in the real menu; hidden items and stray separators left out", () => {
	const ran = [];
	const menu = [
		sub("OmniDraw", [item("Settings…", { accelerator: "CmdOrCtrl+," }), sep(), item("Quit")]),
		sub("&View", [
			sep(),
			item("Grid", { type: "checkbox", checked: true }),
			item("Secret", { visible: false }),
			sep(),
			sep(),
			item("Toggle Chat", { accelerator: "CmdOrCtrl+J", enabled: false }),
			sub("Empty", [item("Gone", { visible: false })]),
			sep(),
		]),
	];
	const s = snapshotMenu(menu, true);
	assert.deepEqual(s.map((n) => n.label), ["OmniDraw", "View"]);
	assert.deepEqual(s[0].submenu.map((n) => [n.label, n.type, n.keys]), [["Settings…", "normal", "⌘,"], ["", "separator", undefined], ["Quit", "normal", undefined]]);
	const view = s[1].submenu;
	assert.deepEqual(view.map((n) => n.label || "—"), ["Grid", "—", "Toggle Chat"]);
	assert.deepEqual(view[0], { path: [1, 1], label: "Grid", type: "checkbox", enabled: true, checked: true });
	assert.deepEqual(view[2].path, [1, 5]);
	assert.equal(view[2].enabled, false);
	assert.equal(ran.length, 0);
});

test("a pick runs that item, and only while it is still the one the page showed", () => {
	const ran = [];
	const click = (name) => (_e, win, wc) => ran.push([name, win, wc]);
	const menu = [
		sub("File", [item("New Diagram", { click: click("new") }), sep(), item("Print", { click: click("print"), enabled: false })]),
		sub("View", [sub("Panels", [item("Format", { click: click("format") })])]),
	];
	assert.equal(invokeMenuItem(menu, [0, 0], "New Diagram", "W", "C"), true);
	assert.deepEqual(ran, [["new", "W", "C"]]);
	assert.equal(invokeMenuItem(menu, [1, 0, 0], "Format"), true);
	// the menu was made again and something else is there now, or it is disabled, or not an item
	assert.equal(invokeMenuItem(menu, [0, 0], "Open…"), false);
	assert.equal(invokeMenuItem(menu, [0, 2], "Print"), false);
	assert.equal(invokeMenuItem(menu, [0, 1], ""), false);
	assert.equal(invokeMenuItem(menu, [1, 0], "Panels"), false);
	// whatever the page sends that is not a place in the menu
	for (const bad of [[], [9], [0, -1], [0.5], "0/0", null, [0, 0, 0, 0, 0, 0, 0, 0, 0]]) assert.equal(invokeMenuItem(menu, bad, "New Diagram"), false, JSON.stringify(bad));
	assert.equal(ran.length, 2);
});

test("a system item (quit, minimize, copy…) runs what it stands for, not its click; others run their click", () => {
	const { runMenuRole } = require("../src/main/appMenu");
	const ran = [];
	const actions = { quit: () => ran.push("quit"), hideOthers: () => ran.push("hideOthers"), copy: () => ran.push("copy") };
	assert.equal(runMenuRole("quit", actions), true);
	assert.equal(runMenuRole("hideothers", actions), true, "Electron's role names, either case");
	assert.equal(runMenuRole("toggleDevTools", actions), false);
	const clicked = [];
	const menu = [
		sub("Edit", [item("Copy", { role: "copy", click: () => clicked.push("copy click") }), item("Find", { click: () => clicked.push("find") })]),
		sub("Window", [item("Bring All to Front", { role: "front", click: () => clicked.push("front click") })]),
	];
	const role = (r) => runMenuRole(r, actions);
	assert.equal(invokeMenuItem(menu, [0, 0], "Copy", undefined, undefined, role), true);
	assert.equal(invokeMenuItem(menu, [0, 1], "Find", undefined, undefined, role), true);
	// (a role with no action here falls back to the item's own click)
	assert.equal(invokeMenuItem(menu, [1, 0], "Bring All to Front", undefined, undefined, role), true);
	assert.deepEqual(ran, ["quit", "hideOthers", "copy"]);
	assert.deepEqual(clicked, ["find", "front click"]);
});
