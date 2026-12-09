import { app, BaseWindow, dialog, ipcMain, shell, WebContentsView } from "electron";
import type { AppMenuNode } from "./appMenu";
import { pageBackground } from "./look";
import * as fs from "fs";
import * as path from "path";
import { ChatController, type ChatEditor } from "./chatController";
import { ChatDock, documentHooks, documentWindows, windowPlacement, type DocumentWindow } from "./documentShell";
import { canonicalPath } from "./library/library";
import { baseName, EXCALIDRAW_MIME, ExcalidrawFileError, formatForPath, pictureToWrite, readScene, sceneTextToWrite, type ExcalidrawFormat } from "./excalidrawFile";
import { exportTarget, realPath, writeExport } from "./exportTarget";
import { ExcalidrawEndpoint, ExcalidrawToolbox, PageToolError } from "./excalidrawTools";
import { paths } from "./paths";
import { documentKey } from "./shortcuts";
import { onSettingsChanged, settings, type Settings } from "./settings";
import type { StaticServer } from "./staticServer";
import { tellFront } from "./windowFront";



let nextId = 1;

/**
 * One Excalidraw drawing: a window with the Excalidraw editor on one side and the chat on the
 * other, in the same shell as a diagram window (documentShell.ts). The editor is the real
 * Excalidraw (src/renderer/excalidraw/app.tsx); this class is the document around it: the file,
 * unsaved changes, Save and Save As, export, and the question asked before the window closes.
 * The chat is the app's (ChatController), with the drawing's own tools (excalidrawTools.ts):
 * an agent's changes are made by the editor page and stay pending until they are kept or reverted.
 *
 * A drawing is a `.excalidraw` file (Excalidraw's JSON), or a PNG or SVG with the drawing inside
 * it: those are saved back as the pictures they are.
 */
export class ExcalidrawWindow implements DocumentWindow {
	public readonly kind = "excalidraw" as const;
	public static readonly all = new Set<ExcalidrawWindow>();
	private static byEditor = new Map<number, ExcalidrawWindow>();
	private static byChat = new Map<number, ExcalidrawWindow>();
	/** App-level commands the window's bar and Excalidraw's menu can run. Set by main.ts. */
	/** The menu bar's menus as they are now, and a pick from them: the logo's menu in the bar (see appMenu.ts). */
	public static appMenu: { snapshot(): AppMenuNode[]; run(path: unknown, label: unknown): void } = { snapshot: () => [], run: () => undefined };
	public static appCommands: { newDrawing(): void; open(): void; openPath(file: string): void; settings(section?: string): void } = { newDrawing: () => undefined, open: () => undefined, openPath: () => undefined, settings: () => undefined };
	/** Called when a window comes to the front (it got the focus, or its drawing has just loaded), and after one closes: main.ts rebuilds the menu bar. */
	public static onFront: (() => void) | undefined;
	public static onClosed: (() => void) | undefined;
	/**
	 * Called when a window that was asked to close stays open after all (Cancel, a save that failed, a
	 * question of its own already open). If the app was quitting, that is over: main.ts says so to the
	 * diagram windows, which go on with a quit they held up (DiagramWindow.quitting).
	 */
	public static onStayed: (() => void) | undefined;
	/** How a failure is shown (the end-to-end run records it instead of stopping at a dialog). */
	public static showError: (title: string, message: string) => void = (title, message) => dialog.showErrorBox(title, message);

