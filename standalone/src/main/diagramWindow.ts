import { DrawioStorage } from "./drawioStorage";
import type { AppMenuNode } from "./appMenu";
import { editorBackground, lookQuery } from "./look";
import { cleanShapeSets, type ShapeSetGroup } from "./shapeSets";
import { app, BaseWindow, dialog, ipcMain, shell, WebContentsView } from "electron";
import * as fs from "fs";
import * as path from "path";
import { CustomizedDrawioClient } from "../../../src/DrawioClient/CustomizedDrawioClient";
import type { DrawioConfig } from "../../../src/DrawioClient/DrawioTypes";
import { DiagramToolbox } from "../../../src/features/ai/DiagramToolbox";
import { ChatController } from "./chatController";
import { ChatDock, documentHooks, documentWindows, windowPlacement, type DocumentWindow } from "./documentShell";
import { canonicalPath } from "./library/library";
import { exportDiagram, EXPORT_FORMATS, ExportFormat, printDiagram, renderDiagram } from "./exporter";
import { exportTarget, realPath, writeExport } from "./exportTarget";
import { detectImportFormat, IMPORT_FILTERS } from "./importFormats";
import { mappedSelection } from "./mapper/draw";
import { diagramContent } from "./xmlContent";
import { digDeeperRequest, mapRootsReady } from "./mapper/recipes/common";
import { recipeById } from "./mapper/registry";
import { MapperDialog } from "./mapperDialog";
import { agentEnv } from "./agents";
import { createContext } from "./mapper/context";
import { MapperService } from "./mapper/service";
import { MapActions } from "./mapActions";
import { WindowMcpServer } from "./mcpServer";
import { paths } from "./paths";
import { onSettingsChanged, settings, type Settings } from "./settings";
import { shapeLibraries } from "./shapeLocations";
import { galleries, galleryConfigs, searchForEditor } from "./workshop";
import { galleryPalette } from "./workshop/palette";
import { styleValue, webappPicture } from "./workshop/shifter";
import type { Insertable } from "./workshop/galleries";
import type { StaticServer } from "./staticServer";
import { LiveShare } from "./live/liveShare";
import { parseBoardLink, serverOrigin, type BoardLink } from "./live/protocol";
import { tellFront } from "./windowFront";

const DIAGRAM_EXTS = ["drawio", "dio", "drawio.svg", "drawio.png", "dio.svg", "dio.png", "xml", "svg", "png"];
let nextId = 1;

// draw.io's settings (recent colours, panels, shape sets) and its Scratchpad are kept across windows and runs.
const storage = new DrawioStorage(() => path.join(app.getPath("userData"), "drawio-local-storage.json"));
export function drawioLocalStorage(): Record<string, string> {
	return storage.all();
}
/** Writes draw.io's storage now (before the app quits). */
export function flushDrawioStorage(): void {
	storage.flush();
}

/** One diagram: a window with the draw.io editor on the left and the agent chat on the right. */
export class DiagramWindow implements DocumentWindow {
	public readonly kind = "drawio" as const;
	public static readonly all = new Set<DiagramWindow>();
	/** draw.io's own shape sets and which are shown, as the editor used last reported them (for the Shape Workshop). */
	public static shapeSets: ShapeSetGroup[] | undefined;
	public static onShapeSets: (() => void) | undefined;
	/** The selection of the diagram used last changed (for the Shape Workshop's Shifter). */
	public static onSelection: (() => void) | undefined;

	/** Asks the editor in front to say again which shape sets show (they can change in the sidebar itself). */
	public static requestShapeSets(): void {
		DiagramWindow.focused()?.sendToEditor({ action: "desktopReportShapeSets" });
	}

	/** Shows or hides one of draw.io's shape sets in every open diagram (they share draw.io's settings). */
	public static setShapeSet(id: string, on: boolean): void {
		for (const w of DiagramWindow.all) w.sendToEditor({ action: "desktopSetShapeSet", id, on });
	}
	private static byEditor = new Map<number, DiagramWindow>();
	/** The diagram window used last, even while another app (a terminal) has focus. */
	private static lastFocused: DiagramWindow | undefined;
	private static byChat = new Map<number, DiagramWindow>();

	public readonly id = `w${nextId++}`;
	/**
	 * A BaseWindow, not a BrowserWindow: a BrowserWindow's own (here empty) page sits in
	 * front of its child views on macOS and gets in the way of mouse events, e.g. hover.
	 */
	public readonly win: BaseWindow;
	public readonly editorView: WebContentsView;
	public readonly chatView: WebContentsView;
	public readonly client: CustomizedDrawioClient;
	public readonly chat: ChatController;
	public readonly toolbox: DiagramToolbox;
	private readonly mcp: WindowMcpServer;
	private messageHandler: ((msg: unknown) => void) | undefined;
	/** Diagnostics: messages from the editor, counted by event. */
	public traffic: Map<string, number> | undefined;
	public file: string | undefined;
	private dirty = false;
	private loaded = false;
	private loadedWaiters: (() => void)[] = [];
	/** The chat beside the editor (shared with Excalidraw windows: documentShell.ts). */
	private readonly dock: ChatDock;
	private offSettings: (() => void) | undefined;
	/** Presentation mode: only the diagram, read-only, full screen. */
	public presenting = false;
	/** The diagram's content when presenting started: view-only changes while presenting are not edits. */
	private presentBaseline: string | undefined;
	private enteredFullScreen = false;
	private closing = false;
	public readonly mapper: MapperDialog;
	/** The Mapper's maps of this diagram: runs, lookups, findings, descriptions, tours. */
	public readonly maps: MapperService;
	private mapActions!: MapActions;
	/** Mapped shapes in the selection (for Dig Deeper), refreshed when the selection changes. */
	private mapped: { recipe: string; label: string; data: Record<string, string> }[] = [];
	private mappedTimer: NodeJS.Timeout | undefined;
	/** Content for a new, unsaved window (an imported diagram), and the name to suggest when saving it. */
	private initial: { xml: string; name: string } | undefined;
	/** draw.io's menus as the editor last reported them (for the system menu bar). */
	public drawioMenus: Record<string, DrawioMenuItem[] | null> | undefined;
	private drawioMenusJson: string | undefined;
	/** Called after a window closes (main.ts rebuilds the menu bar for the next one). */
	public static onClosed: (() => void) | undefined;
	/** Called when a window's draw.io menus change (main.ts rebuilds the menu bar). */
	public static onMenus: ((w: DiagramWindow) => void) | undefined;
	/** The menu bar's menus as they are now, and a pick from them: the logo's menu in the editor (see appMenu.ts). */
	public static appMenu: { snapshot(): AppMenuNode[]; run(path: unknown, label: unknown): void } = { snapshot: () => [], run: () => undefined };

