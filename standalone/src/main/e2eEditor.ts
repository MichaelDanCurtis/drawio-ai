// End-to-end: what the editor and the app do while a large diagram is edited, pointed at, clicked
// and zoomed (the work that runs on every edit, move and frame). Part of the plain run.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { DiagramWindow } from "./diagramWindow";
import type { StaticServer } from "./staticServer";

/** A diagram of `pages` pages with `perPage` shapes each (no maps, no notes). */
function largeDiagram(pages: number, perPage: number): string {
	const page = (p: number) => {
		const cells = [`<mxCell id="0"/>`, `<mxCell id="1" parent="0"/>`];
		for (let i = 0; i < perPage; i++)
			cells.push(`<mxCell id="p${p}-${i}" value="Shape ${i}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${(i % 50) * 140}" y="${Math.floor(i / 50) * 90}" width="120" height="60" as="geometry"/></mxCell>`);
		return `<diagram id="page-${p}" name="Page ${p + 1}"><mxGraphModel><root>${cells.join("")}</root></mxGraphModel></diagram>`;
	};
	return `<mxfile>${Array.from({ length: pages }, (_, p) => page(p)).join("")}</mxfile>`;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runEditorWork(server: StaticServer, log: (k: string, v: unknown) => void): Promise<void> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omnidraw-large-"));
	const file = path.join(dir, "Large.drawio");
	fs.writeFileSync(file, largeDiagram(3, 1500));
	const w = await DiagramWindow.open(server, file);
	await w.whenLoaded();
	await pause(1500);
	const ed = w.editorView.webContents;
	const js = <T>(code: string): Promise<T> => ed.executeJavaScript(code);
	try {
		// ----- pages: which of them the editor has decoded, with only the first one shown -----
		const decoded = () => js<number>(`hediet_DbgUi.pages.filter((p) => p.root != null).length`);
		log("editorPagesDecoded", { pages: await js<number>(`hediet_DbgUi.pages.length`), afterLoad: await decoded() });
		// what one page of 1,500 shapes costs to decode, and which of the work that follows decodes the pages
		// not shown (they are put back as never decoded before each step: draw.io decodes them from their XML)
		const undecode = () => js<number>(`(() => { const ui = hediet_DbgUi; let n = 0; for (const p of ui.pages) if (p !== ui.currentPage && p.root != null) { p.root = null; n++; } return n; })()`);
		await undecode();
		const decodeMs = await js<number>(`(() => { const ui = hediet_DbgUi; const p = ui.pages[2]; const t = performance.now(); ui.updatePageRoot(p); const ms = performance.now() - t; p.root = null; return Math.round(ms * 10) / 10; })()`);
		const decodedBy: Record<string, number> = {};
		const step = async (name: string, act: () => Promise<unknown>) => {
			await undecode();
			await act();
			await pause(600);
			decodedBy[name] = (await decoded()) - 1;
		};
		await step("idle", async () => undefined);
		await step("edit", () => js(`(() => { const m = hediet_DbgUi.editor.graph.getModel(); m.setValue(m.getCell("p0-40"), "Touched"); })()`));
		await step("pan", () => js(`hediet_DbgUi.editor.graph.panGraph(40, 30), hediet_DbgUi.editor.graph.panGraph(0, 0)`));
		await step("scroll", () => js(`(() => { const c = hediet_DbgUi.editor.graph.container; c.scrollLeft += 200; c.dispatchEvent(new Event("scroll")); })()`));
		await step("zoom", () => js(`hediet_DbgUi.actions.get("zoomIn").funct()`));
		await step("select", () => js(`(() => { const g = hediet_DbgUi.editor.graph; g.setSelectionCell(g.getModel().getCell("p0-41")); })()`));
		await step("pageModel", () => w.client.aiGetModel({ scope: "page", includeStyles: false, maxCells: 20000 }));
		await step("selectionModel", () => w.client.aiGetModel({ scope: "selection", includeStyles: false, maxCells: 300 }));
		log("editorPageDecodes", { decodeMs, decodedBy });

		// ----- edits: the whole page read for the Mapper's summary of a diagram with no maps -----
		const client = w.client as any;
		const getModel = client.aiGetModel;
		let snapshots = 0;
		let snapshotMs = 0;
		client.aiGetModel = async (...args: any[]) => {
			const t = Date.now();
			try {
				if (args[0]?.scope === "page") snapshots++;
				return await getModel.apply(client, args);
			} finally {
				if (args[0]?.scope === "page") snapshotMs += Date.now() - t;
			}
		};
		for (let i = 0; i < 8; i++) {
			await js(`(() => { const g = hediet_DbgUi.editor.graph; const m = g.getModel(); m.setValue(m.getCell("p0-${i}"), "Edited ${i}"); })()`);
			await pause(700);
		}
		client.aiGetModel = getModel;
		log("editorEdits", { edits: 8, pageSnapshots: snapshots, snapshotMs });
		// (a diagram with no maps: the Mapper's summary has nothing to look for on the page)
		if (snapshots) throw new Error(`Edits to a diagram with no maps read its whole page ${snapshots} time(s).`);

		// ----- pointer moves over the canvas: messages to the app -----
		w.traffic = new Map();
		for (let i = 0; i < 240; i++) {
			ed.sendInputEvent({ type: "mouseMove", x: 300 + Math.round(200 * Math.sin(i / 10)), y: 300 + Math.round(150 * Math.cos(i / 13)) });
			await pause(16);
		}
		await pause(500);
		log("editorPointerMoves", { moves: 240, toApp: Object.fromEntries(w.traffic) });
		// (nobody is shown this person's pointer while the diagram is not shared)
		if (w.traffic.get("cursorChanged")) throw new Error(`Moving the mouse over a diagram that is not shared sent ${w.traffic.get("cursorChanged")} pointer reports.`);

		// ----- clicks: the menu bar's snapshots of the editor's menus, and what one costs the page -----
		w.traffic = new Map();
		for (let i = 0; i < 10; i++) {
			const at = { x: 260 + i * 30, y: 260 + (i % 3) * 40 };
			ed.sendInputEvent({ type: "mouseDown", ...at, button: "left", clickCount: 1 });
			ed.sendInputEvent({ type: "mouseUp", ...at, button: "left", clickCount: 1 });
			await pause(400);
		}
		await pause(500);
		const menuMs = await js<number>(`(() => { const t = performance.now(); for (let i = 0; i < 10; i++) window.drawaiMenubar.peek(); return Math.round((performance.now() - t) * 10) / 100; })()`);
		log("editorClicks", { clicks: 10, toApp: Object.fromEntries(w.traffic), menuSnapshotMs: menuMs });
		w.traffic = undefined;

		// ----- zoom: the editor's time per step, and the pages decoded by then -----
		const zoom = await js<{ ms: number; longestFrame: number }>(`new Promise((resolve) => {
			const ui = hediet_DbgUi; const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
			(async () => {
				let longest = 0; const t0 = performance.now();
				for (let i = 0; i < 20; i++) { const t = performance.now(); ui.actions.get(i % 2 ? "zoomOut" : "zoomIn").funct(); await frame(); longest = Math.max(longest, performance.now() - t); }
				resolve({ ms: Math.round(performance.now() - t0), longestFrame: Math.round(longest) });
			})();
		})`);
		log("editorZoom", { steps: 20, ...zoom, pagesDecoded: await decoded() });
	} finally {
		w.chat.dispose();
		w.win.destroy();
	}
}