	public readonly id = `x${nextId++}`;
	/** A BaseWindow with two views, as a diagram window is (see DiagramWindow.win). */
	public readonly win: BaseWindow;
	public readonly editorView: WebContentsView;
	public readonly chatView: WebContentsView;
	public file: string | undefined;
	private format: ExcalidrawFormat;
	private dirty = false;
	private loaded = false;
	private loadedWaiters: (() => void)[] = [];
	private closing = false;
	/** A Save As, export or close question of this window is open (a second one is not started over it). */
	private asking = false;
	private readonly dock: ChatDock;
	private offSettings: (() => void) | undefined;
	private requestSeq = 0;
	private requests = new Map<number, { resolve: (r: Serialized) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
	/** Tool calls the editor page is carrying out. */
	private toolCalls = new Map<number, { resolve: (r: unknown) => void; reject: (e: Error) => void; done: () => void }>();
	/** What is selected in the drawing, and what is pending of an agent's changes, as the page last said. */
	private selection: string[] = [];
	private review: ChatEditor["pendingReview"];
	public readonly chat: ChatController;
	private readonly mcp: ExcalidrawEndpoint;
	/** Saves whose file is written and whose page has not yet said whether the drawing changed meanwhile. */
	private confirmations = new Map<number, () => void>();

	/**
	 * Opens a drawing in a window of its own (the window it is already open in comes to the front), or
	 * a new, empty one. A file that is not an Excalidraw drawing is refused with a message, and no window opens.
	 */
	public static async open(server: StaticServer, file?: string): Promise<ExcalidrawWindow | undefined> {
		if (file) {
			// (by the file's real place: the same file by another path, one with a link in it, is not opened twice)
			const real = canonicalPath(file);
			const existing = [...ExcalidrawWindow.all].find((w) => w.file && canonicalPath(w.file) === real);
			if (existing) {
				existing.win.focus();
				return existing;
			}
			try {
				ExcalidrawWindow.read(file);
			} catch (e: any) {
				ExcalidrawWindow.showError("Could not open the drawing", String(e?.message ?? e));
				return undefined;
			}
		}
		const w = new ExcalidrawWindow(server, file);
		if (file) documentHooks.opened?.(w, file);
		await w.start();
		return w;
	}

	/** The file's bytes, once they are known to hold a drawing. */
	private static read(file: string): { bytes: Buffer; format: ExcalidrawFormat } {
		const format = formatForPath(file);
		if (!format) throw new ExcalidrawFileError(`${path.basename(file)} is not an Excalidraw drawing.`);
		const bytes = fs.readFileSync(file);
		readScene(format, bytes, path.basename(file));
		return { bytes, format };
	}

	public static installIpc(): void {
		ipcMain.on("excalidraw:toHost", (e, msg) => ExcalidrawWindow.byEditor.get(e.sender.id)?.onEditorMessage(msg));
		ipcMain.handle("excalidraw:document", (e) => ExcalidrawWindow.byEditor.get(e.sender.id)?.documentForPage());
		// (the chat page is the diagram windows' too: each kind of window answers its own)
		ipcMain.on("chat:toHost", (e, msg) => ExcalidrawWindow.byChat.get(e.sender.id)?.onChatMessage(msg));
	}

	private constructor(private readonly server: StaticServer, file: string | undefined) {
		this.file = file;
		this.format = (file && formatForPath(file)) || "json";
		this.win = new BaseWindow({
			...windowPlacement(),
			minWidth: 800,
			minHeight: 500,
			title: "OmniDraw",
			backgroundColor: pageBackground(),
			show: false,
		});
		const prefs = (preload: string) => ({
			preload: path.join(paths.out, preload),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
		});
		this.editorView = new WebContentsView({ webPreferences: prefs("preload-excalidraw.js") });
		this.chatView = new WebContentsView({ webPreferences: prefs("preload-chat.js") });
		this.win.contentView.addChildView(this.editorView);
		this.win.contentView.addChildView(this.chatView);
		// (the drawing's own page has no dots: only the chat hears whether the window is in front)
		tellFront(this.win, [this.chatView.webContents]);
		this.dock = new ChatDock(this.win, this.editorView, this.chatView, { changed: () => this.sendLook() });
		const window = this;
		/** The drawing's editor, as the chat sees it (what a diagram's draw.io client is for a diagram's chat). */
		const editor: ChatEditor = {
			get currentSelection() {
				return window.selection;
			},
			get pendingReview() {
				return window.review;
			},
			aiSetStatus: (working, text) => this.sendToEditor({ type: "aiStatus", working, text }),
			aiResolveReview: (decision) => this.resolveReview(decision),
		};
		this.mcp = new ExcalidrawEndpoint(
			new ExcalidrawToolbox({ fileName: () => this.fileName(), page: (name, args, signal) => this.pageTool(name, args, signal), exportForTool: (request, signal) => this.exportForTool(request, signal) }),
			() => this.fileName()
		);
		this.chat = new ChatController(
			{
				client: () => editor,
				fileName: () => this.fileName(),
				cwd: () => this.cwd(),
				ready: () => this.loaded,
				openSettings: (section) => ExcalidrawWindow.appCommands.settings(section),
				collapseChat: () => this.dock.setVisible(false),
				resizeChatTo: (screenX, done) => this.dock.resizeTo(screenX, done),
			},
			this.mcp
		);
		this.chat.attach(this.chatView.webContents);
		ExcalidrawWindow.byEditor.set(this.editorView.webContents.id, this);
		ExcalidrawWindow.byChat.set(this.chatView.webContents.id, this);
		ExcalidrawWindow.all.add(this);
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
		// Keys that are the document's in this window: Save, Save As, Open, Export as PNG. Excalidraw has
		// its own idea of each (a download, a file picker, its export dialog), so the page never sees
		// them: they are taken here, before the page and before the menu bar (which shows the same keys,
		// and answers them when the chat has the focus).
		this.editorView.webContents.on("before-input-event", (e, input) => {
			const command = documentKey(input);
			if (!command) return;
			e.preventDefault();
			this.runCommand(command);
		});
		// (the page starting again, as after View → Reload Editor: it asks for the document anew)
		this.editorView.webContents.on("did-start-navigation", (_e, _url, inPlace, isMainFrame) => {
			if (!isMainFrame || inPlace) return;
			this.loaded = false;
			this.failRequests("The editor was reloaded.");
			// (what was pending is the drawing's as it is read from the file again)
			this.selection = [];
			this.review = undefined;
		});

		this.win.on("resize", () => this.dock.layout());
		this.win.on("close", (e) => void this.onClose(e));
		this.win.on("closed", () => this.dispose());
		this.win.on("focus", () => {
			documentWindows.used(this);
			ExcalidrawWindow.onFront?.();
			this.chat.postState();
		});
		this.offSettings = onSettingsChanged((_s, patch) => this.applySettings(patch));
		this.dock.layout();
		this.updateTitle();
	}

	private async start(): Promise<void> {
		// (the chat asks for the drawing's tools as soon as its page is there)
		await this.mcp.start();
		this.win.show();
		this.editorView.webContents.focus();
		void this.editorView.webContents.loadURL(`${this.server.base}/excalidraw.html`);
		void this.chatView.webContents.loadURL(`${this.server.base}/chat.html`);
	}

	/** Settings changed (in the Settings window): follow them in this window. */
	private applySettings(patch: Partial<Settings>): void {
		if (this.win.isDestroyed()) return;
		if ("chat" in patch || "chatWidth" in patch) this.dock.layout();
		if ("appearance" in patch || "chat" in patch) this.sendLook();
		// (a catalog-only change is a chat recording what its agent offers: the chat redraws only where
		// its picker lists those models, that is, an API key's chat or an agent not started yet)
		if ("models" in patch || "agents" in patch || "appearance" in patch || "chat" in patch) this.chat.settingsChanged("agents" in patch);
		else if ("modelCatalog" in patch) this.chat.catalogChanged();
	}

	// ----- the editor page -----

	private sendToEditor(msg: unknown): void {
		if (!this.editorView.webContents.isDestroyed()) this.editorView.webContents.send("excalidraw:toWebview", msg);
	}

	private look(): { chatVisible: boolean; chatSide: "left" | "right"; iconStyle: string } {
		const s = settings();
		return { chatVisible: this.dock.visible, chatSide: s.chat.side, iconStyle: s.appearance.iconStyle };
	}

	/** The document's name and the window's look, for the bar above the canvas. */
	private sendLook(): void {
		this.sendToEditor({ type: "look", name: this.displayName(), saved: !!this.file, look: this.look() });
	}

	/** What the page asks for when it starts: the file's bytes (none for a new drawing). */
	private documentForPage(): { name: string; saved: boolean; bytes?: Uint8Array; mime?: string; error?: string; look: ReturnType<ExcalidrawWindow["look"]> } {
		const base = { name: this.displayName(), saved: !!this.file, look: this.look() };
		if (!this.file) return base;
		try {
			const { bytes, format } = ExcalidrawWindow.read(this.file);
			return { ...base, bytes: new Uint8Array(bytes), mime: EXCALIDRAW_MIME[format] };
		} catch (e: any) {
			return { ...base, error: String(e?.message ?? e) };
		}
	}

	private onEditorMessage(msg: any): void {
		switch (msg?.type) {
			case "loaded":
				this.loaded = true;
				this.setDirty(false);
				this.loadedWaiters.splice(0).forEach((r) => r());
				ExcalidrawWindow.onFront?.();
				this.chat.postState();
				break;
			case "loadFailed":
				// (the file was a drawing when the window opened: it changed, or went, since)
				ExcalidrawWindow.showError("Could not open the drawing", String(msg.message ?? ""));
				this.closing = true;
				if (!this.win.isDestroyed()) this.win.close();
				break;
			case "dirty":
				this.setDirty(!!msg.dirty);
				break;
			case "selection":
				this.selection = Array.isArray(msg.ids) ? msg.ids.filter((id: unknown): id is string => typeof id === "string").slice(0, 2000) : [];
				this.chat.postState();
				break;
			case "review": {
				const count = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0);
				this.review = msg.pending ? { pending: true, summary: { added: count(msg.summary?.added), changed: count(msg.summary?.changed), removed: count(msg.summary?.removed) } } : undefined;
				this.chat.postState();
				break;
			}
			case "toolResult": {
				const call = this.toolCalls.get(Number(msg.id));
				if (!call) break;
				call.done();
				if (msg.ok) call.resolve(msg.result);
				else call.reject(msg.forModel ? new PageToolError(String(msg.error)) : new Error(String(msg.error || "The editor could not do that.")));
				break;
			}
			case "command":
				this.runCommand(String(msg.command));
				break;
			case "appMenu":
				this.sendToEditor({ type: "appMenu", reqId: msg.reqId, menus: ExcalidrawWindow.appMenu.snapshot() });
				break;
			case "appMenuPick":
				ExcalidrawWindow.appMenu.run(msg.path, msg.label);
				break;
			case "openPath":
				if (typeof msg.path === "string" && path.isAbsolute(msg.path)) ExcalidrawWindow.appCommands.openPath(msg.path);
				break;
			case "savedState":
				// (what the page holds now, against what was just written)
				this.setDirty(!!msg.dirty);
				this.confirmations.get(Number(msg.id))?.();
				break;
			case "serialized": {
				const request = this.requests.get(Number(msg.id));
				if (!request) break;
				this.requests.delete(Number(msg.id));
				clearTimeout(request.timer);
				if (msg.ok) request.resolve({ data: msg.data, stamp: String(msg.stamp), elements: Number(msg.elements) });
				else request.reject(new Error(String(msg.error || "The editor could not hand over the drawing.")));
				break;
			}
		}
	}