	/** Runs a draw.io menu item from the system menu bar. */
	private menuSeq = 0;
	public invokeDrawioMenu(id: string): void {
		// (the page can see a message twice; the sequence number makes a toggle run once)
		this.sendToEditor({ action: "desktopMenuInvoke", id, seq: ++this.menuSeq });
	}

	/**
	 * A draw.io item's shortcut was pressed somewhere the page did not handle it (on macOS a
	 * menu shortcut is always live): run it only for the diagram itself, never for keys typed
	 * in the chat, Settings, a dialog or one of draw.io's own fields.
	 */
	public async invokeDrawioMenuFromKey(id: string, focused: Electron.WebContents | null): Promise<void> {
		if (focused !== this.editorView.webContents) return;
		try {
			if (await this.editorView.webContents.executeJavaScript("!!(window.drawaiMenubar && window.drawaiMenubar.isTextFocus())")) return;
		} catch {
			return;
		}
		this.invokeDrawioMenu(id);
	}

	/** Runs a draw.io action by name (undo, copy, …) unless text is being typed; says whether it did. */
	public async runDrawioAction(key: string): Promise<boolean> {
		if (this.editorView.webContents.isDestroyed() || !this.loaded) return false;
		try {
			return !!(await this.editorView.webContents.executeJavaScript(`(() => { const m = window.drawaiMenubar; if (!m || m.isTextFocus()) return false; return m.run(${JSON.stringify(key)}); })()`));
		} catch {
			return false;
		}
	}

	/** App-level commands the in-editor File menu can run. Set by main.ts. */
	public static appCommands: { newDiagram(): void; newDrawing?(): void; open(): void; settings(section?: string): void; workshop?(mode?: string): void } = { newDiagram: () => undefined, open: () => undefined, settings: () => undefined };

	public static async open(server: StaticServer, file?: string, initial?: { xml: string; name: string }): Promise<DiagramWindow> {
		if (file) {
			// (by the file's real place: the same file by another path, one with a link in it, is not opened twice)
			const real = canonicalPath(file);
			const existing = [...DiagramWindow.all].find((w) => w.file && canonicalPath(w.file) === real);
			if (existing) {
				existing.win.focus();
				return existing;
			}
		}
		const w = new DiagramWindow(server, file);
		w.initial = initial;
		if (file) documentHooks.opened?.(w, file);
		await w.start(server);
		return w;
	}

	/** Called when a window's sharing changed: it went live, someone came or left, it ended. */
	public static onLive: ((w: DiagramWindow) => void) | undefined;
	/** Called when a window's shared diagram ended other than by the window's own doing (the host stopped, the connection was lost). */
	public static onLiveEnded: ((w: DiagramWindow, why: string) => void) | undefined;

	/**
	 * Opens a window on a diagram someone shared (Go live): the board's diagram, not a file.
	 * `linkText` is the link as pasted.
	 */
	public static async join(server: StaticServer, to: BoardLink | string, name: string): Promise<DiagramWindow> {
		const link = typeof to === "string" ? parseBoardLink(to) : to;
		if (!link) throw new Error("That is not a link to a shared diagram. It looks like https://…/b/… and comes from whoever pressed Go live.");
		const w = await DiagramWindow.open(server, undefined, { xml: "", name: "Shared diagram" });
		try {
			await w.whenLoaded();
			const live = await LiveShare.join(w.liveWindow(), link, { name });
			if (w.win.isDestroyed()) {
				// (the window was closed while joining: nobody is left in it to be on the board)
				await live.stop();
				throw new Error("The window was closed before the shared diagram had arrived.");
			}
			w.live = live;
			// (what is in the window now is the board's, not an unsaved diagram of this person's)
			w.setDirty(false);
		} catch (e) {
			w.closing = true;
			w.win.close();
			throw e;
		}
		return w;
	}

	public static focused(): DiagramWindow | undefined {
		const win = BaseWindow.getFocusedWindow();
		const front = [...DiagramWindow.all].find((w) => w.win === win);
		if (front) return front;
		const last = DiagramWindow.lastFocused;
		return last && DiagramWindow.all.has(last) ? last : [...DiagramWindow.all].pop();
	}