/**
 * --live: the guest's pointer and selection rectangle reach the host, and what the host's window does
 * for each of the guest's pointer moves (its title, the Go live window, the app's menu).
 */
export async function runLivePointers(host: DiagramWindow, guest: DiagramWindow, log: (k: string, v: unknown) => void): Promise<void> {
	const client = host.client as any;
	const show = client.updateLiveshareViewState;
	let shown = 0;
	let cursorSeen = false;
	let rectSeen = false;
	client.updateLiveshareViewState = (state: any) => {
		shown++;
		if (state.cursors?.length) cursorSeen = true;
		if (state.selectedRectangles?.length) rectSeen = true;
		return show.call(client, state);
	};
	const setTitle = host.win.setTitle;
	let titles = 0;
	host.win.setTitle = (t: string) => {
		titles++;
		return setTitle.call(host.win, t);
	};
	const onLive = DiagramWindow.onLive;
	let liveChanged = 0;
	DiagramWindow.onLive = (x) => {
		if (x === host) liveChanged++;
		onLive?.(x);
	};
	const ed = guest.editorView.webContents;
	try {
		for (let i = 0; i < 60; i++) {
			ed.sendInputEvent({ type: "mouseMove", x: 300 + i * 3, y: 300 + (i % 7) * 5 });
			await pause(16);
		}
		await pause(1000);
		const afterMoves = { shown, titles, liveChanged, cursorSeen };
		// a selection rectangle being dragged in the guest's editor
		await ed.executeJavaScript(`(() => { const rb = hediet_DbgUi.editor.graph.getRubberband(); rb.start(20, 20); if (!rb.div) rb.div = rb.createShape(); rb.update(220, 160); })()`);
		await pause(800);
		await ed.executeJavaScript(`hediet_DbgUi.editor.graph.getRubberband().reset()`);
		await pause(500);
		log("livePointers", { moves: 60, ...afterMoves, rectSeen });
		if (!cursorSeen || !rectSeen) throw new Error(`The guest's ${cursorSeen ? "selection rectangle" : "pointer"} did not reach the host.`);
		// (nobody came or went: the host's title, Go live window and menu have nothing new to show)
		if (afterMoves.liveChanged) throw new Error(`The guest's pointer moves told the host's window ${afterMoves.liveChanged} time(s) that its sharing changed.`);
	} finally {
		client.updateLiveshareViewState = show;
		host.win.setTitle = setTitle;
		DiagramWindow.onLive = onLive;
	}
}