	/** Commands from the bar above the canvas and from Excalidraw's menu. */
	public runCommand(command: string): void {
		switch (command) {
			case "new": return ExcalidrawWindow.appCommands.newDrawing();
			case "open": return ExcalidrawWindow.appCommands.open();
			case "save": return void this.save();
			case "saveAs": return void this.saveAs();
			case "exportPng": return void this.exportInteractive("png");
			case "exportSvg": return void this.exportInteractive("svg");
			case "toggleChat": return this.toggleChat();
			case "settings": return ExcalidrawWindow.appCommands.settings();
		}
	}

	/**
	 * Undo, redo or select all from the menu bar, for the drawing: they are Excalidraw's own keys.
	 * False when they are not the drawing's to take (text is being typed, or the page is not there).
	 */
	public async runEdit(action: "undo" | "redo" | "selectAll"): Promise<boolean> {
		if (!this.loaded || this.editorView.webContents.isDestroyed()) return false;
		try {
			return !!(await this.editorView.webContents.executeJavaScript(`!!(window.omnidrawExcalidraw && window.omnidrawExcalidraw.edit(${JSON.stringify(action)}))`));
		} catch {
			return false;
		}
	}

	public whenLoaded(): Promise<void> {
		return this.loaded ? Promise.resolve() : new Promise((r) => this.loadedWaiters.push(r));
	}

