import { storageLiteral } from "./drawioStorage";
import { EXCALIDRAW_SOURCE } from "./excalidrawFile";
import { themedPage } from "../palettes/palettes";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { paths } from "./paths";
// The page the extension shows in its webview, used unchanged (read-only import).
import webviewHtml from "../../../src/DrawioClient/webview-content.html";

const MIME: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json",
	".png": "image/png",
	".svg": "image/svg+xml",
	".gif": "image/gif",
	".jpg": "image/jpeg",
	".ico": "image/x-icon",
	".xml": "application/xml",
	".txt": "text/plain",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".map": "application/json",
};

export interface EditorPageOptions {
	dark: boolean | "auto";
	/** draw.io's storage for the page; a function is asked on every load, so a reload gets today's. */
	localStorage: Record<string, string> | (() => Record<string, string>);
}

/**
 * Serves the bundled draw.io webapp, the Draw.AI draw.io plugin and the editor page on
 * 127.0.0.1 (draw.io expects an http(s) origin). Read-only static files only.
 */
export class StaticServer {
	private server: http.Server | undefined;
	public base = "";
	private pages = new Map<string, EditorPageOptions>();
	/** The colour theme and accent the app's pages open with (main.ts sets it; see look.ts). */
	public look: () => { palette: string; accent: string | null } = () => ({ palette: "omni", accent: null });

	public async start(): Promise<void> {
		this.server = http.createServer((req, res) => this.handle(req, res));
		await new Promise<void>((r) => this.server!.listen(0, "127.0.0.1", r));
		this.base = `http://127.0.0.1:${(this.server.address() as any).port}`;
	}

	/** URL of an editor page for one window. */
	public editorUrl(id: string, options: EditorPageOptions): string {
		this.pages.set(id, options);
		return `${this.base}/editor/${id}.html`;
	}

	/** A window's editor page is gone with its window: its options (which reach the window itself) are let go. */
	public forgetPage(id: string): void {
		this.pages.delete(id);
	}

	private editorHtml(o: EditorPageOptions): string {
		const base = this.base;
		return (webviewHtml as string)
			.replace(/\$\$literal-vsuri\$\$/g, `${base}/webapp`)
			.replace("$$theme$$", JSON.stringify("kennedy"))
			.replace("$$appearance$$", JSON.stringify("0"))
			.replace("$$dark$$", JSON.stringify(o.dark === "auto" ? "auto" : o.dark ? "1" : "0"))
			.replace("$$lang$$", JSON.stringify("en"))
			.replace("$$simpleLabels$$", "false")
			.replace("$$chrome$$", JSON.stringify("1"))
			.replace("$$customPluginPaths$$", JSON.stringify([`${base}/ui/icons.js`, `${base}/ui/brandmark.js`, `${base}/ui/tips.js`, `${base}/ui/appmenu.js`, `${base}/plugin/theme.js`, `${base}/plugin/drawio-plugin.js`, `${base}/plugin/desktop-menu.js`, `${base}/plugin/desktop-toolbar.js`, `${base}/plugin/desktop-menubar.js`, `${base}/plugin/presentation.js`]))
			// draw.io keeps the Scratchpad (and other libraries) in the page's IndexedDB when there is
			// one. The app's pages get a new address (port) on every launch, so that database would be
			// empty each time: without it draw.io falls back to localStorage, which the app keeps in
			// its data folder. (The expression runs first thing in the page, before draw.io loads.)
			// The storage holds text the user wrote (labels of Scratchpad shapes): it goes in through a
			// function, so "$" in it is not read as a replacement pattern, and "<" is escaped, so it cannot
			// end the page's script. The page keeps the object where the app's plugin can update it.
			.replace("$$localStorage$$", () => `(Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true }), (window.omnidrawStorage = ${storageLiteral(typeof o.localStorage === "function" ? o.localStorage() : o.localStorage)}))`)
			// (the look and the toolbar's place are in the page's address: see DiagramWindow)
			.replace("$$omniConfig$$", "null")
			.replace("$$additionalCode$$", "[]");
	}

	private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
		const url = new URL(req.url ?? "/", "http://x");
		let p: string;
		try {
			p = decodeURIComponent(url.pathname);
		} catch {
			return void res.writeHead(400).end();
		}
		if (p.includes("\0")) return void res.writeHead(400).end();
		const page = /^\/editor\/([\w-]+)\.html$/.exec(p);
		if (page) {
			const o = this.pages.get(page[1]);
			if (!o) return void res.writeHead(404).end();
			res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-store" });
			return void res.end(this.editorHtml(o));
		}
		if (p === "/chat.html" || p === "/mapper.html" || p === "/live.html" || p === "/settings.html" || p === "/workshop.html" || p === "/excalidraw.html" || p === "/home.html") {
			const nonce = crypto.randomBytes(16).toString("hex");
			const html = fs
				.readFileSync(path.join(paths.out, p.slice(1)), "utf8")
				.replace(/\$\$nonce\$\$/g, nonce)
				.replace(/\$\$cspSource\$\$/g, this.base)
				// (the Excalidraw page: what a drawing saved here names as its source)
				.replace("$$source$$", EXCALIDRAW_SOURCE);
			// the colour theme: its files, and the theme and accent there before the page paints (see palettes.ts)
			const themed = themedPage(html, nonce, this.look());
			res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-store" });
			return void res.end(themed);
		}
		let file: string | undefined;
		if (["/plugin/theme.js", "/plugin/drawio-plugin.js", "/plugin/drawio-plugin.js.map", "/plugin/desktop-menu.js", "/plugin/desktop-toolbar.js", "/plugin/desktop-menubar.js", "/plugin/presentation.js"].includes(p)) {
			file = path.join(paths.out, path.basename(p));
		} else if (p.startsWith("/ui/")) {
			// the app's own look: theme CSS, the dot modules, fonts (see build.mjs)
			const ui = path.join(paths.out, "ui");
			file = path.join(ui, p.slice("/ui/".length));
			if (!file.startsWith(ui + path.sep)) return void res.writeHead(403).end();
		} else if (p.startsWith("/excalidraw/")) {
			// the Excalidraw editor page's code, styles and fonts (see build.mjs)
			const dir = path.join(paths.out, "excalidraw");
			file = path.join(dir, p.slice("/excalidraw/".length));
			if (!file.startsWith(dir + path.sep)) return void res.writeHead(403).end();
		} else if (p.startsWith("/webapp/")) {
			file = path.join(paths.webapp, p.slice("/webapp/".length));
			if (!file.startsWith(paths.webapp + path.sep)) return void res.writeHead(403).end();
		}
		if (!file) return void res.writeHead(404).end();
		fs.stat(file, (err, st) => {
			if (err || !st.isFile()) return void res.writeHead(404).end();
			// A validator, and "ask each time": a new window then gets a 304 for what it already has, and
			// the page uses its cached copy (and the code compiled from it) instead of fetching draw.io's
			// 10 MB app.min.js again and compiling it again. A file that changed gets a new one.
			const validators = { "cache-control": "no-cache", etag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, "last-modified": st.mtime.toUTCString() };
			if (req.headers["if-none-match"] === validators.etag) return void res.writeHead(304, validators).end();
			res.writeHead(200, { ...validators, "content-type": MIME[path.extname(file!).toLowerCase()] ?? "application/octet-stream", "content-length": st.size });
			fs.createReadStream(file!).pipe(res);
		});
	}

	public dispose(): void {
		this.server?.close();
	}
}
