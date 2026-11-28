import { BrowserWindow, clipboard, ipcMain, nativeTheme, shell } from "electron";
import * as path from "path";
import { DiagramWindow } from "./diagramWindow";
import { findBoard, NeedsInvite } from "./live/connection";
import { personColor } from "./live/liveShare";
import { parseBoardLink, parseInvite, serverOrigin } from "./live/protocol";
import { paths } from "./paths";
import { onSettingsChanged, settings, updateSettings } from "./settings";
import type { StaticServer } from "./staticServer";

/**
 * The Go live window: start sharing the diagram in front (the server, your name, then the link
 * and who is here), or join one someone shared. One window for the app; it follows the diagram
 * it was opened for. The page is renderer/live.html.
 */
export class LiveDialog {
	private static win: BrowserWindow | undefined;
	private static target: DiagramWindow | undefined;
	private static mode: "share" | "join" = "share";
	private static busy: string | undefined;
	private static error: string | undefined;
	/** Joining: the pad is private, and an invite is asked for. (The invite itself is never posted back to the page.) */
	private static needInvite = false;
	/** Joining through an invite to a pad with more than one diagram: which one. */
	private static choices: { id: string; name: string }[] | undefined;
	private static installed = false;
	private static server: StaticServer;

	public static open(server: StaticServer, target: DiagramWindow | undefined, mode: "share" | "join"): void {
		LiveDialog.install();
		LiveDialog.server = server;
		LiveDialog.target = target;
		LiveDialog.mode = target ? mode : "join";
		LiveDialog.error = undefined;
		LiveDialog.needInvite = false;
		LiveDialog.choices = undefined;
		if (LiveDialog.win && !LiveDialog.win.isDestroyed()) {
			LiveDialog.win.focus();
			LiveDialog.post();
			return;
		}
		const win = new BrowserWindow({
			parent: target?.win,
			width: 520,
			height: 560,
			minWidth: 420,
			minHeight: 420,
			title: "Go Live",
			backgroundColor: nativeTheme.shouldUseDarkColors ? "#000000" : "#f3f2ef",
			show: false,
			webPreferences: { preload: path.join(paths.out, "preload-live.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
		});
		LiveDialog.win = win;
		win.webContents.setWindowOpenHandler(({ url }) => {
			if (/^https?:/.test(url)) void shell.openExternal(url);
			return { action: "deny" };
		});
		win.webContents.on("will-navigate", (e) => e.preventDefault());
		win.once("ready-to-show", () => win.show());
		win.on("closed", () => (LiveDialog.win = undefined));
		void win.loadURL(`${server.base}/live.html`);
	}

	/** The window while it is open (tests look at it). */
	public static get window(): BrowserWindow | undefined {
		return LiveDialog.win && !LiveDialog.win.isDestroyed() ? LiveDialog.win : undefined;
	}

	/** A diagram's sharing changed (someone came, it ended): the window shows it if it is that diagram's. */
	public static refresh(w?: DiagramWindow): void {
		if (!w || w === LiveDialog.target) LiveDialog.post();
	}

	private static install(): void {
		if (LiveDialog.installed) return;
		LiveDialog.installed = true;
		ipcMain.on("live:toHost", (e, msg) => {
			if (e.sender.id === LiveDialog.win?.webContents.id) void LiveDialog.onMessage(msg);
		});
		// The server and the name can be changed in Settings → Sharing while this window is open: a
		// field that has not been typed in here follows, so that Go live does not share through the
		// address that was there before (and put it back into the settings).
		onSettingsChanged((_s, patch) => {
			if ("sharing" in patch) LiveDialog.post();
		});
	}

	private static state() {
		const t = LiveDialog.target && !LiveDialog.target.win.isDestroyed() ? LiveDialog.target : undefined;
		const live = t?.live?.status === "live" ? t.live : undefined;
		const s = settings();
		return {
			type: "state",
			// (asked to join another: that form, also when the diagram in front is itself shared)
			mode: LiveDialog.mode === "join" ? "join" : live ? "live" : "share",
			diagram: t ? t.fileName() ?? "Untitled" : undefined,
			server: s.sharing.server,
			name: s.sharing.name,
			live: live ? { role: live.role, url: live.url, me: live.me, people: live.people().map((p) => ({ name: p.name, color: personColor(p.hue) })) } : undefined,
			busy: LiveDialog.busy,
			error: LiveDialog.error,
			needInvite: LiveDialog.needInvite,
			choices: LiveDialog.choices,
			matrix: s.appearance.matrix,
		};
	}

	private static post(extra: Record<string, unknown> = {}): void {
		if (LiveDialog.win && !LiveDialog.win.isDestroyed()) LiveDialog.win.webContents.send("live:toWebview", { ...LiveDialog.state(), ...extra });
	}

	private static async working(what: string, work: () => Promise<void>): Promise<void> {
		if (LiveDialog.busy) return;
		LiveDialog.busy = what;
		LiveDialog.error = undefined;
		LiveDialog.post();
		try {
			await work();
		} catch (e: any) {
			LiveDialog.error = String(e?.message ?? e).slice(0, 400);
		} finally {
			LiveDialog.busy = undefined;
			LiveDialog.post();
		}
	}

	private static async onMessage(msg: any): Promise<void> {
		const name = typeof msg?.name === "string" ? msg.name.trim().slice(0, 60) : settings().sharing.name;
		switch (msg?.type) {
			case "ready":
				LiveDialog.post();
				break;
			case "goLive": {
				const typed = String(msg.server ?? "").trim();
				const server = serverOrigin(typed);
				await LiveDialog.working("Putting the diagram on the server…", async () => {
					if (!LiveDialog.target || LiveDialog.target.win.isDestroyed()) throw new Error("The diagram's window is closed.");
					if (!server) throw new Error(typed ? "That is not an address a diagram can be shared through: it must be https (or a server on this computer)." : "Give the OmniPad server's address.");
					updateSettings({ sharing: { server, name } });
					await LiveDialog.target.goLive(server, name);
				});
				break;
			}
			case "join": {
				const text = String(msg.link ?? "").trim();
				// (the invite field is only there once a pad was found to be private: a value left in it is not used)
				const inviteText = LiveDialog.needInvite ? String(msg.invite ?? "").trim() : "";
				const chosen = typeof msg.board === "string" ? msg.board : undefined;
				await LiveDialog.working("Joining…", async () => {
					LiveDialog.choices = undefined;
					// What can be pasted: a link to a shared diagram, or an invite to a private pad (the link
					// OmniPad gives out, which names the pad and not a diagram). The invite can also go in
					// a field of its own, the link or just its code, once a pad is found to be private.
					const link = parseBoardLink(text);
					const invite = link ? undefined : parseInvite(text);
					const pad = link ? { server: link.server, pad: link.pad } : invite?.pad;
					if (!pad) throw new Error("That is not a link to a shared diagram. It looks like https://…/b/… and comes from whoever pressed Go live, or https://…/?invite=… for a private pad.");
					const more = inviteText ? parseInvite(inviteText) : undefined;
					if (inviteText && !more) throw new Error("That is not an invite. It is a link like https://…/?invite=…#…, or the code in it.");
					if (more?.pad && (more.pad.server !== pad.server || more.pad.pad !== pad.pad)) throw new Error("That invite is to another pad than the link is.");
					updateSettings({ sharing: { ...settings().sharing, name } });
					try {
						const found = await findBoard({ pad, board: link?.board ?? chosen, code: invite?.code ?? more?.code, name });
						if ("choices" in found) {
							LiveDialog.needInvite = false;
							LiveDialog.choices = found.choices.map((b) => ({ id: b.id, name: b.name }));
							return;
						}
						const w = await DiagramWindow.join(LiveDialog.server, found.link, name);
						LiveDialog.target = w;
						LiveDialog.mode = "share";
						LiveDialog.needInvite = false;
					} catch (e) {
						if (e instanceof NeedsInvite) LiveDialog.needInvite = true;
						throw e;
					}
				});
				break;
			}
			case "stop":
				await LiveDialog.working("Stopping…", async () => {
					await LiveDialog.target?.stopLive();
				});
				break;
			case "copy": {
				const url = LiveDialog.target?.live?.url;
				// (the link is the permission: it goes to the clipboard because the user asked, and nowhere else)
				if (url) clipboard.writeText(url);
				LiveDialog.post({ copied: !!url });
				break;
			}
			case "mode":
				if (msg.mode === "share" || msg.mode === "join") LiveDialog.mode = LiveDialog.target ? msg.mode : "join";
				LiveDialog.error = undefined;
				LiveDialog.choices = undefined;
				LiveDialog.post();
				break;
			case "close":
				LiveDialog.win?.close();
				break;
		}
	}
}