	public get isDirty(): boolean {
		return this.dirty;
	}

	/** The drawing as the contents of a file of that format, checked (see excalidrawFile.ts), and what it held then. */
	/** The drawing as a file's contents, or ("card") as the picture its card on the home screen shows (a PNG without the drawing in it). */
	private async contents(format: ExcalidrawFormat | "card"): Promise<{ bytes: Buffer; stamp: string }> {
		if (!this.loaded) throw new Error("The drawing is still loading. Try again in a moment.");
		const r = await new Promise<Serialized>((resolve, reject) => {
			const id = ++this.requestSeq;
			const timer = setTimeout(() => {
				this.requests.delete(id);
				reject(new Error("The editor did not hand over the drawing in time."));
			}, 60_000);
			this.requests.set(id, { resolve, reject, timer });
			this.sendToEditor({ type: "serialize", id, format });
		});
		const bytes = format === "json" ? Buffer.from(sceneTextToWrite(r.data), "utf8") : format === "card" ? cardPicture(r.data) : pictureToWrite(format, r.data, r.elements);
		return { bytes, stamp: r.stamp };
	}

	/** How long the editor page is given for a tool call (the end-to-end run shortens it). */
	public static toolTimeout = 120_000;

	/** Has the editor page carry out a tool call of an agent's (the arguments are checked: excalidrawTools.ts). */