	public static installIpc(): void {
		ipcMain.on("drawio:toHost", (e, msg) => {
			const w = DiagramWindow.byEditor.get(e.sender.id);
			if (w?.traffic) {
				const ev = /"event":"([^"]+)"/.exec(String(msg))?.[1] ?? "?";
				w.traffic.set(ev, (w.traffic.get(ev) ?? 0) + 1);
			}
			w?.messageHandler?.(msg);
		});
		ipcMain.on("chat:toHost", (e, msg) => void DiagramWindow.byChat.get(e.sender.id)?.chat.onMessage(msg));
	}

	private constructor(private readonly server: StaticServer, file: string | undefined) {
		this.file = file;
		this.win = new BaseWindow({
			...windowPlacement(),
			minWidth: 800,
			minHeight: 500,
			title: "OmniDraw",
			backgroundColor: editorBackground(),
			show: false,
		});
		const prefs = (preload: string) => ({
			preload: path.join(paths.out, preload),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
		});
		this.editorView = new WebContentsView({ webPreferences: prefs("preload-editor.js") });
		this.chatView = new WebContentsView({ webPreferences: prefs("preload-chat.js") });
		this.win.contentView.addChildView(this.editorView);
		this.win.contentView.addChildView(this.chatView);
		tellFront(this.win, [this.editorView.webContents, this.chatView.webContents]);
		this.dock = new ChatDock(this.win, this.editorView, this.chatView, { hidden: () => this.presenting, changed: () => this.sendEditorPrefs() });
		DiagramWindow.byEditor.set(this.editorView.webContents.id, this);
		DiagramWindow.byChat.set(this.chatView.webContents.id, this);
		DiagramWindow.all.add(this);
		DiagramWindow.lastFocused = this;
		documentWindows.add(this);

		for (const wc of [this.editorView.webContents, this.chatView.webContents]) {
			wc.setWindowOpenHandler(({ url }) => {
				if (/^https?:/.test(url)) void shell.openExternal(url);
				return { action: "deny" };
			});
			wc.on("will-navigate", (e, url) => {
				if (!url.startsWith(server.base)) e.preventDefault();
			});
		}

		this.client = new CustomizedDrawioClient(
			{
				sendMessage: (msg) => {
					if (!this.editorView.webContents.isDestroyed()) this.editorView.webContents.send("drawio:toWebview", msg);
				},
				registerMessageHandler: (handler) => {
					this.messageHandler = handler;
					return { dispose: () => (this.messageHandler = undefined) } as any;
				},
			},
			async () => drawioConfig(),
			() => this.editorView.webContents.reload(),
			() => "light"
		);
		// Where the pointer is and the selection rectangle are only of use to others while the diagram is
		// shared: until then the editor does not send them, each move of the mouse (live/liveShare.ts turns them on).
		this.client.livePointers(false);

		this.toolbox = new DiagramToolbox(
			() => this.editorHandle(),
			undefined,
			undefined,
			async (_editor, request) => this.exportForTool(request),
			undefined,
			undefined,
			undefined,
			async (message, action) => {
				const r = await dialog.showMessageBox(this.win, { type: "warning", message, buttons: [action, "Cancel"], defaultId: 1, cancelId: 1 });
				return r.response === 0;
			}
		);
		this.maps = new MapperService({
			client: this.client,
			cwd: () => this.cwd(),
			diagram: () => this.file,
			context: (signal, progress) => createContext({ cwd: this.cwd(), env: agentEnv(), signal, progress, repoCache: path.join(app.getPath("userData"), "mapped-repos") }),
			animate: () => settings().editor["drawio-ai.animateChanges"] !== false,
		});
		this.mcp = new WindowMcpServer(this.toolbox, () => this.fileName(), () => this.maps);
		this.chat = new ChatController(
			{
				client: () => this.client,
				fileName: () => this.fileName(),
				cwd: () => this.cwd(),
				ready: () => this.loaded,
				openMapper: () => this.mapper.open(),
				mappedSelectionCount: () => this.mapped.length,
				digDeeper: (question) => void this.digDeeper(question),
				pageMaps: () => this.mapActions?.pageSummary ?? { maps: 0, findings: 0 },
				mapAction: (action, text) => {
					if (!this.dock.visible) this.toggleChat();
					void this.mapActions.run(action, text);
				},
				reportAction: (action) => void this.mapActions.action(action),
				openSettings: (section) => DiagramWindow.appCommands.settings(section),
				collapseChat: () => this.setChatVisible(false),
				resizeChatTo: (screenX, done) => this.resizeChatTo(screenX, done),
			},
			this.mcp
		);
		this.mapper = new MapperDialog(
			{
				win: this.win,
				client: this.client,
				service: this.maps,
				cwd: () => this.cwd(),
				ready: () => this.loaded,
				askAgent: (text, shown) => void this.chat.send(text, { cellIds: [] }, [], shown),
				showChat: () => {
					if (!this.dock.visible) this.toggleChat();
				},
			},
			server
		);
		this.mapActions = new MapActions(this.client, this.chat, this.maps, () => this.loaded, (category) => this.mapper.open(category));
		this.chat.attach(this.chatView.webContents);
		this.wireEditorEvents();

		this.win.on("resize", () => this.layout());
		this.win.on("close", (e) => this.onClose(e));
		this.win.on("closed", () => this.dispose());
		this.win.on("focus", () => {
			DiagramWindow.lastFocused = this;
			documentWindows.used(this);
			DiagramWindow.onMenus?.(this);
			this.chat.postState();
		});
		this.offSettings = onSettingsChanged((s, patch) => this.applySettings(s, patch));
		this.layout();
		this.updateTitle();
	}

	/** Settings changed (in the Settings window): follow them in this window. */
	private applySettings(_s: Settings, patch: Partial<Settings>): void {
		if (this.win.isDestroyed()) return;
		if ("chat" in patch || "chatWidth" in patch) this.layout();
		if ("appearance" in patch || "chat" in patch) this.sendEditorPrefs();
		if ("shapes" in patch || "workshop" in patch) this.sendShapes();
		if ("sharing" in patch && this.loaded) this.client.aiNotesConfig({ author: _s.sharing.name });
		// (a catalog-only change is a chat recording what its agent offers: the chat redraws only where
		// its picker lists those models, that is, an API key's chat or an agent not started yet)
		if ("models" in patch || "agents" in patch || "appearance" in patch || "chat" in patch) this.chat.settingsChanged("agents" in patch);
		else if ("modelCatalog" in patch) this.chat.catalogChanged();
	}

	private sendToEditor(msg: unknown): void {
		if (!this.editorView.webContents.isDestroyed()) this.editorView.webContents.send("drawio:toWebview", JSON.stringify(msg));
	}

	/** Icon style and the chat's state, for the editor's plugins. */
	private sendEditorPrefs(): void {
		const s = settings();
		this.sendToEditor({ action: "desktopPrefs", iconStyle: s.appearance.iconStyle, matrix: s.appearance.matrix, toolbar: s.appearance.toolbar, chatVisible: this.dock.visible, chatSide: s.chat.side });
	}

	private shapesSeq = 0;
	/** The palettes this window's page was given last (the same ones are not sent again: that would rebuild its sidebar). */
	private shapesSent: string | undefined;
	/** The user's shape folders and libraries as palettes (only the newest read is shown). */
	private sendShapes(): void {
		const seq = ++this.shapesSeq;
		void (async () => {
			const libraries: unknown[] = await shapeLibraries(settings().shapes.locations);
			// each enabled gallery: a first page as a palette (the rest is found by search)
			for (const g of galleryConfigs().filter((x) => x.enabled)) {
				try {
					const palette = await galleryPalette(galleries(), g);
					if (palette) libraries.push(palette);
				} catch {
					// a gallery that cannot be read now is left out; the Workshop says why
				}
			}
			if (seq !== this.shapesSeq) return;
			const next = JSON.stringify(libraries);
			if (next === this.shapesSent) return;
			this.shapesSent = next;
			this.sendToEditor({ action: "desktopShapes", libraries });
		})();
	}

	private static shapesTimer: NodeJS.Timeout | undefined;
	/**
	 * What a gallery holds changed (a collection filled or emptied, a gallery synced): every
	 * window's palettes follow, once the galleries have settled (a sync reports often).
	 */
	public static refreshShapesSoon(): void {
		clearTimeout(DiagramWindow.shapesTimer);
		DiagramWindow.shapesTimer = setTimeout(() => {
			for (const w of DiagramWindow.all) if (w.loaded) w.sendShapes();
		}, 500);
	}

	/** What this window's editor page knows of draw.io's storage (given at load, or posted since). */
	private storageSeen: Record<string, string> = {};

	/** Another window changed draw.io's storage (a Scratchpad shape, a setting): this one's page takes it over. */
	private takeStorage(changes: Record<string, string | null>): void {
		for (const [k, v] of Object.entries(changes)) {
			if (v === null) delete this.storageSeen[k];
			else this.storageSeen[k] = v;
		}
		this.sendToEditor({ action: "desktopStorage", changes });
	}

	/** Puts a shape from the Workshop in this diagram (in the middle of the view, selected). */
	public insertShape(shape: Insertable): void {
		// (the page can see a message twice; the sequence number makes it insert once)
		this.sendToEditor({ action: "desktopInsertShape", shape, seq: ++this.menuSeq });
		if (!this.win.isDestroyed()) this.win.focus();
	}

	private async start(server: StaticServer): Promise<void> {
		await this.mcp.start();
		this.win.show();
		this.editorView.webContents.focus();
		void this.editorView.webContents.loadURL(`${server.editorUrl(this.id, { dark: "auto", localStorage: () => (this.storageSeen = storage.snapshot()) })}?icons=${settings().appearance.iconStyle}&toolbar=${settings().appearance.toolbar}&matrix=${settings().appearance.matrix}&${lookQuery()}`);
		void this.chatView.webContents.loadURL(`${server.base}/chat.html`);
	}

	/** What DiagramToolbox calls a DrawioEditor: the client and the document's URI. */
	private editorHandle(): any {
		if (!this.loaded) return undefined;
		const p = this.file ?? path.join(app.getPath("documents"), "Untitled.drawio");
		return { drawioClient: this.client, uri: { path: p, fsPath: p, scheme: "file", toString: () => `file://${encodeURI(p)}` } };
	}

	/** A diagram or Mapper tool call from the desktop-wide MCP endpoint. */
	public callTool(name: string, args: unknown) {
		return this.mcp.call(name, args);
	}

	/** Folder the agent and the Mapper work in: the diagram's folder. */
	public cwd(): string {
		return this.file ? path.dirname(this.file) : app.getPath("documents");
	}

	private refreshMapped(): void {
		clearTimeout(this.mappedTimer);
		this.mappedTimer = setTimeout(async () => {
			const before = this.mapped.length;
			try {
				this.mapped = this.loaded ? await mappedSelection(this.client) : [];
			} catch {
				this.mapped = [];
			}
			if (this.mapped.length !== before) this.chat.postState();
		}, 150);
	}

	// ----- the Shape Shifter's side (see workshop/core.ts, ShifterHost) -----

	/** draw.io's own shapes that match, with the sidebar's thumbnails. */
	public async searchOwnShapes(query: string, limit: number): Promise<AiShapeTemplate[]> {
		await this.ready();
		const shapes = (await this.client.aiSearchShapes(query, limit, { previews: true, ownOnly: true })).shapes;
		// A shape that is a picture names a file of draw.io's (img/lib/…): its thumbnail links to it, and
		// links do not survive the Workshop's cleaning. The picture itself is the preview then.
		for (const shape of shapes) {
			const picture = webappPicture(styleValue(shape.style, "image"), paths.webapp);
			if (picture) shape.preview = picture;
		}
		return shapes;
	}

	/** The selected cells themselves (not what is inside a selected container or group) and their styles. */
	public async selectedCells(): Promise<{ id: string; style: string; edge: boolean }[]> {
		if (!this.loaded || this.client.currentSelection.length === 0) return [];
		const model = await this.client.aiGetModel({ scope: "selection", selectedOnly: true, includeStyles: true, maxCells: 2000 });
		return model.cells.filter((c) => c.selected === true).map((c) => ({ id: c.id, style: c.style ?? "", edge: c.kind === "edge" }));
	}

	/** Style changes the user made in the Workshop: one undo step, the user's own (a pending AI review takes them as an edit made in the editor). */
	public async applyStyles(edits: { id: string; props: Record<string, string> }[]): Promise<void> {
		const r = await this.client.aiApplyOps(
			edits.map((e) => ({ op: "update", id: e.id, styleProps: e.props })),
			{ selectResult: false, flash: false, atomic: true, review: false, user: true }
		);
		const failed = r.results.find((x) => !x.ok);
		if (failed || r.rolledBack) throw new Error(`The shapes could not be changed: ${failed?.error ?? "the change was rolled back"}`);
	}

	/** Hands a request about the selection to the agent in this window's chat. */
	public async askAboutSelection(request: string, shown: string): Promise<void> {
		if (!this.dock.visible) this.toggleChat();
		await this.chat.send(request, { cellIds: this.client.currentSelection }, [], shown);
	}

	/** A Visio stencil as a draw.io library, converted by this window's editor (the open diagram is not touched). */
	public async convertStencil(file: string): Promise<{ library: string; warnings: string[] }> {
		await this.ready();
		const stat = fs.statSync(file);
		if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw new Error(`${path.basename(file)} is not a file, or is larger than 64 MB.`);
		const result = await this.client.importDiagram("visio", path.basename(file), fs.readFileSync(file));
		if (!result.library) throw new Error(`${path.basename(file)} is a Visio drawing, not a stencil. Open it with File → Import… to get its pages.`);
		return { library: result.library, warnings: result.warnings };
	}

	/** Asks the agent to investigate the selected mapped shapes further (read-only). */
	public async digDeeper(question: string): Promise<void> {
		const shapes = this.loaded ? await mappedSelection(this.client).catch(() => []) : [];
		if (shapes.length === 0) {
			void dialog.showMessageBox(this.win, { type: "info", message: "Select shapes on a map first", detail: "Dig Deeper works on shapes the Mapper drew: select one or more, then ask what you want to know." });
			return;
		}
		// The recipe most of the selection comes from decides how to dig.
		const counts = new Map<string, number>();
		for (const s of shapes) counts.set(s.recipe, (counts.get(s.recipe) ?? 0) + 1);
		const recipeId = [...counts].sort((a, b) => b[1] - a[1])[0][0];
		const recipe = recipeById(recipeId);
		const data = shapes.map((s) => ({ label: s.label, data: Object.fromEntries(Object.entries(s.data).filter(([k]) => k !== "mapper")) }));
		// (a map of a downloaded repository: the download is brought back if it was cleared away)
		const note = await mapRootsReady(data, createContext({ cwd: this.cwd(), env: agentEnv(), repoCache: path.join(app.getPath("userData"), "mapped-repos") }));
		const text = (recipe?.digDeeper ? recipe.digDeeper(data, question) : digDeeperRequest("mapped items", data, question)) + note;
		if (!this.dock.visible) this.toggleChat();
		await this.chat.send(text, { cellIds: this.client.currentSelection }, [], `🔎 Dig deeper into ${shapes.length} shape${shapes.length === 1 ? "" : "s"}${question.trim() ? `: ${question.trim()}` : ""}`);
	}

	public fileName(): string | undefined {
		return this.file ? path.basename(this.file) : undefined;
	}

	public get isDirty(): boolean {
		return this.dirty;
	}

	public movedTo(file: string): void {
		const from = { cwd: this.cwd(), diagram: this.file };
		this.file = file;
		// (the maps' records follow the diagram, as they do when it is saved under another name)
		try {
			// (moved, not copied: the records it has now go with it, and none stay behind to be found stale later)
			if (from.diagram) this.maps.moveRecords({ cwd: from.cwd, diagram: from.diagram }, { cwd: this.cwd(), diagram: file });
		} catch (e) {
			console.warn("Could not carry the map records over:", e);
		}
		this.updateTitle();
		this.chat.postState();
		// (an agent at work on it works in its folder: in another folder now, it starts again there)
		this.chat.folderChanged();
	}

	public async picture(): Promise<Buffer | undefined> {
		// (changed since it was saved, before or while the picture was made: that is not the file's picture)
		if (this.dirty) return undefined;
		const { data } = await renderDiagram(this.client, "png", { currentPageOnly: true });
		return this.dirty ? undefined : data;
	}

	public whenLoaded(): Promise<void> {
		return this.loaded ? Promise.resolve() : new Promise((r) => this.loadedWaiters.push(r));
	}

	/** Loaded, or an error when that takes too long (a window closed before it loaded never does). */
	private async ready(ms = 15_000): Promise<void> {
		if (this.loaded) return;
		let timer: NodeJS.Timeout | undefined;
		try {
			await Promise.race([
				this.whenLoaded(),
				new Promise<never>((_resolve, reject) => {
					timer = setTimeout(() => reject(new Error("The diagram is still loading. Try again in a moment.")), ms);
				}),
			]);
		} finally {
			clearTimeout(timer);
		}
	}

	private wireEditorEvents(): void {
		const c = this.client;
		c.onInit.sub(async () => {
			this.loaded = false;
			try {
				if (this.file && /\.png$/i.test(this.file)) {
					await c.loadPngWithEmbeddedXml(fs.readFileSync(this.file));
				} else {
					await c.loadXmlLike(this.file ? fs.readFileSync(this.file, "utf8") : this.initial?.xml ?? "");
				}
			} catch (e: any) {
				dialog.showErrorBox("Could not open the diagram", String(e?.message ?? e));
			}
			await c.whenLoaded(30_000);
			this.loaded = true;
			this.sendEditorPrefs();
			// The editor's notes UI; a note left by hand is signed with the name set in Settings → Sharing (none when empty).
			c.aiNotesConfig({ enabled: true, author: settings().sharing.name });
			// (a page that has just loaded has no palettes)
			this.shapesSent = undefined;
			this.sendShapes();
			this.setDirty(!!this.initial && !this.file);
			this.loadedWaiters.splice(0).forEach((r) => r());
			this.chat.postState();
			this.mapActions.refreshSummary();
		});
		// Presenting only views the diagram, but draw.io still auto-saves page view state when pages
		// change: that is not an edit. Anything else (an agent or the Mapper still working) is.
		c.onChange.sub(({ newXml }) => {
			this.mapActions.refreshSummary();
			if (this.presenting && this.presentBaseline !== undefined && diagramContent(newXml) === this.presentBaseline) return;
			this.setDirty(true);
		});
		c.onSave.sub(() => void this.save());
		c.onSelectedCellsChanged.sub(() => {
			this.chat.postState();
			this.refreshMapped();
			this.mapActions.refreshSummary();
			// (the Shape Shifter shows what is selected in the diagram used last)
			if (this === DiagramWindow.focused()) DiagramWindow.onSelection?.();
		});
		c.onAiReview.sub(() => this.chat.postState());
		let lastLasso: { cellIds: string[] } | undefined;
		c.onAiLasso.sub((evt) => {
			this.chat.setLassoActive(evt.lassoModeEnabled);
			if (!evt.lassoModeEnabled && (evt.cellIds.length > 0 || evt.region)) lastLasso = { cellIds: evt.cellIds };
		});
		c.onAiAsk.sub((evt) => {
			const viaLasso = !evt.source && !!lastLasso && lastLasso.cellIds.length === evt.cellIds.length && lastLasso.cellIds.every((id) => evt.cellIds.includes(id));
			lastLasso = undefined;
			if (!this.dock.visible) this.toggleChat();
			void this.chat.send(
				evt.prompt,
				{ cellIds: evt.cellIds, region: evt.region, viaLasso, source: evt.source === "prompt" ? undefined : evt.source, markCount: evt.markCount },
				evt.images ?? []
			);
		});
		c.onInvokeCommand.sub(({ command }) => {
			if (command === "save") void this.save();
			else if (command === "export") void this.exportAny();
			else if (command === "exportVisio") void this.exportInteractive("vsdx");
			else if (command === "convert") void this.saveAs();
			else if (command === "importDiagram") void this.importFromOtherTool();
		});
		c.onUnknownMessage.sub(({ message }) => {
			const m = message as any;
			if (m?.event === "updateLocalStorage" && m.newLocalStorage && typeof m.newLocalStorage === "object") {
				// only what this page changed is taken over, and the other windows are told
				const changes = storage.apply(m.newLocalStorage, this.storageSeen);
				if (Object.keys(changes).length) for (const other of DiagramWindow.all) if (other !== this) other.takeStorage(changes);
			} else if (m?.event === "desktopShapeSets" && Array.isArray(m.groups)) {
				DiagramWindow.shapeSets = cleanShapeSets(m.groups);
				DiagramWindow.onShapeSets?.();
			} else if (m?.event === "desktopGallerySearch" && typeof m.query === "string") {
				// draw.io's own search asks for gallery shapes too
				const query = m.query.slice(0, 200), reqId = m.reqId;
				void searchForEditor(query, Math.min(48, Number(m.limit) || 24))
					.catch(() => [])
					.then((shapes) => this.sendToEditor({ action: "desktopGalleryResults", reqId, shapes }));
			} else if (m?.event === "desktopMenus" && m.menus && typeof m.menus === "object") {
				const json = JSON.stringify(m.menus);
				if (json === this.drawioMenusJson) return;
				this.drawioMenusJson = json;
				this.drawioMenus = m.menus;
				DiagramWindow.onMenus?.(this);
			} else if (m?.event === "desktopAppMenu") {
				this.sendToEditor({ action: "desktopAppMenuData", reqId: m.reqId, menus: DiagramWindow.appMenu.snapshot() });
			} else if (m?.event === "desktopAppMenuPick") {
				DiagramWindow.appMenu.run(m.path, m.label);
			} else if (m?.event === "desktopCommand") {
				this.runDesktopCommand(String(m.command));
			} else if (m?.event === "openLink" && typeof m.url === "string" && /^https?:/.test(m.url)) {
				void shell.openExternal(m.url);
			}
		});
	}

	/** Commands from the in-editor File menu (src/renderer/desktop-menu.js). */
	public runDesktopCommand(command: string): void {
		switch (command) {
			case "new": return DiagramWindow.appCommands.newDiagram();
			case "newDrawing": return DiagramWindow.appCommands.newDrawing?.();
			case "open": return DiagramWindow.appCommands.open();
			case "saveAs": return void this.saveAs();
			case "exportPdf": return void this.exportInteractive("pdf");
			case "export": return void this.exportAny();
			case "importDiagram": return void this.importFromOtherTool();
			case "print": return void this.print();
			case "exitPresentation": return this.setPresenting(false);
			case "present": return this.togglePresentation();
			case "toggleChat": return this.toggleChat();
			case "settings": return DiagramWindow.appCommands.settings();
			case "workshop": return DiagramWindow.appCommands.workshop?.();
			case "shapeSets": return DiagramWindow.appCommands.workshop?.("sets");
		}
	}

	public async print(): Promise<void> {
		try {
			const r = await printDiagram(this.client, this.fileName() ?? "Untitled");
			if (!r.printed && r.error && !/cancel/i.test(r.error)) dialog.showErrorBox("Could not print", r.error);
		} catch (e: any) {
			dialog.showErrorBox("Could not print", String(e?.message ?? e));
		}
	}

	/** Converts a Visio/Gliffy/yEd/Lucidchart/Miro file with draw.io and opens it in a new window. */
	public async importFromOtherTool(): Promise<void> {
		const r = await dialog.showOpenDialog(this.win, { title: "Open from Another Tool", properties: ["openFile"], filters: IMPORT_FILTERS });
		const source = r.filePaths[0];
		if (!source) return;
		try {
			const bytes = fs.readFileSync(source);
			const format = detectImportFormat(path.basename(source), bytes);
			const result = await this.client.importDiagram(format, path.basename(source), bytes);
			const name = path.basename(source).replace(/\.[^.]+$/, "") + ".drawio";
			await DiagramWindow.open(this.server, undefined, { xml: result.xml, name: path.join(path.dirname(source), name) });
			if (result.warnings.length) {
				void dialog.showMessageBox({ type: "info", message: `Imported ${path.basename(source)}`, detail: `Some things did not carry over:\n- ${result.warnings.slice(0, 12).join("\n- ")}` });
			}
		} catch (e: any) {
			dialog.showErrorBox("Could not open the file", String(e?.message ?? e));
		}
	}

	// ----- layout -----

	private layout(): void {
		this.dock.layout();
	}

	/** Shows only the diagram, read-only and full screen, with page dots; Esc leaves. */
	public setPresenting(on: boolean, opts: { startTour?: boolean } = {}): void {
		if (on && this.presenting && opts.startTour) return this.sendTours(true);
		if (on === this.presenting || (on && !this.loaded)) return;
		this.presenting = on;
		this.presentBaseline = undefined;
		if (on) void this.client.getXml().then((xml) => this.presenting && (this.presentBaseline = diagramContent(xml)));
		if (on) {
			this.enteredFullScreen = !this.win.isFullScreen();
			// Test runs stay windowed (full screen moves the window to its own Space).
			if (this.enteredFullScreen && !process.env.DRAWAI_E2E) this.win.setFullScreen(true);
		} else if (this.enteredFullScreen) {
			this.enteredFullScreen = false;
			this.win.setFullScreen(false);
		}
		this.layout();
		if (!this.editorView.webContents.isDestroyed()) {
			this.editorView.webContents.send("drawio:toWebview", JSON.stringify({ action: "desktopPresentation", enabled: on }));
			if (on) {
				this.sendTours(!!opts.startTour);
				this.editorView.webContents.focus();
			}
		}
	}

	/** The diagram's map tours, for presentation mode to play (it finds their shapes on each page). */
	private sendTours(start: boolean): void {
		let tours: { mapId: string; title: string; steps: { title: string; caption: string; nodeIds: string[] }[] }[] = [];
		try {
			tours = this.maps.records().flatMap((r) => r.tours.map((t) => ({ mapId: r.id, title: t.title, steps: t.steps })));
		} catch {
			// no maps
		}
		if (!this.editorView.webContents.isDestroyed()) this.editorView.webContents.send("drawio:toWebview", JSON.stringify({ action: "desktopPresentationTours", tours, start }));
	}

	public togglePresentation(): void {
		this.setPresenting(!this.presenting);
	}

	public toggleChat(): void {
		this.dock.toggle();
	}

	/** Slides the chat in or out. */
	public setChatVisible(visible: boolean): void {
		this.dock.setVisible(visible);
	}

	/** The chat's edge is being dragged to `screenX`; the width is saved when the drag ends. */
	private resizeChatTo(screenX: number, done: boolean): void {
		this.dock.resizeTo(screenX, done);
	}

	public resizeChat(delta: number): void {
		this.dock.resize(delta);
	}

	// ----- Go live: the diagram shared through an OmniPad board (live/liveShare.ts) -----

	/** The shared session this window is in, while it is. */
	public live: LiveShare | undefined;

	/**
	 * Puts the diagram on the OmniPad server at `serverAddress` and joins it as its host. Returns
	 * the link to give to others (a secret: whoever has it can edit). The file stays the master copy.
	 */
	public async goLive(serverAddress: string, name: string): Promise<string> {
		if (this.live && this.live.status !== "ended") return this.live.url;
		const server = serverOrigin(serverAddress);
		if (!server) throw new Error("Give the OmniPad server's address. It must be https, or a server on this computer.");
		await this.whenLoaded();
		// (a window that is closed while this is under way waits for it, and then ends what was started)
		const starting = LiveShare.host(this.liveWindow(), server, { name, title: this.fileName() ?? "Untitled" });
		this.startingLive = starting.then(
			() => undefined,
			() => undefined
		);
		let live: LiveShare;
		try {
			live = await starting;
		} finally {
			this.startingLive = undefined;
		}
		if (this.win.isDestroyed()) {
			await live.stop();
			throw new Error("The window was closed before sharing had started.");
		}
		this.live = live;
		this.updateTitle();
		DiagramWindow.onLive?.(this);
		return live.url;
	}

	/** While sharing is being started (the board made, the connection opened): settles when that is over, either way. */
	private startingLive: Promise<void> | undefined;

	/** Stops sharing (the host: for everyone), or leaves (a guest). */
	public async stopLive(): Promise<void> {
		const live = this.live;
		// (what this person changed last goes to the others first; if it cannot, they decide)
		if (live?.status === "live" && live.session.unsent > 0 && !(await this.sharedOrLetGo(live.role === "host" ? "Stopping" : "Leaving"))) return;
		this.live = undefined;
		await live?.stop();
		// (a guest who leaves keeps the diagram as it was: it is theirs now, and not saved anywhere)
		if (live?.role === "guest" && !this.file) this.setDirty(true);
		this.updateTitle();
		DiagramWindow.onLive?.(this);
	}

	/** Set once the person chose to go although the board had not got their last changes. */
	private leftUnsent = false;

	/**
	 * Waits a moment for this person's last changes to reach the board. True when they have, when
	 * the session ended meanwhile, or when the person says to go on without them; false when they
	 * chose to stay.
	 */
	private async sharedOrLetGo(doing: string): Promise<boolean> {
		const live = this.live;
		if (!live || (await live.shared(4000)) || this.live !== live) return true;
		if (this.win.isDestroyed()) return true;
		const r = await dialog.showMessageBox(this.win, {
			type: "warning",
			message: "Your last changes have not reached the shared diagram yet",
			detail: `${doing} now means the others do not get them. Wait a little longer, or go on anyway.`,
			buttons: ["Wait", `${doing === "Closing" ? "Close" : doing === "Stopping" ? "Stop" : "Leave"} Anyway`],
			defaultId: 0,
			cancelId: 0,
		});
		return r.response === 1;
	}

	private liveWindow() {
		return {
			client: this.client,
			remoteChanged: () => {
				// someone else's change is a change to the host's file, and to the copy a guest saved; a guest
				// without one has no file of their own to save
				if (this.live?.role !== "guest" || this.file) this.setDirty(true);
				this.mapActions.refreshSummary();
			},
			changed: () => {
				const live = this.live;
				if (live?.status === "ended") {
					// it ended by itself (the host stopped, the connection went): the diagram stays as it was
					this.live = undefined;
					if (live.role === "guest") this.setDirty(true);
					DiagramWindow.onLiveEnded?.(this, live.ended ?? "The shared diagram ended.");
				}
				this.updateTitle();
				DiagramWindow.onLive?.(this);
			},
			log: (text: string) => console.warn(text),
		};
	}

	// ----- document -----

	private setDirty(dirty: boolean): void {
		const was = this.dirty;
		this.dirty = dirty;
		this.updateTitle();
		if (was !== dirty) documentHooks.changed?.(this);
	}

	private updateTitle(): void {
		if (this.win.isDestroyed()) return;
		const live = this.live?.status === "live" ? ` — Live${this.live.people().length ? ` (${this.live.people().length + 1})` : ""}` : "";
		this.win.setTitle(`${this.fileName() ?? "Untitled"}${this.dirty ? " •" : ""}${live} — OmniDraw`);
		this.win.setDocumentEdited(this.dirty);
		if (this.file) this.win.setRepresentedFilename(this.file);
	}

	public async save(): Promise<boolean> {
		if (!this.file) return this.saveAs();
		return this.writeTo(this.file);
	}

	public async saveAs(): Promise<boolean> {
		const r = await dialog.showSaveDialog(this.win, {
			defaultPath: this.file ?? this.initial?.name ?? path.join(app.getPath("documents"), "Untitled.drawio"),
			filters: [
				{ name: "draw.io", extensions: ["drawio"] },
				{ name: "Editable SVG (.drawio.svg)", extensions: ["drawio.svg"] },
				{ name: "Editable PNG (.drawio.png)", extensions: ["drawio.png"] },
			],
		});
		if (r.canceled || !r.filePath) return false;
		const ok = await this.writeTo(r.filePath);
		if (ok) {
			const from = { cwd: this.cwd(), diagram: this.file };
			this.file = r.filePath;
			// The maps' records follow the diagram to its new name and folder.
			try {
				this.maps.adoptRecords(from, { cwd: this.cwd(), diagram: r.filePath });
			} catch (e) {
				console.warn("Could not carry the map records over:", e);
			}
			app.addRecentDocument(r.filePath);
			this.updateTitle();
			this.chat.postState();
			this.chat.folderChanged();
		}
		return ok;
	}

	/** The saves under way (see DocumentWindow.whenSaved). */
	private writing = new Set<Promise<boolean>>();

	public async whenSaved(): Promise<void> {
		while (this.writing.size) await Promise.allSettled([...this.writing]);
	}

	private writeTo(file: string): Promise<boolean> {
		const run = this.writeNow(file);
		this.writing.add(run);
		void run.finally(() => this.writing.delete(run));
		return run;
	}

	private async writeNow(file: string): Promise<boolean> {
		try {
			const ext = /\.(png|svg)$/i.test(file) ? file : file.replace(/\.(xml|dio)$/i, ".drawio");
			const buffer = await this.client.export(ext.endsWith(".png") || ext.endsWith(".svg") ? ext : ".drawio");
			fs.writeFileSync(file, Buffer.from(buffer.toString("base64"), "base64"));
			this.setDirty(false);
			documentHooks.saved?.(this, file);
			return true;
		} catch (e: any) {
			dialog.showErrorBox("Could not save", String(e?.message ?? e));
			return false;
		}
	}

	/** One Save dialog with every export format; the chosen extension decides the format. */
	public async exportAny(): Promise<void> {
		const base = (this.file ? path.basename(this.file) : "Untitled.drawio").replace(/\.(drawio|dio)(\.(svg|png))?$|\.(xml|svg|png)$/i, "");
		const dir = this.file ? path.dirname(this.file) : app.getPath("documents");
		const r = await dialog.showSaveDialog(this.win, {
			title: "Export",
			defaultPath: path.join(dir, `${base}.pdf`),
			filters: EXPORT_FORMATS.map((f) => ({ name: f.label, extensions: [f.ext] })),
		});
		if (r.canceled || !r.filePath) return;
		const lower = r.filePath.toLowerCase();
		const f = [...EXPORT_FORMATS].sort((a, b) => b.ext.length - a.ext.length).find((x) => lower.endsWith(`.${x.ext}`)) ?? EXPORT_FORMATS.find((x) => lower.endsWith(`.${x.ext.split(".").pop()}`));
		if (!f) return void dialog.showErrorBox("Export failed", `Pick one of: ${EXPORT_FORMATS.map((x) => `.${x.ext}`).join(", ")}`);
		try {
			await exportDiagram(this.client, f.format, r.filePath);
			shell.showItemInFolder(r.filePath);
		} catch (e: any) {
			dialog.showErrorBox("Export failed", String(e?.message ?? e));
		}
	}

	public async exportInteractive(format: ExportFormat): Promise<void> {
		const f = EXPORT_FORMATS.find((x) => x.format === format)!;
		const base = (this.file ? path.basename(this.file) : "Untitled.drawio").replace(/\.(drawio|dio)(\.(svg|png))?$|\.(xml|svg|png)$/i, "");
		const dir = this.file ? path.dirname(this.file) : app.getPath("documents");
		const r = await dialog.showSaveDialog(this.win, {
			title: `Export as ${f.label}`,
			defaultPath: path.join(dir, `${base}.${f.ext}`),
			filters: [{ name: f.label, extensions: [f.ext] }],
		});
		if (r.canceled || !r.filePath) return;
		try {
			await exportDiagram(this.client, format, r.filePath);
			shell.showItemInFolder(r.filePath);
		} catch (e: any) {
			dialog.showErrorBox("Export failed", String(e?.message ?? e));
		}
	}

	/** drawio_export from an agent: next to the diagram unless a path is given; never silently overwrites. */
	private async exportForTool(request: { format: string; path?: string; currentPageOnly?: boolean; overwrite?: boolean }) {
		const format = request.format as ExportFormat;
		const f = EXPORT_FORMATS.find((x) => x.format === format);
		if (!f) throw new Error(`format must be one of ${EXPORT_FORMATS.map((x) => x.format).join(", ")}`);
		const dir = this.file ? path.dirname(this.file) : app.getPath("documents");
		const base = (this.file ? path.basename(this.file) : "Untitled.drawio").replace(/\.(drawio|dio)(\.(svg|png))?$|\.(xml|svg|png)$/i, "");
		const target = request.path ? path.resolve(dir, request.path) : path.join(dir, `${base}.${f.ext}`);
		// (a folder the agent names is made, as before; a file in a folder that is new cannot be in anyone's way)
		fs.mkdirSync(path.dirname(target), { recursive: true });
		// Where it really lands (exportTarget.ts): a name that is a link to another file is refused here, and
		// the folders' own links are followed, so that what is compared, asked about and written is one place.
		const where = exportTarget(target);
		if (this.file && where.real === realPath(this.file)) throw new Error("That would replace the diagram itself.");
		if (where.exists) {
			if (!request.overwrite) throw new Error(`${target} exists. Pass overwrite: true to replace it (the user is asked).`);
			const r = await dialog.showMessageBox(this.win, { type: "warning", message: `Replace ${path.basename(target)} with a new export?`, detail: where.real, buttons: ["Replace", "Cancel"], defaultId: 1, cancelId: 1 });
			if (r.response !== 0) throw new Error("The user chose not to replace the file.");
		}
		const r = await renderDiagram(this.client, format, { currentPageOnly: request.currentPageOnly });
		// (never through a link, and never over a file that was not there when the user was asked)
		writeExport(where.real, r.data, where.exists);
		return { text: JSON.stringify({ path: target, bytes: r.data.length, note: r.note }), summary: `Exported ${path.basename(target)}` };
	}

	/** Set when the app was asked to quit: a window that held its closing back to finish something lets the quitting go on afterwards. */
	public static quitting = false;

	private async onClose(e: Electron.Event): Promise<void> {
		if (this.closing) return;
		// Sharing is still being started: the board may be made on the server at any moment. The window
		// waits for that, so that there is a session to end (and a board to close) when it goes.
		if (this.startingLive) {
			e.preventDefault();
			await this.startingLive;
			this.win.close();
			return;
		}
		const live = this.live?.status === "live" ? this.live : undefined;
		// What someone on a shared diagram changed last must have reached the board before the window
		// goes: it is given a moment, and if it still has not, they are asked.
		if (live && live.session.unsent > 0 && !this.leftUnsent) {
			e.preventDefault();
			if (await this.sharedOrLetGo("Closing")) {
				// (again, now through the ordinary questions)
				this.leftUnsent = true;
				this.win.close();
			} else DiagramWindow.quitting = false;
			return;
		}
		// A guest's window that is no file holds the board's diagram, which stays on the board: there is
		// nothing to save. One they saved a copy from is a file like any other, and is asked about.
		const toSave = this.dirty && !(live?.role === "guest" && !this.file);
		if (!toSave && !live) return;
		e.preventDefault();
		if (toSave) {
			const r = await dialog.showMessageBox(this.win, {
				type: "warning",
				message: `Save changes to ${this.fileName() ?? "Untitled"}?`,
				detail: "Your changes will be lost if you don't save them.",
				buttons: ["Save", "Don't Save", "Cancel"],
				defaultId: 0,
				cancelId: 2,
			});
			// (staying after all: the next time the window is closed, what is unsent then is waited for again)
			if (r.response === 2 || (r.response === 0 && !(await this.save()))) {
				this.leftUnsent = false;
				DiagramWindow.quitting = false;
				return;
			}
		}
		// The sharing is ended before the window goes, and waited for: a host's board is closed on the
		// server (the link stops working, the guests are told) while the app is still there to do it.
		if (this.live) {
			const ending = this.live;
			this.live = undefined;
			await ending.stop();
		}
		this.closing = true;
		this.win.close();
		// (the app was quitting and this window held it up: it goes on)
		if (live && DiagramWindow.quitting) setTimeout(() => app.quit(), 0);
	}

	private dispose(): void {
		// (the host's window closing ends the board for everyone; a guest's just leaves)
		void this.live?.stop();
		this.live = undefined;
		setTimeout(() => DiagramWindow.onClosed?.(), 0);
		clearTimeout(this.mappedTimer);
		this.dock.dispose();
		documentWindows.remove(this);
		this.offSettings?.();
		this.mapActions.dispose();
		this.mapper.close();
		this.chat.dispose();
		this.mcp.dispose();
		this.client.dispose();
		this.server.forgetPage(this.id);
		DiagramWindow.all.delete(this);
		if (DiagramWindow.lastFocused === this) DiagramWindow.lastFocused = undefined;
		for (const [k, v] of DiagramWindow.byEditor) if (v === this) DiagramWindow.byEditor.delete(k);
		for (const [k, v] of DiagramWindow.byChat) if (v === this) DiagramWindow.byChat.delete(k);
		if (!this.editorView.webContents.isDestroyed()) this.editorView.webContents.close();
		if (!this.chatView.webContents.isDestroyed()) this.chatView.webContents.close();
	}

	public static readonly openFilters = [{ name: "Diagrams", extensions: DIAGRAM_EXTS.map((e) => e.split(".").pop()!) }];
}

function drawioConfig(): DrawioConfig {
	return {
		compressXml: false,
		defaultLibraries: "general",
		suppressNewWindows: true,
		compact: true,
		hideMenuItems: ["exportAs", "importFrom", "print", "saveAndExit", "plugins", "exit"],
		hideMenus: ["language", "help"],
	} as DrawioConfig;
}

/** One draw.io menu entry, as desktop-menubar.js records it. */
export interface DrawioMenuItem {
	id?: string;
	label?: string;
	enabled?: boolean;
	checked?: boolean;
	shortcut?: string;
	key?: string;
	separator?: boolean;
	children?: DrawioMenuItem[] | null;
}
