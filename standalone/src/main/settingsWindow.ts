import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { pageBackground } from "./look";
import * as fs from "fs";
import * as path from "path";
import { adapterPackages, AgentId, agentStatuses } from "./agents";
import { refreshAdapterVersions } from "./adapterVersions";
import { apiAccess } from "./api/catalog";
import { ApiKeysPanel } from "./api/keysPanel";
import { checkServer } from "./live/connection";
import { serverOrigin } from "./live/protocol";
import { chatToolList } from "./mcpServer";
import { probeModels, probing } from "./modelProbe";
import { paths } from "./paths";
import { onSettingsChanged, settings, settingsPath, ShapeLocation, updateSettings, type Settings } from "./settings";
import type { StaticServer } from "./staticServer";

/** Top-level settings keys the window may change (the rest are the app's own bookkeeping). */
const EDITABLE: (keyof Settings)[] = ["appearance", "chat", "chatWidth", "models", "editor", "agents", "shapes", "workshop", "sharing"];

/** OmniDraw → Settings…: one window for the whole app. */
export class SettingsWindow {
	private static win: BrowserWindow | undefined;
	private static installed = false;
	/** Opens the Shape Workshop's gallery (main.ts sets it). */
	public static openWorkshop: (() => void) | undefined;
	/** Agents asked for their models since the app started, and what went wrong for each. */
	private static asked = new Set<AgentId>();
	private static modelErrors = new Map<AgentId, string>();
	/** The page's other half for API keys (keysPanel.ts). */
	private static readonly keysPanel = new ApiKeysPanel(apiAccess, () => SettingsWindow.postState(), () => chatToolList(true));