	private pageTool(name: string, args: unknown, signal?: AbortSignal): Promise<any> {
		if (!this.loaded) return Promise.reject(new Error("The drawing is still loading. Try again in a moment."));
		if (signal?.aborted) return Promise.reject(new Error("Stopped."));
		return new Promise((resolve, reject) => {
			const id = ++this.requestSeq;
			const timer = setTimeout(() => {
				done();
				// (the page is told, as when the request is stopped: what it is still waiting for must not change the drawing once the caller has been told it failed)
				this.sendToEditor({ type: "cancelTool", id });
				reject(new Error("The editor did not answer in time."));
			}, ExcalidrawWindow.toolTimeout);
			const stopped = () => {
				done();
				// (the page is told too: a call that is still waiting for something there must not change the drawing afterwards)
				this.sendToEditor({ type: "cancelTool", id });
				reject(new Error("Stopped."));
			};
			const done = () => {
				clearTimeout(timer);
				signal?.removeEventListener("abort", stopped);
				this.toolCalls.delete(id);
			};
			signal?.addEventListener("abort", stopped, { once: true });
			this.toolCalls.set(id, { resolve, reject, done });
			this.sendToEditor({ type: "tool", id, name, args });
		});
	}

	/** A tool call from outside the window's own chat (the end-to-end run). */
	public callTool(name: string, args: unknown) {
		return this.mcp.call(name, args);
	}

	/** Keep (accept) or revert (reject) what is pending of an agent's changes. */
	public resolveReview(decision: "accept" | "reject"): void {
		this.sendToEditor({ type: "resolveReview", decision });
	}

	/** Folder the agent works in: the drawing's folder. */
	public cwd(): string {
		return this.file ? path.dirname(this.file) : app.getPath("documents");
	}

	private failRequests(reason: string): void {
		for (const call of [...this.toolCalls.values()]) {
			call.done();
			call.reject(new Error(reason));
		}
		for (const done of [...this.confirmations.values()]) done();
		for (const [id, request] of this.requests) {
			clearTimeout(request.timer);
			request.reject(new Error(reason));
			this.requests.delete(id);
		}
	}

	// ----- the chat -----

	/** The chat panel's messages, for its controller (its agent works on this drawing with excalidrawTools.ts's tools). */
	private onChatMessage(msg: any): void {
		void this.chat.onMessage(msg);
	}

	public toggleChat(): void {
		this.dock.toggle();
	}

	public resizeChat(delta: number): void {
		this.dock.resize(delta);
	}

	// ----- document -----

	public fileName(): string | undefined {
		return this.file ? path.basename(this.file) : undefined;
	}

	private displayName(): string {
		return this.fileName() ?? "Untitled drawing";
	}

	public movedTo(file: string): void {
		this.file = file;
		this.updateTitle();
		this.sendLook();
		this.chat.postState();
		// (an agent at work on it works in its folder: in another folder now, it starts again there)
		this.chat.folderChanged();
	}

	/** What the drawing was when it was last written to its file (the editor's mark of it). */
	private savedStamp: string | undefined;

	public async picture(): Promise<Buffer | undefined> {
		// (the picture comes with the mark of what it is a picture of: only the saved drawing's is the file's)
		const { bytes, stamp } = await this.contents("card");
		return stamp === this.savedStamp ? bytes : undefined;
	}

	private setDirty(dirty: boolean): void {
		const was = this.dirty;
		this.dirty = dirty;
		this.updateTitle();
		if (was !== dirty) documentHooks.changed?.(this);
	}

	private updateTitle(): void {
		if (this.win.isDestroyed()) return;
		this.win.setTitle(`${this.displayName()}${this.dirty ? " •" : ""} — OmniDraw`);
		this.win.setDocumentEdited(this.dirty);
		if (this.file) this.win.setRepresentedFilename(this.file);
	}

	public async save(): Promise<boolean> {
		if (!this.file) return this.saveAs();
		return this.writeTo(this.file, this.format);
	}

	public async saveAs(): Promise<boolean> {
		if (this.asking) return false;
		this.asking = true;
		try {
			const r = await dialog.showSaveDialog(this.win, {
				defaultPath: this.file ?? path.join(app.getPath("documents"), "Untitled.excalidraw"),
				filters: [
					{ name: "Excalidraw", extensions: ["excalidraw"] },
					{ name: "Editable PNG (.excalidraw.png)", extensions: ["excalidraw.png"] },
					{ name: "Editable SVG (.excalidraw.svg)", extensions: ["excalidraw.svg"] },
				],
			});
			if (r.canceled || !r.filePath) return false;
			// (a name without an ending the app knows becomes a .excalidraw file)
			const target = await this.namedFile(r.filePath, !!formatForPath(r.filePath), ".excalidraw");
			return target ? await this.saveTo(target) : false;
		} finally {
			this.asking = false;
		}
	}

	/**
	 * The file a name chosen in a save dialog stands for: the name itself when it `fits`, else the
	 * name with `ending` added. The dialog asked about replacing the name it was given, not the one
	 * made here: when that file exists, the user is asked about it. Undefined when they say no.
	 */
	private async namedFile(chosen: string, fits: boolean, ending: string): Promise<string | undefined> {
		if (fits) return chosen;
		const target = chosen + ending;
		if (fs.existsSync(target)) {
			const replace = await dialog.showMessageBox(this.win, { type: "warning", message: `Replace ${path.basename(target)}?`, detail: `A file with that name is already there (${path.basename(chosen)} became ${path.basename(target)}).`, buttons: ["Replace", "Cancel"], defaultId: 1, cancelId: 1 });
			if (replace.response !== 0) return undefined;
		}
		return target;
	}

	/** Saves the drawing under a (new) name, in the format the name says, and makes that its file. */
	public async saveTo(target: string): Promise<boolean> {
		const format = formatForPath(target);
		if (!format) {
			ExcalidrawWindow.showError("Could not save", `${path.basename(target)} is not a name for a drawing: use .excalidraw, .excalidraw.png or .excalidraw.svg.`);
			return false;
		}
		const other = [...ExcalidrawWindow.all].find((w) => w !== this && w.file && path.resolve(w.file) === path.resolve(target));
		if (other) {
			ExcalidrawWindow.showError("Could not save", `${path.basename(target)} is open in another window. Close that window first, or pick another name.`);
			return false;
		}
		if (!(await this.writeTo(target, format))) return false;
		this.file = target;
		this.format = format;
		app.addRecentDocument(target);
		this.updateTitle();
		this.sendLook();
		this.chat.postState();
		this.chat.folderChanged();
		return true;
	}