	public static open(server: StaticServer, section?: string): void {
		SettingsWindow.install();
		const existing = SettingsWindow.win;
		if (existing && !existing.isDestroyed()) {
			existing.focus();
			if (section) existing.webContents.send("settings:toWebview", { type: "section", section });
			return;
		}
		const win = new BrowserWindow({
			width: 760,
			height: 640,
			minWidth: 600,
			minHeight: 440,
			title: "Settings",
			backgroundColor: pageBackground(),
			show: false,
			webPreferences: { preload: path.join(paths.out, "preload-settings.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
		});
		SettingsWindow.win = win;
		win.webContents.setWindowOpenHandler(({ url }) => {
			if (/^https?:/.test(url)) void shell.openExternal(url);
			return { action: "deny" };
		});
		win.webContents.on("will-navigate", (e) => e.preventDefault());
		win.once("ready-to-show", () => win.show());
		win.on("closed", () => (SettingsWindow.win = undefined));
		void win.loadURL(`${server.base}/settings.html${section ? `#${encodeURIComponent(section)}` : ""}`);
	}

	/** The window while it is open (tests screenshot it). */
	public static get window(): BrowserWindow | undefined {
		return SettingsWindow.win && !SettingsWindow.win.isDestroyed() ? SettingsWindow.win : undefined;
	}

	private static install(): void {
		if (SettingsWindow.installed) return;
		SettingsWindow.installed = true;
		ipcMain.on("settings:toHost", (e, msg) => {
			if (!SettingsWindow.win || e.sender !== SettingsWindow.win.webContents) return;
			void SettingsWindow.onMessage(msg);
		});
		onSettingsChanged(() => SettingsWindow.postState());
		// (a kept key that a provider stopped accepting, found out while it was used elsewhere: the page marks it)
		apiAccess().onRejected(() => SettingsWindow.postState());
	}

	private static post(msg: unknown): void {
		const w = SettingsWindow.win;
		if (w && !w.isDestroyed()) w.webContents.send("settings:toWebview", msg);
	}

	private static postState(): void {
		// (with Settings closed there is no one to tell; the page asks for the state when it opens)
		if (!SettingsWindow.window) return;
		const s = settings();
		SettingsWindow.post({
			type: "state",
			settings: s,
			agents: agentStatuses().map((a) => ({ id: a.id, label: a.label, installed: a.installed, signedIn: a.signedIn, launch: a.launch, problem: a.problem, loadingModels: probing().includes(a.id), modelError: SettingsWindow.modelErrors.get(a.id) })),
			// (whether a key is kept, never the key)
			apis: SettingsWindow.keysPanel.rows(),
			// (Sharing: what is wrong with the address last typed, and what the server last said when asked)
			sharing: SettingsWindow.sharing,
			file: settingsPath(),
			version: app.getVersion(),
		});
	}

	/**
	 * Asks the agents which models they offer (each agent itself, never a list kept in the app):
	 * every usable agent once per run when Settings opens, or one again on request.
	 */
	private static async loadModels(only?: AgentId): Promise<void> {
		if (process.env.DRAWAI_E2E) return;
		if (only) await refreshAdapterVersions(adapterPackages(), { force: true });
		const todo = agentStatuses().filter((a) => a.installed && a.signedIn && (only ? a.id === only : !SettingsWindow.asked.has(a.id)));
		for (const a of todo) SettingsWindow.asked.add(a.id);
		await Promise.all(
			todo.map(async (a) => {
				SettingsWindow.modelErrors.delete(a.id);
				const run = probeModels(a.id);
				SettingsWindow.postState();
				const problem = await run;
				if (problem) SettingsWindow.modelErrors.set(a.id, problem);
				SettingsWindow.postState();
			})
		);
	}

	private static sharing: { problem?: string; checking?: boolean; check?: { ok: boolean; text: string; server: string } } = {};

	private static async onMessage(msg: any): Promise<void> {
		if (SettingsWindow.keysPanel.onMessage(msg)) return;
		switch (msg?.type) {
			case "setSharing": {
				// The server Go live shares through, and the name shown to others. The address is kept as
				// its origin (https, or http for a server on this computer); one that is not an address
				// is not kept, and the page says why.
				const text = typeof msg.server === "string" ? msg.server.trim().slice(0, 300) : settings().sharing.server;
				const name = typeof msg.name === "string" ? msg.name.trim().slice(0, 60) : settings().sharing.name;
				const origin = text ? serverOrigin(text) : "";
				if (origin === undefined) {
					SettingsWindow.sharing = { problem: "That is not an address a server can be at. It looks like https://omnipad.example.com (http only for a server on this computer)." };
					updateSettings({ sharing: { ...settings().sharing, name } });
				} else {
					if (origin !== settings().sharing.server) SettingsWindow.sharing = {};
					else delete SettingsWindow.sharing.problem;
					updateSettings({ sharing: { server: origin, name } });
				}
				SettingsWindow.postState();
				break;
			}
			case "checkSharing": {
				const server = settings().sharing.server;
				if (!server || SettingsWindow.sharing.checking) break;
				SettingsWindow.sharing = { ...SettingsWindow.sharing, checking: true, check: undefined };
				SettingsWindow.postState();
				const check = await checkServer(server);
				// (the address may have been changed while the server was being asked: the answer is of the one that was asked)
				SettingsWindow.sharing = { ...SettingsWindow.sharing, checking: false, check: { ...check, server } };
				SettingsWindow.postState();
				break;
			}
			case "ready":
				SettingsWindow.postState();
				void SettingsWindow.loadModels();
				break;
			case "refreshModels":
				void SettingsWindow.loadModels(String(msg.agent) as AgentId);
				break;
			case "set": {
				const patch: Partial<Settings> = {};
				for (const [k, v] of Object.entries(msg.patch ?? {})) if (EDITABLE.includes(k as keyof Settings)) (patch as any)[k] = v;
				if (Object.keys(patch).length) updateSettings(patch);
				break;
			}
			case "setModelVisible": {
				const agent = String(msg.agent) as AgentId;
				const value = String(msg.value);
				const cur = settings().models[agent] ?? {};
				const hidden = new Set(cur.hidden ?? []);
				if (msg.visible) hidden.delete(value);
				else hidden.add(value);
				const next = { ...cur, hidden: [...hidden] };
				if (next.preferred === value && !msg.visible) delete next.preferred;
				updateSettings({ models: { ...settings().models, [agent]: next } });
				break;
			}
			case "addShapeLocation": {
				const w = SettingsWindow.win;
				if (!w) return;
				const r = await dialog.showOpenDialog(w, {
					title: msg.kind === "file" ? "Add a draw.io library" : "Add a folder of shapes",
					properties: msg.kind === "file" ? ["openFile", "multiSelections"] : ["openDirectory", "multiSelections"],
					filters: msg.kind === "file" ? [{ name: "draw.io library", extensions: ["xml", "drawiolib"] }] : undefined,
				});
				if (r.canceled || !r.filePaths.length) return;
				const known = settings().shapes.locations;
				const added: ShapeLocation[] = r.filePaths.filter((p) => !known.some((l) => l.path === p)).map((p) => ({ path: p, enabled: true }));
				if (added.length) updateSettings({ shapes: { locations: [...known, ...added] } });
				break;
			}
			case "revealShapeLocation":
				if (typeof msg.path === "string" && fs.existsSync(msg.path)) shell.showItemInFolder(msg.path);
				break;
			case "openWorkshop":
				SettingsWindow.openWorkshop?.();
				break;
			case "openSettingsFile":
				if (!fs.existsSync(settingsPath())) updateSettings({});
				void shell.openPath(settingsPath());
				break;
		}
	}
}