	/** The saves under way (see DocumentWindow.whenSaved). */
	private writing = new Set<Promise<boolean>>();

	public async whenSaved(): Promise<void> {
		while (this.writing.size) await Promise.allSettled([...this.writing]);
	}

	private writeTo(file: string, format: ExcalidrawFormat): Promise<boolean> {
		const run = this.writeNow(file, format);
		this.writing.add(run);
		void run.finally(() => this.writing.delete(run));
		return run;
	}

	private async writeNow(file: string, format: ExcalidrawFormat): Promise<boolean> {
		try {
			const { bytes, stamp } = await this.contents(format);
			fs.writeFileSync(file, bytes);
			this.savedStamp = stamp;
			await this.confirmSaved(stamp);
			documentHooks.saved?.(this, file);
			return true;
		} catch (e: any) {
			ExcalidrawWindow.showError("Could not save", String(e?.message ?? e));
			return false;
		}
	}

	/**
	 * Tells the page what was written, and waits for it to say whether the drawing has changed since
	 * it handed that over (the editor stays usable while a picture is made and a file is written).
	 * When this returns, `dirty` is true exactly if there is something the file does not have. A page
	 * that does not answer leaves it as it was: unsaved.
	 */
	private async confirmSaved(stamp: string): Promise<void> {
		const id = ++this.requestSeq;
		await new Promise<void>((resolve) => {
			const done = () => {
				clearTimeout(timer);
				this.confirmations.delete(id);
				resolve();
			};
			const timer = setTimeout(done, 5_000);
			this.confirmations.set(id, done);
			this.sendToEditor({ type: "saved", id, stamp });
		});
	}

	/** Export as a PNG or SVG picture with the drawing inside it: it opens again for editing, here or in Excalidraw. */
	public async exportInteractive(format: "png" | "svg"): Promise<void> {
		if (this.asking) return;
		this.asking = true;
		try {
			const label = format === "png" ? "PNG" : "SVG";
			const dir = this.file ? path.dirname(this.file) : app.getPath("documents");
			const r = await dialog.showSaveDialog(this.win, {
				title: `Export as ${label}`,
				defaultPath: path.join(dir, `${baseName(this.fileName() ?? "Untitled")}.${format}`),
				filters: [{ name: `${label} with the drawing inside`, extensions: [format] }],
			});
			if (r.canceled || !r.filePath) return;
			// (a PNG export named drawing.svg is written as drawing.svg.png)
			const target = await this.namedFile(r.filePath, formatForPath(r.filePath) === format, `.${format}`);
			if (target && (await this.exportTo(format, target))) shell.showItemInFolder(target);
		} finally {
			this.asking = false;
		}
	}

	/** Writes the picture. A drawing that is itself that picture is saved instead (it is the same file). */
	public async exportTo(format: "png" | "svg", target: string): Promise<boolean> {
		if (this.file && path.resolve(target) === path.resolve(this.file)) return this.save();
		if ([...ExcalidrawWindow.all].some((w) => w !== this && w.file && path.resolve(w.file) === path.resolve(target))) {
			ExcalidrawWindow.showError("Export failed", `${path.basename(target)} is open in another window. Close that window first, or pick another name.`);
			return false;
		}
		try {
			const { bytes } = await this.contents(format);
			fs.writeFileSync(target, bytes);
			return true;
		} catch (e: any) {
			ExcalidrawWindow.showError("Export failed", String(e?.message ?? e));
			return false;
		}
	}

	/** excalidraw_export from an agent: next to the drawing unless a path is given; never silently overwrites. */
	private async exportForTool(request: { format: string; path?: string; overwrite?: boolean }, signal?: AbortSignal): Promise<{ path: string; bytes: number }> {
		// (a request that was stopped writes nothing: asked again at each point the export waits at)
		const unlessStopped = () => {
			if (signal?.aborted) throw new Error("Stopped.");
		};
		unlessStopped();
		const format: ExcalidrawFormat = request.format === "excalidraw" ? "json" : (request.format as "png" | "svg");
		const ending = request.format;
		const dir = this.cwd();
		const target = request.path ? path.resolve(dir, request.path) : path.join(dir, `${baseName(this.fileName() ?? "Untitled")}.${ending === "excalidraw" ? "copy.excalidraw" : ending}`);
		if (formatForPath(target) !== format) throw new Error(`The path must end in .${ending} for this format.`);
		// (where it really lands, see exportTarget.ts: a name that is a link to another file is refused here, and the folders' own links are followed,
		// so that what is compared, asked about and written is one and the same place)
		const where = exportTarget(target);
		if (this.file && where.real === realPath(this.file)) throw new Error("That would replace the drawing itself.");
		if ([...ExcalidrawWindow.all].some((w) => w.file && realPath(w.file) === where.real)) throw new Error(`${path.basename(target)} is open in another window.`);
		if (where.exists) {
			if (!request.overwrite) throw new Error(`${target} exists. Pass overwrite: true to replace it (the user is asked).`);
			// (stopping the request takes the question away, as if it were answered Cancel)
			const r = await dialog.showMessageBox(this.win, { type: "warning", message: `Replace ${path.basename(target)} with a new export?`, detail: where.real, buttons: ["Replace", "Cancel"], defaultId: 1, cancelId: 1, ...(signal ? { signal } : {}) });
			unlessStopped();
			if (r.response !== 0) throw new Error("The user chose not to replace the file.");
		}
		const { bytes } = await this.contents(format);
		unlessStopped();
		// (never through a link, and never over a file that was not there when the user was asked)
		writeExport(where.real, bytes, where.exists);
		return { path: target, bytes: bytes.length };
	}

	private async onClose(e: Electron.Event): Promise<void> {
		if (this.closing || !this.dirty) return;
		e.preventDefault();
		if (this.asking) return void ExcalidrawWindow.onStayed?.();
		this.asking = true;
		let response: number;
		try {
			response = (
				await dialog.showMessageBox(this.win, {
					type: "warning",
					message: `Save changes to ${this.displayName()}?`,
					detail: "Your changes will be lost if you don't save them.",
					buttons: ["Save", "Don't Save", "Cancel"],
					defaultId: 0,
					cancelId: 2,
				})
			).response;
		} finally {
			this.asking = false;
		}
		if (response === 2) return void ExcalidrawWindow.onStayed?.();
		if (response === 0) {
			if (!(await this.save())) return void ExcalidrawWindow.onStayed?.();
			// Changed while it was being saved (the editor stays usable meanwhile): those changes are not
			// in the file, so the window does not close over them. It asks again.
			if (this.dirty) return void this.win.close();
		}
		this.closing = true;
		this.win.close();
	}

	private dispose(): void {
		setTimeout(() => ExcalidrawWindow.onClosed?.(), 0);
		this.failRequests("The window was closed.");
		this.loadedWaiters.splice(0).forEach((r) => r());
		this.dock.dispose();
		this.offSettings?.();
		this.chat.dispose();
		this.mcp.dispose();
		documentWindows.remove(this);
		ExcalidrawWindow.all.delete(this);
		for (const [k, v] of ExcalidrawWindow.byEditor) if (v === this) ExcalidrawWindow.byEditor.delete(k);
		for (const [k, v] of ExcalidrawWindow.byChat) if (v === this) ExcalidrawWindow.byChat.delete(k);
		if (!this.editorView.webContents.isDestroyed()) this.editorView.webContents.close();
		if (!this.chatView.webContents.isDestroyed()) this.chatView.webContents.close();
	}
}

/** What the editor page hands over when asked for the drawing. */
/** A card's picture as the editor handed it over: a PNG (never written to the drawing's file). */
function cardPicture(data: unknown): Buffer {
	const bytes = data instanceof Uint8Array ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : undefined;
	if (!bytes || bytes.length < 8 || bytes.readUInt32BE(0) !== 0x89504e47) throw new Error("The editor did not hand over a picture.");
	return bytes;
}

interface Serialized {
	data: unknown;
	stamp: string;
	elements: number;
}
